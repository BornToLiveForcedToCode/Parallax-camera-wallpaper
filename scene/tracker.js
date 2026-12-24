import {modelMs} from './presence.js';
import {sourceKey,measureReference,activeGain} from './distance.js';
// All positions sent to the renderer are physical displacements in centimetres.
export const clamp=(x,a=-1,b=1)=>Math.max(a,Math.min(x,b));
const zero=()=>({x:0,y:0,z:0});
const median=a=>{const sorted=[...a].sort((x,y)=>x-y);return (sorted[a.length>>1]+sorted[(a.length-1)>>1])*.5};
const mix=(a,b,t)=>a+(b-a)*t;
const alpha=(dt,tau)=>1-Math.exp(-dt/tau);
const axes=['x','y','z'];

// The lateral values are in cm. Depth from face scale has a larger noise floor.
// Lock around any resting pose, independently on the three axes. Unlike a
// deadband on every sample, this does not consume slow movement while active.
class Axis {
  constructor(depth){
    this.z=depth;
    this.anchor=0;this.velocity=0;this.position=0;this.last=0;
    this.locked=true;this.window=[];this.released=-Infinity;
    this.confirmDepth=false;
    this.confirmLateral=false;
    this.handoff=0;
  }
  measure(value,t,dt,options,tilt=0,frontal=true,received=t){
    const z=this.z, scale=options.stability??1;
    const depthMotion=z && frontal;
    const release=(z?1.48:.152)*scale*(1+tilt*(z?.35:.28));
    const diff=value-this.anchor;
    const prev=this.last-this.anchor;
    const step=value-this.last;
    this.last=value;
    const history=this.window;
    history.push({t,value});
    const settle=750-tilt*310;
    while(history.length>2 && t-history[1].t>settle+20)history.shift();
    if(this.locked){
      // A slow pan must not have to cross a wider dead band. Require two
      // measurements on the same side of the noise floor instead.
      const threshold=release*(depthMotion ? .65 : z ? 1 : .60+.30*tilt);
      this.confirmDepth=depthMotion && Math.abs(diff)>release*.50 && Math.sign(diff)*prev<=release*.50;
      // Confirm a tentative pan on the next frame, before waiting out
      // another idle interval. A static offset must not increase idle load.
      this.confirmLateral=!z && Math.abs(diff)>threshold && Math.sign(diff)*prev<=threshold;
      const confirmation=z ? release*(depthMotion ? .50 : .64) : threshold;
      if(scale && !(Math.abs(diff)>threshold &&
          (Math.abs(diff)>release*2.5 || Math.sign(diff)*prev>confirmation)))return;
      this.confirmDepth=false;
      this.confirmLateral=false;
      this.locked=false;
      this.released=t;
      // Start at the arrival of the detection, not at capture. Inference
      // and a previous slow idle frame must not eat the transition.
      this.arrival=received;
      // Separate the displacement accumulated while locked from subsequent
      // movement. Only the former needs a long, gradual correction.
      this.offset=diff;
      const speed=Math.max(0,Math.sign(diff)*step/dt);
      const fast=clamp((speed-(z?5:1))/(z?17:7),0,1);
      this.handoff=scale ? Math.min(settle-35,mix(620,365,fast)*Math.sqrt(options.smooth??1)) : 0;
      this.quickLean=scale && depthMotion && Math.sign(diff)*prev>confirmation ? fast : 0;
      this.initial=this.quickLean ? .25*clamp(Math.abs(diff)/release-1,0,1) : 0;
      this.velocity=0;
    }else if(scale && t-this.released>settle && history.length>=5 && t-history[0].t>=settle){
      const positions=history.map(s=>s.value).sort((a,b)=>a-b);
      const trim=Math.floor(positions.length*(.07+.1*tilt));
      const span=positions[positions.length-1-trim]-positions[trim];
      if(span<(z?.6:.110)*scale*(1+1.45*tilt) && Math.abs(value-this.position)<release){
        this.locked=true;this.anchor=mix(this.position,positions[positions.length>>1],tilt);this.velocity=0;
        this.position=this.anchor;
        return;
      }
    }
    const maxSpeed=z?78:60;
    const instantaneous=clamp(step/dt,-maxSpeed,maxSpeed);
    const smooth=options.smooth??1;
    const speedTau=depthMotion ? .043 : z ? .092 : .046;
    this.velocity=mix(this.velocity,instantaneous,alpha(dt,speedTau*smooth))*(1-.35*tilt);
    // A constant-speed model rejects sensor jitter but keeps up with a pan.
    const prediction=this.position+this.velocity*dt;
    const error=value-prediction;
    const tau=(depthMotion ? .044 : z ? .095 : .041)*smooth/(1+Math.abs(error)*(z?.7:1.55));
    this.position=prediction+alpha(dt,tau)*error;
  }
  target(ms,interval,now){
    if(this.locked)return this.anchor;
    // Bound prediction on slow cameras and never spring back between samples.
    const age=clamp(ms*.001,0,Math.min(.105,interval*.001+.032));
    const lead=this.velocity*age*(this.z?.54:.85);
    if(!this.handoff || now>=this.arrival+this.handoff)return this.position+lead;
    const elapsed=Math.max(0,now-this.arrival);
    // The first velocity estimate includes sensor noise and a long idle
    // interval. Introduce prediction gradually over the first few samples.
    const goal=this.position+lead*(1-Math.max(0,1-elapsed/105)**2);
    const u=elapsed/this.handoff;
    const remaining=(1-u)**3*(1+3*u);
    const delta=goal-this.anchor;
    const carried=clamp(delta,Math.min(this.offset,0),Math.max(this.offset,0));
    const gradual=this.anchor+(delta-carried*remaining)*alpha(elapsed,32);
    if(!this.quickLean)return gradual;
    const lean=mix(this.anchor,goal,1-(1-this.initial)*Math.exp(-elapsed/18));
    return mix(gradual,lean,this.quickLean);
  }
}

// Exact solution of a critically damped spring at the display frame rate.
// Position and velocity stay continuous when a new webcam sample arrives.
export class EyeFilter {
  constructor(){this.v=zero()}
  step(eye,goal,dt,mode,found,options,frontal=true,reference=null){
    for(const k of axes){
      // Scale the motion only. A saved calibration sets the physical origin
      // independently of the parallax strength slider.
      const origin=k==='z' && mode==='camera' && reference!=null ? options.distance-reference : 0;
      const target=origin+goal[k]*options.depth*.01;
      if(mode!=='camera'){
        this.v[k]=0;
        eye[k]+=(target-eye[k])*alpha(dt,mode==='demo'?.045:.063*options.smooth);
        continue;
      }
      // Respond quickly to a lean, then absorb small depth corrections.
      let tau=.031;
      if(k==='z')tau=frontal ? mix(.032,.019,clamp(Math.abs(eye.z-target)/.85,0,1)) : .046;
      tau=found ? tau*options.smooth : .15;
      const omega=1/tau;
      const decay=Math.exp(-dt*omega);
      const a=eye[k]-target;
      const b=this.v[k]+omega*a;
      eye[k]=target+(a+b*dt)*decay;
      this.v[k]=(this.v[k]-omega*b*dt)*decay;
      if(Math.abs(eye[k]-target)<.00007 && Math.abs(this.v[k])<.001){
        this.v[k]=0;eye[k]=target;
      }
    }
  }
}



export class HeadPose {
  constructor(){this.reset()}
  reset(){
    this.base=null;
    this.samples=[];
    this.axis={x:new Axis(false),y:new Axis(false),z:new Axis(true)};
    this.interval=42;
    this.seen=-Infinity;
    this.status='search';
    this.side=0;
    this.profile=false;
    this.tilt=0;this.nod=false;
    this.outliers=0;
  }
  lost(now){
    if(now-this.seen>(this.tilt>.3||this.nod?1250:this.profile||this.side>.35?900:520)){
      if(this.status!=='search'){
        for(const a of Object.values(this.axis)){a.velocity=0;a.window.length=0;a.handoff=0;}
      }
      this.status='search';this.samples.length=0;
    }
  }
  update(face,now,options,received=now){
    this.lost(now);
    if(!face)return;
    if(!this.base){
      this.status='calibrate';
      this.seen=now;
      if(face.profile || face.nod || face.side>.38){this.samples.length=0;return;}
      this.samples.push({...face,now});
      if(this.samples.length>45)this.samples.shift();
      if(this.samples.length<9||now-this.samples[0].now<390)return;
      const mid=key=>median(this.samples.map(f=>f[key]));
      const widths=face.widths.map((_,i)=>median(this.samples.map(f=>f.widths[i])));
      const x=mid('x'),y=mid('y');
      if(Math.hypot(face.x-x,face.y-y)>.12*widths[0])return;
      const vertical=face.vertical?.map((_,i)=>median(this.samples.map(f=>f.vertical[i])));
      const upper=face.upper?.map((_,i)=>median(this.samples.map(f=>f.upper[i])));
      const cm=measureReference(options.rangeGain,widths);
      this.base={x,y,widths,vertical,upper,pitch:mid('pitch')||0,span:widths[0],cm};
      this.samples.length=0;
      this.status='found';return;
    }
    const b=this.base;
    const angle=(face.pitch||0)-(b.pitch||0);
    const inclination=clamp((angle-.085)/.29,0,1)*(1-(face.side||0));
    const tilt=face.nod?1:inclination;
    // Scale from multiple rigid face dimensions, including landmark depth.
    // This compensates for most of the foreshortening when the head turns.
    let scale=median(face.widths.map((n,i)=>b.widths[i]/n));
    if(face.side>0 && b.vertical && face.vertical){
      const vertical=median(face.vertical.map((n,i)=>b.vertical[i]/n));
      scale=mix(scale,vertical,.92*face.side);
    }
    if(inclination && face.upper && b.upper){
      const upper=median(face.upper.map((n,i)=>b.upper[i]/n));
      // A 2D fallback has no new depth evidence. Keep exactly the blend
      // of the last valid 3D sample while following the image translation.
      scale=mix(scale,upper,inclination);
    }
    const ratio=b.cm ? clamp(scale,25/b.cm,160/b.cm) : clamp(scale,.58,1.58);
    const cmPerPixel=options.ipd*.1/b.widths[0];
    const raw={x:(face.x*ratio-b.x)*cmPerPixel,
      y:(face.y*ratio-b.y)*cmPerPixel,z:(1-ratio)*(b.cm??options.distance)};
    const dt=clamp((now-this.seen)*.001,.006,.09);
    const jump=Math.hypot(raw.x-this.axis.x.position,raw.y-this.axis.y.position,.55*(raw.z-this.axis.z.position));
    if(this.status==='found' && jump>Math.max(4.5,dt*170) && ++this.outliers<3)return;
    this.outliers=0;
    this.profile=!!face.profile;
    this.tilt=tilt;this.nod=!!face.nod;
    this.side=face.side||0;
    this.interval=mix(this.interval,dt*1000,.15);
    this.seen=now;
    this.status='found';
    for(const k of axes)this.axis[k].measure(raw[k],now,dt,options,tilt,this.frontal,received);
  }
  read(now,reverse){
    this.lost(now);
    if(this.status!=='found')return zero();
    const target=k=>this.axis[k].target(Math.min(now-this.seen,125-100*this.tilt),this.interval,now);
    return {x:target('x')*(reverse?-1:1),y:target('y'),z:target('z')};
  }
  get frontal(){return !this.profile && this.side<.25 && this.tilt<.25;}
  get confirming(){return this.axis.x.confirmLateral || this.axis.y.confirmLateral || this.axis.z.confirmDepth;}
  get distance(){
    if(!this.base?.cm || this.status!=='found')return null;
    return clamp(this.base.cm-this.axis.z.position,25,160);
  }
  get stable(){return this.status==='found'&&axes.every(k=>this.axis[k].locked);}
}

export class Camera {
  constructor(fail,options){
    this.fail=fail;this.options=options;
    this.video=document.createElement('video');
    this.video.muted=true;this.video.playsInline=true;
    this.head=new HeadPose();
    this.serial=0;
    this.paused=false;
    this.hz=0;
  }
  selectScale(record,enabled){
    this.scale=record;
    this.autoDistance=enabled;
    const gain=activeGain(record,this.source,enabled);
    if(gain!==this.options.rangeGain){
      this.options.rangeGain=gain;
      this.savedBase=null;
      this.head.reset();
    }
  }
  stop(warm=false,emptyProbe=false){
    this.serial++;
    this.lastResult=0;
    this.running=false;this.busy=false;
    this.pending?.frame.close();this.pending=null;
    clearTimeout(this.evict);
    if(warm && this.initialized){
      this.worker.onmessage=e=>e.data.frame?.close();
      this.worker.postMessage({reset:true});
      this.worker.onerror=()=>this.release();
      // A missed automatic check must not extend the original retention period.
      if(!emptyProbe || !this.keepUntil)this.keepUntil=performance.now()+modelMs;
      this.evict=setTimeout(()=>this.release(),Math.max(0,this.keepUntil-performance.now()));
      if(this.head.base)this.savedBase=this.head.base;
    }else this.release();
    clearTimeout(this.timeout);
    if(this.callback)this.video.cancelVideoFrameCallback(this.callback);
    if(this.video.srcObject)this.video.srcObject.getTracks().forEach(t=>{t.onended=null;t.stop();});
    this.video.srcObject=null;
    this.head.reset();this.hz=0;
  }
  release(){
    clearTimeout(this.evict);
    this.keepUntil=0;
    this.worker?.terminate();this.worker=null;this.initialized=false;
    this.savedBase=null;
  }
  async start(){
    if(!this.running && this.keepUntil && performance.now()>=this.keepUntil)this.release();
    const warm=this.initialized && !this.running;
    if(warm)clearTimeout(this.evict);
    else this.stop();
    const id=this.serial;
    const current=()=>this.serial===id;
    const failure=err=>{if(current())this.fail(err)};
    try{
      const worker=this.worker??=new Worker('./vision-worker.js');
      const dispatch=packet=>{
        this.busy=true;
        worker.postMessage(packet,[packet.frame]);
      };
      const ready=new Promise((resolve,reject)=>{
        if(warm)resolve();
        else this.timeout=setTimeout(()=>reject(Error('timeout')),18000);
        worker.onerror=e=>{console.error(e.message);failure('ModelError')};
        worker.onmessage=({data})=>{
          if(!current() || (data.serial!==undefined && data.serial!==id)){data.frame?.close();return;}
          if(data.error){console.error(data.error);failure('ModelError');return;}
          if(data.ready){this.initialized=true;clearTimeout(this.timeout);resolve();return;}
          this.busy=false;
          if(this.pending){
            const latest=this.pending;this.pending=null;
            if(this.paused||performance.now()-latest.time>65)latest.frame.close();
            else dispatch(latest);
          }
          if(this.paused){data.frame?.close();return;}
          this.lastResult=performance.now();
          this.head.update(data.sample,data.time,this.options,this.lastResult);
          this.onRangeSample?.(data.sample,data.time);
          if(data.frame){
            try{this.onDebug?.(data);}finally{data.frame.close();}
          }
          this.count++;
          if(data.time-this.since>950){
            this.hz=Math.round(1000*this.count/(data.time-this.since));
            this.count=0;this.since=data.time;
          }
        };
      });
      await ready;
      if(!current())return;
      const v=this.video;
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
        width:{ideal:640},height:{ideal:480},frameRate:{ideal:30,max:30},facingMode:'user'}});
      if(!current()){stream.getTracks().forEach(t=>t.stop());return;}
      stream.getVideoTracks()[0].onended=()=>failure('NotReadableError');
      v.srcObject=stream;
      await v.play();if(!current())return;
      const key=sourceKey(stream.getVideoTracks()[0].getSettings(),v.videoWidth,v.videoHeight);
      if(key!==this.source)this.savedBase=null;
      this.source=key;
      this.selectScale(this.scale,this.autoDistance);
      if(this.savedBase && this.lastSize===v.videoWidth+'x'+v.videoHeight)this.head.base=this.savedBase;
      this.savedBase=null;
      this.lastSize=v.videoWidth+'x'+v.videoHeight;
      this.running=true;
      this.lastResult=performance.now();
      this.since=performance.now();this.count=0;
      let grabbing=false,accepted=-Infinity;
      const loop=async(now)=>{
        if(!current())return;
        this.callback=v.requestVideoFrameCallback(loop);
        if(this.paused||grabbing||v.readyState<2)return;
        if(this.options.adaptive && !this.onDebug && !this.onRangeSample && this.head.stable && this.head.side<.1 && this.head.tilt<.1 &&
           !this.head.profile && !this.head.confirming && now-accepted<88)return;
        accepted=now;
        grabbing=true;
        try {
          const frame=await createImageBitmap(v);
          if(!current()||this.paused){frame.close();return;}
          // Keep only the newest frame if inference crosses a camera tick.
          const b=this.head.base;
          const packet={frame,time:now,serial:id,debug:!!this.onDebug,base:b&&{pitch:b.pitch,y:b.y,span:b.span}};
          if(this.busy){
            this.pending?.frame.close();
            this.pending=packet;
          } else dispatch(packet);
        }catch(e){failure(e.name)}
        finally{grabbing=false}
      };
      this.callback=v.requestVideoFrameCallback(loop);
    } catch(err){failure(err.name)}
  }
  read(now,reverse){return this.head.read(now,reverse)}
}
