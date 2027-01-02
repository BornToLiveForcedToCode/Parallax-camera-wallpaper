import * as T from './lib/three.module.min.js';

// Per-particle seeds never change. Only time, viewpoint and the active
// instance count are updated per frame, with no CPU particle simulation.
const vertex=`
attribute vec4 seed;
uniform float clock,aspect;
uniform vec2 shift;
varying vec2 p;
varying float opacity;
void main(){
  float z=seed.z, t=clock*(.75+.5*seed.w);
  vec2 center=seed.xy;
  float angle=0.;
  vec2 size;
  opacity=.42+.55*z;
  #if TYPE == 0
    center.y-=t*(.063+.15*z);
    center.x+=.045*sin(t*.74+seed.x*33.)+t*.021;
    size=vec2(.0016+.0075*z*z);
  #elif TYPE == 1
    center.y-=t*(1.3+1.6*z);
    center.x-=t*(1.3+1.6*z)*.18/aspect;
    angle=-.178;
    size=vec2(.0021+.0011*z,.024+.055*z);
    opacity*=.40;
  #elif TYPE == 2
    center.y=seed.y*.69+t*.012+.02*sin(t*.97+seed.x*20.);
    center.x+=.05*sin(t*.35+seed.y*27.);
    size=vec2(.01+.027*z*z);
    opacity*=.6+.4*sin(t*1.4+seed.x*32.);
  #else
    center.y-=t*(.053+.099*z);
    center.x+=t*.064+.05*sin(t*1.2+seed.x*28.);
    angle=t*1.8+seed.x*36.;
    size=vec2(.004+.018*z*z)*vec2(.32+.54*abs(cos(angle*1.18)),1.);
  #endif
  center=fract(center+shift*(.015-.064*z))*1.16-.08;
  p=uv*2.-1.;
  vec2 xy=position.xy*size;
  float c=cos(angle),s=sin(angle);
  xy=mat2(c,s,-s,c)*xy;
  xy.x/=aspect;
  gl_Position=vec4((center+xy)*2.-1.,0.,1.);
}`;
const fragment=`
varying vec2 p;
varying float opacity;
void main(){
  float d=dot(p,p);
  #if TYPE == 0
    gl_FragColor=vec4(.94,.975,1.,opacity*(1.-smoothstep(.06,1.,d)));
  #elif TYPE == 1
    float a=(1.-abs(p.x))*(.5-.5*p.y)*smoothstep(-1.,-.78,p.y);
    gl_FragColor=vec4(.78,.88,1.,opacity*a);
  #elif TYPE == 2
    float a=(1.-smoothstep(0.,.042,d))+.54*exp(-4.8*d);
    gl_FragColor=vec4(1.,.64+.31*exp(-28.*d),.18,opacity*a);
  #else
    float u=p.x*(1.35+.56*p.y);
    float v=p.y+.17*exp(-abs(p.x)*9.);
    float a=1.-smoothstep(.67,.95,u*u+v*v);
    gl_FragColor=vec4(mix(vec3(1.,.49,.64),vec3(1.,.90,.94),.5+.45*p.y),opacity*a);
  #endif
}`;
const air=`
varying vec2 coord;
uniform float clock,aspect,rays,mist;
uniform vec2 shift;
void main(){
  vec2 uv=coord+shift*.022;
  vec2 rel=vec2((uv.x-.76)*aspect,1.13-uv.y);
  float x=rel.x/rel.y+.42;
  float t=clock*.27;
  float light=0.,fog=0.;
  if(rays>0.){
    float a=.55+.28*sin(13.*x+.51*t)+.17*cos(34.*x-.8*t);
    float b=.66+.24*sin(49.*x+t)+.10*sin(89.*x-.3*t);
    float cone=exp(-1.62*x*x)*smoothstep(.02,.88,uv.y);
    light=rays*(a*b*cone*.76+.26*exp(-1.5*dot(rel,rel)));
  }
  if(mist>0.){
    float q=uv.x*aspect*5.+.55*t;
    float h=uv.y+.047*sin(q)+.018*sin(q*2.73-t);
    fog=mist*(.56*exp(-18.*(h-.32)*(h-.32))+.20*exp(-7.*h*h));
    fog*=.84+.16*sin(q*1.4-t+7.*h);
  }
  float alpha=fog+light*(1.-fog);
  gl_FragColor=vec4(vec3(.79,.86,.96)*fog+vec3(1.,.88,.59)*light*(1.-fog),alpha);
}`;
export function weather(scene){
  const quad=new T.PlaneGeometry(1,1);
  const uniforms={clock:{value:0},aspect:{value:1},shift:{value:new T.Vector2()},mist:{value:0},rays:{value:0}};
  function create(geometry,order,settings){
    const material=new T.ShaderMaterial({uniforms,depthWrite:false,depthTest:false,transparent:true,...settings});
    const obj=new T.Mesh(geometry,material);
    obj.frustumCulled=false;
    obj.visible=false;obj.renderOrder=order;
    scene.add(obj);
    return obj;
  }
  const haze=create(quad,20,{premultipliedAlpha:true,fragmentShader:air,vertexShader:`
    varying vec2 coord;
    void main(){coord=uv;gl_Position=vec4(position.xy*2.,0.,1.);}`});
  let state=87;
  const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
  const particles=['snow','rain','lights','petals'].map((key,i)=>{
    const count=[1200,1450,180,210][i];
    const g=new T.InstancedBufferGeometry();
    g.setIndex(quad.index);
    for(const key of ['position','uv'])g.setAttribute(key,quad.attributes[key]);
    g.setAttribute('seed',new T.InstancedBufferAttribute(Float32Array.from({length:count*4},rand),4));
    const obj=create(g,21+i,{defines:{TYPE:i},vertexShader:vertex,fragmentShader:fragment,
      blending:i===2?T.AdditiveBlending:T.NormalBlending});
    return {obj,count,key};
  });
  return (time,aspect,view,fx)=>{
    uniforms.clock.value=time;
    uniforms.aspect.value=aspect;
    uniforms.shift.value.set(view.x,-view.y);
    uniforms.rays.value=fx.rays*.01;
    uniforms.mist.value=fx.mist*.01;
    haze.visible=!!(fx.rays||fx.mist);
    for(const {obj,count,key} of particles){
      obj.visible=fx[key]>0;
      obj.geometry.instanceCount=Math.round(count*fx[key]/100);
    }
  };
}
