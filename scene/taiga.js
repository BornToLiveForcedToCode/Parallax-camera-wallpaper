import * as T from './lib/three.module.min.js';
import {SimplexNoise} from './lib/SimplexNoise.js';

// The two forests share the physical screen at z=0 and use the same off-axis
// camera as the other worlds. Distances in the terrain functions grow into -Z.
function seeded(seed){
  return ()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
}

const weather=`
float hash(vec2 p){
  vec3 v=fract(p.xyx*vec3(.1031,.1030,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float noise2(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
vec3 overcast(float h){
  #ifdef BLOCKS
    return mix(vec3(.656,.685,.743),vec3(.99,.993,1.),smoothstep(-.078,.135,h));
  #else
    return mix(vec3(.796,.856,.893),vec3(.91,.948,.965),smoothstep(-.1,.09,h))
      -vec3(.26,.234,.205)*smoothstep(.065,.39,h);
  #endif
}
`;
const vertex=`
varying vec3 P,N,detail;
varying vec2 st;
varying vec4 air;
`+weather+`
void main(){
  st=uv;
  #ifdef USE_INSTANCING
    P=(instanceMatrix*vec4(position,1.)).xyz;
    N=mat3(instanceMatrix)*normal;
    detail=instanceColor;
  #else
    P=position;
    N=normal;
    detail=color;
  #endif
  float d=max(0.,-P.z);
  vec3 ray=P-cameraPosition;
  float h=ray.y/max(-ray.z,1.);
  #ifdef BLOCKS
    float fog=.06*d*(.7+smoothstep(-2.1,2.8,P.y)*.85);
    air=vec4(overcast(h),1.-exp(-fog*fog*.7-fog*.43));
  #else
    float fog=.056*d;
    air=vec4(overcast(h),1.-exp(-fog*fog*.69-fog*.27));
  #endif
  gl_Position=projectionMatrix*viewMatrix*vec4(P,1.);
}`;
function material(body,blocks=false,tex=null,land=false){
  return new T.ShaderMaterial({
    defines:blocks?{BLOCKS:1}:{}, vertexColors:land,
    uniforms:tex?{albedo:{value:tex}}:{},
    vertexShader:vertex,fragmentShader:weather+`
      varying vec3 P,N,detail;
      varying vec2 st;
      varying vec4 air;
      uniform sampler2D albedo;
      vec3 foggy(vec3 col){return mix(col,air.rgb,air.a);}
    `+body
  });
}

function sky(scene,blocks){
  const mat=new T.ShaderMaterial({
    defines:blocks?{BLOCKS:1}:{},depthWrite:false,
    vertexShader:`varying vec3 ray;
      void main(){
        ray=position-cameraPosition;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
      }`,
    fragmentShader:weather+`
      varying vec3 ray;
      void main(){
        vec2 uv=ray.xy/-ray.z;
        vec2 p=uv*vec2(9.,15.);
        float n=noise2(p)*.54+noise2(2.5*p)*.24+noise2(5.8*p)*.14+noise2(13.*p)*.08;
        vec3 c=overcast(uv.y)+(n-.5)*.155*smoothstep(-.01,.23,uv.y);
        gl_FragColor=vec4(c,1.);
      }`
  });
  const m=new T.Mesh(new T.PlaneGeometry(480,200).translate(0,0,-85),mat);
  m.renderOrder=100;
  scene.add(m);
}

// Instances are static. Each record stores a transform and three material parameters.
function batch(scene,geometry,mat,order=0){
  const list=[];
  function add(x,y,d,w,h,l,a,b=0,c=0,yaw=0,roll=0,pitch=0){
    list.push({x,y,d,w,h,l,a,b,c,yaw,roll,pitch});
  }
  function finish(){
    list.sort((a,b)=>a.d-b.d);
    const mesh=new T.InstancedMesh(geometry,mat,list.length);
    const obj=new T.Object3D(), param=new T.Color();
    list.forEach(({x,y,d,w,h,l,a,b,c,yaw,roll,pitch},i)=>{
      obj.position.set(x,y,-d);
      obj.rotation.set(pitch,yaw,roll,'YXZ');
      obj.scale.set(w,h,l);
      obj.updateMatrix();
      mesh.setMatrixAt(i,obj.matrix);
      mesh.setColorAt(i,param.setRGB(a,b,c));
    });
    mesh.renderOrder=order;
    scene.add(mesh);
  }
  return {add,finish};
}

function snowfall(scene,random,blocks){
  const flakes=[];
  for(let i=0;i<2200;i++){
    const d=.32+Math.pow(random(),1.4)*20;
    flakes.push((random()-.5)*(6+1.3*d),random(),-d);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(flakes,3));
  const time={value:0};
  const snow=new T.Points(geometry,new T.ShaderMaterial({
    uniforms:{time,opacity:{value:blocks ? .55 : .84}},
    transparent:true,depthWrite:false,
    vertexShader:`
      uniform float time,opacity;
      varying float alpha;
      void main(){
        float seed=position.y, phase=seed*1647.;
        float d=-position.z;
        float height=5.+.84*d;
        float cycle=fract(seed-time*(.27+.28*fract(71.*seed))/height);
        float drift=.19*sin(.71*time+phase)+.072*sin(1.63*time+phase*2.);
        vec3 p=vec3(position.x+drift, (cycle-.5)*height, -d);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        gl_PointSize=clamp((14.+46.*fract(seed*316.))/gl_Position.w,1.4,13.);
        alpha=opacity*(.36+.64*fract(seed*13.))*smoothstep(-1.48,-.74,p.y)
          *(1.-smoothstep(5.,20.,d))*smoothstep(.0,.09,cycle)*(1.-smoothstep(.92,1.,cycle));
      }`,
    fragmentShader:`
      varying float alpha;
      void main(){
        vec2 p=gl_PointCoord-.5;
        gl_FragColor=vec4(.949,.982,1.,alpha*(1.-smoothstep(.005,.24,dot(p,p))));
      }`
  }));
  snow.frustumCulled=false;
  scene.add(snow);
  return t=>{time.value=t;};
}

// The stream is a level plane intersecting real snow banks. Optical darkening
// under the trees is baked into the ground vertices once at scene creation.
const ice=-1.39;
const bend=d=>.98*Math.sin(.55*d-1.58)+.38*Math.sin(.23*d+.62)-.33;
function banks(noise){
  const smooth=t=>{t=Math.min(1,Math.max(0,t));return t*t*(3-2*t);};
  return (x,d)=>{
    const width=.44+.105*Math.sin(2.1*d)+.09*noise(x*3,d);
    const edge=Math.abs(x-bend(d))-width;
    const swell=.41+.27*noise(x*.38,d*.33)+.14*noise(x*.74,d*.63)+.035*noise(x*2.5,d*2.2);
    const ripple=.011*noise(x*6,d*5)+.005*noise(x*15,d*12);
    return ice-.105+.217*smooth((edge+.16)*3.9)+ripple+
      smooth(d*.39)*smooth(edge*.63)*swell+smooth((Math.abs(x)-3)*.19)*(.57+.6*noise(x*.15,d*.22));
  };
}
function snowfield(scene,ground,shadows){
  const cols=320,rows=250,geometry=new T.PlaneGeometry(1,1,cols,rows);
  const pos=geometry.attributes.position;
  const ao=new Uint8Array(pos.count);
  for(let j=0;j<=rows;j++){
    const r=j/rows, d=r*7+42*r*r*r;
    for(let i=0;i<=cols;i++){
      const u=i*2/cols-1;
      const x=u*(3.6+.66*d)*(1+u*u*.7);
      const k=i+j*(cols+1);
      pos.setXYZ(k,x,ground(x,d),-d);
      let shade=0;
      for(const t of shadows){
        const dz=d-t.d;
        if(Math.abs(dz)>t.r)continue;
        const dx=x-t.x;
        const weight=1-(dx*dx+dz*dz)/(t.r*t.r);
        if(weight>0)shade=Math.max(shade,weight*weight*t.s);
      }
      ao[k]=Math.round(shade*255);
    }
  }
  geometry.setAttribute('color',new T.BufferAttribute(ao,1,true));
  geometry.deleteAttribute('uv');
  // PlaneGeometry's first row is the near edge, reverse its winding.
  const idx=geometry.index.array;
  for(let i=0;i<idx.length;i+=3){const a=idx[i];idx[i]=idx[i+2];idx[i+2]=a;}
  geometry.computeVertexNormals();
  const normals=geometry.attributes.normal.array;
  const compact=new Int16Array(normals.length);
  for(let i=0;i<normals.length;i++)compact[i]=Math.round(normals[i]*32767);
  geometry.setAttribute('normal',new T.BufferAttribute(compact,3,true));
  const mat=material(`
    void main(){
      vec3 n=normalize(N);
      float light=dot(n,vec3(.47,.79,-.38));
      vec3 col=mix(vec3(.424,.534,.639),vec3(.925,.959,.97),.217+.735*light);
      float g=noise2(P.xz*7.)*.65+noise2(P.xz*39.)*.35;
      col+=(g-.5)*.062;
      col*=1.-.44*detail.x;
      col*=.77+.23*smoothstep(-1.42,-1.22,P.y);
      col*=.90+.10*smoothstep(1.8,6.,-P.z);
      gl_FragColor=vec4(foggy(col),1.);
    }`,false,null,true);
  scene.add(new T.Mesh(geometry,mat));
  const water=new T.PlaneGeometry(8,40).rotateX(-Math.PI/2).translate(0,ice,-21);
  water.setAttribute('color',new T.BufferAttribute(new Float32Array(12),3));
  const frozen=new T.Mesh(water,material(`
    void main(){
      vec2 uv=P.xz*vec2(6.,19.);
      float a=noise2(uv)*.47+noise2(uv*3.1)*.3+noise2(uv*8.5)*.23;
      float b=noise2(P.xz*vec2(1.9,.68)+a*.21);
      vec3 col=mix(vec3(.143,.205,.249),vec3(.575,.684,.755),b*.92+(a-.5)*.67);
      col+=smoothstep(.64,.85,a)*.137;
      col=mix(col,vec3(.74,.818,.866),smoothstep(.67,.86,b*.68+a*.32));
      gl_FragColor=vec4(foggy(col),1.);
    }`,false,null,true));
  frozen.renderOrder=1;
  scene.add(frozen);
}

function foliage(tex){
  const mat=material(`
    void main(){
      vec4 sampleColor=texture2D(albedo,vec2(detail.y>.5?1.-st.x:st.x,st.y));
      #ifdef PACKED_SNOW
        if(sampleColor.g<.38)discard;
        float grey=sampleColor.r;
      #else
        if(sampleColor.a<.38)discard;
        float grey=dot(sampleColor.rgb,vec3(.295,.55,.155));
      #endif
      vec3 needles=vec3(.017,.044,.065)+grey*vec3(.665,.746,.78);
      vec3 snow=vec3(.844,.918,.987)*grey+vec3(.021,.045,.066);
      vec3 col=mix(needles,snow,smoothstep(.28,.77,grey));
      col*=detail.x*(.78+.22*st.y);
      gl_FragColor=vec4(foggy(col),1.);
    }`,false,tex);
  if(tex.userData.packed)mat.defines.PACKED_SNOW=1;
  mat.side=T.DoubleSide;
  return mat;
}

// Leafless willow shoots along the lower banks. The six-sided stems are
// connected in world space and disappear under the snow at their roots.
function brush(scene,ground,shadows){
  const random=seeded(13);
  const stems=batch(scene,new T.CylinderGeometry(.31,.55,1,6),material(`
    void main(){
      float frost=smoothstep(.49,.76,detail.y+noise2(P.xy*65.)*.43);
      vec3 wood=vec3(.154,.191,.206)*detail.x;
      gl_FragColor=vec4(foggy(mix(wood,vec3(.721,.815,.886),frost)),1.);
    }`));
  function grow(x,y,d,len,az,bend,r,level){
    const dx=len*Math.sin(bend)*Math.cos(az),dz=len*Math.sin(bend)*Math.sin(az);
    const dy=len*Math.cos(bend);
    stems.add(x+dx*.5,y+dy*.5,d+dz*.5,r,len*1.059,r,.72+random()*.75,
      random()*.48,0,az,-bend);
    if(!level)return;
    grow(x+dx,y+dy,d+dz,len*(.63+.39*random()),az+random()-.5,bend*(.44+.5*random()),r*.74,level-1);
    const dir=az+(random()>.5?1:-1)*(.8+random()*1.4);
    grow(x+dx*.72,y+dy*.72,d+dz*.72,len*(.4+.52*random()),dir,bend+.34*random(),r*.52,level-1);
  }
  for(const [x,d,h] of [[-1.23,2.59,.38],[-1.56,2.86,.25],[-.56,4.38,.32],
                         [1.84,5.48,.52],[1.12,6.92,.24],[-2.04,8.78,.56],
                         [-1.06,7.21,.26],[2.21,2.48,.66],[-2.44,4.57,.47]]){
    shadows.push({x,d,r:h*.7,s:.72});
    for(let j=0;j<8;j++){
      const xx=x+random()*.16-.08,dd=d+random()*.21-.105;
      grow(xx,ground(xx,dd)-.078,dd,h*(.37+.37*random()),random()*6.28,.21+.88*random(),h*.028,2);
    }
  }
  stems.finish();
}

function natural(scene,random,spruce,bough){
  const simplex=new SimplexNoise({random});
  const noise=(x,d)=>simplex.noise(x,d),ground=banks(noise);
  const shadows=[];
  // Wrap the spruce texture around a tapered crown, and give close trees
  // additional individual boughs with their own inclinations and depths.
  const crown=new T.PlaneGeometry(1,1,10,12);
  const v=crown.attributes.position;
  for(let i=0;i<v.count;i++){
    const u=v.getX(i), h=v.getY(i)+.5;
    v.setXYZ(i,u,h,.32*(1-h)-u*u*.94/(1.22-h));
  }
  const crowns=batch(scene,crown,foliage(spruce),3);
  const twig=new T.PlaneGeometry(1,1,6,2).translate(.5,-.19,0);
  const tv=twig.attributes.position;
  for(let i=0;i<tv.count;i++)tv.setZ(i,.14*Math.sin(Math.PI*tv.getX(i)));
  const branches=batch(scene,twig,foliage(bough),2);
  const timber=batch(scene,new T.CylinderGeometry(.47,.62,1,8),material(`
    void main(){
      float grooves=noise2(st*vec2(48.,23.))+.45*noise2(st*vec2(116.,39.));
      vec3 c=vec3(.083,.114,.134)+grooves*.104+normalize(N).x*.046;
      gl_FragColor=vec4(foggy(c),1.);
    }`));
  function fir(x,d,h,width,shade,lean=0){
    const y=ground(x,d)-.06;
    if(d<18)shadows.push({x,d,r:width*.78+.44,s:.96});
    const mirror=random()>.5?1:0;
    crowns.add(x,y,d,width,h,width*.76,shade,mirror,0,(random()-.5)*.38,lean);
    if(d>14||h<1.15)return;
    const trunk=h*.027;
    timber.add(x-Math.sin(lean)*h*.34,y+h*.34,d+.024,trunk,h*.74,trunk,1,0,0,0,lean);
    const count=Math.floor((d<7?6:3)*h);
    for(let j=0;j<count;j++){
      const p=.105+.83*(j+random()*.75)/count;
      const angle=2.4*j+random()*.62;
      const length=(.46+random()*.24)*(1.045-p)*width;
      branches.add(x-Math.sin(lean)*h*p,y+h*p,d,length,length*(.43+.19*random()),length,
        shade*(.76+.29*random()),0,0,angle,(random()-.5)*.49);
    }
  }
  // Dense forest beyond the clearing. Maintain an opening above the creek.
  for(let row=0;row<20;row++){
    const dist=6.5+row*1.86, limit=5+dist*.86;
    for(let x=-limit;x<limit;x+=1.43+random()*.75){
      const d=dist+random()*1.35;
      if(d<19&&Math.abs(x-bend(d))<1.9+.1*(18-d))continue;
      const h=(2.28+random()*4.45)*(1+.18*Math.sin(x*.57+d*.31))*Math.min(1,.59+Math.abs(x)*.069);
      fir(x,d,h,h*(.32+random()*.28),.62+random()*.42,(random()-.5)*.115);
    }
  }
  // Trees on the near and far banks, placed clear of the waterline.
  for(const args of [
    [-2.87,3.6,5.9,2.97,.92],[3.1,4.5,4.7,2.86,.9],
    [-2.17,6.6,2.88,1.5,.98],[-3.76,7.35,4.8,2.48,.8],
    [2.56,8.5,3.47,1.65,.86],[3.74,10.8,5.93,2.62,.74],
    [-3.02,11.9,5.2,2.4,.81],[-1.68,13.2,2.72,1.33,.88],
    [1.24,11.7,1.77,1.02,.95],[2.69,15.8,3.79,1.86,.75],
    [-1.78,16.1,3.57,1.67,.8],[-.5,17.2,2.4,1.35,.78],
    [-1.47,4.26,.84,.56,1.02],[1.54,3.73,1.13,.69,.96],
    [-1.39,6.3,1.31,.76,.83],[2.05,6.65,.84,.53,.94]
  ])fir(...args);
  crowns.finish(); branches.finish(); timber.finish();

  const stones=batch(scene,new T.IcosahedronGeometry(.5,2),material(`
    void main(){
      float v=noise2(P.xz*34.+P.yy*15.);
      vec3 n=normalize(N);
      vec3 rock=vec3(.137,.181,.207)+v*.133+n.x*.058;
      vec3 cap=vec3(.575,.663,.738)+dot(n,vec3(.44,.79,-.41))*.226;
      vec3 col=mix(rock,cap,smoothstep(.18,.48,n.y+.33*v+detail.y));
      gl_FragColor=vec4(foggy(col),1.);
    }`));
  for(let i=0;i<120;i++){
    const d=1.95+random()*11.5,side=random()<.5?1:-1;
    const x=bend(d)+side*(.37+random()**2*.72);
    const w=.035+.33*random()**3;
    stones.add(x,ground(x,d)-.037,d,w,w*(.56+random()*.38),w*1.51,1,
      random()*.47-.21,0,random()*6,.4*random());
    shadows.push({x,d,r:w*1.13,s:.61});
  }
  stones.finish();
  brush(scene,ground,shadows);
  snowfield(scene,ground,shadows);
}

function cubic(scene,random){
  // Each tier and each snow cap is a solid, so the underside becomes visible
  // when the viewer moves down. One draw call covers the whole valley.
  const boxes=batch(scene,new T.BoxGeometry(),material(`
    void main(){
      vec3 n=normalize(N);
      vec2 uv=vec2(P.x-P.z,P.y+P.z*abs(n.y));
      float cells=hash(floor(uv*91.));
      float tuft=hash(floor(uv*26.));
      float light=dot(n,vec3(.37,.873,.2));
      float relief=.745+.24*light;
      vec3 col=vec3(.144,.167,.191);
      if(detail.x<.5){
        float fringe=1.-smoothstep(.02,.31,st.y);
        if(abs(n.y)<.5 && cells<.26*fringe)discard;
        col+=(cells-.36)*.109+tuft*.048;
        col+=.18*step(.93,cells)*tuft;
      }else if(detail.x<1.5){
        col=vec3(.21,.222,.256)*(.64+.53*hash(floor(uv*vec2(45.,3.))));
      }else{
        col=vec3(.667,.717,.778)+(cells-.5)*.033+tuft*.038;
        relief=.88+.118*light;
      }
      col*=detail.y*relief;
      gl_FragColor=vec4(foggy(col),1.);
    }`,true));
  const simplex=new SimplexNoise({random});
  function base(x,d){
    return .4*Math.floor((-3.95+.78*simplex.noise(.126*x,.146*d)+.09*Math.abs(x))/.4);
  }
  const block=boxes.add;
  for(let d=1;d<33;d++)for(let x=-4-d;x<=4+d;x++){
    const y=base(x,d);
    block(x,y-1.3,d,1,2.6,1,1,.68);
    block(x,y+.045,d,1,.09,1,2,.67);
  }
  function pine(x,d,h,w,glow,count,yaw){
    const y=base(Math.round(x),Math.round(d));
    const thick=w*.112;
    block(x,y+h*.48,d,thick,h*1.04,thick,1,glow,0,yaw);
    block(x,y+h+.019,d,thick,.038,thick,2,glow,0,yaw);
    for(let j=0;j<count;j++){
      const p=j/(count-1);
      const t=h*(.15+.77*p),span=w*(1.-.73*p)*(.91+.17*random());
      const ht=h*.399/count;
      const bright=glow*(.49+.55*p);
      block(x,y+t-ht*.45,d,span,ht,span,0,bright,0,yaw);
      block(x,y+t+ht*.05+.013,d,span+.01,.027,span+.01,2,bright,0,yaw);
      if(j===0)continue;
      const core=span*(.36+.2*random());
      block(x,y+t-.39*h/count,d,core,.72*h/count,core,0,bright*.82,0,yaw);
      if(d>15||p>.9)continue;
      for(let k=0;k<3;k++){
        const a=k*1.571+yaw,offset=span*.48,l=span*.22;
        const xx=x+offset*Math.cos(a),dd=d+offset*Math.sin(a);
        const low=y+t-ht*(.2+.4*random());
        block(xx,low,dd,l,ht*.73,l,0,bright*.9,0,yaw);
        block(xx,low+ht*.365+.012,dd,l,.028,l,2,bright*.88,0,yaw);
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
  boxes.finish();
}

export function winterForest(scene,spruce,bough){
  const blocks=!spruce,random=seeded(blocks?382:619);
  sky(scene,blocks);
  if(blocks)cubic(scene,random);
  else natural(scene,random,spruce,bough);
  return snowfall(scene,random,blocks);
}

