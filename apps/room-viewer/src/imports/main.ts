import '../asset-base';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { scanFormat, type ScanKind } from './formats';
import { loadScan, type LoadedScan } from './loaders';
import { readWorkspace, saveWorkspace, loadFiles, storeFiles, deleteFiles, initialPlacement, validPlacement, type ScanRecord, type Placement, type LocalFile } from './store';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (message: string) => { $('status').textContent = message; $('status').title = message; };
const canvas = $<HTMLCanvasElement>('scene');
const viewport = $('viewport');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111513);
scene.add(new THREE.HemisphereLight(0xf0f3ff, 0x73746a, 2.5));
const light = new THREE.DirectionalLight(0xffffff, 2);
light.position.set(5, 10, 4); scene.add(light);
const camera = new THREE.PerspectiveCamera(60, 1, .02, 5000);
camera.position.set(8, 6, 8);
const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.maxPolarAngle = Math.PI - .1;
orbit.target.set(0, 1, 0); orbit.update();
const grid = new THREE.GridHelper(100, 100, 0x607060, 0x29352d);
grid.position.y = -.015; scene.add(grid);
let sparkPromise: Promise<void> | undefined;
function ensureSpark() {
  if (!sparkPromise) sparkPromise = import('@sparkjsdev/spark').then(({SparkRenderer}) => {
    scene.add(new SparkRenderer({ renderer }));
  }).catch(e => { sparkPromise = undefined; throw e; });
  return sparkPromise;
}

const workspace = readWorkspace();
const loaded = new Map<string, LoadedScan>();
let selected: string | undefined;
let planMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | undefined;
let planURL: string | undefined;
let mode: 'orbit' | 'top' | 'walk' = 'orbit';
let calibrating = false;
let placing = false;
let firstPoint: THREE.Vector3 | undefined;
let busy = false;
const degrees = Math.PI / 180;
const inputs = [...document.querySelectorAll<HTMLInputElement>('[data-placement]')];
function persist() { try { saveWorkspace(workspace); return true; } catch { status('Browser storage could not save alignment. Download the alignment JSON.'); return false; } }
function record() { return workspace.scans.find(r => r.id === selected); }
function applyPlacement(r: ScanRecord) {
  const asset = loaded.get(r.id);
  if (!asset) return;
  const p = r.placement;
  asset.group.position.set(p.x, p.y, p.z);
  asset.group.rotation.set(p.pitch * degrees, p.yaw * degrees, p.roll * degrees, 'YXZ');
  asset.group.scale.setScalar(p.scale);
  asset.group.updateMatrixWorld(true);
}
function applyVisibility() {
  const filter = $<HTMLSelectElement>('visibility').value;
  for (const r of workspace.scans) {
    const a = loaded.get(r.id);
    if (a) a.group.visible = r.visible && (filter === 'all' || (filter === 'splat' ? r.kind === 'splat' : r.kind !== 'splat'));
  }
  if (planMesh && workspace.plan) {
    planMesh.visible = workspace.plan.visible && mode === 'top';
    planMesh.material.opacity = .5;
  }
  grid.visible = mode !== 'walk';
  $('empty').hidden = loaded.size > 0 || !!planMesh;
}
function worldBounds(id?: string) {
  const b = new THREE.Box3();
  for (const [key, asset] of loaded) {
    if (id ? key !== id : !asset.group.visible) continue;
    asset.group.updateMatrixWorld(true);
    b.union(asset.bounds.clone().applyMatrix4(asset.group.matrixWorld));
  }
  if (!id && planMesh?.visible) b.union(new THREE.Box3().setFromObject(planMesh));
  return b;
}
function fit(id?: string) {
  const box = worldBounds(id);
  if (box.isEmpty()) { box.set(new THREE.Vector3(-5,0,-5),new THREE.Vector3(5,3,5)); }
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const aspect = Math.max(camera.aspect, .1);
  const radius = Math.max(size.length() * .5, 1);
  const distance = radius / Math.sin(Math.min(camera.fov * degrees/2, Math.atan(Math.tan(camera.fov*degrees/2)*aspect))) * 1.15;
  orbit.target.copy(center);
  if (mode === 'top') camera.position.set(center.x,center.y+distance,center.z+.0001);
  else camera.position.copy(center).add(new THREE.Vector3(.8,.6,1).normalize().multiplyScalar(distance));
  camera.lookAt(center); orbit.update();
}
let yaw = 0, pitch = 0;
const keys = new Set<string>();
const controls = new Set<string>();
let lookPointer: {id:number;x:number;y:number} | undefined;
function stopCalibration() { calibrating = false; firstPoint = undefined; $('calibrate').textContent = 'Calibrate from two points'; }
function stopPlacing(){placing=false;$('place-on-plan').textContent='Place on plan';}
function walkHere(){
  const bounds=worldBounds(selected), center=bounds.isEmpty()?new THREE.Vector3(0,1.6,0):bounds.getCenter(new THREE.Vector3());
  center.y=bounds.isEmpty()?1.6:bounds.min.y+1.6;
  orbit.enabled=false;camera.position.copy(center);yaw=0;pitch=0;camera.rotation.set(pitch,yaw,0,'YXZ');canvas.focus();
}
function setMode(next: typeof mode) {
  if (mode === next) return;
  if (calibrating) stopCalibration();
  if (placing) stopPlacing();
  keys.clear();controls.clear();lookPointer=undefined;
  mode = next;
  if (next === 'walk') {
    walkHere();
  } else {
    orbit.enabled = true;
    orbit.enableRotate = next !== 'top';
    orbit.mouseButtons.LEFT = next === 'top' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
    orbit.touches.ONE = next === 'top' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  }
  applyVisibility();
  if (next !== 'walk') fit();
  $('walk-controls').hidden = next !== 'walk';
  $('viewport-note').textContent = next === 'walk'
    ? 'Drag to look · WASD/arrows · Q/E change height · Free walking, no collisions'
    : next === 'top' ? 'Drag to pan · Scroll to zoom · Adjust scan placement in Controls' : 'Drag to orbit · Scroll to zoom · Choose Top to align';
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === next)));
}
document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode as typeof mode));
$('fit').onclick = () => { if (mode === 'walk') setMode('orbit'); else fit(); };
$('fit-selected').onclick = () => { if (mode === 'walk') setMode('orbit'); fit(selected); };
$('walk-selected').onclick=()=>{if(mode==='walk')walkHere();else setMode('walk');};
$('place-on-plan').onclick=()=>{
  if(placing){stopPlacing();return;}
  if(!record()||!loaded.has(selected!))return;
  if(calibrating)stopCalibration();
  setMode('top');placing=true;$('place-on-plan').textContent='Cancel placement';status('Click where the selected scan center belongs in Top view.');
};
$<HTMLSelectElement>('visibility').onchange = applyVisibility;
$('toggle-panel').onclick = () => {
  const open = document.body.classList.toggle('panel-open');
  $('toggle-panel').setAttribute('aria-expanded', String(open)); resize();
};
function resize() {
  renderer.setSize(viewport.clientWidth,viewport.clientHeight,false);
  camera.aspect = Math.max(viewport.clientWidth,1)/Math.max(viewport.clientHeight,1);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewport); resize();

function refresh() {
  const list = $('scans'); list.replaceChildren();
  for (const r of workspace.scans) {
    const li = document.createElement('li'); li.className = 'scan-row';
    const visible = document.createElement('input'); visible.type='checkbox';visible.checked=r.visible;
    visible.setAttribute('aria-label', 'Show '+r.name);
    visible.onchange = () => { r.visible=visible.checked; applyVisibility();persist(); };
    const select = document.createElement('button'); select.textContent = r.room + ' · ' + r.name;
    select.title = r.filename;select.classList.toggle('active', selected===r.id);
    select.onclick = () => { selected=r.id;stopPlacing();refresh(); };
    const tag = document.createElement('small');tag.textContent=loaded.has(r.id)?r.kind.toUpperCase():'MISSING';
    li.append(visible,select,tag);list.append(li);
  }
  const r = record();
  $('placement').hidden = !r;
  if (r) {
    $<HTMLInputElement>('edit-room').value=r.room;
    inputs.forEach(i=>i.value=String(r.placement[i.dataset.placement as keyof Placement]));
    $<HTMLButtonElement>('match-room').disabled=!workspace.scans.some(x=>x.id!==r.id&&x.room===r.room);
  }
  const p=workspace.plan;
  $('plan-controls').hidden=!p;
  if (p) {
    $('plan-name').textContent=p.filename;
    $<HTMLInputElement>('plan-width').value=String(Number(p.width.toFixed(5)));
    $<HTMLInputElement>('show-plan').checked=p.visible;
  }
  applyVisibility();
}
for (const i of inputs) i.oninput = () => {
  const r=record(), key=i.dataset.placement as keyof Placement, value=i.valueAsNumber;
  if (!r || !Number.isFinite(value) || (key==='scale'&&(value<.001||value>1000))) return;
  r.placement[key]=value; applyPlacement(r); persist();
};
$<HTMLInputElement>('edit-room').onchange = e => {
  const r=record(); if(!r)return;
  r.room=(e.target as HTMLInputElement).value.trim()||r.name; persist();refresh();
};
$('ground').onclick=()=>{
  const r=record(); if(!r)return; const box=worldBounds(r.id); if(box.isEmpty())return;
  r.placement.y-=box.min.y;applyPlacement(r);persist();refresh();
};
$('reset-placement').onclick=()=>{const r=record();if(!r)return;r.placement=initialPlacement();applyPlacement(r);persist();refresh();};
$('match-room').onclick=()=>{
  const r=record(); if(!r)return;
  const other=workspace.scans.find(x=>x.room===r.room&&x.id!==r.id);
  if(!other)return; r.placement={...other.placement};applyPlacement(r);persist();refresh();
};
$('remove').onclick=async()=>{
  const r=record(); if(!r||busy||!confirm('Remove this imported scan from the local workspace? Keep your original export.'))return;
  busy=true;
  try { await deleteFiles(r.id); const asset=loaded.get(r.id); if(asset){scene.remove(asset.group);asset.dispose();loaded.delete(r.id);}
    workspace.scans=workspace.scans.filter(x=>x.id!==r.id);selected=workspace.scans[0]?.id;persist();refresh();status('Scan removed.');
  }catch(e){status(String(e));}finally{busy=false;}
};

async function addLoaded(r:ScanRecord, files:LocalFile[]) {
  const asset=await loadScan(files,r.filename,r.format,ensureSpark);
  loaded.set(r.id,asset);r.kind=asset.kind;scene.add(asset.group);applyPlacement(r);
}
async function importFiles(files: File[]) {
  if(busy||!files.length)return;
  const primaries=files.filter(f=>scanFormat(f.name));
  if(!primaries.length){status('Select a GLB, OBJ, PLY or SPZ scan.');return;}
  busy=true; const failed:string[]=[];let count=0;
  const companions=files.filter(f=>!scanFormat(f.name));
  try {
    for(const file of primaries){
      const name=file.name.replace(/\.[^.]+$/,'');
      const room=$<HTMLInputElement>('room-name').value.trim()||name;
      const r:ScanRecord={id:crypto.randomUUID(),name,room,filename:file.name,format:scanFormat(file.name)!,kind:'mesh',visible:true,placement:initialPlacement()};
      const group=[file,...companions].map(f=>({name:f.name,blob:f}));
      status('Loading '+file.name+'…');
      try{
        await addLoaded(r,group);
        try{await storeFiles(r.id,group);}
        catch(e){const asset=loaded.get(r.id)!;scene.remove(asset.group);asset.dispose();loaded.delete(r.id);throw new Error('Browser could not save the scan: '+String(e));}
        workspace.scans.push(r);selected=r.id;
        if(!persist()){
          const asset=loaded.get(r.id)!;scene.remove(asset.group);asset.dispose();loaded.delete(r.id);
          workspace.scans=workspace.scans.filter(item=>item.id!==r.id);selected=workspace.scans[0]?.id;
          await deleteFiles(r.id).catch(()=>{});throw new Error('Could not save workspace metadata.');
        }
        count++;
      }catch(e){failed.push(file.name+': '+String(e));}
    }
    refresh();if(count){if(mode==='walk')setMode('orbit');fit();}
    status(failed.length ? (count? count+' scan(s) imported. ':'')+failed.join(' | ') : count+' scan(s) imported and saved locally.');
  }finally{busy=false;}
}
const fileInput=$<HTMLInputElement>('file-input');
fileInput.onchange=()=>{void importFiles(Array.from(fileInput.files??[]));fileInput.value='';};
const drop=$('drop-zone');
drop.ondragover=e=>{e.preventDefault();drop.classList.add('drag');};
drop.ondragleave=()=>drop.classList.remove('drag');
drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');void importFiles(Array.from(e.dataTransfer?.files??[]));};

function disposePlan(){
  if(planMesh){scene.remove(planMesh);planMesh.geometry.dispose();planMesh.material.map?.dispose();planMesh.material.dispose();planMesh=undefined;}
  if(planURL){URL.revokeObjectURL(planURL);planURL=undefined;}
}
async function makePlan(file:LocalFile,width:number) {
  const url=URL.createObjectURL(file.blob);
  let texture:THREE.Texture;
  try {texture=await new THREE.TextureLoader().loadAsync(url);}catch(e){URL.revokeObjectURL(url);throw e;}
  const image=texture.image as HTMLImageElement;
  const aspect=image.width/image.height;
  if(!Number.isFinite(aspect)||aspect<=0){texture.dispose();URL.revokeObjectURL(url);throw new Error('Invalid floor plan image.');}
  texture.colorSpace=THREE.SRGBColorSpace;
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(width,width/aspect),new THREE.MeshBasicMaterial({map:texture,transparent:true,opacity:.5,depthTest:false,depthWrite:false,side:THREE.DoubleSide}));
  mesh.rotation.x=-Math.PI/2;mesh.position.y=.005;mesh.renderOrder=1000;
  disposePlan();planURL=url;planMesh=mesh;scene.add(mesh);
  return aspect;
}
function resizePlan(){
  const p=workspace.plan;if(!p||!planMesh)return;
  planMesh.geometry.dispose();planMesh.geometry=new THREE.PlaneGeometry(p.width,p.width/p.aspect);
  planMesh.updateMatrixWorld(true);
}
const planInput=$<HTMLInputElement>('plan-input');
planInput.onchange=async()=>{
  const file=planInput.files?.[0];planInput.value='';
  if(!file||busy)return;busy=true;
  try{
    if(file.size>30*1024*1024)throw new Error('Choose a plan image under 30 MB.');
    const local={name:file.name,blob:file};
    // Decode first; retain the old stored image unless the new one is usable.
    const probe=await createImageBitmap(file);
    if(!probe.width||!probe.height){probe.close();throw new Error('Invalid plan image.');}
    probe.close();
    await storeFiles('plan',[local]);const aspect=await makePlan(local,10);
    workspace.plan={filename:file.name,width:10,aspect,visible:true};
    persist();refresh();setMode('top');fit();status('Floor plan ready. Calibrate with a known dimension.');
  }catch(e){status(String(e));}finally{busy=false;}
};
$<HTMLInputElement>('plan-width').onchange=e=>{
  const p=workspace.plan,v=(e.target as HTMLInputElement).valueAsNumber;
  if(!p||!Number.isFinite(v)||v<=0||v>10000)return;p.width=v;resizePlan();persist();refresh();fit();
};
$<HTMLInputElement>('show-plan').onchange=e=>{
  if(!workspace.plan)return;workspace.plan.visible=(e.target as HTMLInputElement).checked;applyVisibility();persist();
};
$('remove-plan').onclick=async()=>{
  if(!workspace.plan||busy||!confirm('Remove the floor plan reference?'))return;busy=true;
  try{await deleteFiles('plan');disposePlan();delete workspace.plan;persist();refresh();stopCalibration();status('Floor plan removed.');}
  catch(e){status(String(e));}finally{busy=false;}
};
$('calibrate').onclick=()=>{
  if(calibrating){stopCalibration();return;}
  if(placing)stopPlacing();
  const distance=$<HTMLInputElement>('known-distance').valueAsNumber;
  if(!workspace.plan||!planMesh||!Number.isFinite(distance)||distance<=0){status('Enter a known distance in metres first.');return;}
  workspace.plan.visible=true;setMode('top');applyVisibility();refresh();
  calibrating=true;firstPoint=undefined;$('calibrate').textContent='Cancel calibration';status('Click the first end of the known dimension.');
};
canvas.addEventListener('click',e=>{
  if(!calibrating&&!placing)return;
  const rect=canvas.getBoundingClientRect(),ray=new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1),camera);
  if(placing){const r=record();if(!r)return;const box=worldBounds(r.id);if(box.isEmpty())return;
    const point=ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),0),new THREE.Vector3());if(!point)return;
    const center=box.getCenter(new THREE.Vector3());r.placement.x+=point.x-center.x;r.placement.z+=point.z-center.z;
    applyPlacement(r);persist();stopPlacing();refresh();status('Scan moved into position.');return;
  }
  if(!planMesh||!workspace.plan)return;const hit=ray.intersectObject(planMesh)[0];if(!hit)return;
  if(!firstPoint){firstPoint=hit.point.clone();status('Click the other end of the known dimension.');return;}
  const measured=firstPoint.distanceTo(hit.point),desired=$<HTMLInputElement>('known-distance').valueAsNumber;
  const width=workspace.plan.width*desired/measured;
  if(!Number.isFinite(width)||width<=0||width>10000){status('Points are too close or distance is invalid. Try again.');firstPoint=undefined;return;}
  workspace.plan.width=width;resizePlan();const saved=persist();stopCalibration();refresh();fit();if(saved)status('Floor plan calibrated.');
});

$('export-layout').onclick=()=>{
  const blob=new Blob([JSON.stringify({format:'external-scan-alignment/1',...workspace},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob), a=document.createElement('a');a.href=url;a.download='house-alignment.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
const alignmentInput=$<HTMLInputElement>('alignment-input');
alignmentInput.onchange=async()=>{
  const f=alignmentInput.files?.[0];alignmentInput.value='';if(!f||busy)return;
  try{
    if(f.size>2*1024*1024)throw new Error('Alignment JSON is too large.');
    const data=JSON.parse(await f.text());
    if(data.format!=='external-scan-alignment/1'||!Array.isArray(data.scans))throw new Error('Not a compatible alignment file.');
    const pairs: {target:ScanRecord; source:ScanRecord}[]=[];
    for(const source of data.scans){
      if(!source||!validPlacement(source.placement))continue;
      const matches=workspace.scans.filter(target=>target.filename===source.filename&&target.format===source.format&&target.room===source.room);
      if(matches.length===1&&data.scans.filter((s:ScanRecord)=>s?.filename===source.filename&&s?.room===source.room&&s?.format===source.format).length===1)pairs.push({target:matches[0],source});
    }
    if(!pairs.length)throw new Error('No uniquely matching imported scans. Re-import the original files with the same room names first.');
    if(!confirm('Restore '+pairs.length+' matching scan alignment(s)? Current placements for these scans will be replaced.'))return;
    for(const {target,source} of pairs){target.placement={...source.placement};applyPlacement(target);}
    const p=workspace.plan;
    if(p&&data.plan?.filename===p.filename&&Number.isFinite(data.plan.width)&&data.plan.width>0&&data.plan.width<=10000){p.width=data.plan.width;resizePlan();}
    const saved=persist();refresh();if(mode!=='walk')fit();if(saved)status('Restored '+pairs.length+' alignment(s). Ambiguous or missing scans were skipped.');
  }catch(e){status(String(e));}
};
canvas.addEventListener('pointerdown',e=>{if(mode==='walk'){lookPointer={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);}});
canvas.addEventListener('pointermove',e=>{
  if(mode!=='walk'||lookPointer?.id!==e.pointerId)return;
  yaw-=(e.clientX-lookPointer.x)*.004;pitch=THREE.MathUtils.clamp(pitch-(e.clientY-lookPointer.y)*.004,-Math.PI/2+.02,Math.PI/2-.02);
  lookPointer.x=e.clientX;lookPointer.y=e.clientY;camera.rotation.set(pitch,yaw,0,'YXZ');
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>{lookPointer=undefined;});
const map:Record<string,string>={w:'forward',arrowup:'forward',s:'back',arrowdown:'back',a:'left',arrowleft:'left',d:'right',arrowright:'right',e:'up',q:'down'};
window.addEventListener('keydown',e=>{if(mode!=='walk'||['INPUT','SELECT','TEXTAREA','BUTTON'].includes((e.target as HTMLElement)?.tagName))return;const v=map[e.key.toLowerCase()];if(v){keys.add(v);e.preventDefault();}if(e.key==='Escape')setMode('orbit');});
window.addEventListener('keyup',e=>{const v=map[e.key.toLowerCase()];if(v)keys.delete(v);});
window.addEventListener('blur',()=>{keys.clear();controls.clear();lookPointer=undefined;});
document.querySelectorAll<HTMLButtonElement>('[data-move]').forEach(b=>{
  const move=b.dataset.move!;b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);controls.add(move);};
  for(const type of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(type,()=>controls.delete(move));
});
let previous=performance.now();
renderer.setAnimationLoop(now=>{
  const dt=Math.min((now-previous)/1000,.05);previous=now;
  if(mode==='walk'){
    const has=(v:string)=>keys.has(v)||controls.has(v);
    const x=+has('right')-+has('left'),z=+has('back')-+has('forward'),y=+has('up')-+has('down');
    const velocity=new THREE.Vector3(x,y,z);if(velocity.lengthSq())camera.position.add(velocity.normalize().applyAxisAngle(new THREE.Vector3(0,1,0),yaw).multiplyScalar(dt*1.6));
  }else orbit.update();
  renderer.render(scene,camera);
});
async function restore(){
  busy=true;let missing=0;
  try{
    for(const r of workspace.scans){
      try{const files=await loadFiles(r.id);if(!files)throw new Error('Missing files');await addLoaded(r,files);}
      catch{missing++;}
    }
    if(workspace.plan)try{const files=await loadFiles('plan');if(!files?.length)throw new Error('Missing floor plan');await makePlan(files[0],workspace.plan.width);}
      catch{missing++;}
    selected=workspace.scans.find(r=>loaded.has(r.id))?.id??workspace.scans[0]?.id;
    refresh();fit();
    status(missing?missing+' local asset(s) could not be restored. Re-import from your original files.':'Local workspace ready.');
  }finally{busy=false;}
}
void restore();
