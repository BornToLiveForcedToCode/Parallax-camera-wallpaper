// Carry fractional intervals forward instead of discarding the remainder on
// every RAF. This keeps non-integral ratios (e.g. 120 on 165 Hz) accurate.
export class Pacer {
  next=0;
  accept(now,fps){
    const step=1000/fps;
    if(this.lastFps!==fps||now-this.next>step*2){this.next=now;this.lastFps=fps;}
    if(now<this.next-.55)return false;
    this.next+=step;
    return true;
  }
}
