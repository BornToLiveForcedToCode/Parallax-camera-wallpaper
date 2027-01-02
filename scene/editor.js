import {maxLayers,limit,neutral,stock,placement,background,example,importPhoto,projectStore,setPin} from './studio.js?v=222';
const $=id=>document.getElementById(id);
const node=(type,text,cls)=>{
  const el=document.createElement(type);
  if(text!==undefined)el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
const pressed=(el,on)=>el.setAttribute('aria-pressed',String(on));
const weather=[
  ['snow','Снег',60,'#acd7ff','M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3M4 11l4-2-1-4m10 14-1-4 4-2M4 13l4 2-1 4M17 5l-1 4 4 2'],
  ['rain','Дождь',65,'#82bbff','M5 14C-1 11 3 4 8 6q5-8 10 1c6 0 6 7 1 7M9 13l-3 6m8-6-4 9m9-6-2 4'],
  ['rays','Лучи солнца',58,'#ffcd83','M16 12a4 4 0 1 0-8 0 4 4 0 0 0 8 0ZM12 1v4m0 14v4M1 12h4m14 0h4M4 4l3 3m10 10 3 3M4 20l3-3M17 7l3-3'],
  ['mist','Туман',55,'#b7c6dd','M3 8h10c6 0 5-7 1-5M7 12h14M2 16h13q7 0 5 5M5 20h6'],
  ['lights','Светлячки',48,'#ffdc8e','M9 3q0 10 7 10-7 0-7 9 0-9-7-9 7 0 7-10M19 3v6m-3-3h6m-3 11v4m-2-2h4'],
  ['petals','Лепестки',50,'#fcaacb','M6 20C1 12 6 1 20 3c-2 4 3 17-14 17Zm-3 2 12-12']
];

export function createEditor({invalidate,toast,finish,options}){
  let scene,selected=-1,drag,busy=false;
  const past=[],future=[];
  const stage=$('stage'),box=$('selection'),canvas=$('space');
  const project=()=>scene.project;
  const item=()=>selected<0?project().background:project().layers[selected];
  const snapshot=()=>({
    selected,project:{background:{...project().background},layers:project().layers.map(o=>({...o})),effects:{...project().effects}}
  });
  function historyButtons(){
    $('undoEdit').disabled=!past.length;
    $('redoEdit').disabled=!future.length;
  }
  function remember(step=snapshot()){
    past.push(step);
    if(past.length>24)past.shift();
    future.length=0;
    historyButtons();
  }
  async function lock(action){
    if(!scene||busy)return;
    busy=true;
    $('editProgress').hidden=false;
    try{await action();}
    catch(err){toast(err.message||'Не удалось изменить сцену.',4800);}
    finally{busy=false;$('editProgress').hidden=true;}
  }
  function restore(from,to){
    if(!from.length)return;
    lock(async()=>{
      const now=snapshot(),entry=from.at(-1);
      await scene.replace(entry.project);
      selected=entry.selected;
      to.push(now);from.pop();
      refresh();
    });
  }
  $('undoEdit').onclick=()=>restore(past,future);
  $('redoEdit').onclick=()=>restore(future,past);

  // Apply file changes to a draft. If decoding fails even halfway through
  // a multi-selection, the current scene and the entire undo stack survive.
  function edit(change,reframe=false){
    return lock(async()=>{
      const before=snapshot(),draft=snapshot();
      await change(draft);
      await scene.replace(draft.project,reframe);
      remember(before);
      selected=draft.selected;
      refresh();
    });
  }
  function showLayers(on){
    pressed($('layersTab'),on);
    pressed($('effectsTab'),!on);
    $('effectPane').hidden=on;$('layerPane').hidden=!on;
    $('studio').scrollTop=0;
  }
  $('layersTab').onclick=()=>showLayers(true);
  $('effectsTab').onclick=()=>showLayers(false);
  $('loadBack').onclick=()=>$('backFile').click();
  $('addLayer').onclick=()=>$('objectFile').click();
  $('clearLayers').title='Убрать объекты и выключить все эффекты';
  $('clearLayers').onclick=()=>edit(draft=>{
    draft.project.layers=[];
    for(const key in draft.project.effects)draft.project.effects[key]=0;
    draft.selected=-1;
  });
  $('example').title='Открыть сцену с озером, парусником и птицами';
  $('example').onclick=()=>edit(draft=>{draft.project=example();draft.selected=-1;});
  for(const [input,isBack] of [[$('backFile'),true],[$('objectFile'),false]]){
    input.onchange=()=>{
      const files=Array.from(input.files);
      input.value='';
      if(!files.length)return;
      edit(async draft=>{
        if(isBack){
          draft.project.background=await importPhoto(files[0],true);
          draft.selected=-1;
        }else{
          const list=draft.project.layers;
          if(list.length+files.length>maxLayers)throw Error('В сцене может быть до '+maxLayers+' объектов.');
          for(const file of files){
            const object=await importPhoto(file,false);
            if(files.length>1)object.x=.5+(files.indexOf(file)-(files.length-1)/2)*.065;
            list.push(object);
          }
          draft.selected=list.length-1;
        }
      },isBack);
    };
  }
  for(const [file,name] of Object.entries(stock)){
    const btn=node('button');
    btn.title=name;btn.setAttribute('aria-label',name);
    btn.style.backgroundImage='url("'+file+'")';
    btn.dataset.source=file;
    btn.onclick=()=>edit(draft=>{draft.project.background=background(file);draft.selected=-1;},true);
    $('stock').append(btn);
  }
  function select(index){
    if(index===selected)return;
    selected=index;
    layerList();properties();outline();
  }
  $('backTile').onclick=()=>select(-1);
  function move(delta){
    edit(draft=>{
      const list=draft.project.layers;
      const index=selected+delta;
      list.splice(index,0,list.splice(selected,1)[0]);
      draft.selected=index;
    });
  }
  $('raise').onclick=()=>move(1);
  $('lower').onclick=()=>move(-1);
  $('duplicate').onclick=()=>edit(draft=>{
    const obj={...item()};
    if(obj.pinX==null)obj.x=limit(obj.x+.055,0,1);
    if(obj.pinY==null)obj.y=limit(obj.y+.045,0,1);
    draft.project.layers.splice(++draft.selected,0,obj);
  });
  $('removeLayer').onclick=()=>{
    if(selected<0)return;
    edit(draft=>{
      draft.project.layers.splice(selected,1);
      draft.selected=Math.min(selected,draft.project.layers.length-1);
    });
  };
  function layerList(){
    const {background:bg,layers}=project();
    $('backTile').querySelector('img').src=scene.asset(bg).preview(512);
    $('backTile').querySelector('span').textContent=bg.name;
    pressed($('backTile'),selected<0);
    for(const b of $('stock').children)pressed(b,b.dataset.source===bg.source);
    const list=$('layers');
    list.replaceChildren();
    $('layerCount').textContent=layers.length+' / '+maxLayers;
    $('addLayer').disabled=$('duplicate').disabled=layers.length>=maxLayers;
    $('objectTools').hidden=selected<0;
    $('raise').disabled=selected>=layers.length-1;
    $('lower').disabled=selected<=0;
    if(!layers.length)list.append(node('p','Добавьте PNG или WebP с прозрачным фоном. Можно выбрать несколько файлов сразу.'));
    layers.forEach((obj,i)=>{
      const row=node('div',undefined,'layer');
      row.classList.toggle('selected',i===selected);
      row.classList.toggle('muted',obj.hidden);
      const choose=node('button'),img=node('img');
      img.src=scene.asset(obj).preview(128);img.alt='';
      choose.append(img,node('span',obj.name));
      choose.title=obj.name;
      pressed(choose,i===selected);
      choose.onclick=()=>select(i);
      const toggle=node('button');
      toggle.title=(obj.hidden?'Показать ':'Скрыть ')+obj.name;
      toggle.setAttribute('aria-label',toggle.title);
      toggle.innerHTML='<svg><use href="#'+(obj.hidden?'invisible':'eye')+'"/></svg>';
      toggle.onclick=()=>{
        remember();obj.hidden=!obj.hidden;
        layerList();outline();invalidate();
      };
      row.append(choose,toggle);
      list.prepend(row);
    });
    const row=list.querySelector('.selected');
    if(row){
      const r=row.getBoundingClientRect(),a=list.getBoundingClientRect();
      if(r.top<a.top)list.scrollTop+=r.top-a.top;
      if(r.bottom>a.bottom)list.scrollTop+=r.bottom-a.bottom;
    }
  }
  function slider(parent,target,key,title,min,max,step=1){
    const range=node('input'),output=node('output');
    range.type='range';range.min=min;range.max=max;range.step=step;range.value=target[key];
    range.id='adjust-'+key;range.setAttribute('aria-label',title);
    const paint=()=>{
      output.textContent=Math.round(range.value)+' %';
      range.style.setProperty('--progress',100*(range.value-min)/(max-min)+'%');
    };
    let changing=false;
    range.oninput=()=>{
      if(!changing)remember();
      changing=true;
      if(key==='anchorY'){
        // Move the guide through the artwork without moving the artwork.
        const rect=bounds(target);
        target.anchorY=+range.value;
        setPin(target,'y',true,rect,bounds(project().background));
      }else target[key]=+range.value;
      paint();outline();invalidate();
    };
    range.onchange=()=>changing=false;
    paint();
    const label=node('label',title);
    label.htmlFor=range.id;
    const control=node('div',undefined,'control');
    label.append(output);control.append(label,range);parent.append(control);
  }
  function properties(){
    const el=$('properties'),obj=item();
    el.replaceChildren(node('h3',selected<0?'Кадрирование':obj.name));
    if(selected<0){
      slider(el,obj,'zoom','Масштаб',102,180);
      slider(el,obj,'depth','Параллакс фона',0,100);
      el.append(node('p','Запас по краям позволяет фону смещаться вместе с ракурсом. Чтобы изменить кадр, перетащите фон.'));
    }else{
      const pins=node('div',undefined,'pinRow');
      pins.setAttribute('role','group');
      pins.setAttribute('aria-label','Фиксация относительно фона');
      for(const [axis,key,text] of [['x','pinX','Горизонталь'],['y','pinY','Вертикаль']]){
        const btn=node('button');
        const fixed=obj[key]!=null;
        btn.id=key;
        btn.innerHTML='<svg><use href="#'+(fixed?'locked':'unlocked')+'"/></svg>';
        btn.append(text+' '+axis.toUpperCase());
        btn.title=(fixed?'Снять фиксацию':'Зафиксировать относительно фона')+
          (axis==='x'?' по горизонтали':' по вертикали');
        pressed(btn,fixed);
        btn.onclick=()=>{
          remember();
          if(axis==='y')obj.anchorY??=50;
          setPin(obj,axis,!fixed,bounds(obj),bounds(project().background));
          properties();outline();invalidate();
          $(key).focus({preventScroll:true});
        };
        pins.append(btn);
      }
      el.append(pins);
      if(obj.pinY!=null)slider(el,obj,'anchorY','Линия опоры',0,100);
      slider(el,obj,'height','Высота',2,220);
      slider(el,obj,'depth','Параллакс',0,100);
      slider(el,obj,'opacity','Непрозрачность',0,100);
      const label=node('label','Движение','motionRow'),select=node('select');
      for(const [value,title] of [['still','Только параллакс'],['float','Покачивание'],['drift','Дрейф']]){
        select.add(new Option(title,value));
      }
      select.value=obj.motion;
      select.onchange=()=>{remember();obj.motion=select.value;properties();invalidate();};
      label.append(select);el.append(label);
      const blocked=obj.pinY!=null&&(obj.motion==='float'||obj.pinX!=null);
      if(obj.motion!=='still'&&blocked)el.append(node('p','Фиксация останавливает движение по выбранным осям.'));
      if(obj.motion!=='still'&&!blocked)slider(el,obj,'speed','Скорость',10,250,5);
    }
  }
  function effectPanel(){
    const fx=project().effects,pane=$('effects');
    pane.replaceChildren();
    for(const [key,name,initial,tint,path] of weather){
      const row=node('div',undefined,'effect'),label=node('label'),enabled=node('input');
      row.style.setProperty('--tint',tint);
      label.innerHTML='<svg viewBox="0 0 24 24"><path d="'+path+'"/></svg>';
      enabled.type='checkbox';enabled.checked=!!fx[key];
      label.append(node('span',name),enabled);
      const panel=node('div',undefined,'intensity');
      const amount=node('input'),output=node('output');
      amount.type='range';amount.min=1;amount.max=100;amount.value=fx[key]||initial;
      amount.setAttribute('aria-label',name+' · интенсивность');
      let changing=false;
      function paint(){
        output.textContent=amount.value+' %';
        amount.style.setProperty('--progress',amount.value+'%');
        panel.hidden=!enabled.checked;
      }
      enabled.onchange=()=>{
        remember();fx[key]=enabled.checked?+amount.value:0;
        paint();invalidate();
      };
      amount.oninput=()=>{
        if(!changing)remember();
        changing=true;
        fx[key]=+amount.value;paint();invalidate();
      };
      amount.onchange=()=>changing=false;
      paint();
      panel.append(amount,output);row.append(label,panel);pane.append(row);
    }
  }
  $('clearEffects').onclick=()=>{
    remember();
    for(const key in project().effects)project().effects[key]=0;
    effectPanel();invalidate();
  };
  function refresh(){
    historyButtons();layerList();properties();effectPanel();outline();invalidate();
  }
  function bounds(obj){
    const bg=project().background;
    const aspect=stage.clientWidth/stage.clientHeight;
    const back=placement(bg,scene.asset(bg).ratio,aspect,neutral);
    return obj===bg?back:placement(obj,scene.asset(obj).ratio,aspect,neutral,0,0,back);
  }
  function outline(){
    if(!scene)return;
    box.hidden=selected<0||item().hidden||!scene.arranging;
    if(!box.hidden){
      const obj=item(),{x,y,w,h}=bounds(obj);
      box.classList.toggle('pinX',obj.pinX!=null);
      box.classList.toggle('pinY',obj.pinY!=null);
      box.style.setProperty('--anchor',(obj.anchorY??50)+'%');
      Object.assign(box.style,{left:(x-w/2)*100+'%',top:(y-h/2)*100+'%',width:w*100+'%',height:h*100+'%'});
    }
    const fixedX=item().pinX!=null,fixedY=item().pinY!=null;
    $('tip').textContent=selected<0?'Перетащите фон, чтобы выбрать кадр.':
      fixedX&&fixedY?'Объект закреплён на фоне. Откройте замок, чтобы сдвинуть его.':
      fixedY?'Высота закреплена на фоне. Объект можно сдвигать влево и вправо.':
      fixedX?'Горизонталь закреплена на фоне. Объект можно сдвигать вверх и вниз.':
      'Перетащите объект или потяните за угол рамки.';
  }
  function point(e){
    const r=stage.getBoundingClientRect();
    return {x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height};
  }
  function hit(p){
    const layers=project().layers;
    for(let i=layers.length-1;i>=0;i--){
      const obj=layers[i];
      if(obj.hidden||!obj.opacity)continue;
      const {x,y,w,h}=bounds(obj);
      const u=(p.x-x)/w+.5,v=(p.y-y)/h+.5;
      if(u>=0&&u<1&&v>=0&&v<1&&scene.asset(obj).hit(u,v))return i;
    }
    return -1;
  }
  stage.onpointerdown=e=>{
    if(!scene?.arranging||busy||e.button!==0||drag)return;
    const p=point(e);
    const resize=e.target.tagName==='I';
    if(!resize){
      const pick=hit(p);
      if(pick<0&&selected>=0&&!item().hidden){
        const b=bounds(item());
        if(Math.abs(p.x-b.x)>b.w/2||Math.abs(p.y-b.y)>b.h/2)select(-1);
      }else select(pick);
    }
    stage.setPointerCapture(e.pointerId);
    const obj=item();
    drag={id:e.pointerId,p,resize,obj,start:{...obj},b:bounds(obj),before:snapshot()};
    e.preventDefault();
  };
  stage.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const {obj,start,b,p,resize}=drag;
    const next=point(e);
    const dx=resize||obj.pinX==null?next.x-p.x:0;
    const dy=resize||obj.pinY==null?next.y-p.y:0;
    if(drag.before){
      if(Math.abs(dx)+Math.abs(dy)<.001)return;
      remember(drag.before);drag.before=null;
    }
    if(resize){
      const a=stage.clientWidth/stage.clientHeight;
      const dist=pos=>Math.hypot((pos.x-b.x)*a,pos.y-b.y);
      obj.height=limit(Math.round(start.height*dist(next)/Math.max(.001,dist(p))),2,220);
      properties();
    }else if(selected<0){
      if(b.panX>.0001)obj.x=limit(start.x+dx/b.panX,-1,1);
      if(b.panY>.0001)obj.y=limit(start.y+dy/b.panY,-1,1);
    }else{
      if(obj.pinX==null)obj.x=limit(start.x+dx,0,1);
      if(obj.pinY==null)obj.y=limit(start.y+dy,0,1);
    }
    outline();invalidate();
  };
  stage.onlostpointercapture=()=>drag=null;
  new ResizeObserver(outline).observe(stage);
  function live(yes){
    document.body.classList.toggle('live',yes);
    scene.arranging=!yes;
    pressed($('arrange'),!yes);pressed($('live'),yes);
    outline();invalidate();
  }
  $('arrange').onclick=()=>live(false);
  $('live').onclick=()=>live(true);
  $('motionNotice').onclick=()=>$('motion').click();
  $('motion').addEventListener('change',()=>$('motionNotice').hidden=options.motion);
  function aspect(){
    const {width,height}=window.screen;
    stage.style.setProperty('--aspect',width/height);
    $('aspectLabel').textContent=Math.round(width*window.devicePixelRatio)+' × '+Math.round(height*window.devicePixelRatio);
  }
  window.addEventListener('resize',()=>{if(scene)aspect();});
  function end(save){
    return lock(async()=>{
      if(save){
        try{await projectStore(project());}
        catch{throw Error('Не удалось сохранить сцену. Проверьте свободное место на диске.');}
      }
      await finish(save);
      scene.arranging=false;
      scene.releasePreviews();
      scene=null;drag=null;
      past.length=future.length=0;
      box.hidden=true;
      for(const id of ['layers','properties','effects'])$(id).replaceChildren();
      $('backTile').querySelector('img').removeAttribute('src');
      $('backTile').querySelector('span').textContent='';
    });
  }
  $('discard').onclick=()=>end(false);
  $('saveScene').onclick=()=>end(true);
  return {
    open(update){
      scene=update;selected=-1;
      $('motionNotice').hidden=options.motion;
      aspect();showLayers(true);live(false);refresh();
    },
    keydown(e){
      if(busy||drag)return;
      if(e.ctrlKey&&e.code==='KeyZ'){e.preventDefault();$(e.shiftKey?'redoEdit':'undoEdit').click();}
      if(e.ctrlKey&&e.code==='KeyY'){e.preventDefault();$('redoEdit').click();}
      if(e.key==='Delete'&&selected>=0&&!['INPUT','SELECT'].includes(e.target.tagName))$('removeLayer').click();
      if(e.key==='Escape'&&!scene.arranging)live(false);
    }
  };
}
