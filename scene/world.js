import * as T from './lib/three.module.min.js';


// The glass of the monitor is a fixed plane at z=0, two world units tall.
const D = 5.57;
export function projectWindow(cam, aspect, x, y, distance) {
  const s = cam.near / distance;
  cam.position.set(x, y, distance);
  cam.projectionMatrix.makePerspective((-aspect-x)*s, (aspect-x)*s,
    (1-y)*s, (-1-y)*s, cam.near, cam.far);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  cam.updateMatrixWorld();
}

const vec = (x,y,z) => new T.Vector3(x,y,z);
const sun = vec(-1,.67,.19).normalize();
const common = `
varying vec2 coords;
varying vec3 N, P;
void main(){
  coords=uv;
  N=mat3(modelMatrix)*normal;
  vec4 pos=modelMatrix*vec4(position,1.);
  P=pos.xyz;
  gl_Position=projectionMatrix*viewMatrix*pos;
}`;
function mesh(parent, geometry, material, x=0,y=0,z=0) {
  const m = new T.Mesh(geometry, material);
  m.position.set(x,y,z);
  parent.add(m);
  return m;
}
function shader(fragment, uniforms={}, props={}) {
  return new T.ShaderMaterial({vertexShader:common, fragmentShader:
    'varying vec2 coords; varying vec3 N,P; uniform vec3 sun;\n' + fragment,
    uniforms:{sun:{value:sun}, ...uniforms}, ...props});
}
function randomStream(seed) {
  return () => ((seed = (Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
}
function skyDome(root,sky) {
  const mat=shader(`
    uniform sampler2D space;
    uniform float ratio;
    void main() {
      vec3 d = normalize(P-cameraPosition);
      vec2 p = d.xy / max(-d.z,.02)*5.57;
      vec2 q = p / vec2(1.78,1.) * (.378 / max(1.,ratio/1.78)) + .5;
      vec3 color = texture2D(space,q).rgb * vec3(.86,.92,1.03);
      vec2 s = p - vec2(-.96,.38);
      float dist=length(s);
      vec3 warm=vec3(1.,.65,.37);
      color+=warm*(.062/(.05+dist)*exp(-dist*2.5)+.55*exp(-dist*24.));
      color+=vec3(1.,.95,.86)*1.4*exp(-dist*96.);
      color+=warm*.29*exp(-abs(s.y)*350.-abs(s.x)*5.);
      color+=warm*.18*exp(-abs(s.x)*325.-abs(s.y)*16.);
      gl_FragColor = vec4(color,1.);
    }`, {space:{value:sky},ratio:{value:1}},{depthWrite:false});
  const dome = mesh(root,new T.PlaneGeometry(360,200),mat,0,0,-60);
  dome.renderOrder=-20;
  return mat.uniforms.ratio;
}

function giant(root,map) {
  const group = new T.Group();
  root.add(group);
  group.position.set(.48,.13,-13.3);
  group.rotation.order='ZXY';
  group.rotation.z=.31;
  group.rotation.x=.255;
  const radius=2.12;
  const params={center:{value:group.position},pole:{value:vec(0,1,0).applyQuaternion(group.quaternion)},
    cloud:{value:map},radius:{value:radius}};
  const surface=shader(`
    uniform vec3 pole; uniform sampler2D cloud;
    void main() {
      vec3 n=normalize(N), v=normalize(cameraPosition-P);
      float mu=clamp(dot(v,n),0.,1.), cosL=dot(n,sun);
      vec3 albedo=texture2D(cloud, coords).rgb;
      float travel=-dot(n,pole)/dot(sun,pole);
      float r=length(n+sun*travel);
      float shade=step(.0,travel)*smoothstep(1.34,1.38,r)*(1.-smoothstep(2.02,2.08,r));
      shade*=1.-.8*smoothstep(1.74,1.76,r)*(1.-smoothstep(1.79,1.81,r));
      float day=pow(max(0.,cosL+.016),.56)*(.98-.43*shade);
      vec3 dusk=vec3(.009,.026,.055)+albedo*vec3(.02,.034,.064);
      vec3 col=dusk+pow(albedo,vec3(1.22))*day*vec3(1.39,1.31,1.21);
      float fres=1.-mu;
      col+=vec3(.09,.34,.56)*pow(fres,3.)*(.19+.81*smoothstep(-.45,.25,cosL));
      col+=vec3(1.,.86,.65)*pow(fres,5.)*smoothstep(.0,.74,cosL)*.85;
      col+=vec3(.14,.29,.47)*pow(fres,9.)*(1.-day)*.40;
      gl_FragColor=vec4(col,1.);
    }`, params);
  const planet=mesh(group,new T.SphereGeometry(radius,144,96),surface);
  planet.rotation.y=2.82;
  const haze=shader(`
    uniform vec3 center; uniform float radius;
    void main(){
      vec3 v=normalize(P-cameraPosition);
      vec3 a=cameraPosition-center;
      vec3 n=a-dot(a,v)*v;
      float dist=max(0.,length(n)/radius-1.);
      float light=smoothstep(-.5,.85,dot(normalize(n),sun));
      vec3 col=mix(vec3(.06,.29,.58),vec3(1.,.78,.54),light);
      float glow=.5*exp(-110.*dist)+.16*exp(-16.*dist);
      gl_FragColor=vec4(col,glow*(.23+1.29*light));
    }`,params,{side:T.BackSide,transparent:true,depthWrite:false,blending:T.AdditiveBlending});
  mesh(group,new T.SphereGeometry(radius*1.31,96,64),haze).renderOrder=1;
  const rng=randomStream(432);
  const data=new Uint8Array(2048);
  for(let i=0;i<data.length;i++){
    const r=1.18+.98*i/data.length;
    const belt=(r<1.34?.17:r<1.43?.62:r<1.75?.91:r<1.8?.08:r<1.98?.61:r<1.997?.04:r<2.055?.51:r<2.108?.05:.17);
    data[i]=255*belt*(.77+.10*Math.sin(i*.108)+.10*Math.sin(i*.037)+.12*Math.sin(i*.417)+.25*(rng()-.5));
  }
  const lines=new T.DataTexture(data,data.length,1,T.RedFormat);
  lines.generateMipmaps=true; lines.minFilter=T.LinearMipmapLinearFilter;
  lines.magFilter=T.LinearFilter; lines.needsUpdate=true;
  const rings=shader(`
    uniform vec3 center; uniform float radius; uniform sampler2D dust;
    void main(){
      vec3 rel=(P-center)/radius;
      float r=length(rel);
      float a=texture2D(dust,vec2((r-1.18)/.98,.5)).r;
      float occlusion=smoothstep(.98,1.045,length(rel-min(0.,dot(rel,sun))*sun));
      vec3 c=mix(vec3(.55,.67,.78),vec3(1.,.83,.62),smoothstep(1.28,1.63,r));
      c=mix(c,vec3(.7,.75,.83),smoothstep(1.8,2.,r));
      c*=.72+.44*a;
      c=mix(vec3(.04,.068,.117),c,occlusion);
      gl_FragColor=vec4(c,clamp(1.32*a,0.,.98));
    }`, {...params,dust:{value:lines}},{side:T.DoubleSide,transparent:true,depthWrite:false});
  const disc=mesh(group,new T.RingGeometry(radius*1.18,radius*2.16,256),rings);
  disc.rotation.x=-Math.PI/2;
  disc.renderOrder=2;
  return planet;
}

function rocks(root,shapes) {
  function unpack(buffers){
    const g=new T.BufferGeometry();
    for(const [name,data] of Object.entries(buffers))g.setAttribute(name,new T.BufferAttribute(data,3));
    return g;
  }
  const stone=shader(`
    varying float density; varying vec3 outer;
    void main(){
      vec3 n=normalize(N),v=normalize(cameraPosition-P);
      float direct=max(0.,dot(n,sun))*smoothstep(-.45,.62,dot(normalize(outer),sun));
      float bounce=pow(max(0.,dot(n,-sun)),2.);
      float e=pow(1.-abs(dot(n,v)),2.);
      vec3 col=vec3(.030,.054,.085)+vec3(1.,.83,.69)*pow(direct,1.26);
      col+=vec3(.065,.16,.25)*bounce*(.45+e*1.1);
      col+=vec3(.26,.44,.59)*e*max(0.,n.y)*.46;
      gl_FragColor=vec4(col*density,1.);
    }`,{}, {vertexColors:true,vertexShader:`
      varying vec3 N,P,outer; varying vec2 coords; varying float density;
      void main(){
        mat4 trans=modelMatrix;
        #ifdef USE_INSTANCING
          trans*=instanceMatrix;
        #endif
        N=mat3(trans)*normal;
        outer=mat3(trans)*position;
        density=color.r;
        vec4 pos=trans*vec4(position,1.);
        P=pos.xyz; gl_Position=projectionMatrix*viewMatrix*pos;
      }`});
  const drift=[];
  for(const {x,y,z:depth,r,k,geometry,angles,speed} of shapes.large){
    const z=depth*1.5;
    const scl=(D-z)/D;
    const rock=mesh(root,unpack(geometry),stone,x*scl,y*scl,z);
    rock.rotation.set(...angles);
    rock.scale.setScalar(r*scl);
    if(k>.1)rock.scale.x*=1.34;
    drift.push({rock,rot:rock.rotation.y,y:rock.position.y,speed});
  }
  const group=new T.Group();root.add(group);
  for(const {geometry,poses} of shapes.small){
    const batch=new T.InstancedMesh(unpack(geometry),stone,poses.length/16);
    batch.instanceMatrix.array.set(poses);
    group.add(batch);
  }
  return t=>{
    group.rotation.z=.018*Math.sin(.065*t);
    for(const {rock,rot,y,speed} of drift){
      rock.rotation.y=rot+t*speed;
      rock.position.y=y+.015*Math.sin(t*speed*5+rot);
    }
  };
}


import {createPlace} from './places.js';
import {winterForest} from './taiga.js?v=220';

// In physical units the aperture is the monitor plane. A point on it always
// projects to the same pixel for all eye locations. World units are half heights.
export function physicalEye(aspect,eye,diagonal,distance){
  const half=diagonal*1.27/Math.hypot(aspect,1);
  return [T.MathUtils.clamp(eye.x/half,-1.85,1.85),T.MathUtils.clamp(eye.y/half,-.98,.98),
    T.MathUtils.clamp((distance-eye.z)/half,2.45,11)];
}

function buildAsteroids(){
  return new Promise((resolve,reject)=>{
    const worker=new Worker('./asteroids.js',{type:'module'});
    worker.onmessage=e=>{worker.terminate();resolve(e.data)};
    worker.onerror=e=>{worker.terminate();reject(Error(e.message))};
  });
}
function space(scene,sky,cloud,shapes) {
  sky.wrapS=sky.wrapT=T.MirroredRepeatWrapping;
  cloud.wrapS=T.RepeatWrapping;
  const ratio=skyDome(scene,sky);
  const planet=giant(scene,cloud);
  const update=rocks(scene,shapes);
  return (t,aspect)=>{
    planet.rotation.y=2.82+Math.sin(t*.012)*.37;
    ratio.value=aspect;
    update(t);
  };
}

function disposeScene(scene){
  const resources=new Set();
  scene.traverse(obj=>{
    if(obj.isInstancedMesh)resources.add(obj);
    if(obj.geometry)resources.add(obj.geometry);
    if(!obj.material)return;
    for(const mat of [obj.material].flat()){
      resources.add(mat);
      for(const t of Object.values(mat))if(t?.isTexture)resources.add(t);
      for(const u of Object.values(mat.uniforms||{}))if(u.value?.isTexture)resources.add(u.value);
    }
  });
  for(const item of resources)item.dispose();
  scene.clear();
}

// The shader uses only luminance and coverage. Upload those two channels
// directly, with no decoded RGBA image retained by the browser.
async function packedSnow(name){
  const response=await fetch(name+'.rg8',{cache:'no-store'});
  if(!response.ok)throw Error(name);
  const bytes=await response.arrayBuffer(), header=new DataView(bytes);
  const w=header.getUint32(0,true),h=header.getUint32(4,true);
  if(!w||!h||bytes.byteLength!==8+2*w*h)throw Error('Invalid RG8');
  const tex=new T.DataTexture(new Uint8Array(bytes,8),w,h,T.RGFormat);
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;
  tex.userData.packed=true;
  tex.onUpdate=t=>{t.image.data=null;};
  tex.needsUpdate=true;
  return tex;
}

export async function makeWorld(canvas,initial='portal',antialias=true){
  const renderer=new T.WebGLRenderer({canvas,alpha:false,antialias,powerPreference:'high-performance'});
  renderer.debug.onShaderError=(gl,pr,vs,fs)=>{
    throw Error(gl.getProgramInfoLog(pr)+gl.getShaderInfoLog(vs)+gl.getShaderInfoLog(fs));
  };
  const cam=new T.PerspectiveCamera(30,1,.03,175);
  const loader=new T.TextureLoader();
  let active,sequence=0;
  async function select(id,reload=false,project){
    const serial=++sequence;
    if(reload||active?.id!==id){
      const scene=new T.Scene();
      try{
        const texture=src=>loader.loadAsync(src+'.png');
        const tree=src=>renderer.capabilities.isWebGL2?packedSnow(src).catch(()=>texture(src)):texture(src);
        const update=id==='studio'?await (await import('./studio.js?v=222')).pictureScene(scene,project):
          id==='taiga'?winterForest(scene,...await Promise.all([tree('spruce'),tree('bough')])):
          id==='boreal'?winterForest(scene):
          id==='space'?space(scene,...await Promise.all([texture('sky'),texture('planet'),buildAsteroids()])):
          createPlace(scene,id,id==='portal'?null:await texture(id));
        if(serial!==sequence){disposeScene(scene);return false;}
        if(active){
          disposeScene(active.scene);
          renderer.renderLists.dispose();
        }
        // In the cubic forest every solid is behind the display plane,
        // at least 2.45 units from the eye. Reserve depth precision for the
        // trunks and snow layers. projectWindow keeps the same field of view.
        cam.near=id==='boreal'?2:.03;
        active={id,scene,update};
      }catch(error){
        disposeScene(scene);
        if(serial!==sequence)return false;
        throw error;
      }
    }
    return true;
  }
  await select(initial);
  let w=0,h=0;
  function render(time,eye,options,W=canvas.clientWidth,H=canvas.clientHeight) {
    if(!W||!H)return;
    const scale=Math.min(window.devicePixelRatio,Math.sqrt(options.quality*1e6/(W*H)));
    const px=Math.round(W*scale),py=Math.round(H*scale);
    if(w!==px||h!==py) renderer.setSize(w=px,h=py,false);
    const aspect=W/H;
    const [x,y,z]=physicalEye(aspect,eye,options.diagonal,options.distance);
    projectWindow(cam,aspect,x,y,z);
    active.update(time,aspect,eye,options);
    renderer.render(active.scene,cam);
  }
  // Copy only the neutral 3D scene. UI, desktop windows and the diagnostic
  // video use other surfaces. Restore the live projection in this same tick.
  render.backdrop=(time,eye,options)=>new Promise((resolve,reject)=>{
    const W=window.screen.width,H=window.screen.height;
    try{
      render(0,{x:0,y:0,z:0},options,W,H);
      canvas.toBlob(blob=>blob?resolve(blob):reject(Error('JPEG')),'image/jpeg',.96);
    }finally{render(time,eye,options);}
  });
  render.select=select;
  render.studio=()=>active?.id==='studio'?active.update:null;
  render.restore=()=>active?.id==='taiga'?select(active.id,true):Promise.resolve();
  return render;
}


