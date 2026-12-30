import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { classifyPly, localResourceName, MAX_FILE_BYTES, type ScanFormat, type ScanKind } from './formats';
import type { LocalFile } from './store';

export interface LoadedScan { group: THREE.Group; kind: ScanKind; bounds: THREE.Box3; dispose: () => void }

function disposeGeometry(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      materials.add(mat);
      for (const value of Object.values(mat)) if (value instanceof THREE.Texture) textures.add(value);
    }
  });
  textures.forEach(t => t.dispose());
  materials.forEach(m => m.dispose());
  geometries.forEach(g => g.dispose());
}

export async function loadScan(
  files: LocalFile[], filename: string, format: ScanFormat,
  ensureSplatRenderer: () => Promise<void>,
): Promise<LoadedScan> {
  const main = files.find(f => f.name === filename);
  if (!main) throw new Error('The original scan file is missing.');
  if (files.some(f => f.blob.size > MAX_FILE_BYTES)) throw new Error('Files must be at most 512 MB each.');
  if (files.reduce((sum, f) => sum + f.blob.size, 0) > 2 * MAX_FILE_BYTES) throw new Error('Import one room at a time (1 GB maximum per import).');
  const group = new THREE.Group();
  const urls = new Map<string, string>();
  let cleanupSplat: (() => void) | undefined;
  const manager = new THREE.LoadingManager();
  // Imported files never resolve remote URLs. Only exact locally supplied
  // companion files, embedded data, and loader-generated blob URLs are used.
  manager.setURLModifier(url => {
    if (url.startsWith('blob:') || url.startsWith('data:')) return url;
    if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(url)) throw new Error('Remote texture references are not supported. Select the local texture files.');
    const matched = urls.get(localResourceName(url));
    if (!matched) throw new Error('Missing local companion file: ' + localResourceName(url));
    return matched;
  });
  const cleanup = () => {
    if (cleanupSplat) cleanupSplat(); else disposeGeometry(group);
    urls.forEach(url => URL.revokeObjectURL(url));
    group.clear();
  };
  let kind: ScanKind = 'mesh';
  let bounds: THREE.Box3;
  try {
    for (const f of files) {
      const key = localResourceName(f.name);
      if (urls.has(key)) throw new Error('Duplicate companion filename: ' + key);
      urls.set(key, URL.createObjectURL(f.blob));
    }
    if (format === 'spz') kind = 'splat';
    if (format === 'ply') kind = classifyPly(new Uint8Array(await main.blob.slice(0, 65536).arrayBuffer()));
    if (kind === 'splat') {
      await ensureSplatRenderer();
      const { SplatMesh } = await import('@sparkjsdev/spark');
      const mesh = new SplatMesh({ fileBytes: await main.blob.arrayBuffer(), fileName: main.name, raycastable: false });
      cleanupSplat = () => mesh.dispose();
      await mesh.initialized;
      if (!mesh.splats?.getNumSplats() && !mesh.packedSplats?.getNumSplats()) throw new Error('No splats found in this file.');
      group.add(mesh);
      bounds = mesh.getBoundingBox(true);
    } else if (format === 'glb') {
      const bytes = await main.blob.arrayBuffer();
      if (bytes.byteLength < 12 || new DataView(bytes).getUint32(0, true) !== 0x46546c67)
        throw new Error('Invalid GLB file.');
      const gltf = await new GLTFLoader(manager).parseAsync(bytes, '');
      group.add(gltf.scene);
      bounds = new THREE.Box3().setFromObject(group);
    } else if (format === 'obj') {
      const source = await main.blob.text();
      const referenced = source.match(/^mtllib\s+(.+)$/m)?.[1]?.trim();
      const loader = new OBJLoader(manager);
      if (referenced) {
        const mtl = files.find(f => localResourceName(f.name) === localResourceName(referenced));
        if (!mtl) throw new Error('Select the referenced MTL and texture files along with the OBJ.');
        const materials = new MTLLoader(manager).parse(await mtl.blob.text(), '');
        materials.preload();
        loader.setMaterials(materials);
      }
      group.add(loader.parse(source));
      bounds = new THREE.Box3().setFromObject(group);
    } else {
      const geometry = new PLYLoader(manager).parse(await main.blob.arrayBuffer());
      const vertexColors = !!geometry.getAttribute('color');
      if (kind === 'points') group.add(new THREE.Points(geometry, new THREE.PointsMaterial({ size: 0.025, color: vertexColors ? 0xffffff : 0xc2d7a9, vertexColors })));
      else {
        if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
        group.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: vertexColors ? 0xffffff : 0xbac7b8, vertexColors, side: THREE.DoubleSide })));
      }
      bounds = new THREE.Box3().setFromObject(group);
    }
    if (bounds.isEmpty() || ![...bounds.min.toArray(), ...bounds.max.toArray()].every(Number.isFinite))
      throw new Error('The scan has no usable geometry.');
    return { group, kind, bounds, dispose: cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}
