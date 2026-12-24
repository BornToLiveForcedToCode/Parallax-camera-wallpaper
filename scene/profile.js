// Compact, offline Haar cascade. It runs only on landmark dropouts, near
// the last confirmed face. No second full-frame inference pipeline.
const stride=80, patch=20;
export function classifier(buffer){
  const words=new Float32Array(buffer), bytes=new Int8Array(buffer);
  const tests=[];
  for(let flip=0;flip<2;flip++){
    const corners=new Int16Array(words.length*2);
    let k=0;
    while(k<words.length){
      const count=words[k];k+=2;
      for(let i=0;i<count;i++,k+=9){
        for(let r=k+3;r<k+9;r+=2){
          const j=r*4;
          const w=bytes[j+2],h=bytes[j+3], y=bytes[j+1];
          const x=flip?patch-w-bytes[j]:bytes[j];
          const a=x+y*stride;
          corners[r*2]=a;corners[r*2+1]=a+w;
          corners[r*2+2]=a+h*stride;corners[r*2+3]=a+h*stride+w;
        }
      }
    }
    tests.push(corners);
  }
  return (sum,index,norm,flip)=>{
    const corners=tests[flip];
    let k=0;
    while(k<words.length){
      const count=words[k],threshold=words[k+1];k+=2;
      let score=0;
      for(let i=0;i<count;i++,k+=9){
        let value=0;
        for(let r=k+3;r<k+9;r+=2){
          const weight=bytes[r*4+4];
          if(!weight)break;
          const j=r*2;
          value+=weight*(sum[index+corners[j]]-sum[index+corners[j+1]]
                         -sum[index+corners[j+2]]+sum[index+corners[j+3]]);
        }
        score+=words[k+(value<words[k]*norm?1:2)];
      }
      if(score<threshold-1e-5)return false;
    }
    return true;
  };
}

function integral(pixels,n,sum,sq){
  for(let y=0;y<n;y++){
    let line=0,line2=0;
    for(let x=0;x<n;x++){
      const i=4*(y*n+x), at=(y+1)*stride+x+1;
      const v=(77*pixels[i]+150*pixels[i+1]+29*pixels[i+2])>>8;
      line+=v;line2+=v*v;
      sum[at]=sum[at-stride]+line;sq[at]=sq[at-stride]+line2;
    }
  }
}
function inner(a,i){
  const j=i+stride+1;
  return a[j]+a[j+18*(stride+1)]-a[j+18]-a[j+18*stride];
}
export class ProfileSearch {
  constructor(buffer){
    this.pass=classifier(buffer);
    this.sum=new Uint32Array(stride*stride);
    this.sq=new Uint32Array(stride*stride);
    this.ctx=new OffscreenCanvas(stride,stride).getContext('2d',{willReadFrequently:true});
  }
  locate(frame,ref){
    const {ctx,sum,sq}=this;
    const side=ref.size*2.25, left=ref.x-side/2, top=ref.y-side/2;
    const hits=[];
    for(let n=31;n<=67;n+=Math.round(n*.102)){
      const unit=side/n;
      ctx.clearRect(0,0,n,n);
      ctx.drawImage(frame,left,top,side,side,0,0,n,n);
      integral(ctx.getImageData(0,0,n,n).data,n,sum,sq);
      for(let y=0;y<=n-patch;y++){
        const cy=top+(y+10)*unit;
        if(cy<9*unit || cy>frame.height-9*unit || Math.abs(cy-ref.y)>.44*ref.size)continue;
        for(let x=0;x<=n-patch;x++){
          const cx=left+(x+10)*unit;
          if(cx<9*unit || cx>frame.width-9*unit || Math.abs(cx-ref.x)>.61*ref.size)continue;
          const i=y*stride+x;
          const variance=324*inner(sq,i)-inner(sum,i)**2;
          if(variance<(324*11)**2)continue;
          const norm=Math.sqrt(variance);
          for(let flip=0;flip<2;flip++){
            if(this.pass(sum,i,norm,flip))hits.push({x:cx,y:cy,size:unit*patch,flip});
          }
        }
      }
    }
    ctx.clearRect(0,0,stride,stride);
    sum.fill(0);sq.fill(0);
    let best=null,score=0;
    for(const h of hits){
      let x=0,y=0,s=0,count=0;
      for(const b of hits){
        if(h.flip!==b.flip||Math.abs(h.size-b.size)>h.size*.23||
           Math.abs(h.x-b.x)>h.size*.16||Math.abs(h.y-b.y)>h.size*.16)continue;
        x+=b.x;y+=b.y;s+=b.size;count++;
      }
      if(count<3)continue;
      x/=count;y/=count;s/=count;
      const weight=count/(1+3*Math.hypot(x-ref.x,y-ref.y)/ref.size);
      if(weight>score){score=weight;best={x,y,size:s,flip:h.flip};}
    }
    return best;
  }
}

// Side-view detections give translation but no accurate iris positions.
// Preserve depth and use motion relative to the first reliable profile box.
export class ProfileBridge {
  clear(){this.last=null;this.box=null;this.lastScan=-Infinity;this.origin=null;}
  observe(sample,w,h,time){
    const size=sample.widths[3];
    this.last={x:w/2-sample.x-.19*size*sample.turn,y:h/2-sample.y+.1*size,size,sample,time};
    this.box=this.origin=null;
    this.lastScan=-Infinity;
  }
  recover(search,frame,time){
    const last=this.last;
    if(!last || time-last.time>1700 || time-this.lastScan<78)return null;
    this.lastScan=time;
    const box=search.locate(frame,this.box||last);
    if(!box)return null;
    if(this.box && (box.flip!==this.box.flip ||
       Math.hypot(box.x-this.box.x,box.y-this.box.y)>.34*this.box.size))return null;
    if(!this.box){
      this.origin=box;
      this.box=box;
      // Require a second observation before extending presence.
      return null;
    }
    const prev=this.box;
    this.box={x:.38*prev.x+.62*box.x,y:.38*prev.y+.62*box.y,
              size:.8*prev.size+.2*box.size,flip:box.flip};
    last.time=time;
    return {...last.sample,profile:true,
      x:last.sample.x-(this.box.x-this.origin.x),
      y:last.sample.y-(this.box.y-this.origin.y)};
  }
}
