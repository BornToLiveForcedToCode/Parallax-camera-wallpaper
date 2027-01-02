import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3,Scene,Texture} from '../scene/lib/three.module.min.js';
import {projectWindow,physicalEye} from '../scene/world.js';
import {winterForest} from '../scene/taiga.js';
import {HeadPose,EyeFilter,clamp} from '../scene/tracker.js';
import {Pacer} from '../scene/pacer.js';
import {background,example,layer,neutral,placement,viewpoint,importPhoto,setPin,hasMotion} from '../scene/studio.js';
import {weather} from '../scene/weather.js';

// A pin is tied to the image, even when the two layers have different depths.
{
  const {background:bg,layers:[,sail]}=example();
  const epsilon=(a,b)=>assert(Math.abs(a-b)<1e-10);
  const base=placement(bg,2,1.6,neutral);
  const origin=placement(sail,8/9,1.6,neutral,0,0,base);
  epsilon(origin.y,.655);
  const water=(origin.y+.22*origin.h-base.y)/base.h;
  assert(water>.085); // Far bank on fuji.png is 58.5% down the image.
  for(const aspect of [9/16,1,1.6,16/9,21/9])for(const zoom of [102,112,180])
    for(const sign of [1,-1])for(const z of [-1,0,1])for(const motion of ['still','float','drift'])
      for(const t of [0,1,6,18])for(const height of [2,46,110]){
        const eye={x:sign,y:-sign,z};
        const back=placement({...bg,zoom,x:1,y:-1},2,aspect,eye);
        const obj={...sail,motion,height};
        const rect=placement(obj,8/9,aspect,eye,t,.8,back);
        const free=placement({...obj,pinY:null},8/9,aspect,eye,t,.8,back);
        epsilon((rect.y+.22*rect.h-back.y)/back.h,water);
        epsilon(rect.x,free.x);
        const both=placement({...obj,pinX:.32},8/9,aspect,eye,t,.8,back);
        epsilon(both.x,back.x-.18*back.w);
        epsilon(both.y,rect.y);
        const onlyX=placement({...obj,pinX:0,pinY:null},8/9,aspect,eye,t,.8,back);
        epsilon(onlyX.x,back.x-.5*back.w);
        epsilon(onlyX.y,free.y);
      }
  const moving={...sail,motion:'drift'};
  assert(hasMotion(moving));
  assert(!hasMotion({...moving,motion:'float'}));
  setPin(moving,'x',true,origin,base);
  assert(!hasMotion(moving));
  epsilon(placement(moving,8/9,1.6,neutral,0,0,base).x,origin.x);
  const cropped=placement({...bg,x:-1,y:1,zoom:125},2,1.6,neutral);
  const before=placement(moving,8/9,1.6,neutral,0,0,cropped);
  for(const axis of ['x','y'])setPin(moving,axis,false,before,cropped);
  const after=placement(moving,8/9,1.6,neutral,0,0,cropped);
  epsilon(before.x,after.x);epsilon(before.y,after.y);
  assert(hasMotion(moving));
  console.log('OK: waterline, independent X and Y locks, both axes, zoom, drift, resize, crop and unlock');
}

// Cropping must never uncover the clear colour, even at both extremes of a
// drag with maximum depth and a strongly off-axis viewpoint.
{
  const bg=background('fuji.png');
  assert.equal(bg.zoom,112);
  for(const aspect of [9/16,1,1.6,16/9,21/9])for(const ratio of [.15,.8,1.6,2,8]){
    for(const zoom of [102,112,180])for(const depth of [0,40,100])
      for(const x of [-1,0,1])for(const y of [-1,1])
        for(const z of [-1,0,1])for(const k of [-1,1]){
          const b=placement({...bg,x,y,zoom,depth},ratio,aspect,{x:k,y:-k,z});
          assert(b.x-b.w/2<=1e-9 && b.x+b.w/2>=1-1e-9);
          assert(b.y-b.h/2<=1e-9 && b.y+b.h/2>=1-1e-9);
          assert(Math.abs(b.w*aspect/b.h-ratio)<1e-7);
        }
  }
  const view=viewpoint({x:12,y:-6,z:8},50);
  const obj=layer('sail.svg','A',40);
  const fixed=placement({...obj,depth:0},1,1.6,view);
  const close=placement(obj,1,1.6,view);
  const far=placement(bg,2,1.6,view);
  assert.equal(fixed.x,.5);assert.equal(fixed.y,.5);assert.equal(fixed.h,.4);
  assert(close.x<.5&&close.y<.5&&far.x>.5&&far.y>.5&&close.h>.4);
  assert.deepEqual(placement(obj,1,1.6,neutral,0),placement(obj,1,1.6,neutral,10));
  assert.notEqual(placement({...obj,motion:'float'},1,1.6,neutral,1).y,.5);
  assert.notEqual(placement({...obj,motion:'drift'},1,1.6,neutral,2).x,.5);
  await assert.rejects(importPhoto(new Blob(['<svg/>'],{type:'image/png'}),true));
  const scene=new Scene(),update=weather(scene),fx=example().effects;
  update(0,1.6,neutral,fx);
  assert.equal(scene.children.filter(o=>o.visible).length,1);
  for(const k of Object.keys(fx))fx[k]=100;
  update(2,1.6,view,fx);
  assert(scene.children.every(o=>o.visible));
  for(const obj of scene.children.filter(o=>o.geometry.isInstancedBufferGeometry)){
    assert.equal(obj.geometry.instanceCount,obj.geometry.getAttribute('seed').count);
  }
  for(const k of Object.keys(fx))fx[k]=0;
  update(3,1.6,view,fx);
  assert(!scene.children.some(o=>o.visible));
  console.log('OK: seamless 2D cover, aspect, depth, animation, file type, all weather presets and inactive effects');
}

const cam=new PerspectiveCamera(30,1,.05,140);
for(const aspect of [1,16/10,16/9,21/9]) {
  for(const x of [-1.2,0,.65])for(const z of [3,5.57,8.4]){
    projectWindow(cam,aspect,x,.25,z);
    const p=new Vector3(.6*aspect,-.2,0).project(cam);
    assert(Math.abs(p.x-.6)<1e-6 && Math.abs(p.y+.2)<1e-6);
    const near=new Vector3(0,0,-1).project(cam).x;
    const far=new Vector3(0,0,-9).project(cam).x;
    if(x!==0)assert(near*x>0 && Math.abs(far)>Math.abs(near));
    // Rays through a nearby occluder and a distant landmark diverge off-axis.
    assert(Math.abs(far-x*9/(aspect*(z+9)))<1e-6);
  }
}
const [x,y,d]=physicalEye(1.6,{x:10,y:5,z:0},16,60);
assert(Math.abs(d-5.57)<.015 && Math.abs(x-.9285)<.002 && y===x/2);

for(const hz of [60,120,144,165,240]) for(const limit of [30,60,90,120,144,165]){
  const pacer=new Pacer();let count=0;
  for(let i=0;i<10*hz;i++)count+=Number(pacer.accept(i*1000/hz,limit));
  assert(Math.abs(count-10*Math.min(hz,limit))<=1,hz+' '+limit+' '+count);
}

const face=(x=0,y=0,k=1)=>({x,y,widths:[63,93,145,192].map(w=>w*k)});
const h=new HeadPose(),o={ipd:63,distance:60,smooth:1};
let time=0;
const feed=(f,n=1)=>{for(let i=0;i<n;i++)h.update(f,time+=1000/30,o)};
feed(face(),16);
assert.equal(h.status,'found');
const rest=h.read(time,false);
feed(face(150,200,2));
assert.deepEqual(h.read(time,false),rest);
feed(face(),4);
const small=[];
for(let j=0;j<120;j++){
  feed(face(.8*Math.sin(j*1.9),.9*Math.cos(j*1.4),1+.005*Math.sin(j*2.5)));
  small.push(h.read(time,false));
}
assert(Math.max(...small.map(v=>Math.abs(v.x)))<.04);
assert(Math.max(...small.map(v=>Math.abs(v.z)))<.10);
feed(face(85,-38),16);
assert(Math.abs(h.read(time,false).x-8.5)<.13);
assert(h.read(time,true).x<0 && h.read(time,false).y<-3.5);
feed(face(0,0,1.25),16);
assert(Math.abs(h.read(time,false).z-12)<.38);
feed(null,4); assert.equal(h.status,'found');
feed(null,16);
assert.equal(h.status,'search');
assert.deepEqual(h.read(time,false),{x:0,y:0,z:0});
h.reset();feed(face(-12,22),16);
assert.deepEqual(h.read(time,false),{x:0,y:0,z:0});
const options={...o,depth:100,stability:1};
const tracking=new HeadPose(),filter=new EyeFilter();
const eye={x:0,y:0,z:0};
let frame=0;
const sample=(x,y,s=1)=>{
  const start=frame*1000/165;
  tracking.update(face(x,y,s),start,options);
  for(let i=0;i<10;i++){
    const t=frame++*1000/165;
    filter.step(eye,tracking.read(t,false),1/165,'camera',tracking.status==='found',options);
    assert(Object.values(eye).every(Number.isFinite));
  }
};
for(let i=0;i<15;i++)sample(0,0);
for(let i=0;i<100;i++)sample(Math.sin(i)*.8,Math.cos(i)*.78,1+.009*Math.sin(i/3));
assert.deepEqual(eye,{x:0,y:0,z:0});
for(let i=1;i<=30;i++)sample(i,-i/2);
assert(!tracking.stable && eye.x>2.6 && eye.y< -1.3);
for(let i=0;i<30;i++)sample(30,-15);
assert(tracking.stable);
const held={...eye};
assert(Math.abs(held.x-3)<.03 && Math.abs(held.y+1.5)<.03);
for(let i=0;i<60;i++)sample(30+.38*Math.sin(i),-15+.35*Math.cos(i),1+.005*Math.sin(i));
assert.deepEqual(eye,held);
for(let i=0;i<18;i++)sample(37.5,-18.75,1.25);
assert(eye.z>11.95);
assert.equal(eye.x,held.x);
assert.equal(eye.y,held.y);
console.log('OK: physical projection, frame pacing, jitter rejection, latch away from center, smooth release, independent depth, outliers, mirroring, face loss, centering');

for(const textures of [[],[new Texture(),new Texture()]]){
  const scene=new Scene();
  const update=winterForest(scene,...textures);
  const snow=scene.children.find(m=>m.isPoints);
  update(1.25);
  assert.equal(snow.material.uniforms.time.value,1.25);
  update(1.25);
  assert.equal(snow.material.uniforms.time.value,1.25);
  const forest=scene.children.filter(m=>m.isInstancedMesh);
  for(const m of scene.children){
    assert(m.geometry.attributes.position.array.every(Number.isFinite));
    if(m.isInstancedMesh)assert(m.instanceMatrix.array.every(Number.isFinite));
  }
  const terrain=scene.children.find(m=>m.geometry.attributes.position.count>10000);
  if(textures.length){
    assert(forest.some(m=>m.count>100));
    terrain.geometry.computeBoundingBox();
    const box=terrain.geometry.boundingBox;
    assert(box.max.z>=0 && box.min.z< -30 && box.min.y< -1.39 && box.max.y> -1.39);
  }else{
    // One static batch for all solid geometry, plus sky and snow. Keep the
    // triangle and instance data budgets of the 2.18 forest at full detail.
    assert.equal(scene.children.length,3);
    const mesh=scene.children.find(m=>m.geometry.isInstancedBufferGeometry);
    const g=mesh.geometry,{origin,extent,turn,surface}=g.attributes;
    assert.equal(g.index.count,36);
    assert(g.instanceCount<=8785);
    assert.equal(mesh.material.transparent,false);
    let bytes=mesh.material.uniforms.grain.value.image.data.byteLength;
    const attributes=Object.values(g.attributes).filter(a=>a.isInstancedBufferAttribute);
    for(const a of attributes){
      assert.equal(a.count,g.instanceCount);
      assert(a.array.every(Number.isFinite));
      bytes+=a.array.byteLength;
    }
    assert(bytes<=8785*76);
    assert(extent.array.every(d=>d>0));
    // Original foreground tree: ten broad square tiers and ten snow caps,
    // all centred on the trunk. Keep parallel trunk faces out of the same
    // depth bin, including the upper collar on each distant tree.
    const trunks=new Map(),tiers=[],caps=[];
    const key=i=>origin.getX(i)+','+origin.getZ(i);
    for(let i=0;i<g.instanceCount;i++){
      const c=turn.getX(i),s=turn.getY(i);
      assert(Math.abs(c*c+s*s-1)<.0001);
      const kind=Math.round(2*surface.getX(i));
      if(kind===1 && extent.getY(i)>3)trunks.set(key(i),extent.getX(i));
      if(Math.abs(origin.getX(i)+1.63)>.0001||Math.abs(origin.getZ(i)+4.2)>.0001)continue;
      assert(Math.abs(s-Math.sin(.095))<.0001);
      assert.equal(extent.getX(i),extent.getZ(i));
      if(kind===0 && Math.abs(extent.getY(i)-6.22*.399/10)<.0001)tiers.push(i);
      if(kind===2 && Math.abs(extent.getY(i)-.027)<.0001)caps.push(i);
    }
    assert(trunks.size>100);
    for(let i=0;i<g.instanceCount;i++){
      if(surface.getX(i)!==0 || !trunks.has(key(i)))continue;
      assert(extent.getX(i)-trunks.get(key(i))>.0059);
    }
    assert.equal(tiers.length,10);
    assert.equal(caps.length,10);
    assert(tiers.some(i=>extent.getX(i)>2.5));
    for(const i of tiers){
      const top=origin.getY(i)+extent.getY(i)*.5;
      assert(caps.some(j=>Math.abs(origin.getY(j)-top-.013)<.0001 &&
        Math.abs(extent.getX(j)-extent.getX(i)-.01)<.0001));
    }
    const versions=attributes.map(a=>a.version);
    for(let i=0;i<165;i++)update(i/165);
    assert.deepEqual(attributes.map(a=>a.version),versions);
    console.log('OK: classic 3D tiers, snow caps and depth clearance, '+g.instanceCount+' static blocks, '+bytes+' bytes including grain');
  }
}
console.log('OK: both winter forests, snow clock, instance transforms, bank coverage');

import {Presence,CoveredInterval,centerAfterMs} from '../scene/presence.js';
const economy=new Presence();
assert.equal(economy.tick(0,true,false,true,true),null);
assert.equal(economy.tick(1000,true,false,true,false),null);
assert.equal(economy.tick(10999,true,false,true,false),null);
assert.equal(economy.tick(11000,true,false,true,false),'stop');
assert.equal(economy.tick(70999,true,false,false,false),null);
assert.equal(economy.tick(71000,true,false,false,false),'start');
assert.equal(economy.tick(73500,true,false,true,false),null);
assert.equal(economy.tick(76500,true,false,true,false),'stop');
assert.equal(economy.tick(76600,true,false,false,false,true),'start');
assert.equal(economy.tick(82000,true,false,true,true),null);
assert.equal(economy.tick(83000,true,true,true,true),null);
assert.equal(economy.tick(86000,true,true,true,false),null);
assert.equal(economy.tick(92999,true,true,true,false),null);
assert.equal(economy.tick(93000,true,true,true,false),'stop');
assert.equal(economy.tick(153000,true,true,false,false),null);
assert.equal(economy.tick(170000,true,true,false,false,true),null);
assert.equal(economy.tick(171000,true,false,false,false),'start');
economy.reset();
assert.equal(economy.sleeping,false);
// A glimpse of the desktop breaks the cover interval. Time behind windows
// must not also accrue as time with no face in the camera.
assert.equal(economy.tick(0,true,false,true,false),null);
assert.equal(economy.tick(8000,true,true,true,false),null);
assert.equal(economy.tick(17999,true,false,true,false),null);
assert.equal(economy.tick(18000,true,true,true,false),null);
assert.equal(economy.tick(27999,true,true,true,false,true),null);
assert.equal(economy.tick(28000,true,true,true,false),'stop');
assert.equal(economy.tick(328000,true,true,false,false,true),null);
assert.equal(economy.tick(328010,true,false,false,false),'start');
assert.equal(economy.tick(328020,true,false,false,false),null);
console.log('OK: sleep, 60s check, probe limit, input wake, hidden desktop, return');

import {Camera} from '../scene/tracker.js';
import {idleMs,modelMs} from '../scene/presence.js';
import {ProfileBridge} from '../scene/profile.js';
import {landmarks} from '../scene/face.js';

// Simulated clock: the camera LED must stop before the model's retention
// interval begins. No camera or browser is needed for these tests.
assert.equal(idleMs,10000);
assert.equal(modelMs,60000);
const clock=globalThis.performance, schedule=globalThis.setTimeout, cancel=globalThis.clearTimeout;
let tick=10000,deadline,evict,ended=false,released=false;
try{
  globalThis.performance={now:()=>tick};
  globalThis.setTimeout=(fn,ms)=>{evict=fn;deadline=tick+ms;return 1;};
  globalThis.clearTimeout=()=>{};
  const camera=Object.assign(Object.create(Camera.prototype),{
    serial:0,initialized:true,worker:{postMessage(){},terminate(){released=true;}},
    head:new HeadPose(),video:{srcObject:{getTracks:()=>[{stop(){ended=true;}}]}}
  });
  camera.stop(true);
  assert(ended && !released);
  assert.equal(deadline,70000);
  tick+=57000;
  camera.stop(true,true);
  assert.equal(deadline,70000);
  assert(camera.initialized);
  tick=deadline;evict();
  assert(released && !camera.initialized && !camera.worker);
  // A cold presence check with no face must not keep a new worker alive.
  released=false;
  camera.initialized=true;
  camera.worker={terminate(){released=true;}};
  camera.stop(true,true);
  assert(released && !camera.initialized && !camera.worker);
}finally{
  globalThis.setTimeout=schedule;globalThis.clearTimeout=cancel;globalThis.performance=clock;
}
const pose=new HeadPose();
for(let i=0;i<15;i++)pose.update({...face(),vertical:[192,122,104],side:0},i*40,o);
for(let i=15;i<36;i++)pose.update({...face(20,0,.75),vertical:[192,122,104],side:1},i*40,o);
assert(Math.abs(pose.read(1440,false).z)<2);
assert.equal(pose.status,'found');
assert(pose.read(2050,false).x>1.5);
assert.deepEqual(pose.read(2400,false),{x:0,y:0,z:0});
const bridge=new ProfileBridge();
bridge.clear();
bridge.observe({...face(),turn:.9},640,480,0);
const scan={locate:()=>({x:300,y:214,size:170,flip:1})};
assert(!bridge.recover(scan,{},100));
assert(bridge.recover(scan,{},200).profile);
scan.locate=()=>({x:311,y:212,size:170,flip:1});
assert(bridge.recover(scan,{},300).x<0);
assert(!bridge.recover(scan,{},2100));
assert(!landmarks(Array(478).fill({x:.5,y:.5,z:0}),640,480));
console.log('OK: 10 s camera gate, 60 s model retention, profile depth, fallback and expiry');


import {NodBridge,patch} from '../scene/nod.js';
const tiltPose=new HeadPose();
const upper=[145,128,150,110,93];
for(let i=0;i<18;i++)tiltPose.update({...face(),upper,pitch:.05},i*40,o);
for(let i=18;i<=58;i++){
  const f={...face(0,-52+Math.sin(i)*.82,.88),upper,pitch:.56};
  tiltPose.update(f,i*40,o);
}
const tiltResult=tiltPose.read(2320,false);
assert(tiltPose.stable && Math.abs(tiltResult.y+5.2)<.18 && Math.abs(tiltResult.z)<.1);
tiltPose.update(null,3070,o);
assert.deepEqual(tiltPose.read(3070,false),tiltResult);
assert.deepEqual(tiltPose.read(3650,false),{x:0,y:0,z:0});
const follow=new NodBridge();
const ref=new Uint8Array(192*144);
let seed=81;
for(let i=0;i<ref.length;i++)ref[i]=(seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>24;
const patches=[[68,50],[90,66],[107,49],[93,83],[82,45]].map(([x,y])=>patch(ref,x,y));
follow.seed({...face(),pitch:.4},0,patches);
const shifted=new Uint8Array(ref.length);
shifted.set(ref.subarray(0,ref.length-192*4-2),192*4+2);
follow.read=frame=>follow.gray.set(frame.pixels);
const fakeFrame={pixels:shifted,width:192,height:144};
const detection=follow.recover(fakeFrame,75);
assert(detection.nod && detection.x===-2 && detection.y===-4);
assert(!follow.recover({...fakeFrame,pixels:new Uint8Array(ref.length)},145));
assert(!follow.recover(fakeFrame,600) && follow.anchors.length===0);
follow.seed(face(),0,patches);
for(let i=100;i<=4200;i+=100)assert(follow.recover(fakeFrame,i));
assert(!follow.recover(fakeFrame,4300) && !follow.ref);
console.log('OK: nod depth and latch, missing face, landmark translation, timeout');

// Synthetic front-facing movement, 10 cm over 400 ms. Times measured from
// the start of motion. No sensor, inference, display or OS latency here.
function response({HeadPose,EyeFilter},sign,adaptive=false){
  const opts={ipd:63,distance:60,smooth:1,depth:100,stability:1};
  const h=new HeadPose(),filter=new EyeFilter(),eye={x:0,y:0,z:0};
  let last=-Infinity,peak=0,start,mid,finish;
  // 330 Hz time base. Sensor ticks every 11 ticks, display every two.
  for(let i=-330;i<=660;i++){
    const t=i*1000/330;
    if(i%11===0 && !(adaptive && h.stable && !h.confirming && t-last<88)){
      const z=sign*10*Math.min(1,Math.max(t/400,0));
      h.update({x:0,y:0,widths:[63,93,145,192].map(w=>w*60/(60-z))},t,opts);
      last=t;
    }
    if(i%2===0){
      filter.step(eye,h.read(t,false),1/165,'camera',h.status==='found',opts,h.frontal);
      const pos=sign*eye.z;
      if(pos>=.25)start??=Math.round(t);
      if(pos>=5)mid??=Math.round(t);
      if(pos>=9.5)finish??=Math.round(t);
      peak=Math.max(peak,pos);
    }
  }
  return {start,mid,finish,peak:+peak.toFixed(3),end:+(sign*eye.z).toFixed(3),stable:h.stable};
}
for(const sign of [-1,1])for(const adaptive of [false,true]){
  const r=response({HeadPose,EyeFilter},sign,adaptive);
  assert(r.start<=(adaptive?150:100) && r.mid<=270 && r.finish<=450);
  assert(r.peak<10.25 && Math.abs(r.end-10)<.03 && r.stable);
}
// One spike only requests another sample. It must not move the scene.
// A small constant scale offset must not keep the camera in high-rate mode.
const checkDepth=new HeadPose();
let stamp=0;
function measureZ(z){checkDepth.update(face(0,0,60/(60-z)),stamp+=1000/30,options)}
for(let i=0;i<20;i++)measureZ(0);
measureZ(2.3);
assert(checkDepth.axis.z.confirmDepth && checkDepth.stable);
measureZ(0);
assert(!checkDepth.axis.z.confirmDepth && checkDepth.stable);
for(let i=0;i<40;i++)measureZ(.9);
assert(!checkDepth.axis.z.confirmDepth && checkDepth.stable);
assert.equal(checkDepth.read(stamp,false).z,0);
console.log('OK: forward and backward depth response, stopping, isolated spike, idle sampling');

import {sourceKey,activeGain,RangeCapture,measureReference} from '../scene/distance.js';
const src=sourceKey({deviceId:'cam'},640,480);
assert(src && !sourceKey({},640,480));
const capture=new RangeCapture(50);
const frontalAt=cm=>({...face(0,0,50/cm),turn:.07,pitch:.05});
assert.throws(()=>new RangeCapture(0));
assert.equal(capture.push({...frontalAt(50),profile:true},0).progress,0);
assert.equal(capture.push({...frontalAt(50),nod:true},0).progress,0);
assert.equal(capture.push(null,0).progress,0);
let reading;
for(let j=0;j<=30;j++)reading=capture.push(frontalAt(j===4?42:50+.15*Math.sin(1.4*j)),j*50);
assert(reading.gain && reading.count>=15);
const rec=JSON.parse(JSON.stringify({source:src,gain:reading.gain,cm:50,enabled:true}));
const opt={...options,rangeGain:activeGain(rec,src,true)};
assert.equal(activeGain(rec,sourceKey({deviceId:'second'},640,480),true),0);
assert.equal(activeGain(rec,sourceKey({deviceId:'cam'},1280,720),true),0);
assert.equal(activeGain(rec,src,false),0);
assert.equal(measureReference(0,frontalAt(45).widths),null);
const drift=new RangeCapture(50);
for(let j=0;j<=30;j++)assert(!drift.push(frontalAt(50+j*.4),j*50).gain);
for(const initial of [50,75,42]){
  const head=new HeadPose(),f=new EyeFilter(),pos={x:0,y:0,z:0};
  let tick=0;
  const run=(cm,frames=55)=>{
    for(let i=0;i<frames;i++){
      const t=tick++*40;
      head.update(frontalAt(cm),t,opt);
      f.step(pos,head.read(t,false),.04,'camera',head.status==='found',opt,head.frontal,head.base?.cm);
    }
    assert(Math.abs(head.distance-cm)<.3);
    assert(Math.abs(opt.distance-pos.z-cm)<.3);
    assert(Math.abs(physicalEye(1.6,pos,16,opt.distance)[2]*16*1.27/Math.hypot(1.6,1)-cm)<.3);
  };
  run(initial);
  run(85);run(39);head.reset();run(75);
  head.lost(tick*40+900);
  assert.equal(head.distance,null);
}
console.log('OK: 50 cm calibration, motion rejection, device and mode isolation, absolute depth, restart, recenter, loss');

// A cold idle frame can be much longer than an active display tick.
// The input timestamp can also precede arrival by tens of milliseconds.
for(const hz of [60,120,165])for(const lag of [0,25,70])for(const sign of [1,-1]){
  const h=new HeadPose(), f=new EyeFilter(), eye={x:0,y:0,z:0};
  let t=0;
  const feed=(x,y,n)=>{for(let j=0;j<n;j++){
    t+=40;
    h.update(face(x,y),t,options,t+lag);
    f.step(eye,h.read(t+lag,false),.04,'camera',true,options);
  }};
  feed(0,0,20);feed(35,-20,48);
  assert(h.stable);
  const anchor=h.read(t+lag,false);
  assert(Math.abs(anchor.x-3.5)<.02 && Math.abs(anchor.y+2)<.02);
  feed(35+1.45*sign,-20,1);
  assert(h.stable && h.confirming);
  feed(35,-20,2);
  assert(h.stable && !h.confirming);
  t+=100;
  h.update(face(35+sign*5,-20),t,options,t+lag);
  assert(!h.stable && !h.confirming);
  const first=h.read(t+lag,false);
  assert.deepEqual(first,anchor);
  f.step(eye,first,.033,'camera',true,options);
  assert(Math.abs(eye.x-anchor.x)<.001);
  for(let j=1;j<=Math.ceil(.03*hz);j++){
    const pos=h.read(t+lag+j*1000/hz,false);
    assert.equal(pos.y,anchor.y);
    assert.equal(pos.z,anchor.z);
    f.step(eye,pos,1/hz,'camera',true,options);
  }
  const onset=(eye.x-anchor.x)*sign;
  assert(onset>0 && onset<.14);
  feed(35+5*sign,-20,45);
  assert(h.stable && Math.abs(eye.x-3.5-sign*.5)<.02);
}
const noLock=new HeadPose();
for(let i=0;i<20;i++)noLock.update(face(),i*40,options);
noLock.update(face(6),800,{...options,stability:0},840);
assert(noLock.read(840,false).x>.2);
console.log('OK: soft unlock, noncentral pose, no cross-axis drift, inference delay, confirmation, disabled lock');

// Reproduce a deliberate slow start, including idle camera throttling,
// 30 ms of inference latency, and the transition from 30 to 165 Hz.
function slowStart(axis,sign,speed,cap){
  const h=new HeadPose(), spring=new EyeFilter(),eye={x:0,y:0,z:0};
  const settings={...options,distance:50};
  let lastShot=-Infinity, nextShot=-1000, lastFrame=-Infinity;
  let prev=0, peak=0, start=Infinity;
  for(let i=-165;i<495;i++){
    const now=i*1000/165;
    while(nextShot+30<=now+.0001){
      const t=nextShot;
      nextShot+=1000/30;
      if(h.stable && !h.confirming && t-lastShot<88)continue;
      const s=sign*clamp(speed*t/1000,0,cap);
      const size=axis==='z'?50/(50-s):1;
      h.update(face(axis==='x'?10*s:0,axis==='y'?10*s:0,size),t,settings,t+30);
      lastShot=t;
    }
    if(h.stable && now-lastFrame<1000/30-.55)continue;
    const dt=Math.min(.06,(now-lastFrame)/1000);
    lastFrame=now;
    spring.step(eye,h.read(now,false),dt,'camera',h.status==='found',settings,h.frontal);
    const value=sign*eye[axis];
    if(value>=.02)start=Math.min(now,start);
    peak=Math.max(peak,Math.abs(value-prev)/dt);
    prev=value;
  }
  assert(h.stable && Math.abs(prev-cap)<.015);
  return {peak,start};
}
for(const sign of [-1,1]){
  for(const axis of ['x','y']){
    const pan=slowStart(axis,sign,.3,.5);
    assert(pan.start<650 && pan.peak<.85);
    assert(slowStart(axis,sign,100,.45).peak<1.7);
  }
  assert(slowStart('z',sign,1.5,1.5).peak<5.5);
}
console.log('OK: gentle slow start in both directions, small step, depth handover and final position');


// Rendering must not use a missing head as a physical origin. Exercise real
// camera lifecycle methods with no hardware, keeping all values in cm.
for(const hz of [30,60,165]){
  const opts={...opt,depth:125};
  const h=new HeadPose(),filter=new EyeFilter(),view={x:0,y:0,z:0};
  const sensor=Object.assign(Object.create(Camera.prototype),{
    head:h,serial:0,video:{srcObject:null},source:src,options:opts,paused:false,running:true
  });
  let now=0;
  const sample=(x,y,z)=>face(10*x/(1-z/50),10*y/(1-z/50),1/(1-z/50));
  const draw=()=>{
    const goal=sensor.read(now,false);
    filter.step(view,goal,1/hz,'camera',sensor.running && h.status==='found',opts,h.frontal,h.base?.cm);
  };
  for(let i=0;i<18;i++)h.update(face(),now+=40,opts);
  for(let i=0;i<50;i++){h.update(sample(5,-3,8),now+=40,opts);draw();}
  assert(h.stable && Math.abs(view.x-6.25)<.04 && Math.abs(view.z-20)<.08);
  for(const kind of ['hidden','shortSleep','eviction','restart','lost']){
    const held={...view},base=h.base;
    if(kind==='hidden'){
      sensor.setPaused(true);filter.hold();now+=4000;sensor.setPaused(false);
    }else if(kind==='lost'){
      h.update(null,now+=2000,opts);
    }else{
      const warm=kind!=='restart';
      sensor.worker={postMessage(){},terminate(){}};
      sensor.initialized=true;
      sensor.stop(warm);now+=18000;
      if(kind==='eviction'){now+=modelMs;sensor.release();}
      if(!warm || kind==='eviction')assert(!sensor.worker);
    }
    assert.equal(h.status,'search');
    assert.equal(h.base,base);
    for(let i=0;i<30;i++){now+=1000/hz;draw();assert.deepEqual(view,held);}
    sensor.running=true;
    // A single bad reacquisition and a subsequent empty frame must not
    // alter what is visible, nor start any return to the middle.
    h.update(sample(-7,4,-9),now+=40,opts);draw();assert.deepEqual(view,held);
    h.update(null,now+=40,opts);draw();assert.deepEqual(view,held);
    const right=held.x<5;
    const goal=right ? {x:6.25,y:-3.75,z:20} : {x:2.5,y:-1.25,z:12.5};
    const found=right?sample(5,-3,8):sample(2,-1,2);
    for(let j=0;j<2;j++){h.update(found,now+=40,opts);draw();assert.deepEqual(view,held);}
    assert(h.stable && filter.blend);
    for(let i=1;i<=hz;i++){
      const before={...view};
      now+=1000/hz;h.update(found,now,opts);draw();
      for(const k of ['x','y','z']){
        const range=goal[k]-held[k];
        const diff=(view[k]-before[k])/range;
        assert(diff>=-1e-7 && diff<6.5/hz);
        assert((view[k]-held[k])/range<=1.01);
      }
    }
    assert(!filter.blend && !filter.waiting);
    for(const k of ['x','y','z'])assert(Math.abs(view[k]-goal[k])<.08);
    sensor.release();
  }
  filter.hold();
  const mouse={x:-5,y:3,z:0};
  for(let i=0;i<Math.ceil(hz*.15);i++)filter.step(view,mouse,1/hz,'mouse',false,opts);
  const interrupted={...view};
  filter.hold();
  for(let i=0;i<hz;i++)filter.step(view,{x:0,y:0,z:0},1/hz,'camera',false,opts);
  assert.deepEqual(view,interrupted);
  filter.step(view,{x:8,y:0,z:4},1/hz,'camera',true,opts,true,50);
  assert.deepEqual(view,interrupted);
  for(let i=0;i<hz;i++)filter.step(view,{x:8,y:0,z:4},1/hz,'camera',true,opts,true,50);
  assert.deepEqual(view,{x:10,y:0,z:15});
}
console.log('OK: frozen rendered view, hidden desktop, warm/cold restart, lost face, re-entry, interrupted mouse handover at 30/60/165 Hz');

// Only uninterrupted coverage counts, even with long gaps in timer delivery.
assert.equal(centerAfterMs,300000);
{
  const timer=new CoveredInterval();
  assert.equal(timer.update(0,true),false);
  assert.equal(timer.update(299999,false),false);
  assert.equal(timer.update(300000,true),false);
  assert.equal(timer.update(599999,true),false);
  assert.equal(timer.update(600000,true),true);
  assert.equal(timer.update(650000,true),false);
  assert.equal(timer.update(690000,false),false);
  assert.equal(timer.update(700000,true),false);
  assert.equal(timer.update(1000001,false),true);
  assert.equal(timer.update(1000002,false),false);
  assert.equal(timer.update(1200000,true,true),true);
  assert.equal(timer.update(1200001,false,true),false);
  assert.equal(timer.update(2000000,false,true),false);
}
for(const hz of [30,60,165])for(const ref of [null,50]){
  const saved={x:6,y:-3,z:18},view={...saved},f=new EyeFilter();
  const normal={...options,idleView:0},early={...options,idleView:1};
  const neutral={x:0,y:0,z:ref===null?0:normal.distance-ref};
  const target={x:3,y:-2,z:2};
  const track=()=>f.step(view,target,1/hz,'camera',true,normal,true,ref);
  for(let i=0;i<hz;i++)f.idle(view,1/hz,normal,ref);
  assert.deepEqual(view,saved);
  f.center(view,normal,ref);
  assert.deepEqual(view,neutral);
  f.idle(view,1/hz,normal,ref);
  track();
  assert.deepEqual(view,neutral);
  for(let i=0;i<Math.ceil(.14*hz);i++)track();
  assert(view.x>1.5 && view.x<3);
  for(let i=0;i<hz;i++)track();
  assert.deepEqual(view,{x:3,y:-2,z:neutral.z+2});
  for(let i=0;i<hz;i++){
    const before={...view};
    f.idle(view,1/hz,early,ref);
    for(const k of ['x','y','z']){
      assert(Math.abs(view[k]-neutral[k])<=Math.abs(before[k]-neutral[k])+1e-8);
      assert(Math.abs(view[k]-before[k])<=10/hz);
    }
  }
  assert.deepEqual(view,neutral);
  Object.assign(view,saved);
  for(let i=0;i<Math.ceil(hz*.2);i++)f.idle(view,1/hz,early,ref);
  const middle={...view};
  assert(middle.x>0 && middle.x<saved.x);
  track();
  assert.deepEqual(view,middle);
  f.hold();
  track();
  assert.deepEqual(view,middle);
}
console.log('OK: five minutes continuous coverage, delayed reveal, calibrated centre and both idle modes at 30/60/165 Hz');

// Wake from the last painted eye after the camera has stopped. The live
// spring still runs at normal speed, independently of this one handover.
for(const hz of [30,60,165])for(const smooth of [.65,1,1.6]){
  const opts={...options,idleView:0,smooth,depth:30};
  const from={x:3,y:-1.2,z:14},to={x:-.6,y:.3,z:8.5};
  const eye={...from},goal={x:-2,y:1,z:-5},filter=new EyeFilter();
  const frame=(target=goal,dt=1/hz)=>filter.step(eye,target,dt,'camera',true,opts,true,50);
  filter.hold(true);
  filter.idle(eye,1/hz,opts,50);
  filter.hold();
  frame(goal,1);
  assert.deepEqual(eye,from);
  const duration=filter.blend.duration;
  assert(filter.blend.resume && duration>.5 && duration<1);
  let last=0;
  for(let i=1;i<=hz;i++){
    frame();
    const progress=(eye.x-from.x)/(to.x-from.x);
    if(i/hz<=.1)assert(progress<.065);
    assert(progress>=last-1e-7 && progress-last<2/(hz*duration));
    for(const k of ['y','z'])assert(Math.abs(progress-(eye[k]-from[k])/(to[k]-from[k]))<1e-6);
    last=progress;
  }
  assert.deepEqual(eye,to);
  assert(!filter.blend);
  // A near-identical first reading must not cancel smoothing of a later
  // correction. Interrupting the transition starts at exactly that frame.
  filter.hold(true);
  frame();
  assert(filter.blend?.resume);
  frame({x:10,y:-4,z:10},.3);
  assert(Math.abs(eye.x-to.x)<.025);
  const mid={...eye};
  filter.hold(true);
  frame(goal,.2);
  assert.deepEqual(eye,mid);
}
console.log('OK: gradual camera wake at every smoothing level, delayed corrections and interrupted wake');

// Move while the desktop is covered. The displaced head is the new input
// origin, never a target to catch up to. Use real calibrated head estimates.
for(const hz of [30,60,165])for(const reverse of [false,true])for(const depth of [30,100]){
  const opts={...opt,depth,smooth:1.6,reverse},head=new HeadPose(),filter=new EyeFilter();
  const eye={x:0,y:0,z:0},gain=.01*depth,sign=reverse?-1:1;
  const at=(x,y,z)=>face(10*x/(1-z/50),10*y/(1-z/50),1/(1-z/50));
  let now=0,next=0;
  function play(pose,seconds){
    for(let i=0;i<Math.round(hz*seconds);i++){
      now+=1000/hz;
      if(now>=next){head.update(pose,now,opts);next=now+32;}
      const measured=head.read(now,reverse);
      filter.step(eye,measured,1/hz,'camera',head.status==='found',opts,head.frontal,head.base?.cm);
    }
  }
  play(at(0,0,0),1.5);play(at(-5,1,4),2.5);
  assert(head.stable && Math.abs(eye.x+5*gain*sign)<.01);
  const base=head.base;
  for(const gap of [2400,17000,150000,300000]){
    filter.hold(true);head.reset(base);now+=gap;
    if(gap>=300000)filter.center(eye,opts,base.cm);
    const parked={...eye};
    filter.rebaseOnReturn();
    play(null,.3);
    assert.deepEqual(eye,parked);
    const side=gap===17000?-1:1;
    play(at(7*side,-2,-6),3);
    assert(head.stable && !filter.blend && !filter.awaitingPose);
    assert.deepEqual(eye,parked);
    assert(head.base===base && Math.abs(head.distance-56)<.1);
    play(at(7*side+2,-3,-3),2.5);
    assert(Math.abs(eye.x-parked.x-2*gain*sign)<.01);
    assert(Math.abs(eye.y-parked.y+gain)<.01);
    assert(Math.abs(eye.z-parked.z-3*gain)<.01);
    play(at(7*side,-2,-6),2.5);
    for(const k of ['x','y','z'])assert(Math.abs(eye[k]-parked[k])<.01);
  }
  filter.clearReference();
  play(at(0,0,0),3);
  assert(Math.abs(eye.x)<.01 && Math.abs(eye.y)<.01 && Math.abs(eye.z-(opts.distance-base.cm))<.01);
}
console.log('OK: new head origin, exact hold, XYZ movement, physical distance, repeated cover, mirror and reset');

// Immediate centering must be independent of the 10 s camera timer.
for(const fromCenter of [false,true])for(const ms of [110,9999,10000,17000,69999,70000,140000,299999,300000,400000]){
  const interval=new CoveredInterval(),f=new EyeFilter();
  const prefs={...options,depth:30,idleView:1};
  const view={x:2,y:-1,z:12},neutral={x:0,y:0,z:10};
  const expected=fromCenter||ms>=300000?neutral:{...view};
  f.hold(true);
  function cover(t,hidden){
    if(interval.update(t,hidden,fromCenter))f.center(view,prefs,50);
  }
  cover(0,true);
  if(fromCenter)assert.deepEqual(view,neutral);
  if(ms>=idleMs){cover(idleMs,true);f.hold(true);}
  cover(ms,false);
  f.rebaseOnReturn();
  for(let i=0;i<60;i++)f.idle(view,1/60,prefs,50);
  assert.deepEqual(view,expected);
  const pose={x:6,y:4,z:-8};
  for(let i=0;i<120;i++)f.step(view,pose,1/60,'camera',true,prefs,true,50);
  assert.deepEqual(view,expected);
  for(let i=0;i<120;i++)f.step(view,{...pose,x:8},1/60,'camera',true,prefs,true,50);
  assert(Math.abs(view.x-expected.x-.6)<1e-5);
}
console.log('OK: last view and immediate centre, short/long cover, visible idle setting and fresh pose');

// Simulate the real startup sequence, including cancellation while the driver
// still owns the pending request. No camera permission or native device needed.
{
  const savedGlobals=['Worker','navigator','document'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]);
  let worker,opened=0,stopped=0,deliver;
  const video={srcObject:null,videoWidth:640,videoHeight:480,async play(){},
    requestVideoFrameCallback(){return 1},cancelVideoFrameCallback(){}};
  const mediaDevices={getUserMedia:({audio})=>{
    assert.equal(audio,false);
    opened++;
    const track={getSettings:()=>({deviceId:'cam'}),stop(){stopped++}};
    return new Promise(resolve=>{deliver=()=>resolve({getTracks:()=>[track],getVideoTracks:()=>[track]});});
  }};
  const fake={navigator:{mediaDevices},document:{createElement:()=>video},
    Worker:class{constructor(){worker=this}postMessage(){}terminate(){}}};
  let sensor;
  try{
    for(const [k] of savedGlobals)Object.defineProperty(globalThis,k,{configurable:true,value:fake[k]});
    sensor=new Camera(error=>assert.fail(error),{...options});
    const first=sensor.start();
    assert.equal(opened,1);
    deliver();
    await Promise.resolve();
    assert(!sensor.running && video.srcObject);
    worker.onmessage({data:{ready:true}});
    await first;
    assert(sensor.running && sensor.source===src);
    const oldWorker=worker;
    sensor.stop(true);
    assert.equal(stopped,1);
    const second=sensor.start();
    deliver();
    await second;
    assert(sensor.running && worker===oldWorker);
    sensor.stop();
    assert.equal(stopped,2);
    const cancelled=sensor.start();
    worker.onmessage({data:{ready:true}});
    sensor.stop();
    deliver();
    await cancelled;
    assert.equal(stopped,3);
    assert(!sensor.running && !video.srcObject);
  }finally{
    sensor?.stop();
    for(const [k,desc] of savedGlobals){
      if(desc)Object.defineProperty(globalThis,k,desc);
      else delete globalThis[k];
    }
  }
}
console.log('OK: concurrent webcam and model startup, warm reuse, cancellation and late stream release');
