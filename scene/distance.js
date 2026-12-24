// In a fixed camera mode, apparent size is inversely proportional to
// distance. Only one combined scale in pixel-centimetres is retained.
const mid=a=>{a=[...a].sort((x,y)=>x-y);return (a[a.length>>1]+a[(a.length-1)>>1])*.5};
export function faceSize(widths){
  if(!widths || widths.length!==4 || !widths.every(x=>Number.isFinite(x)&&x>0))return NaN;
  // Average the eye, outer canthus, temple and face spans at similar weights.
  return (widths[0]+widths[1]*.66+widths[2]*.46+widths[3]*.36)*.25;
}
export function sourceKey(settings,w,h){
  const id=settings.deviceId;
  if(!id || !(w>0 && h>0))return '';
  return [id,w,h,settings.zoom??1,settings.resizeMode??''].join('/');
}
export function validScale(value){
  return value && typeof value.source==='string' && !!value.source &&
    Number.isFinite(value.gain) && value.gain>0 && value.gain<1e6 &&
    Number.isFinite(value.cm) && value.cm>=30 && value.cm<=150;
}
export function activeGain(value,source,enabled){
  return enabled && validScale(value) && value.source===source ? value.gain : 0;
}
export function measureReference(gain,widths){
  const estimate=gain/faceSize(widths);
  return Number.isFinite(estimate)&&estimate>0 ? Math.max(25,Math.min(160,estimate)) : null;
}
export class RangeCapture {
  constructor(cm){
    if(!Number.isFinite(cm)||cm<30||cm>150)throw RangeError('30–150 cm');
    this.cm=cm;
    this.samples=[];
  }
  push(face,time){
    const points=this.samples;
    const size=faceSize(face?.widths);
    if(!Number.isFinite(size) || face.profile || face.nod || Math.abs(face.turn)>.28 ||
       !Number.isFinite(face.turn+face.pitch+face.x+face.y) || Math.abs(face.pitch)>.57){
      points.length=0;
      return {progress:0,hint:'Посмотрите прямо в камеру'};
    }
    if(points.length && time-points.at(-1).time>350)points.length=0;
    points.push({time,size,x:face.x,y:face.y,pitch:face.pitch});
    while(points.length>15 && time-points[1].time>=1500)points.shift();
    const progress=Math.min(1,points.length/15,(time-points[0].time)/1500);
    if(progress<1)return {progress,hint:'Сохраняйте положение'};
    const span=k=>{
      const a=points.map(p=>p[k]).sort((a,b)=>a-b);
      const cut=Math.floor(a.length*.1);
      return a[a.length-1-cut]-a[cut];
    };
    const meanSize=mid(points.map(p=>p.size));
    const spread=span('size')/meanSize;
    if(spread>.038 || span('pitch')>.12 || Math.hypot(span('x'),span('y'))>.14*meanSize){
      points.splice(0,Math.ceil(points.length*.5));
      return {progress:.45,hint:'Голова движется. Замрите на пару секунд'};
    }
    return {progress:1,gain:meanSize*this.cm,count:points.length,spread};
  }
}
