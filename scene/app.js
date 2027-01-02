import {makeWorld} from './world.js?v=222';
import {Camera,clamp,EyeFilter} from './tracker.js?v=218';

import {Pacer} from './pacer.js';
import {Presence,CoveredInterval} from './presence.js?v=218';
import {inspector} from './debug.js';
import {setupDistance} from './range-ui.js';
const presence=new Presence();
const coveredInterval=new CoveredInterval();
const $=id=>document.getElementById(id);
const bridge=window.chrome?.webview;
const send=msg=>bridge?.postMessage(msg);
const canvas=$('space');
let editing=false,editor;
let mode='mouse', desktop=window.location?.search.includes('desktop=1')??false, full=false, minimized=false;
const restored=window.orbitaView;
let waitingForMouse=!!restored,parked=false,poseGeneration=0;
let mouse={x:0,y:0,z:0}, eye=restored??{x:0,y:0,z:0}, clock=0, last=0, toastTimer=0;
const defaults={depth:100,motion:true,reverse:false,eco:true,idleView:0,returnView:0,adaptive:true,smooth:1,stability:1,fps:165,quality:2.304,diagonal:16,distance:60,ipd:63,
  fun:false,funVolume:30};
const eyeFilter=new EyeFilter();
// Independent of the detector's neutral pose and the next animation tick.
const presented={...eye};
function draw(){
  if(!canvas.clientWidth || !canvas.clientHeight)return;
  render(clock,eye,options);
  Object.assign(presented,eye);
}
function freezeView(){
  Object.assign(eye,presented);
  eyeFilter.hold(true);
  saveView();
}
const options={...defaults};
for (const [key,defaultValue] of Object.entries(defaults)) {
  const field=$(key);
  const pref=(key==='smooth'||key==='stability'?'v2.1.':'v2.')+key;
  const saved=localStorage.getItem(pref);
  const check=typeof defaultValue==='boolean';
  if(check) field.checked=saved===null?defaultValue:saved==='true';
  else {
    field.value=saved??defaultValue;
    if(!field.value)field.value=defaultValue;
  }
  const refresh=()=>{
    options[key]=check?field.checked:Number(field.value);
    if(key==='fun')$('funControls').hidden=!options.fun;
    if(key==='funVolume'){
      $('funLevel').textContent=options.funVolume+' %';
      field.style.setProperty('--progress',options.funVolume+'%');
    }
    if(key==='returnView'){
      $('returnHint').textContent=options.returnView===1
        ?'Как только окна полностью закрывают обои, сцена возвращается в центр.'
        :'Ракурс сохраняется, пока обои полностью закрыты. Через 5 минут сцена вернётся в центр.';
      send(options.returnView===1?'return:center':'return:last');
    }
    if(key==='depth') {
      $('value').textContent=options.depth+' %';
      field.style.setProperty('--progress',options.depth/1.8+'%');
    }
  };
  refresh();
  field.oninput=()=>{
    if(field.type==='number' && (!field.value||!field.validity.valid))return;
    refresh();localStorage.setItem(pref,String(options[key]));
    if(key==='returnView' && minimized)checkCovered(performance.now(),true);
  };
  field.onchange=()=>{
    if(field.type==='number')field.value=options[key];
    if(['diagonal','distance','quality'].includes(key)){frameGeneration++;scheduleBackdrop();}
  };
}
function toast(text,ms=3400){
  clearTimeout(toastTimer);
  $('toast').textContent=text;$('toast').hidden=false;
  toastTimer=setTimeout(()=>$('toast').hidden=true,ms);
}
const camera=new Camera(error=>{
  if(suspended || mode!=='camera')return;
  if(performance.now()<retryUntil && ['NotReadableError','NotFoundError','AbortError'].includes(error)){
    camera.stop();
    presence.reset();
    presence.sleeping=true;presence.next=performance.now()+1000;
    status();return;
  }
  const reason={
    NotAllowedError:'Доступ к камере запрещён. Проверьте разрешения камеры в параметрах Windows.',
    NotReadableError:'Камера недоступна. Проверьте подключение и закройте другие программы с видео.',
    NotFoundError:'Камера не найдена. Подключите её и попробуйте снова.'
  }[error] || 'Не удалось запустить трекинг. Проверьте камеру и файлы в папке scene.';
  distancePanel.fail(reason);
  changeMode('off');
  toast(reason,6600);
  if(desktop)send('camera-error');
},options);
const debug=inspector(camera,options);
const distancePanel=setupDistance(camera,()=>mode,changeMode,send);
let oldStatus='',suspended=false,retryUntil=0,lastRestart=-Infinity;
function status(){
  const s=mode==='camera'?(presence.sleeping?'sleep':camera.running?camera.head.status:'starting'):mode;
  const state=s==='found' && camera.head.nod?'nod':s==='found' && camera.head.profile?'profile':camera.head.stable?'steady':s;
  if(oldStatus===state)return;
  oldStatus=state;
  $('status').textContent={off:'Камера выключена',mouse:'Двигайте мышью над сценой',demo:'Автоматический обзор',starting:'Запуск камеры…',
    sleep:'Камера спит · подвигайте мышью',steady:'Ракурс зафиксирован',nod:'Наклон · оценка положения',profile:'Профиль · оценка положения',found:'Голова в кадре',search:'Посмотрите в камеру',calibrate:'Смотрите прямо и замрите…'}[state];
  $('lamp').classList.toggle('on',s==='found');
  $('center').hidden=s!=='found';
  if(s==='sleep'||s==='starting')debug.clear($('status').textContent);
  if(mode!=='camera')debug.clear();
  send('state:'+s);
}
function saveView(){
  send('view '+[eye.x,eye.y,eye.z].map(n=>n.toFixed(6)).join(' '));
}
function changeMode(next){
  presence.reset();
  waitingForMouse=next==='mouse' && (mode==='camera'||mode==='off'||waitingForMouse);
  eyeFilter.hold();
  if(mode==='camera'||mode==='off'||next==='camera')freezeView();
  if(next==='demo'||next==='mouse')eyeFilter.clearReference();
  if(mode==='camera') camera.stop();
  if(next!=='camera')parked=next==='off';
  mode=next;
  mouse={x:0,y:0,z:0};
  document.querySelectorAll('[data-mode]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.mode===mode)));
  $('cameraText').textContent=mode==='camera'?'Выключить':'Камера';
  $('cameraText').parentElement.title=mode==='camera'?'Выключить камеру без перехода на мышь':'Отслеживать положение головы';
  send('mode:'+mode);
  if(mode==='camera'){
    if(minimized && options.eco){
      presence.sleeping=true;presence.hiddenAt=performance.now();
    }else camera.start();
  }
  status();
}
function checkCovered(now,hidden){
  const useCameraView=mode==='camera'||mode==='off';
  const due=coveredInterval.update(now,hidden,useCameraView && options.returnView===1);
  if(!due || !useCameraView)return;
  eyeFilter.center(eye,options,camera.head.base?.cm);
  saveView();
  previous='';
  // Replace the cached wallpaper while still covered. This renders one
  // frame, without restarting the animation loop, webcam or detector.
  Object.assign(presented,eye);
  if(render && !suspended && hidden)draw();
}
function checkPresence(input=false){
  const now=performance.now();
  if(minimized)checkCovered(now,true);
  if(mode!=='camera'||suspended)return;
  // Missing frames are different from an empty room. Rate-limit retries.
  if(!minimized && camera.running && now-camera.lastResult>2200 && now-last<150 && now-lastRestart>30000){
    lastRestart=now;
    freezeView();
    camera.stop();
    camera.start();
    status();return;
  }
  const action=presence.tick(now,options.eco,minimized,camera.running,now-camera.head.seen<550,input);
  if(action==='stop'){
    parked=true;freezeView();camera.stop(true,presence.probe);
    if(minimized)checkCovered(now,true);
  }
  if(action==='start')camera.start();
  if(action)status();
}
const presenceTimer=setInterval(checkPresence,250);
function calibrate(){
  if(mode==='camera' && camera.running){
    eyeFilter.clearReference();
    camera.head.reset();
    toast('Смотрите прямо в камеру',1500);
  }
}
for(const button of document.querySelectorAll('[data-mode]')){
  button.onclick=()=>{
    if(mode==='camera' && button.dataset.mode==='camera'){changeMode('off');return;}
    if(mode===button.dataset.mode)return;
    if(button.dataset.mode==='camera')$('privacy').showModal();
    else changeMode(button.dataset.mode);
  };
}
$('allow').onclick=()=>{$('privacy').close();changeMode('camera');};
$('cancel').onclick=()=>$('privacy').close();
$('center').onclick=calibrate;
$('meter').onclick=$('settings').onclick=()=>{
  $('options').showModal();
  if(options.fun)send('fx-outputs');
};
$('fun').onchange=()=>{if(options.fun)send('fx-outputs');};
$('done').onclick=()=>$('options').close();
const login=$('login'), loginCamera=$('loginCamera'), hint=$('loginHint');
const backdrop=$('backdrop'),backdropNote=$('backdropNote');
const backdropHelp=backdropNote.textContent;
let autoBackdrop=false,snapshotBusy=false,snapshotTimer,queued=false,frameGeneration=0;
function scheduleBackdrop(){
  if(!autoBackdrop||editing)return;
  clearTimeout(snapshotTimer);
  snapshotTimer=setTimeout(()=>writeBackdrop(false),650);
}
async function writeBackdrop(enable){
  if(editing)return;
  if(snapshotBusy){queued=true;return;}
  if(!enable&&!autoBackdrop)return;
  const generation=frameGeneration;
  snapshotBusy=backdrop.disabled=true;
  try{
    const image=await render.backdrop(clock,eye,options);
    const uri=await new Promise((ok,fail)=>{
      const reader=new FileReader();
      reader.onload=()=>ok(reader.result);
      reader.onerror=fail;
      reader.readAsDataURL(image);
    });
    if(generation!==frameGeneration){
      snapshotBusy=false;queued=false;
      return writeBackdrop(enable);
    }
    send((enable?'backdrop-enable ':'backdrop-update ')+uri.split(',')[1]);
  }catch{backdropResult('backdrop-error');}
}
function backdropResult(msg){
  const error=msg==='backdrop-error';
  if(!error)autoBackdrop=msg==='backdrop-on';
  // Refresh the previous version's saved Windows frame once, only if the
  // user already opted in and still has the cubic forest selected.
  if(autoBackdrop && !error && current==='boreal'){
    if(snapshotBusy)localStorage.setItem('v2.borealFrame','220');
    else if(localStorage.getItem('v2.borealFrame')!=='220')scheduleBackdrop();
  }
  backdrop.checked=autoBackdrop;
  snapshotBusy=false;
  backdrop.disabled=editing;
  backdropNote.textContent=error?'Не удалось изменить фон Windows. Проверьте доступ к персонализации.':backdropHelp;
  backdropNote.classList.toggle('warn',error);
  if(queued){queued=false;scheduleBackdrop();}
}
backdrop.onchange=()=>{
  clearTimeout(snapshotTimer);
  if(backdrop.checked)writeBackdrop(true);
  else{snapshotBusy=backdrop.disabled=true;send('backdrop-restore');}
};
const defaultHint=hint.textContent, cameraPref='v2.3.loginCamera';
let lastLogin=false;
login.onchange=()=>{
  login.disabled=loginCamera.disabled=true;
  send(login.checked?'login-enable':'login-disable');
};
function loginState(on){
  login.disabled=false;
  login.checked=lastLogin=on;
  if(!on)localStorage.removeItem(cameraPref);
  loginCamera.disabled=!on;
  loginCamera.checked=on && localStorage.getItem(cameraPref)==='yes';
  hint.textContent=defaultHint;
  hint.classList.remove('warn');
}
loginCamera.onchange=()=>{
  if(loginCamera.checked){
    loginCamera.checked=false;
    $('consent').showModal();
  }else localStorage.removeItem(cameraPref);
};
$('denyLogin').onclick=()=>$('consent').close();
$('allowLogin').onclick=()=>{
  if(login.checked && !login.disabled){
    localStorage.setItem(cameraPref,'yes');
    loginCamera.checked=true;
  }
  $('consent').close();
};
for(const id of ['minimize','maximize','exit']) $(id).onclick=()=>send(id);
$('title').onmousedown=e=>{if(e.button===0)send('drag');};
$('title').ondblclick=()=>send('maximize');
// Only an explicit button click can play the effect. Login, restore and
// desktop reattachment bypass this path. Keep the GIF visible before Windows
// places the WebView behind any windows covering the desktop.
const blast=$('blast'),sound=$('blastSound'),pic=$('blastImage');
let soundOutput=localStorage.getItem('v2.funOutput')||'';
function outputList(names){
  const list=$('funOutput');
  list.replaceChildren(new Option('По умолчанию в Windows',''));
  for(const name of new Set(names.filter(Boolean)))list.add(new Option(name,name));
  if(soundOutput&&!names.includes(soundOutput))list.add(new Option(soundOutput+' (отключено)',soundOutput));
  list.value=soundOutput;
  $('funDevice').hidden=false;
}
$('funOutput').onchange=()=>{
  soundOutput=$('funOutput').value;
  localStorage.setItem('v2.funOutput',soundOutput);
  $('funError').hidden=true;
};
function soundError(){
  $('funError').hidden=false;
  if(!$('options').open)toast($('funError').textContent,5000);
}
let blastTimer=0,blastSequence=0;
function stopBlast(){
  clearTimeout(blastTimer);
  blastTimer=0;
  if(blast.open)send('fx-stop');
  if(!sound.paused)sound.pause();
  if(blast.open)blast.close();
  pic.removeAttribute('src');
}
function playBlast(apply){
  if(blast.open)return;
  $('funError').hidden=true;
  // The Windows app uses one native playback path for preview and apply.
  // Keep the animation independent of audio device startup or failure.
  pic.src='explode.gif?play='+(++blastSequence);
  blast.showModal();
  blastTimer=setTimeout(()=>{
    blastTimer=0;
    blast.close();
    pic.removeAttribute('src');
    if(apply)send('apply');
  },1700);
  if(!options.funVolume)return;
  if(bridge)send('fx-play '+options.funVolume+' '+soundOutput);
  else{
    sound.volume=options.funVolume/100;
    sound.currentTime=0;
    sound.play().catch(e=>{if(e.name!=='AbortError')soundError();});
  }
}
blast.oncancel=e=>{e.preventDefault();stopBlast();};
$('tryFun').onclick=()=>playBlast(false);
$('apply').onclick=()=>{
  if(!bridge){toast('Чтобы установить обои, запустите Orbita.exe.');return;}
  if(options.fun)playBlast(true);
  else send('apply');
};
function layout(){
  document.body.classList.toggle('clean',desktop||full);
  document.body.classList.toggle('pinned',desktop);
}
function fullscreen(){
  if(desktop||document.querySelector('dialog[open]')||(editing&&!full&&!document.body.classList.contains('live')))return;
  if(bridge)send('fullscreen');
  else if(document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen();
}
$('full').onclick=fullscreen;
document.onfullscreenchange=()=>{full=!!document.fullscreenElement;layout();};
document.onkeydown=e=>{
  if(e.repeat||desktop||document.querySelector('dialog[open]'))return;
  if(editing && !full && e.key!=='F11'){
    editor?.keydown(e);
    return;
  }
  if(e.key==='F3'){e.preventDefault();debug.toggle();return;}
  if(e.key==='F11'||(e.key==='Escape'&&full)){e.preventDefault();fullscreen();}
  if(e.code==='KeyC')calibrate();
  if(!['INPUT','SELECT'].includes(e.target.tagName)){
    if(e.key==='ArrowLeft')stepScene(-1);
    if(e.key==='ArrowRight')stepScene(1);
  }
};
canvas.onmousemove=e=>{
  if(!desktop&&mode==='mouse'&&(!editing||document.body.classList.contains('live'))){
    if(waitingForMouse && !e.movementX && !e.movementY)return;
    waitingForMouse=false;
    mouse.x=clamp(2*e.offsetX/canvas.clientWidth-1);
    mouse.y=clamp(1-2*e.offsetY/canvas.clientHeight);
  }
};
canvas.onmouseleave=()=>{if(!desktop)mouse={x:0,y:0,z:0};};
canvas.ondblclick=fullscreen;
let lostTimer;
canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault();
  clearTimeout(lostTimer);
  lostTimer=setTimeout(()=>send('reload'),6500);
  $('loading').textContent='Восстановление графики…';$('loading').hidden=false;
});
canvas.addEventListener('webglcontextrestored',async()=>{
  try{
    await render?.restore();
    clearTimeout(lostTimer);$('loading').hidden=true;previous='';
  }catch{send('reload');}
});
let raf=0,boost=0;
function visibility(hidden){
  if(hidden)distancePanel.fail('Калибровка прервана. Оставьте окно открытым и повторите.');
  const returning=minimized && !hidden;
  minimized=hidden;
  if(hidden){
    if(mode==='camera'||mode==='off')freezeView();
    camera.setPaused(true);
    if(raf)cancelAnimationFrame(raf);
    raf=0;debug.clear('Пауза');
  }
  // Freeze first, then replace the cached frame on this very hide event.
  // A reveal after timer throttling also checks the five-minute threshold.
  checkCovered(performance.now(),hidden);
  if(returning && (poseGeneration || restored || options.returnView===1) &&
     (mode==='camera'||mode==='off'))eyeFilter.rebaseOnReturn();
  if(!hidden && !suspended && render && !raf){
    // Submit the actual parked view before requesting a new camera frame.
    if(mode==='camera'||mode==='off'){
      Object.assign(eye,presented);
      draw();
    }
    // Draw on the very next refresh, but leave GPU time for camera startup.
    // The first fresh pose or mouse move restores the high refresh rate.
    previous='';last=second=performance.now();boost=0;frames=0;
    if(camera.running){camera.lastResult=last;camera.fullRateUntil=last+700;}
    pacer.next=0;
    raf=requestAnimationFrame(animate);
  }
  if(!hidden)camera.setPaused(false);
  checkPresence();
}
function power(sleep,hidden){
  if(sleep){
    stopBlast();
    if(mode==='camera')parked=true;
    suspended=true;visibility(true);
    camera.stop();presence.reset();debug.toggle(false);
    return;
  }
  suspended=false;retryUntil=performance.now()+12000;
  if(mode==='camera'){
    camera.stop();presence.reset();
    if(hidden && options.eco){presence.sleeping=true;presence.hiddenAt=performance.now();}
    else camera.start();
    status();
  }
  visibility(hidden);
  send('awake');
}
bridge?.addEventListener('message',e=>{
  const msg=e.data;
  if(Array.isArray(msg)){
    if(desktop&&mode==='mouse'){
      waitingForMouse=false;
      mouse={x:msg[0],y:msg[1],z:0};
    }
    return;
  }
  if(typeof msg==='string'&&msg.startsWith('fx-outputs ')){
    outputList(msg.slice('fx-outputs '.length).split('\n'));return;
  }
  switch(msg) {
    case 'fx-error':soundError();break;
    case 'backdrop-on':case 'backdrop-off':case 'backdrop-error':backdropResult(msg);break;
    case 'return-last':case 'return-center':
      $('returnView').value=msg==='return-center'?'1':'0';
      $('returnView').oninput();
      break;
    case 'calibrate-distance':distancePanel.show(true);break;
    case 'login-on':loginState(true);break;
    case 'login-off':loginState(false);break;
    case 'login-error':
      login.checked=lastLogin;
      login.disabled=false;
      loginCamera.disabled=true;
      hint.textContent='Не удалось проверить или изменить автозапуск. Проверьте планировщик заданий и папку shell:startup.';
      hint.classList.add('warn');break;
    case 'login-start':
      if(desktop && loginCamera.checked && !loginCamera.disabled)changeMode('camera');
      break;
    case 'desktop': desktop=true;full=false;debug.toggle(false);layout();break;
    case 'preview': desktop=false;full=false;layout();mouse={x:0,y:0,z:0};break;
    case 'full': full=true;layout();toast('Esc — вернуться в окно',2000);break;
    case 'center': calibrate();break;
    case 'activity':checkPresence(true);break;
    case 'editor':$('edit').click();break;
    case 'mouse': case 'demo':changeMode(msg);break;
    case 'camera-off':changeMode('off');break;
    case 'camera-on':if(mode==='off')changeMode('camera');break;
    case 'prev':stepScene(-1);break;
    case 'next':stepScene(1);break;
    case 'debug':if(!editing)debug.toggle();break;
    case 'hide':visibility(true);break;
    case 'show':visibility(false);break;
    case 'suspend':power(true,true);break;
    case 'resume':case 'resume-hidden':power(false,msg==='resume-hidden');break;
    case 'restore-camera':if(mode!=='camera')changeMode('camera');break;
    case 'desktop-error':toast('Не удалось разместить обои за значками Windows. Предпросмотр остаётся доступен.',6800);break;
  }
});
window.addEventListener('pagehide',()=>{clearInterval(presenceTimer);cancelAnimationFrame(raf);camera.stop();});

let render,previous='',frames=0,second=0,trackingBase=null;
const pacer=new Pacer();
const list=$('scene');
function addStudio(){
  if(!list.querySelector('option[value="studio"]'))list.add(new Option('Моя сцена','studio'));
}
if(localStorage.getItem('v2.studio')==='saved')addStudio();
list.value=localStorage.getItem('v2.scene')||'taiga';
if(!list.value)list.value='taiga';
let current=list.value;
function editorMode(on){
  editing=on;
  document.body.classList.toggle('editing',on);
  if(!on)document.body.classList.remove('live');
  $('apply').disabled=$('edit').disabled=list.disabled=on;
  backdrop.disabled=on||snapshotBusy;
  previous='';
  mouse={x:0,y:0,z:0};
}
async function finishEdit(save){
  if(!save)await render.select(current,true);
  else{
    addStudio();
    current=list.value='studio';
    localStorage.setItem('v2.studio','saved');
    localStorage.setItem('v2.scene',current);
  }
  editorMode(false);
  frameGeneration++;
  scheduleBackdrop();
  if(save)toast('«Моя сцена» сохранена',1600);
}
$('edit').onclick=async()=>{
  if(!render||desktop||full||editing)return;
  debug.toggle(false);
  clearTimeout(snapshotTimer);
  frameGeneration++;
  editing=true;
  $('edit').disabled=$('apply').disabled=list.disabled=true;
  $('loading').hidden=false;
  try{
    const [{createEditor},{example,projectStore}]=await Promise.all([import('./editor.js?v=222'),import('./studio.js?v=222')]);
    editor??=createEditor({invalidate:()=>{previous='';},toast,finish:finishEdit,options});
    const draft=await projectStore()??example();
    await render.select('studio',true,draft);
    editorMode(true);
    editor.open(render.studio());
  }catch(error){
    console.error(error);
    editorMode(false);
    if(render.studio()&&current!=='studio')await render.select(current);
    toast('Не удалось открыть редактор. Проверьте файлы приложения и доступ к локальному хранилищу.');
  }finally{$('loading').hidden=true;}
};
async function switchScene(){
  if(!render||editing)return;
  const requested=list.value;
  try{
    if(await render.select(requested)){
      current=requested;previous='';
      localStorage.setItem('v2.scene',current);
      frameGeneration++;scheduleBackdrop();
      if(full)toast(list.selectedOptions[0].textContent,1100);
    }
  }catch(e){
    console.error(e);
    list.value=current;
    toast('Сцену не удалось загрузить. Проверьте файлы в папке scene.');
  }
}
function stepScene(n){
  if(editing||!render)return;
  list.selectedIndex=(list.selectedIndex+n+list.length)%list.length;
  switchScene();
}
list.onchange=switchScene;
$('next').onclick=()=>stepScene(1);
$('prev').onclick=()=>stepScene(-1);

function animate(now){
  raf=0;
  if(minimized||suspended)return;
  raf=requestAnimationFrame(animate);
  if(!options.adaptive || mode==='demo' || eyeFilter.blend || eyeFilter.parking ||
     (mode==='camera' && camera.running && (camera.head.confirming || (eyeFilter.waiting && camera.head.status==='found'))) ||
     (mode==='camera' && now-camera.head.seen<520 && camera.head.status==='found' && !camera.head.stable) ||
     (mode==='mouse' && !waitingForMouse && (Math.abs(eye.x-mouse.x*options.depth*.1)>.001 ||
       Math.abs(eye.y-mouse.y*options.depth*.062)>.001)))boost=now+450;
  if(!pacer.accept(now,now<boost?options.fps:Math.min(30,options.fps)))return;
  if(now-second>=1000){
    const fps=Math.round(frames*1000/(now-second));
    const sensor=mode==='camera'?(presence.sleeping?'сон':camera.hz?camera.hz+' Гц':'…'):'выкл.';
    $('meter').textContent=fps+' FPS';
    $('rates').textContent='Сцена '+fps+' кадр/с   ·   Трекинг '+sensor;
    frames=0;second=now;
  }
  const dt=clamp((now-last)/1000,0,.06);last=now;
  if(options.motion)clock+=dt;
  let goal;
  if(mode==='camera'){goal=camera.read(now,options.reverse);status();}
  else if(mode==='demo')goal={x:9.2*Math.sin(now*.00077),y:4.4*Math.sin(now*.00154),z:8.4*Math.sin(now*.00077+.82)};
  else goal={x:10*mouse.x,y:6.2*mouse.y,z:0};
  const tracking=mode==='camera' && camera.running && camera.head.status==='found';
  if(tracking){
    if(trackingBase && trackingBase!==camera.head.base && !eyeFilter.awaitingPose)eyeFilter.clearReference();
    trackingBase=camera.head.base;
    if(camera.head.generation!==poseGeneration)eyeFilter.hold();
    poseGeneration=camera.head.generation;
    parked=false;
  }
  if(mode==='off'||(mode==='camera' && parked && !tracking)){
    eyeFilter.idle(eye,dt,options,camera.head.base?.cm);
  }else if(!waitingForMouse){
    eyeFilter.step(eye,goal,dt,mode,tracking,options,camera.head.frontal,camera.head.base?.cm);
  }
  if(!options.motion||render.studio?.()?.still()){
    const signature=[canvas.clientWidth,canvas.clientHeight,window.devicePixelRatio,options.diagonal,options.distance,options.quality,
      eye.x.toFixed(3),eye.y.toFixed(3),eye.z.toFixed(3)].join('/');
    if(previous===signature)return;
    previous=signature;
  }else previous='';
  draw();frames++;
}
async function start(){
  try {
    if(desktop)layout();
    list.disabled=true;
    try{
      render=await makeWorld(canvas,current,!options.adaptive);
    }catch(error){
      if(current!=='studio')throw error;
      console.warn(error);
      current=list.value='taiga';
      render=await makeWorld(canvas,current,!options.adaptive);
      toast('Не удалось прочитать сохранённую сцену. Открыта «Зимняя тайга».');
    }
    draw();
    list.disabled=false;
    $('loading').hidden=true;
    $('apply').disabled=$('edit').disabled=false;
    status();
    send('ready');
    last=second=performance.now();
    if(!minimized&&!suspended&&!raf)raf=requestAnimationFrame(animate);
  } catch(err){
    console.error(err);
    $('loading').textContent='Не удалось открыть 3D-сцену. Проверьте поддержку WebGL и файлы в папке scene.';
    send('graphics-error');
  }
}
start();
