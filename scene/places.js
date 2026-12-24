import * as T from './lib/three.module.min.js';
const PI=Math.PI, TAU=PI*2;
const rng=seed=>()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
function mesh(scene,g,m,x=0,y=0,z=0) {
  const obj=new T.Mesh(g,m);
  obj.position.set(x,y,z);scene.add(obj);
  return obj;
}
function shader(fragment,uniforms={},params={}) {
  return new T.ShaderMaterial({uniforms,vertexShader:`
    varying vec2 v; varying vec3 P,N;
    void main(){
      v=uv; N=mat3(modelMatrix)*normal;
      vec4 p=modelMatrix*vec4(position,1.); P=p.xyz;
      gl_Position=projectionMatrix*viewMatrix*p;
    }`,fragmentShader:'varying vec2 v; varying vec3 P,N;\n'+fragment,...params});
}
function batch(scene,geo,material,n) {
  const group=new T.InstancedMesh(geo,material,n);
  group.frustumCulled=false;
  const obj=new T.Object3D();
  scene.add(group);
  let idx=0;
  function add(x,y,z,sx,sy,sz,color,rx=0,ry=0,rz=0){
    obj.position.set(x,y,z); obj.scale.set(sx,sy,sz);obj.rotation.set(rx,ry,rz);
    obj.updateMatrix();group.setMatrixAt(idx,obj.matrix);
    if(color!==undefined)group.setColorAt(idx,new T.Color(color));
    group.count=++idx;
  }
  add.group=group;
  return add;
}
function glowMap(){
  const c=document.createElement('canvas');c.width=c.height=128;
  const ctx=c.getContext('2d'),g=ctx.createRadialGradient(64,64,0,64,64,64);
  for(const [p,a] of [[0,1],[.065,.88],[.18,.45],[.38,.16],[.65,.04],[1,0]])g.addColorStop(p,'rgba(255,255,255,'+a+')');
  ctx.fillStyle=g;ctx.fillRect(0,0,128,128);
  return new T.CanvasTexture(c);
}
function sprites(scene,count){
  return batch(scene,new T.PlaneGeometry(),new T.MeshBasicMaterial({
    map:glowMap(),blending:T.AdditiveBlending,transparent:true,depthWrite:false
  }),count);
}
function dust(scene,count,color,seed,span=3){
  const rand=rng(seed);
  const points=new Float32Array(count*3);
  for(let i=0;i<count;i++){
    const z=rand()*14;
    points.set([(rand()-.5)*span*4,(rand()-.5)*span*2,-.2-z],i*3);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(points,3));
  const mat=new T.PointsMaterial({color,transparent:true,map:glowMap(),opacity:.75,blending:T.AdditiveBlending,size:.103,depthWrite:false});
  const obj=new T.Points(g,mat);
  scene.add(obj);return obj;
}
function horizon(scene,texture,lake=false){
  texture.wrapS=texture.wrapT=T.MirroredRepeatWrapping;
  // A distant plane with extra image around the edges of the normal field of view.
  const mat=shader(`
    uniform sampler2D image;
    uniform float t, lake;
    vec2 fit(vec2 q){
      vec2 a=abs(q);
      return sign(q)*(min(a,vec2(.414))+.086*(1.-exp(-max(a-.414,0.)/.086)));
    }
    void main(){
      vec2 p=P.xy*(5.57/73.57);
      vec2 q=fit(p/vec2(4.46,2.23))+.5;
      if(lake>.5 && q.y<.416){
        float a=smoothstep(.0,.34,.416-q.y);
        float n=sin(p.y*221.+1.44*t+p.x*5.)+sin(p.y*356.-.72*t+sin(p.x*13.));
        q.y+=.006*a*n; q.x+=.002*n*a;
      }
      vec3 col=texture2D(image,q).rgb;
      gl_FragColor=vec4(col,1.);
    }`,{image:{value:texture},t:{value:0},lake:{value:+lake}},{depthWrite:false});
  mesh(scene,new T.PlaneGeometry(310,220),mat,0,0,-68).renderOrder=-30;
  return mat.uniforms.t;
}

function portal(scene) {
  const rand=rng(409);
  scene.background=new T.Color(0x04101b);
  const wall=shader(`
    uniform float t;
    float hash(vec2 p){return fract(sin(dot(p,vec2(41.31,77.55)))*3121.32);}
    void main(){
      float depth=-P.z;
      vec2 grid=vec2(v.x*24.,(depth+.26)/2.1);
      vec2 cell=fract(grid); float h=hash(floor(grid));
      float line=min(cell.x,1.-cell.x);
      float ring=min(cell.y,1.-cell.y);
      float a=6.283185*v.x;
      vec3 cyan=vec3(.11,.78,1.);
      vec3 orange=vec3(1.,.31,.075);
      vec3 light=mix(cyan,orange,smoothstep(.45,.6,sin(a*3.+.1)));
      vec3 metal=vec3(.028,.049,.092)*(.72+h*.65);
      metal+=vec3(.09,.13,.19)*pow(.5+.5*sin(a*4.),4.)*(.1+ring);
      metal*=.36+.64*smoothstep(.004,.022,line);
      metal*=.2+.8*smoothstep(.005,.064,ring);
      metal+=vec3(.11,.18,.22)*exp(-abs(line-.032)*174.)*.57;
      metal+=vec3(.08,.14,.2)*exp(-abs(ring-.046)*168.);
      float strip=step(.87,fract(floor(grid.x)*.25+.16))*smoothstep(.06,.1,ring);
      metal+=light*strip*(exp(-abs(cell.x-.5)*8.)*.55+(1.-smoothstep(.025,.063,abs(cell.x-.5)))*1.12);
      metal+=light*exp(-ring*8.)*(.32+strip*.55);
      float ramp=smoothstep(.086,.10,ring)*(1.-smoothstep(.36,.38,ring));
      metal+=vec3(.015,.024,.032)*ramp*step(.25,line)*step(.46,h)*step(.5,fract(grid.y*56.));
      float dash=step(.42,h)*smoothstep(.04,.09,line)*(1.-smoothstep(.27,.28,line));
      metal+=vec3(1.,.48,.21)*dash*exp(-abs(ring-.125)*157.);
      metal+=vec3(.07,.21,.32)*exp(-abs(ring-.5)*4.);
      gl_FragColor=vec4(mix(metal,vec3(.27,.70,.95),smoothstep(4.,49.,depth)),1.);
    }`,{t:{value:0}},{side:T.BackSide});
  const g=new T.CylinderGeometry(2.18,2.18,55,48,55,true);
  const pos=g.attributes.position;
  for(let i=0;i<pos.count;i++) {
    if(pos.getY(i)>27)pos.setXYZ(i,pos.getX(i)*2.15,pos.getY(i),pos.getZ(i)*2.15);
  }
  const tube=mesh(scene,g,wall,0,0,-27.5);
  tube.rotation.x=PI/2;
  mesh(scene,new T.CircleGeometry(2.19,72),shader(`
    void main(){
      float r=length(v-.5)*2.;
      vec3 c=mix(vec3(.25,.68,.9),vec3(.08,.42,.72),smoothstep(.55,.94,r));
      c+=vec3(.95,.92,1.)*exp(-r*r*3.7);
      gl_FragColor=vec4(c,1.);
    }`),0,0,-55);
  const hoop=batch(scene,new T.TorusGeometry(2.02,.115,10,96),
    new T.MeshStandardMaterial({color:0x41526a,metalness:.49,roughness:.39}),26);
  const glow=batch(scene,new T.TorusGeometry(1.925,.018,6,96),new T.MeshBasicMaterial(),26);
  const marks=batch(scene,new T.BoxGeometry(),new T.MeshBasicMaterial(),840);
  for(let i=0;i<25;i++){
    const z=-1.84-2.1*i;
    hoop(0,0,z,1,1,1);
    glow(0,0,z+.06,1,1,1,i%4===1?0xffbb75:0x82edff);
    for(let j=0;j<32;j++){
      const a=j*TAU/32;
      marks(1.995*Math.cos(a),1.995*Math.sin(a),z+.115,.054,j%8?.014:.07,.011,j%8?0x637e93:0xff9851,0,0,a);
    }
  }
  const key=new T.DirectionalLight(0x9dfaff,3.4);key.position.set(-2,4,3);
  const rim=new T.DirectionalLight(0xff7f2e,5);rim.position.set(2,-1,-2);
  scene.add(key,rim,new T.AmbientLight(0x739ccd,.56));
  const core=new T.Group();scene.add(core);
  const m=shader(`
    void main(){
      vec3 n=normalize(N),eye=normalize(cameraPosition-P);
      vec3 r=reflect(-eye,n);
      vec3 col=vec3(.008,.023,.055)+vec3(.055,.28,.43)*max(0.,dot(n,normalize(vec3(-1.,1.,.6))));
      float y=dot(r,vec3(.32,.96,.0));
      col+=vec3(.04,.31,.41)*pow(1.-abs(dot(n,eye)),2.);
      col+=vec3(.29,.84,1.)*exp(-abs(y-.62)*16.);
      col+=vec3(.30,.79,1.)*exp(-abs(y-.67)*70.);
      col+=vec3(1.,.46,.18)*exp(-abs(y+.56)*13.);
      col+=vec3(.13,.34,.52)*pow(1.-abs(r.z),5.);
      col+=vec3(.32,.83,1.)*pow(.5+.5*cos(36.*length(r.xy)+P.y*2.8),36.)*.62;
      col+=vec3(.25,.64,.93)*pow(1.-abs(dot(n,eye)),4.);
      gl_FragColor=vec4(col,1.);
    }`);
  const facets=new T.OctahedronGeometry(.61,1);
  facets.computeVertexNormals();
  const jewel=mesh(core,facets,m);
  jewel.scale.y=1.45;
  const edges=new T.LineSegments(new T.EdgesGeometry(jewel.geometry),new T.LineBasicMaterial({color:0xc2faff,transparent:true,opacity:.25}));
  jewel.add(edges);
  const orbits=[];
  for(let i=0;i<3;i++){
    const ring=new T.Group();core.add(ring);
    const metal=new T.MeshStandardMaterial({color:i===1?0xf8bb6a:0x81b1cd,metalness:.22,roughness:.25});
    const radius=1+i*.21;
    mesh(ring,new T.TorusGeometry(radius,.028,8,128),metal);
    mesh(ring,new T.TorusGeometry(radius-.04,.006,6,128),new T.MeshBasicMaterial({color:i===1?0xffbe78:0x90ffff}));
    for(let n=0;n<4;n++){
      mesh(ring,new T.SphereGeometry(n?.032:.092,16,12),metal,
        radius*Math.cos(n*PI*.5),radius*Math.sin(n*PI*.5));
    }
    orbits.push(ring);
  }
  core.position.z=-4.7;
  const particles=dust(scene,560,0x91eaff,74);
  const flecks=batch(scene,new T.OctahedronGeometry(1),new T.MeshStandardMaterial({color:0x95abc7,metalness:.22,roughness:.3}),30);
  // Reflective shards float at different depths in front of the core.
  for(let i=0;i<30;i++){
    const r=.023+rand()**3*.1, a=rand()*TAU,rad=1.23+rand()*.6;
    flecks(Math.cos(a)*rad,Math.sin(a)*rad,-.55-rand()*6,r,r*1.4,r,undefined,a,rand()*3,a);
  }
  return t=>{
    wall.uniforms.t.value=t;
    core.position.y=.072*Math.sin(t*.53);
    jewel.rotation.set(.13+.19*Math.cos(t*.15),.51+t*.21,.10);
    orbits.forEach((r,i)=>r.rotation.set(.32+i*.74+t*.073,i+1.1+t*.11,.25+i*.42+t*.27,'ZXY'));
    particles.rotation.z=t*.013;flecks.group.rotation.z=-t*.021;
  };
}

function city(scene,texture){
  const rand=rng(969);
  horizon(scene,texture);
  const blocks=shader(`
    varying vec3 S;
    float hash(vec2 p){vec3 p3=fract(p.xyx*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
    void main(){
      float z=-P.z;
      float ax=abs(N.z)>.5?P.x:P.z;
      vec2 grid=vec2(ax*23.,P.y*19.);
      vec2 f=fract(grid);
      float h=hash(floor(grid)+S.xy*10.);
      float row=hash(vec2(floor(grid.y),S.x));
      vec3 base=mix(vec3(.017,.027,.073),vec3(.07,.097,.178),S.x);
      base*=.71+.3*abs(N.z);
      base+=vec3(.14,.028,.082)*max(0.,-sign(P.x)*N.x);
      vec2 edge=min(v,1.-v);
      float dark=step(.017,edge.x);
      float line=step(.06,f.x)*step(.09,f.y);
      base*=.66+.34*line;
      vec3 neon=mix(vec3(.055,.85,1.),vec3(1.,.065,.41),step(.49,S.y));
      float windows=step(.18,f.x)*step(.29,f.y)*step(f.y,.82)*dark;
      windows*=step(.54,h*.64+row*.36)*(.16+.68*h);
      windows*=.75+step(.78,f.y)*.30+.12*step(.59,f.x);
      if(abs(N.y)>.5)windows=0.;
      vec3 tint=mix(vec3(.94,.68,.5),vec3(.37,.72,1.),step(.38,S.z));
      if(h>.94)tint=neon;
      base+=tint*windows*(.65+.32*S.y);
      base+=tint*(.14+.10*h)*exp(-abs(f.y-.53)*3.)*step(.61,h*.64+row*.36);
      base*=.72+.28*smoothstep(.0,.05,fract(grid.x*.2));
      base+=vec3(.08,.10,.19)*max(0.,N.z)*exp(-abs(P.x)*.32)*smoothstep(-2.,1.,P.y);
      base+=neon*(.22*exp(-16.*edge.x)+1.05*exp(-300.*abs(edge.x-.043)))*step(.36,S.z);
      base+=neon*(.2*exp(-450.*edge.y)+1.1*exp(-1200.*abs(edge.y-.006)))*step(.27,S.x);
      base+=vec3(.05,.06,.1)*exp(-edge.y*20.);
      float haze=clamp(.014*z+.64*smoothstep(1.,18.,-P.y),0.,.86);
      gl_FragColor=vec4(mix(base,vec3(.16,.16,.40)+vec3(.33,.07,.18)*exp(-abs(P.x)*.12),haze),1.);
    }`,{}, {vertexShader:`
      varying vec2 v; varying vec3 S,N,P;
      void main(){
        S=instanceColor;v=uv;N=normal;
        vec4 p=instanceMatrix*vec4(position,1.);
        P=p.xyz; gl_Position=projectionMatrix*viewMatrix*p;
      }`});
  const towers=batch(scene,new T.BoxGeometry(),blocks,270);
  const boxes=batch(scene,new T.BoxGeometry(),new T.MeshBasicMaterial(),1600);
  const halos=sprites(scene,420);
  function tower(x,z,w,d,h){
    const bright=rand()>.53?0xff397f:0x3cdcff;
    towers(x,(h-19)*.5,z,w,h+19,d,new T.Color(rand(),rand(),rand()));
    boxes(x,h+.04,z,w*1.03,.08,d*1.03,0x111730);
    boxes(x,h+.084,z,w*.91,.01,d*.91,bright);
    boxes(x,h+.18,z,w*.81,.17,d*.78,0x141631);
    const mast=.28+rand()*.89;
    boxes(x,h+.18+mast*.5,z,.016,mast,.016,0x1a1a38);
    boxes(x,h+.18+mast,z,.048,.045,.048,0xff7566);
    halos(x,h+.18+mast,z,.55,.55,1,0xff303b);
    if(w>.87){
      boxes(x-w*.29,h+.34,z+.1,.22,.31,.31,0x20213a);
      boxes(x+w*.12,h+.28,z,.26,.21,.3,0x171c34);
      halos(x,h+.1,z+d*.52,w*1.25,.42,1,bright);
    }
  }
  for(const sign of [-1,1]){
    for(let row=0;row<12;row++){
      const z=-6-row*2.85;
      for(let i=0;i<7;i++){
        const w=.78+rand()*.94,x=sign*(.87+i*2.05+rand()*.76);
        const h=rand()*3.65-3.9+.24*Math.abs(x)-Math.abs(z)*.09;
        tower(x,z,w,1.3+rand()*.98,h);
      }
    }
  }
  tower(-1.99,-2.53,1.15,1.23,1.07);
  tower(2.23,-4.95,1.27,1.45,.53);
  tower(1.99,-1.51,.95,.85,-.49);
  tower(-1.35,-6.6,.88,1.1,-1.94);
  tower(4.11,-9.1,1.52,1.62,1.67);
  const traffic=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),100);
  traffic.frustumCulled=false;scene.add(traffic);
  const move=new T.Object3D(),lanes=[];
  for(let i=0;i<100;i++){
    const lane=i%7,z=-3.9-lane*1.1;
    lanes.push([rand()*16-8,-1.15+lane*.29,z,(lane%2?-1:1)*(.28+lane*.036)]);
    traffic.setColorAt(i,new T.Color(i%2?0xffc677:0x98faff));
  }
  move.scale.set(.084,.009,.012);
  return t=>{
    for(let i=0;i<100;i++){
      const [start,y,z,speed]=lanes[i];
      const x=T.MathUtils.euclideanModulo(start+t*speed+8,16)-8;
      move.position.set(x,y+x*.074,z);move.rotation.z=.074;move.updateMatrix();
      traffic.setMatrixAt(i,move.matrix);
    }
    traffic.instanceMatrix.needsUpdate=true;
  };
}

function fuji(scene,texture){
  const sky=horizon(scene,texture,true);
  const rand=rng(778);
  const wood=new T.MeshLambertMaterial();
  const beam=batch(scene,new T.BoxGeometry(),wood,510);
  const pillar=batch(scene,new T.CylinderGeometry(1,1,1,20),wood,40);
  const lamps=sprites(scene,210);
  const lit=batch(scene,new T.BoxGeometry(),new T.MeshBasicMaterial(),620);
  const sun=new T.DirectionalLight(0xffb28c,2.72);
  sun.position.set(1.5,3,-2.5);scene.add(sun,new T.AmbientLight(0xffc1ca,1.33));
  const cx=.67, z=-6.5,water=-1.13;
  const red=0xb32f26,deep=0x26162a,gilt=0xf5bd60;
  for(const sign of [-1,1]){
    let x=cx+sign*.98;
    pillar(x,.04,z,.095,2.38,.095,red,0,0,sign*.035);
    pillar(x+sign*.034,water+.24,z,.124,.49,.124,deep);
    for(let i=0;i<3;i++)pillar(x+sign*.031,water+.41+i*.057,z,.127,.016,.127,i===1?deep:gilt);
    pillar(x-sign*.033,1.12,z,.151,.069,.151,deep);
    beam(x-sign*.03,1.19,z,.4,.1,.355,red);
    for(let n=0;n<2;n++){
      const f=z+(n===0?.43:-.43);
      pillar(x+sign*.03,-.7,f,.063,.86,.063,red);
      pillar(x+sign*.03,-.93,f,.078,.4,.078,deep);
      pillar(x+sign*.03,-.25,f,.086,.06,.086,deep);
    }
    beam(x+sign*.02,-.39,z,.109,.106,1.39,red);
    beam(x,.68,z,.31,.22,.205,red);
  }
  beam(cx,.69,z,2.85,.146,.16,red);
  beam(cx,.97,z,.187,.55,.14,red);
  beam(cx,.95,z+.09,.29,.48,.055,gilt);
  beam(cx,.95,z+.13,.256,.439,.035,deep);
  for(let j=0;j<3;j++)lit(cx,.855+j*.09,z+.156,.04,.04,.021,gilt,0,0,.785);
  for(let j=-19;j<=19;j++){
    const u=j/19;
    const rise=.16*Math.pow(u,4),angle=.383*u*u*u;
    beam(cx+u*1.73,1.26+rise,z,.107,.132,.32,red,0,0,angle);
    beam(cx+u*1.73,1.348+rise,z,.106,.05,.369,0xff863e,0,0,angle);
    beam(cx+u*1.73,1.444+rise,z,.108,.145,.49,deep,0,0,angle);
    beam(cx+u*1.73,1.528+rise,z,.105,.028,.51,0x563146,0,0,angle);
  }
  for(let i=0;i<34;i++){
    const u=-1+i/16.5;
    beam(cx+u*.922,.266+.25*u*u,z,.064,.025,.03,gilt,0,0,.54*u);
    if(i%5===2) {
      for(let k=0;k<3;k++)lit(cx+u*.922+(k%2)*.02,.234+.25*u*u-.044*k,z,.038,.065,.01,0xffebd7,0,0,k%2?.45:-.45);
    }
  }
  // Reflected columns and crossbeams below the waterline, broken into ripples.
  const mirror=new T.MeshBasicMaterial({transparent:true,opacity:.48});
  const refl=batch(scene,new T.BoxGeometry(),mirror,340);
  for(let i=0;i<144;i++){
    const y=water-.018*i;
    const jitter=.078*(rand()-.5);
    for(const sign of [-1,1]){
      refl(cx+sign*(1.01-.00063*i)+jitter,y,z,.155+rand()*.119,.006+rand()*.01,.02,i<25?deep:0x5f223f);
    }
    if(i>96&&i<106 || i>129)refl(cx+jitter,y,z,2.7+rand()*.5,.009,.02,0x692249);
  }
  for(let i=0;i<27;i++){
    const d=i===0?2.25:i===1?3.18:rand()*17+3.2;
    const x=i===0?-1.36:i===1?1.93:(rand()-.5)*(4+d*.65);
    if(i>1 && Math.abs(x)<1.55)continue;
    const w=.17+rand()*.16;
    beam(x,water,-d,w*1.26,.061,w*1.26,deep);
    lit(x,water+w*.57,-d,w,w,w,0xffb159);
    for(const a of [-1,1]){
      for(const b of [-1,1])beam(x+a*w*.5,water+w*.56,-d+b*w*.5,.012,w,.012,deep);
    }
    beam(x,water+w*1.1,-d,w*1.06,.024,w*1.06,deep);
    lamps(x,water+w*.55,-d+w*.59,w*4,w*4,1,0xff7631);
    lamps(x,water+w*.52,-d+w*.57,w*1.46,w*1.38,1,0xffe78c);
    lamps(x,water-w*.58,-d,w*1.76,w*2.6,1,0xcd571e);
    for(let j=0;j<13;j++)lit(x+(rand()-.5)*.085,water-w*.117*j-.06,-d,w*(.34+rand()*.72),.007,.016,0xff9656);
  }
  const twigs=batch(scene,new T.CylinderGeometry(.66,1,1,7),new T.MeshBasicMaterial(),700);
  const blooms=batch(scene,new T.IcosahedronGeometry(1,0),new T.MeshLambertMaterial(),8800);
  const palette=[0xc74468,0xff759e,0xff95ac,0xf491b1,0xffc4be,0xffdada];
  function branch(x,y,z,a,len,w,level) {
    const u=Math.cos(a)*len,v=Math.sin(a)*len;
    twigs(x+u*.5,y+v*.5,z,w,len+.025,w,0x33192d,0,0,a-PI/2);
    if(level<3) for(let i=0;i<24;i++){
      const f=rand(),size=.012+rand()*.022;
      blooms(x+u*f+(rand()-.5)*.18,y+v*f+(rand()-.5)*.18,z+(rand()-.5)*.18,
        size,size*.84,size,palette[Math.floor(rand()*palette.length)],rand(),rand(),rand());
    }
    if(level>0){
      branch(x+u,y+v,z-.02,a+rand()*.9-.35,len*.76,w*.65,level-1);
      branch(x+u*.77,y+v*.77,z+.012,a-rand()*1.36+.36,len*.62,w*.57,level-1);
    }
  }
  branch(-2.56,.87,-.9,.65,.66,.065,6);
  branch(-2.42,1.64,-.71,-.32,.62,.041,5);
  branch(3.18,1.06,-1.3,2.73,.72,.058,6);
  const petals=batch(scene,new T.SphereGeometry(1,6,4),new T.MeshBasicMaterial(),122);
  for(let i=0;i<122;i++)petals(rand()*8-4,rand()*4-2,-rand()*8-.45,.022,.009,.003,
    0xffb5bb,rand()*5,rand()*3,rand()*6);
  const dustMotes=dust(scene,255,0xffb768,441);
  return t=>{
    sky.value=t;
    petals.group.position.set(.23*Math.sin(t*.23),.26*Math.cos(t*.37),.19*Math.sin(t*.18));
    petals.group.rotation.z=.14*Math.sin(t*.18);
    dustMotes.rotation.z=.03*t;
    refl.group.position.x=Math.sin(t*1.4)*.028;
  };
}

function ocean(scene,texture){
  horizon(scene,texture);
  const rand=rng(198);
  const shared={value:0};
  const live=[];
  const bells=new T.SphereGeometry(1,64,32,0,TAU,0,PI*.535);
  const bellShader=`
    uniform float t; uniform vec3 tint;
    void main(){
      vec3 eye=normalize(cameraPosition-P);
      float edge=pow(1.-abs(dot(normalize(N),eye)),2.4);
      float a=v.x*6.283185;
      float spoke=pow(.5+.5*cos(a*19.+.46*sin(v.y*12.)),19.);
      float filigree=pow(.5+.5*sin(v.y*54.+sin(a*22.)*3.),8.);
      float ring=exp(-abs(v.y-.059-.024*sin(a*14.))*82.);
      float center=exp(-v.y*4.);
      float intensity=.11+.71*edge+spoke*.36+filigree*center*.32+1.25*ring;
      float speck=fract(sin(dot(floor(v*vec2(412.,123.)),vec2(39.13,147.34)))*4510.);
      intensity+=step(.984,speck)*.32;
      gl_FragColor=vec4(mix(tint,vec3(.78,.97,1.),edge*.8+ring*.43),intensity);
    }`;
  const tendrils=new T.BufferGeometry();
  const pos=[],uv=[],index=[];
  for(let j=0;j<49;j++){
    const a=j*TAU/49;
    const radius=j<10?.08+rand()*.4:.86+rand()*.11;
    const length=j<10?1.4+rand()*1.25:.89+rand()*2.92;
    const width=j<10?.12:.009+rand()*.009;
    for(let n=0;n<=52;n++){
      const f=n/52;
      const p=pos.length/3;
      const b=a+Math.sin(4*f+j)*f*.26;
      for(const k of [-1,1]){
        const r=radius*(1-f*.63);
        pos.push(r*Math.cos(b),-length*f,r*Math.sin(b));
        uv.push(k*width*(1-f*.86),f);
      }
      if(n<52)index.push(p,p+1,p+2,p+1,p+2,p+3);
    }
  }
  tendrils.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  tendrils.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  tendrils.setIndex(index);
  const translucent={side:T.DoubleSide,transparent:true,depthWrite:false,blending:T.AdditiveBlending,forceSinglePass:true};
  const light=sprites(scene,30);
  for(const [x,y,z,size,color] of [
    [-.63,.43,-3.35,.55,0x68d8ff],[1.45,-.22,-1.68,.33,0xf890df],
    [.81,.98,-7.7,.43,0xa69cff],[-2.9,-.06,-7.2,.32,0x639cfe],
    [2.37,.34,-5.4,.25,0x6bf8f5],[-1.76,1.15,-1.1,.23,0xdd93fd],
    [-.38,1.3,-11.2,.37,0x6298ff],[.28,-.76,-10.2,.36,0x8b97ff]]){
    const node=new T.Group();scene.add(node);
    node.scale.setScalar(size);node.position.set(x,y,z);
    node.rotation.z=rand()*.59-.3;
    const uniforms={t:shared,tint:{value:new T.Color(color)},seed:{value:rand()*7}};
    const shell=mesh(node,bells,shader(bellShader,uniforms,{...translucent,vertexShader:`
      varying vec2 v;varying vec3 P,N;
      uniform float t,seed;
      void main(){
        v=uv;
        vec3 p=position;float a=v.x*6.283185;
        p.y*=.76;
        p.y+=.044*cos(a*14.)*pow(1.-v.y,4.);
        p.xz*=1.+.036*cos(a*14.)*(1.-v.y)+.07*sin(t*1.52+seed-v.y*2.);
        N=mat3(modelMatrix)*normal;
        vec4 q=modelMatrix*vec4(p,1.);P=q.xyz;
        gl_Position=projectionMatrix*viewMatrix*q;
      }`}));
    mesh(node,tendrils,shader(`
      uniform vec3 tint;
      void main(){
        float strand=step(.037,abs(v.x));
        float light=mix(.59,.19+.1*sin(v.y*64.),strand);
        gl_FragColor=vec4(tint+vec3(.13,.08,.08),light*pow(1.-v.y,1.24));
      }`,uniforms,{...translucent,vertexShader:`
        varying vec2 v; varying vec3 P,N;uniform float t,seed;
        void main(){
          v=uv;vec3 p=position; float f=v.y, a=t*1.52+seed;
          float thick=step(.037,abs(v.x));
          p.xz*=1.+.065*sin(a+f*5.);
          p.x+=v.x+f*(.35*sin(f*5.-a*.48)+.31*sin(f*7.+seed));
          p.x+=.068*thick*sin(f*31.-a+position.z*17.);
          p.z+=.24*f*cos(f*8.+a*.46+position.x);
          p.y-=.02;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`}));
    live.push({node,x,y,phase:uniforms.seed.value});
    light(x,y,z-.14,size*4.5,size*3,1,new T.Color(color).multiplyScalar(.28));
  }
  const fishes=new T.BufferGeometry();
  fishes.setAttribute('position',new T.Float32BufferAttribute([
    1,0,0,-.17,.31,0,-.68,0,0, 1,0,0,-.68,0,0,-.17,-.24,0,
    -.59,0,0,-1,.29,0,-1,-.29,0, -.45,.18,0,-.14,.46,0,.16,.12,0],3));
  const school=batch(scene,fishes,new T.MeshBasicMaterial({side:T.DoubleSide}),120);
  for(let i=0;i<120;i++){
    const x=rand()*7-2.1,s=.045+.082*rand();
    school(x,.37*x-1.9+.65*(rand()+rand()-.9),-9-rand()*6,s,s,s,
      rand()>.5?0x064472:0x085083,0,rand()*.54,.17+rand()*.45);
  }
  const motes=dust(scene,1100,0x74f6ff,691,3.9);
  return t=>{
    shared.value=t;
    for(const {node,x,y,phase} of live){
      node.position.y=y+.11*Math.sin(.52*t+phase)+.035*Math.cos(t*1.52+phase);
      node.position.x=x+.09*Math.sin(.34*t+phase);
      node.rotation.z=.24*Math.cos(.23*t+phase);
    }
    school.group.position.set(Math.sin(t*.105)*1.42,Math.sin(t*.105)*.41,0);
    motes.rotation.z=.021*t;
  };
}

export function createPlace(scene,id,map) {
  return {portal,city,fuji,ocean}[id](scene,map);
}

