export type ScanKind = 'mesh' | 'points' | 'splat';
export type ScanFormat = 'glb' | 'obj' | 'ply' | 'spz';

export const MAX_FILE_BYTES = 512 * 1024 * 1024;
const extensions = new Set(['glb', 'obj', 'ply', 'spz']);
export function scanFormat(name: string): ScanFormat | undefined {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  return extensions.has(extension) ? extension as ScanFormat : undefined;
}

// PLY is a container for three very different representations. Do not send
// ordinary mesh/point data to a Gaussian splat decoder based on extension alone.
export function classifyPly(headerBytes: Uint8Array): ScanKind {
  const text = new TextDecoder().decode(headerBytes);
  const end = text.search(/^end_header\r?$/m);
  if (end < 0 || !/^ply\r?\n/.test(text)) throw new Error('Invalid or oversized PLY header.');
  const header = text.slice(0, end);
  if (!/^format (ascii|binary_little_endian|binary_big_endian) 1\.0\r?$/m.test(header))
    throw new Error('Unsupported PLY format.');
  const properties = new Set([...header.matchAll(/^property\s+\S+\s+(\S+)\r?$/gm)].map(m => m[1]));
  const ordinaryGaussian = ['f_dc_0', 'scale_0', 'rot_0', 'opacity'].every(p => properties.has(p));
  const packedGaussian = ['packed_position', 'packed_rotation', 'packed_scale', 'packed_color'].every(p => properties.has(p));
  if (ordinaryGaussian || packedGaussian) return 'splat';
  const faces = header.match(/^element face (\d+)\r?$/m);
  return faces && Number(faces[1]) > 0 ? 'mesh' : 'points';
}

export function localResourceName(path: string): string {
  const decoded = decodeURIComponent(path.split(/[?#]/)[0]).replaceAll('\\', '/');
  return decoded.split('/').pop() ?? '';
}
