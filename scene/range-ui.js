import {RangeCapture,validScale} from './distance.js';

const key='v2.9.distance';
const el=id=>document.getElementById(id);
function readScale(){
  try{
    const record=JSON.parse(localStorage.getItem(key));
    if(validScale(record))return record;
  }catch{}
  return null;
}

export function setupDistance(camera,getMode,changeMode,send){
  const dialog=el('rangeDialog'), automatic=el('autoDistance'), cm=el('referenceCm');
  const note=el('rangeNote'), start=el('rangeStart'), cancel=el('rangeCancel');
  const progress=el('rangeProgress'), number=el('rangeNumber');
  let record=readScale(), previous=null, timer, expiry, listTimer, result=false, standalone=false;
  const apply=()=>camera.selectScale(record,record?.enabled===true);
  apply();

  function refresh(){
    const enabled=record?.enabled===true;
    automatic.checked=enabled;
    const mismatch=enabled && camera.running && !camera.options.rangeGain;
    el('manualRow').hidden=enabled && !mismatch;
    const current=camera.head.distance;
    el('rangeState').textContent=!record?'Нужна калибровка':!enabled?'Ручной режим':
      mismatch?'Другая камера или режим. Включён ручной расчёт':
      current!=null?'Сейчас ≈ '+Math.round(current)+' см':'Калибровка по '+record.cm+' см';
  }
  const settings=el('options');
  const observe=()=>{
    clearInterval(listTimer);
    if(settings.open){refresh();listTimer=setInterval(refresh,300);}
  };
  new MutationObserver(observe).observe(settings,{attributes:true,attributeFilter:['open']});
  function persist(next){
    localStorage.setItem(key,JSON.stringify(next));
    record=readScale();
    if(!record || record.gain!==next.gain || record.enabled!==next.enabled)throw Error('storage');
    apply();refresh();
  }
  function release(){
    clearInterval(timer);clearTimeout(expiry);
    camera.onRangeSample=null;
    const mode=previous;
    previous=null;
    if(mode!=null && mode!=='camera' && getMode()==='camera')changeMode(mode);
  }
  function show(once=false){
    if(dialog.open)return;
    standalone=once;result=false;
    cm.value=record?.cm??50;
    el('rangeIntro').hidden=false;el('rangeLive').hidden=true;
    note.textContent='';start.hidden=false;
    start.textContent='Начать с камерой';cancel.textContent='Отмена';
    dialog.showModal();
  }
  function fail(message){
    if(previous===null)return;
    release();
    el('rangeIntro').hidden=false;el('rangeLive').hidden=true;
    note.textContent=message;start.hidden=false;start.textContent='Повторить';
  }
  function begin(){
    if(!cm.reportValidity() || previous!==null)return;
    const reference=cm.valueAsNumber;
    previous=getMode();
    const temp=previous!=='camera';
    let capture=new RangeCapture(reference),first=null,readyAt=null,source;
    start.hidden=true;el('rangeIntro').hidden=true;el('rangeLive').hidden=false;
    number.textContent=reference+' см';progress.value=0;
    note.textContent='Запускаем камеру…';
    expiry=setTimeout(()=>fail('Не удалось собрать устойчивые измерения. Проверьте освещение и повторите.'),26000);
    if(temp || !camera.running)changeMode('camera');
    timer=setInterval(()=>{
      if(!camera.running || readyAt!=null)return;
      source=camera.source;
      if(!source){fail('Камера не сообщила свой идентификатор. Выберите ручной режим.');return;}
      readyAt=performance.now()+3000;
      note.textContent='Сядьте на расстоянии '+reference+' см и смотрите прямо в камеру.';
    },80);
    camera.onRangeSample=(sample,time)=>{
      if(readyAt==null)return;
      if(camera.source!==source){fail('Камера сменилась. Повторите калибровку.');return;}
      if(time<readyAt){number.textContent=Math.ceil((readyAt-time)/1000);return;}
      number.textContent=reference+' см';
      const step=capture.push(sample,time);
      progress.value=(Number(!!first)+step.progress)*.5;
      if(!step.gain){
        note.textContent=(first?'Проверка · ':'Измерение · ')+step.hint;
        return;
      }
      if(!first){
        first=step;capture=new RangeCapture(reference);
        return;
      }
      const check=first.gain/step.gain*reference;
      if(Math.abs(check-reference)>reference*.035){
        fail('Положение изменилось между измерениями. Проверьте расстояние и повторите.');
        return;
      }
      try{persist({source,gain:first.gain,cm:reference,enabled:true});}
      catch{fail('Не удалось сохранить калибровку на компьютере.');return;}
      const track=camera.video.srcObject?.getVideoTracks()[0];
      const resolution=camera.video.videoWidth+'x'+camera.video.videoHeight;
      result=true;
      release();
      progress.value=1;
      number.textContent='≈ '+Math.round(check)+' см';
      note.textContent='Авторасстояние включено. '+(temp?'Камера выключена. ':'')+'Текущую оценку можно посмотреть в F3.';
      cancel.textContent='Готово';
      if(standalone){
        send(['range-ok',reference,check.toFixed(1),first.count,step.count,
          track?.readyState==='ended'?'off':'active',resolution].join(' '));
        setTimeout(()=>{if(dialog.open)dialog.close()},2600);
      }
    };
  }
  start.onclick=begin;
  cancel.onclick=()=>dialog.close();
  dialog.onclose=()=>{
    release();refresh();
    if(standalone)send(result?'range-finish':'range-cancel');
    standalone=false;
  };
  el('rangeSetup').onclick=()=>show();
  automatic.onchange=()=>{
    if(!record || (automatic.checked && camera.running && camera.source!==record.source)){
      refresh();show();return;
    }
    try{persist({...record,enabled:automatic.checked});}
    catch{refresh();el('rangeState').textContent='Не удалось сохранить настройки';}
  };
  refresh();
  return {show,fail};
}
