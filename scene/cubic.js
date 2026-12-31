import * as T from './lib/three.module.min.js';
import {SimplexNoise} from './lib/SimplexNoise.js';

// A small repeating grain map replaces per-pixel procedural noise. Mipmaps
// keep the pixel-sized flecks still when the camera moves past a branch.
function grain(){
  let seed=22;
  const pixels=new Uint8Array(128*128);
  for(let i=0;i<pixels.length;i++){
    seed=Math.imul(seed,1664525)+1013904223|0;
    const v=seed>>>24;
    pixels[i]=v<238?35+Math.round(v*.72):v;
  }
  const texture=new T.DataTexture(pixels,128,128,T.RedFormat);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.magFilter=T.NearestFilter;
  texture.minFilter=T.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}

// The cold grey light and depth-dependent fog match the original forest.
// Vertex colours include exposure and fog, leaving one filtered lookup per
// fragment. Dark needle tips are opaque, with no sparkling cutout holes.
function winterLight(weather){
  return new T.ShaderMaterial({
    defines:{BLOCKS:1},uniforms:{grain:{value:grain()}},
    vertexShader:weather+`
      attribute vec3 origin,extent;
      attribute vec2 turn,surface;
      varying vec3 tint,variation;
      varying vec2 coords;
      void main(){
        mat2 rot=mat2(turn.x,-turn.y,turn.y,turn.x);
        vec3 p=position*extent;
        p.xz=rot*p.xz;
        p+=origin;
        vec3 n=normal;
        n.xz=rot*n.xz;
        float d=max(0.,-p.z);
        float f=.06*d*(.7+.85*smoothstep(-2.1,2.8,p.y));
        float trans=exp(-f*f*.7-f*.43);
        vec3 ray=p-cameraPosition;
        vec3 air=overcast(ray.y/max(-ray.z,1.));
        float light=dot(n,vec3(.37,.873,.2));
        float gain=surface.y*1.25*trans;
        vec2 uv=vec2(p.x-p.z,p.y+p.z*abs(n.y));
        coords=uv*(91./128.);
        if(surface.x<.25){
          gain*=.745+.24*light;
          tint=vec3(.189,.212,.236)*gain;
          variation=vec3(.167)*gain;
        }else if(surface.x<.75){
          gain*=.745+.24*light;
          coords=uv*(vec2(45.,3.)/128.);
          tint=vec3(.19,.201,.232)*gain;
          variation=tint*.77;
        }else{
          gain*=.88+.118*light;
          tint=vec3(.686,.736,.797)*gain;
          variation=vec3(.066)*gain;
        }
        tint+=air*(1.-trans);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      uniform sampler2D grain;
      varying vec3 tint,variation;
      varying vec2 coords;
      void main(){
        gl_FragColor=vec4(tint+variation*(texture2D(grain,coords).r-.5),1.);
      }`
  });
}

// A single stationary batch. Each box needs 32 bytes for its translation,
// dimensions, yaw, material and brightness. Only the viewpoint changes.
function forestMesh(scene,blocks,weather){
  blocks.sort((a,b)=>a.d-b.d);
  const geom=new T.InstancedBufferGeometry().copy(new T.BoxGeometry());
  geom.deleteAttribute('uv');
  const n=geom.instanceCount=blocks.length;
  const origin=new Float32Array(3*n),extent=new Float32Array(3*n);
  const turn=new Int16Array(n*2),surface=new Uint16Array(n*2);
  for(let i=0;i<n;i++){
    const b=blocks[i];
    origin[3*i]=b.x;origin[3*i+1]=b.y;origin[3*i+2]=-b.d;
    extent[3*i]=b.w;extent[3*i+1]=b.h;extent[3*i+2]=b.l;
    turn[2*i]=Math.round(Math.cos(b.yaw)*32767);
    turn[2*i+1]=Math.round(Math.sin(b.yaw)*32767);
    surface[2*i]=Math.round(b.kind*65535/2);
    surface[2*i+1]=Math.round(b.light*65535/1.25);
  }
  geom.setAttribute('origin',new T.InstancedBufferAttribute(origin,3));
  geom.setAttribute('extent',new T.InstancedBufferAttribute(extent,3));
  geom.setAttribute('turn',new T.InstancedBufferAttribute(turn,2,true));
  geom.setAttribute('surface',new T.InstancedBufferAttribute(surface,2,true));
  const mesh=new T.Mesh(geom,winterLight(weather));
  mesh.frustumCulled=false;
  scene.add(mesh);
}

export function cubic(scene,random,weather){
  const simplex=new SimplexNoise({random}),blocks=[];
  function base(x,d){
    return .4*Math.floor((-3.95+.78*simplex.noise(.126*x,.146*d)+.09*Math.abs(x))/.4);
  }
  function block(x,y,d,w,h,l,kind,light,yaw=0){
    blocks.push({x,y,d,w,h,l,kind,light,yaw});
  }
  // Merge equal-height neighbours without changing any steps in the snow.
  for(let d=1;d<33;d++){
    const end=4+d;
    for(let x=-end;x<=end;){
      const y=base(x,d);
      let next=x+1;
      while(next<=end && base(next,d)===y)next++;
      const center=(x+next-1)*.5;
      block(center,y-1.3,d,next-x,2.6,1,1,.68);
      block(center,y+.045,d,next-x,.09,1,2,.67);
      x=next;
    }
  }
  // Preserve 2.18's tree layout and random sequence. Each tier and each
  // snow cap is a separate solid with a top, four sides and an underside.
  function pine(x,d,h,w,glow,count,yaw){
    const y=base(Math.round(x),Math.round(d));
    const thick=w*.112;
    block(x,y+h*.48,d,thick,h*1.04,thick,1,glow,yaw);
    block(x,y+h+.019,d,thick,.038,thick,2,glow,yaw);
    for(let j=0;j<count;j++){
      const p=j/(count-1);
      const t=h*(.15+.77*p),span=w*(1.-.73*p)*(.91+.17*random());
      const ht=h*.399/count;
      const bright=glow*(.49+.55*p);
      block(x,y+t-ht*.45,d,span,ht,span,0,bright,yaw);
      block(x,y+t+ht*.05+.013,d,span+.01,.027,span+.01,2,bright,yaw);
      if(j===0)continue;
      const core=span*(.36+.2*random());
      // A collar inside the trunk is invisible. Keep a small clearance for
      // exposed collars so the two vertical faces never share a depth bin.
      if(core>thick){
        const width=Math.max(core,thick+.006);
        block(x,y+t-.39*h/count,d,width,.72*h/count,width,0,bright*.82,yaw);
      }
      if(d>15||p>.9)continue;
      for(let k=0;k<3;k++){
        const a=k*1.571+yaw,offset=span*.48,l=span*.22;
        const xx=x+offset*Math.cos(a),dd=d+offset*Math.sin(a);
        const low=y+t-ht*(.2+.4*random());
        block(xx,low,dd,l,ht*.73,l,0,bright*.9,yaw);
        const cap=low+ht*.365+.012;
        const flush=Math.abs(cap+.014-(y+t+ht*.05+.0265))<.002;
        block(xx,cap-(flush ? .004 : 0),dd,l,.028,l,2,bright*.88,yaw);
      }
    }
  }
  for(let j=0;j<11;j++){
    const d=8.2+j*2.38;
    for(let x=-3-d*.79;x<3+d*.79;x+=1.85+random()*.98){
      if(d<13&&Math.abs(x)<3.3)continue;
      const h=3.48+random()*3.44;
      pine(x,d+random()*1.7,h,h*(.28+.12*random()),.75+.22*random(),7+Math.floor(4*random()),random()*.32-.16);
    }
  }
  for(const args of [
    [-1.63,4.2,6.22,2.85,.94,10,.095],[3.07,5.4,4.41,2.2,.87,9,-.099],
    [-.15,8.25,5.28,2.17,.87,9,-.035],[2.78,9.8,5.64,2.2,.92,10,.13],
    [.81,5.74,3.16,1.11,.9,7,-.09],[-3.34,9.12,5.8,2.3,.87,10,-.076],
    [3.71,10.2,5.36,2.11,.94,9,-.24],[1.18,12.03,5.93,1.79,.92,10,.057],
    [-.29,2.65,2.48,1.2,.79,6,.13],[2.16,2.75,3.39,1.77,.88,8,-.045]
  ])pine(...args);
  forestMesh(scene,blocks,weather);
}
