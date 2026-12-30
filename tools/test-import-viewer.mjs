import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { PackedSplats, writeSpz } from '@sparkjsdev/spark';
import * as THREE from 'three';
const file=(name,buffer,mimeType='application/octet-stream')=>({name,buffer:Buffer.isBuffer(buffer)?buffer:Buffer.from(buffer),mimeType});
function glb(){
  const positions=new Float32Array([0,0,0,1,0,0,0,1,0]);
  const bin=Buffer.from(positions.buffer);
  const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:bin.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:bin.length,target:34962}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]}]};
  const raw=Buffer.from(JSON.stringify(json)),js=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]);
  const h=Buffer.alloc(12);h.writeUInt32LE(0x46546c67,0);h.writeUInt32LE(2,4);h.writeUInt32LE(12+8+js.length+8+bin.length,8);
  const j=Buffer.alloc(8);j.writeUInt32LE(js.length);j.writeUInt32LE(0x4e4f534a,4);
  const b=Buffer.alloc(8);b.writeUInt32LE(bin.length);b.writeUInt32LE(0x004e4942,4);return Buffer.concat([h,j,js,b,bin]);
}
const plyhead='ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\n';
function splatPly(){
  const props=['x','y','z','f_dc_0','f_dc_1','f_dc_2','opacity','scale_0','scale_1','scale_2','rot_0','rot_1','rot_2','rot_3'];
  const header=Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex 2\n'+props.map(p=>'property float '+p+'\n').join('')+'end_header\n');
  const b=Buffer.alloc(props.length*4*2);
  const data=[[0,1,0,1,0,0,6,-1.5,-1.5,-1.5,1,0,0,0],[1,1,0,0,1,0,6,-1.5,-1.5,-1.5,1,0,0,0]];
  data.flat().forEach((v,i)=>b.writeFloatLE(v,i*4));return Buffer.concat([header,b]);
}
// Launch an isolated development server. Run with a local Chromium installation
// or install Playwright Chromium via the documented command.
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--config','apps/room-viewer/vite.config.ts','--port','5191'],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<40;i++){
   try{if((await fetch('http://127.0.0.1:5191/import.html')).ok)break;}catch{}
   await new Promise(r=>setTimeout(r,250));
 }
 const packed=new PackedSplats();
 packed.pushSplat(new THREE.Vector3(0,1,0),new THREE.Vector3(.2,.2,.2),new THREE.Quaternion(),1,new THREE.Color(1,0,0));
 packed.pushSplat(new THREE.Vector3(1,1,0),new THREE.Vector3(.2,.2,.2),new THREE.Quaternion(),1,new THREE.Color(0,1,0));
 const spz=Buffer.from((await writeSpz(packed)).fileBytes);packed.dispose();
 browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
 const context=await browser.newContext({viewport:{width:1400,height:900}});
 const page=await context.newPage(); const errors=[];page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')console.error(m.text());});
 await page.goto('http://127.0.0.1:5191/import.html');await page.waitForFunction(()=>document.querySelector('#status').textContent==='Local workspace ready.');
 await page.locator('#room-name').fill('Room A');
 const add=async(files,count)=>{await page.locator('#file-input').setInputFiles(files);await page.waitForFunction(()=>!document.querySelector('#status').textContent.startsWith('Loading '));await page.waitForFunction(n=>document.querySelectorAll('#scans li').length===n,count,{timeout:20000});console.log(await page.locator('#status').textContent());};
 await add([file('triangle.glb',glb())],1);
 await add([file('triangle.obj','mtllib triangle.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl painted\nf 1 2 3\n'),file('triangle.mtl','newmtl painted\nKd 0.1 0.7 0.2\n')],2);
 await add([file('mesh.ply',plyhead+'element face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n')],3);
 await add([file('points.ply',plyhead+'end_header\n0 0 0\n1 0 0\n0 1 0\n')],4);
 await add([file('gauss.ply',splatPly())],5);
 await add([file('gauss.spz',spz)],6);
 console.log('tags',await page.locator('#scans small').allTextContents());
 assert.deepEqual(await page.locator('#scans small').allTextContents(),['MESH','MESH','MESH','POINTS','SPLAT','SPLAT']);
 await page.locator('[data-placement="x"]').fill('4.2');
 await page.locator('[data-placement="yaw"]').fill('90');
 await page.locator('[data-placement="scale"]').fill('1.3');
 const meta=await page.evaluate(()=>JSON.parse(localStorage.getItem('3d-model-anything-local-imports-v1')));
 assert.equal(meta.scans[5].placement.x,4.2);
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=400;c.height=300;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,400,300);ctx.strokeStyle='black';ctx.lineWidth=4;ctx.strokeRect(20,20,360,260);ctx.strokeRect(20,20,180,260);return c.toDataURL('image/png').split(',')[1];});
 await page.locator('#plan-input').setInputFiles(file('floorplan.png',Buffer.from(png,'base64'),'image/png'));
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Floor plan ready'));
 await page.locator('#known-distance').fill('5');
 await page.locator('#calibrate').click();
 const canvas=await page.locator('#scene').boundingBox();
 await page.mouse.click(canvas.x+canvas.width*.45,canvas.y+canvas.height*.5);
 await page.mouse.click(canvas.x+canvas.width*.55,canvas.y+canvas.height*.5);
 await page.waitForFunction(()=>document.querySelector('#status').textContent==='Floor plan calibrated.');
 assert.notEqual((await page.evaluate(()=>JSON.parse(localStorage.getItem('3d-model-anything-local-imports-v1')))).plan.width,10);
 const savedLayout=await page.evaluate(()=>JSON.parse(localStorage.getItem('3d-model-anything-local-imports-v1')));
 await page.locator('#place-on-plan').click();
 await page.mouse.click(canvas.x+canvas.width*.60,canvas.y+canvas.height*.52);
 await page.waitForFunction(()=>document.querySelector('#status').textContent==='Scan moved into position.');
 const moved=await page.evaluate(()=>JSON.parse(localStorage.getItem('3d-model-anything-local-imports-v1')));
 assert.notDeepEqual(moved.scans[5].placement,savedLayout.scans[5].placement);
 page.once('dialog',d=>d.accept());
 await page.locator('#alignment-input').setInputFiles(file('alignment.json',JSON.stringify({format:'external-scan-alignment/1',...savedLayout}),'application/json'));
 await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Restored 6 alignment(s)'));
 assert.deepEqual((await page.evaluate(()=>JSON.parse(localStorage.getItem('3d-model-anything-local-imports-v1')))).scans[5].placement,savedLayout.scans[5].placement);
 await page.locator('[data-mode=walk]').click();
 await page.keyboard.press('w');
 await page.locator('[data-mode=orbit]').click();
 await page.locator('#visibility').selectOption('splat');
 await page.waitForTimeout(200);
 await page.reload();await page.waitForFunction(()=>document.querySelector('#status').textContent==='Local workspace ready.',null,{timeout:30000});
 assert.equal(await page.locator('#scans li').count(),6);
 assert.deepEqual(await page.locator('#scans small').allTextContents(),['MESH','MESH','MESH','POINTS','SPLAT','SPLAT']);
 await page.locator('#file-input').setInputFiles(file('malformed.ply','not a ply'));await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('malformed.ply:'));
 assert.equal(await page.locator('#scans li').count(),6);
 console.log('Page errors',errors);assert.equal(errors.length,0);
 await page.setViewportSize({width:390,height:844});await page.locator('#toggle-panel').click();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth),true);
 const panel=await page.locator('#controls').boundingBox();assert.ok(panel.x>=0&&panel.width<=390);
 // Confirm the entry point remains linked without replacing the original demo.
 await page.goto('http://127.0.0.1:5191/');
 assert.equal(await page.locator('a.import-link').getAttribute('href'),'/import.html');
 assert.equal(await page.locator('title').textContent(),'3D Model Anything');
 console.log('Browser smoke test passed');
}finally{
 if(browser)await browser.close();
 server.kill();
}
