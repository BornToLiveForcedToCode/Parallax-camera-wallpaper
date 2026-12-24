// Short-range correspondence on a downsampled upper face. No eye positions
// are fabricated when the main detector loses the eyes during a deep nod.
const W=192,H=144,r=4,area=(2*r+1)**2;
const median=a=>a.sort((x,y)=>x-y)[a.length>>1];

export function patch(gray,x,y){
  if(x<r||x>=W-r||y<r||y>=H-r)return null;
  const values=new Float32Array(area);
  let sum=0,sq=0,i=0;
  for(let v=y-r;v<=y+r;v++)for(let u=x-r;u<=x+r;u++){
    const n=gray[v*W+u];values[i++]=n;sum+=n;sq+=n*n;
  }
  const norm=Math.sqrt(Math.max(0,sq-sum*sum/area));
  if(norm<area**.5*6)return null;
  for(let i=0;i<area;i++)values[i]=(values[i]-sum/area)/norm;
  return {x,y,values};
}

function score(gray,x,y,template){
  let sum=0,sq=0,m=0,i=0;
  for(let v=y-r;v<=y+r;v++)for(let u=x-r;u<=x+r;u++){
    const n=gray[v*W+u];sum+=n;sq+=n*n;m+=n*template[i++];
  }
  const variance=sq-sum*sum/area;
  return variance<area*25?0:m/Math.sqrt(variance);
}

export class NodBridge {
  constructor(){this.gray=new Uint8Array(W*H);this.clear();}
  clear(){this.ref=null;this.anchors=[];this.gray.fill(0);}
  read(frame){
    this.ctx??=new OffscreenCanvas(W,H).getContext('2d',{willReadFrequently:true});
    this.ctx.drawImage(frame,0,0,W,H);
    const pixels=this.ctx.getImageData(0,0,W,H).data;
    this.ctx.clearRect(0,0,W,H);
    for(let i=0;i<this.gray.length;i++)this.gray[i]=pixels[4*i+1];
  }
  observe(frame,points,sample,time,base){
    const angle=sample.pitch-(base?.pitch||0);
    const dropping=base && base.y-sample.y>.18*base.span;
    if(!base || sample.side>.48 || (angle<.095 && !dropping && sample.pitch<.38)){
      if(this.ref)this.clear();
      return;
    }
    this.read(frame);
    const anchors=[70,105,107,336,334,300,168,6,33,263,10,1].map(index=>
      patch(this.gray,Math.round(points[index].x*W),Math.round(points[index].y*H))).filter(Boolean);
    this.gray.fill(0);
    this.seed(sample,time,anchors);
  }
  seed(sample,time,anchors){
    this.ref=sample;this.start=this.last=time;this.anchors=anchors;
    this.dx=this.dy=0;
  }
  recover(frame,time){
    if(!this.ref)return null;
    if(time-this.last>430 || time-this.start>4200){this.clear();return null;}
    this.read(frame);
    const result=this.follow(time,frame.width,frame.height);
    this.gray.fill(0);
    return result;
  }
  follow(time,w,h){
    const hits=[];
    for(const p of this.anchors){
      let best=.78,match;
      const x0=Math.round(p.x+this.dx),y0=Math.round(p.y+this.dy);
      for(let y=Math.max(r,y0-8);y<=Math.min(H-r-1,y0+8);y++){
        for(let x=Math.max(r,x0-6);x<=Math.min(W-r-1,x0+6);x++){
          const s=score(this.gray,x,y,p.values)-.0009*((x-x0)**2+(y-y0)**2);
          if(s>best){best=s;match={x:x-p.x,y:y-p.y,px:p.x,py:p.y};}
        }
      }
      if(match)hits.push(match);
    }
    if(hits.length<4)return null;
    const dx=median(hits.map(m=>m.x)),dy=median(hits.map(m=>m.y));
    const good=hits.filter(m=>Math.abs(m.x-dx)<=2&&Math.abs(m.y-dy)<=2);
    if(good.length<4 || !good.some(a=>good.some(b=>Math.hypot(a.px-b.px,a.py-b.py)>10)))return null;
    this.dx=good.reduce((s,m)=>s+m.x,0)/good.length;
    this.dy=good.reduce((s,m)=>s+m.y,0)/good.length;
    this.last=time;
    return {...this.ref,x:this.ref.x-this.dx*w/W,y:this.ref.y-this.dy*h/H,nod:true};
  }
}
