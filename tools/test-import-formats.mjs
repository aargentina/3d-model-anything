import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyPly, scanFormat, localResourceName } from '../apps/room-viewer/src/imports/formats.ts';
const header=(properties='',faces='')=>new TextEncoder().encode('ply\nformat binary_little_endian 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\n'+properties+faces+'end_header\n');
test('formats are case-insensitive and only supported scan formats are accepted',()=>{
  for(const extension of ['glb','obj','ply','spz']) assert.equal(scanFormat('room.'+extension.toUpperCase()),extension);
  assert.equal(scanFormat('room.mtl'),undefined);
  assert.equal(scanFormat('room.glb.exe'),undefined);
});
test('ordinary PLY can be either a mesh or a point cloud',()=>{
  assert.equal(classifyPly(header('', 'element face 1\nproperty list uchar int vertex_indices\n')),'mesh');
  assert.equal(classifyPly(header()),'points');
  assert.equal(classifyPly(header('', 'element face 0\n')),'points');
});
test('Gaussian PLY and compressed Gaussian PLY route to the splat renderer',()=>{
  assert.equal(classifyPly(header('property float f_dc_0\nproperty float scale_0\nproperty float rot_0\nproperty float opacity\n')),'splat');
  assert.equal(classifyPly(header('property uint packed_position\nproperty uint packed_rotation\nproperty uint packed_scale\nproperty uint packed_color\n')),'splat');
});
test('invalid and unsupported PLY headers are refused',()=>{
  assert.throws(()=>classifyPly(new TextEncoder().encode('not a PLY')),/Invalid/);
  assert.throws(()=>classifyPly(new TextEncoder().encode('ply\nformat unsupported 1.0\nend_header\n')),/Unsupported/);
  assert.throws(()=>classifyPly(new TextEncoder().encode('ply\nformat ascii 1.0\ncomment end_header\n')),/Invalid/);
});
test('companion filename mapping handles nested paths and spaces',()=>{
  assert.equal(localResourceName('textures/living%20room.jpg'),'living room.jpg');
  assert.equal(localResourceName('textures\\paint.png'),'paint.png');
});
