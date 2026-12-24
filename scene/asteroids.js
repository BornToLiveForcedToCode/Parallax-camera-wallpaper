import * as T from './lib/three.module.min.js';
import { SimplexNoise } from './lib/SimplexNoise.js';
function randomStream(seed) {
  return () => ((seed = (Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
}
function prepare() {
  const rnd = randomStream(71492);
  const noise = new SimplexNoise({random:rnd});
  function shape(detail, rough) {
    const g=new T.IcosahedronGeometry(1,detail);
    const p=g.attributes.position;
    const colors=[];
    const seed=rnd()*50;
    const point=new T.Vector3();
    for(let i=0;i<p.count;i++) {
      point.fromBufferAttribute(p,i);
      const f=k=>noise.noise3d(point.x*k+seed,point.y*k,point.z*k);
      const v=.202*f(.78)+.089*f(1.45)+.038*f(3.4)+.016*f(7.3)+.007*f(14)+.004*f(28);
      const m=(.62+.22*f(8)+.16*f(16)+.19*f(38)+v*.57);
      colors.push(m,m,m);
      point.multiplyScalar(1+v*rough);
      p.setXYZ(i,point.x,point.y,point.z);
    }
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    g.computeVertexNormals();
    return {position:p.array,normal:g.attributes.normal.array,color:g.attributes.color.array};
  }
  const objects=[
    [-1.27,-.55,-.98,.182,1.20],[-1.04,-.69,-1.6,.044,.85],[-.88,-.46,-2.5,.067,1.3],
    [1.39,.61,-1.25,.102,1.2],[1.15,.49,-2.1,.052,.9],[1.56,-.38,-.68,.073,1.4],
    [.97,-.58,-2.8,.078,.016],[-.59,.56,-3.7,.048,.01],
    [-1.33,.18,-3.3,.047,1.3],[.55,.8,-1.54,.029,1.1]
  ];
  const large=objects.map(([x,y,z,r,k])=>{
    const geometry=shape(r>.09?40:21,k);
    const angles=[rnd()*3,rnd()*3,rnd()*3],speed=rnd()*.024+.005;
    return {x,y,z,r,k,geometry,angles,speed};
  });
  const small=[];
  for(let i=0;i<4;i++){
    const geometry=shape(2,1.18);
    const poses=new Float32Array(70*16),obj=new T.Object3D();
    for(let j=0;j<70;j++){
      const x=rnd()*4.2-2.1;
      const y=(i===0?.25*x+.52:i===1?.28*x-.69:-.48+.20*x)+(rnd()+rnd()+rnd()-1.5)*.33;
      const z=-1.2-rnd()*8.4;
      const scl=(5.57-z)/5.57;
      const radius=(.0016+Math.pow(rnd(),6)*.016)*scl*(.45+Math.min(1.,Math.abs(x)));
      obj.position.set(x*scl,y*scl,z);
      obj.scale.set(radius*1.3,radius,radius*.86);
      obj.rotation.set(rnd()*6,rnd()*6,rnd()*6);
      obj.updateMatrix();obj.matrix.toArray(poses,j*16);
    }
    small.push({geometry,poses});
  }
  return {large,small};
}
const data=prepare();
const transfer=[...data.large,...data.small].flatMap(({geometry})=>Object.values(geometry).map(v=>v.buffer));
postMessage(data,transfer);
