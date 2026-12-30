import { scanFormat, type ScanFormat, type ScanKind } from './formats';

export interface Placement {
  x: number; y: number; z: number;
  yaw: number; pitch: number; roll: number; scale: number;
}
export interface ScanRecord {
  id: string; name: string; room: string; filename: string;
  format: ScanFormat; kind: ScanKind; placement: Placement; visible: boolean;
}
export interface PlanRecord { filename: string; width: number; aspect: number; visible: boolean }
export interface Workspace { scans: ScanRecord[]; plan?: PlanRecord }
export interface LocalFile { name: string; blob: Blob }
export const initialPlacement = (): Placement => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, scale: 1 });
const DB = '3d-model-anything-local-imports-v1';
const META = '3d-model-anything-local-imports-v1';

export function validPlacement(value: unknown): value is Placement {
  if (!value || typeof value !== 'object') return false;
  const p=value as Placement;
  return ['x','y','z','yaw','pitch','roll','scale'].every(k=>typeof p[k as keyof Placement]==='number'&&Number.isFinite(p[k as keyof Placement])) && p.scale>=.001 && p.scale<=1000;
}
function validRecord(value: unknown): value is ScanRecord {
  if (!value || typeof value !== 'object') return false;
  const r=value as ScanRecord;
  return [r.id,r.name,r.room,r.filename].every(x=>typeof x==='string'&&x.length>0) && !!scanFormat(r.filename) && scanFormat(r.filename)===r.format && ['mesh','points','splat'].includes(r.kind) && typeof r.visible==='boolean' && validPlacement(r.placement);
}
export function readWorkspace(): Workspace {
  try {
    const data = JSON.parse(localStorage.getItem(META) ?? '{"scans":[]}');
    if (Array.isArray(data.scans)) {
      const scans=data.scans.filter(validRecord);
      const p=data.plan;
      const plan=p&&typeof p.filename==='string'&&Number.isFinite(p.width)&&p.width>0&&p.width<=10000&&Number.isFinite(p.aspect)&&p.aspect>0&&typeof p.visible==='boolean'?p:undefined;
      return {scans,plan};
    }
  } catch { /* unusable local metadata: leave files intact */ }
  return { scans: [] };
}
export function saveWorkspace(workspace: Workspace) { localStorage.setItem(META, JSON.stringify(workspace)); }
let dbPromise: Promise<IDBDatabase> | undefined;
function openDB() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}
export async function storeFiles(id: string, files: LocalFile[]) {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(files, id);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Could not save files.'));
  });
}
export async function loadFiles(id: string): Promise<LocalFile[] | undefined> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const request = db.transaction('files').objectStore('files').get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function deleteFiles(id: string) {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
