// Measured in camera pixels. Signed turn is the sine of the estimated yaw.
export function landmarks(points,w,h){
  const p=i=>[points[i].x*w,points[i].y*h,points[i].z*w];
  const mid=(a,b)=>a.map((n,i)=>(n+b[i])*.5);
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
  const left=mid(p(33),p(133)),right=mid(p(362),p(263));
  const a=p(127),b=p(356),top=p(10),chin=p(152);
  const span=dist(left,right),cheeks=dist(a,b);
  const widths=[span,dist(p(33),p(263)),cheeks,dist(top,chin)];
  if(span<=12||span>=w*.65||!widths.every(n=>Number.isFinite(n)&&n>9))return null;
  const turn=.35*(right[2]-left[2])/span+.65*(b[2]-a[2])/cheeks;
  const side=Math.max(0,Math.min(1,(Math.abs(turn)-.36)/.5));
  const center=mid(left,right);
  if(side>0){
    // Reconstruct the midpoint from the nearer eye and the temple axis.
    // Limit corrections when the hidden eye jumps behind the nose.
    const sign=turn>0?1:-1,near=sign>0?left:right;
    for(let i=0;i<2;i++){
      const axis=(b[i]-a[i])/cheeks;
      const estimate=near[i]+sign*axis*.5*span;
      const delta=Math.max(-.2*span,Math.min(.2*span,estimate-center[i]));
      center[i]+=side*.82*delta;
    }
  }
  const x=w*.5-center[0],y=h*.5-center[1];
  const vertical=[widths[3],dist(top,p(2)),dist(p(168),chin)];
  if(!Number.isFinite(x+y+turn)||!vertical.every(n=>Number.isFinite(n)&&n>5))return null;
  // Positive when the chin recedes relative to the forehead. The temple
  // baselines remain useful when the eyelids obscure the iris.
  const pitch=Math.atan2(chin[2]-top[2],Math.hypot(chin[0]-top[0],chin[1]-top[1]));
  const upper=[cheeks,dist(p(54),p(284)),dist(p(234),p(454)),dist(p(103),p(332)),widths[1]];
  if(!upper.every(n=>Number.isFinite(n)&&n>8))return null;
  return {x,y,widths,vertical,turn,side,pitch,upper};
}
