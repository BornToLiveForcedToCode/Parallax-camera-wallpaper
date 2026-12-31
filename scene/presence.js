export const idleMs=10000, modelMs=60000;
export const centerAfterMs=5*60*1000;

// A single uninterrupted period behind another window. Repeated "hide"
// events don't prolong it. Check again on reveal if timers were throttled.
export class CoveredInterval {
  constructor(){this.since=null;this.done=false;}
  update(now,hidden,returnEarly=false){
    if(hidden && this.since===null)this.since=now;
    const due=this.since!==null && !this.done && (returnEarly || now-this.since>=centerAfterMs);
    if(due)this.done=true;
    if(!hidden){this.since=null;this.done=false;}
    return due;
  }
}
// One request per transition. Count probe time only after video starts.
export class Presence {
  constructor(){this.reset();}
  reset(){
    this.sleeping=false;
    this.probe=false;
    this.hiddenAt=this.since=null;
    this.next=Infinity;
  }
  tick(now,enabled,hidden,running,seen,input=false){
    if(!enabled){
      const resume=this.sleeping;
      this.reset();
      return resume?'start':null;
    }
    if(hidden){
      this.hiddenAt??=now;
      this.since=null;
      if(!this.sleeping && now-this.hiddenAt>=idleMs)return this.sleep(now);
      return null;
    }
    const revealed=this.hiddenAt!==null;
    this.hiddenAt=null;
    if(revealed)this.probe=false;
    if(this.sleeping){
      if(!input && !revealed && now<this.next)return null;
      this.sleeping=false;
      this.probe=!input && !revealed;
      this.since=null;
      return 'start';
    }
    if(!running || seen){
      this.since=null;
      if(seen)this.probe=false;
      return null;
    }
    this.since??=now;
    if(now-this.since>=(this.probe?3000:idleMs))return this.sleep(now);
    return null;
  }
  sleep(now){
    this.sleeping=true;
    this.next=now+60000;
    return 'stop';
  }
}
