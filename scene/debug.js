// Paint only the bitmap used for this detection. The caller closes it immediately.
export function inspector(camera,options){
  const el=id=>document.getElementById(id);
  const panel=el('inspector'), canvas=el('overlay');
  let g;
  const coords=['dx','dy','dz'].map(el);
  function clear(msg='Выберите «Камера» в окне приложения'){
    if(panel.hidden)return;
    g?.clearRect(0,0,canvas.width,canvas.height);
    el('noFrame').textContent=msg;
    el('noFrame').hidden=false;
    el('sampleRate').textContent='';
    el('signal').textContent='Нет данных';
    el('liveDistance').textContent='—';
    coords.forEach(node=>node.textContent='—');
  }
  function paint({frame,marks,time}){
    g??=canvas.getContext('2d');
    const w=canvas.width,h=canvas.height;
    g.save();
    g.translate(w,0);g.scale(-1,1);
    g.drawImage(frame,0,0,w,h);
    g.restore();
    el('noFrame').hidden=true;
    const now=performance.now(), head=camera.head;
    const tracked=marks && head.status==='found';
    el('sampleRate').textContent=(camera.hz||'…')+' Гц  ·  '+Math.round(now-time)+' мс';
    el('signal').textContent=tracked?(marks.nod?'Наклон · оценка':marks.box?'Профиль · оценка':
      head.tilt>.3?(head.stable?'Наклон · фиксация':'Наклон вниз'):
      head.side>.6?'Поворот головы':head.stable?'Зафиксировано':'В движении'):
      head.status==='found'?'Удержание позиции':head.status==='calibrate'?'Калибровка':'Поиск лица';
    const pos=tracked?head.read(now,options.reverse):null;
    const cm=head.distance;
    el('liveDistance').textContent=!tracked?'—':cm==null?'Вручную':
      (marks.nod||marks.box?'Удержание · ':'≈ ')+Math.round(cm)+' см';
    coords.forEach((node,i)=>{
      const n=pos?.['xyz'[i]];
      node.textContent=tracked?(n>.05?'+':'')+n.toFixed(1):'—';
    });
    if(!marks||marks.nod)return;
    const outline=(points,color,closed=true)=>{
      g.beginPath();
      points.forEach(([x,y])=>g.lineTo((1-x)*w,y*h));
      if(closed)g.closePath();
      g.strokeStyle='#03132299';g.lineWidth=5;g.stroke();
      g.strokeStyle=color;g.lineWidth=2.5;g.stroke();
    };
    const dot=([x,y],color,r)=>{
      g.beginPath();g.arc((1-x)*w,y*h,r,0,Math.PI*2);
      g.fillStyle=color;g.fill();
      g.strokeStyle='#04182d';g.lineWidth=2;g.stroke();
    };
    if(marks.box){
      const {x,y,size}=marks.box,r=size*.5;
      outline([[-r,-r],[r,-r],[r,r],[-r,r]].map(([u,v])=>[(x+u)/frame.width,(y+v)/frame.height]),'#ffbd70');
      return;
    }
    const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
    const e=marks.eyes,L=mid(e[0],e[3]),R=mid(e[6],e[9]),center=marks.center;
    outline(marks.face,'#acccff');
    outline(e.slice(0,6),'#61ffdf');outline(e.slice(6),'#61ffdf');
    outline([L,R],'#ffbd70',false);
    outline([center,marks.nose],'#ffbd70',false);
    marks.irises.forEach(p=>dot(p,'#61ffdf',5));
    dot(center,'#ffbd70',6);
  }
  function toggle(on=panel.hidden){
    if(!on){
      clear();
      if(g){canvas.width=canvas.width;g=null;}
    }
    panel.hidden=!on;
    el('debug').setAttribute('aria-pressed',String(on));
    camera.onDebug=on?paint:null;
    if(on)clear(camera.running?'Ожидание кадра…':undefined);
  }
  el('debug').onclick=()=>toggle();
  el('closeDebug').onclick=()=>toggle(false);
  return {clear,toggle};
}
