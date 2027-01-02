import * as T from './lib/three.module.min.js';
import {weather} from './weather.js';

export const maxLayers=10;
export const stock={'fuji.png':'Озеро Фудзи','city.png':'Ночной город','ocean.png':'Океан','sky.png':'Космос'};
const bundled=new Set([...Object.keys(stock),'sail.svg','birds.svg']);
export const limit=(n,min,max)=>Math.min(max,Math.max(min,n));
export function background(source){
  return {source,name:stock[source]||source.name,x:0,y:0,zoom:112,depth:40};
}
export function layer(source,name,height=36){
  return {source,name,x:.5,y:.5,height,depth:65,opacity:100,hidden:false,motion:'still',speed:100,
    pinX:null,pinY:null,anchorY:50};
}
export function example(){
  return {background:background('fuji.png'),layers:[
    {...layer('birds.svg','Птицы',10),x:.37,y:.23,depth:24,motion:'drift',speed:50},
    // The hull touches the lake at 72% of the artwork; the rest is its reflection.
    {...layer('sail.svg','Парусник',46),x:.79,y:.655,depth:74,anchorY:72,pinY:.5+(.655+.22*.46-.5)/1.12}
  ],effects:{snow:0,rain:0,rays:0,mist:0,lights:35,petals:0}};
}

// A single atomic snapshot, including the blobs. Never rely on file paths
// remaining accessible to the WebView after a restart.
export async function projectStore(project){
  const db=await new Promise((resolve,reject)=>{
    const open=indexedDB.open('orbita-images',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('projects');
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
  });
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('projects',project?'readwrite':'readonly');
      const store=tx.objectStore('projects');
      const req=project?store.put(project,'scene'):store.get('scene');
      tx.oncomplete=()=>resolve(req.result);
      tx.onabort=()=>reject(tx.error);
    });
  }finally{db.close();}
}

export async function importPhoto(file,isBackground){
  if(!file || file.size>40*1024*1024)throw Error('Выберите файл размером до 40 МБ.');
  const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const starts=(offset,...bytes)=>bytes.every((b,i)=>head[offset+i]===b);
  if(!starts(0,255,216,255)&&!starts(0,137,80,78,71,13,10,26,10)&&
      !(starts(0,82,73,70,70)&&starts(8,87,69,66,80)))
    throw Error('Подойдут изображения PNG, JPG или WebP.');
  const image=await createImageBitmap(file).catch(()=>{throw Error('Не удалось прочитать «'+file.name+'».');});
  try{
    const max=isBackground?4096:2048;
    const scale=Math.min(1,max/Math.max(image.width,image.height),
      Math.sqrt((isBackground?8500000:3200000)/(image.width*image.height)));
    let source;
    if(scale<1){
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(image.width*scale));
      canvas.height=Math.max(1,Math.round(image.height*scale));
      const ctx=canvas.getContext('2d');
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      source=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.96));
      canvas.width=canvas.height=1;
      if(!source)throw Error('Не удалось уменьшить изображение.');
    }else source=new Blob([await file.arrayBuffer()],{type:file.type});
    const name=file.name.replace(/\.[^.]+$/,'')||'Изображение';
    return isBackground?{...background(source),name}:layer(source,name,Math.max(4,Math.min(38,58*image.height/image.width)));
  }finally{image.close();}
}

// All coordinates are fractions of the actual monitor aperture, origin top left.
// Reserve room for parallax even when the user drags the crop to its limit.
export function placement(item,ratio,aspect,view,time=0,phase=0,back=null){
  const strength=item.depth/100;
  if(item.zoom!==undefined){
    const zoom=1+(item.zoom/100-1)*(1+view.z*strength*.45);
    const w=zoom*Math.max(1,ratio/aspect),h=zoom*Math.max(1,aspect/ratio);
    const rx=(w-1)/2,ry=(h-1)/2;
    const dx=Math.min(.088*strength,rx),dy=Math.min(.085*strength,ry);
    return {x:.5+item.x*(rx-dx)+view.x*dx,y:.5+item.y*(ry-dy)+view.y*dy,
      w,h,panX:rx-dx,panY:ry-dy};
  }
  const t=time*item.speed*.01+phase;
  const scale=1+view.z*strength*.16;
  const drift=item.motion==='drift',bob=item.motion==='float';
  const h=item.height*.01*scale;
  // Pinned coordinates live in the background image. Resolve them last so
  // neither perspective, animation nor zoom can lift a hull off its waterline.
  const x=back&&item.pinX!=null ? back.x+(item.pinX-.5)*back.w :
    .5+(item.x-.5)*scale-view.x*strength*.105+(drift?.062*Math.sin(t*.48):0);
  const y=back&&item.pinY!=null ? back.y+(item.pinY-.5)*back.h-anchorOffset(item,h) :
    .5+(item.y-.5)*scale-view.y*strength*.105+(bob?.014*Math.sin(t*1.1):drift?.009*Math.sin(t*1.4):0);
  return {x,y,w:h*ratio/aspect,h};
}
export const anchorOffset=(obj,h)=>((obj.anchorY??50)*.01-.5)*h;
// Capture the current placement when locking and unlocking, including after
// a crop change. Zero is a valid pin on the edge of an image.
export function setPin(obj,axis,locked,rect,back){
  if(axis==='x'){
    obj.x=rect.x;
    obj.pinX=locked ? .5+(rect.x-back.x)/back.w : null;
  }else{
    obj.y=rect.y;
    obj.pinY=locked ? .5+(rect.y+anchorOffset(obj,rect.h)-back.y)/back.h : null;
  }
}
export function hasMotion(obj){
  if(obj.hidden||!obj.opacity)return false;
  return (obj.motion==='drift'&&(obj.pinX==null||obj.pinY==null))||
    (obj.motion==='float'&&obj.pinY==null);
}
export const neutral={x:0,y:0,z:0};
export function viewpoint(eye,distance){
  const k=60/(distance||60);
  return {x:Math.tanh(eye.x*k/11),y:-Math.tanh(eye.y*k/7),z:Math.tanh(eye.z*k/14)};
}

async function asset(source){
  let bitmap;
  if(source instanceof Blob){
    bitmap=await createImageBitmap(source,{premultiplyAlpha:'premultiply'});
  }else{
    if(!bundled.has(source))throw Error('Неизвестное изображение.');
    bitmap=new Image();
    bitmap.src=source;
    await bitmap.decode();
  }
  const texture=new T.Texture(bitmap);
  // HTML images and ImageBitmaps have the same top-left origin with flipY off.
  texture.flipY=false;
  texture.premultiplyAlpha=true;
  texture.needsUpdate=true;
  texture.addEventListener('dispose',()=>bitmap.close?.());
  const ratio=bitmap.width/bitmap.height;
  // Build thumbnails and hit masks only when the editor actually needs them.
  let thumb,mask,w,h;
  function preview(size){
    if(thumb)return thumb;
    const c=document.createElement('canvas');
    w=c.width=Math.max(1,Math.round(size*Math.min(1,ratio)));
    h=c.height=Math.max(1,Math.round(size*Math.min(1,1/ratio)));
    const ctx=c.getContext('2d');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(bitmap,0,0,w,h);
    if(size===128)mask=ctx.getImageData(0,0,w,h).data;
    thumb=c.toDataURL(size===128?'image/png':'image/webp',.94);
    c.width=c.height=1;
    return thumb;
  }
  return {texture,ratio,pixels:bitmap.width*bitmap.height,preview,
    hit:(u,v)=>mask[4*(Math.floor(v*h)*w+Math.floor(u*w))+3]>12,
    release:()=>{thumb=mask=null;}};
}
function quad(geometry){
  const mat=new T.ShaderMaterial({
    uniforms:{rect:{value:new T.Vector4()},photo:{value:null},alpha:{value:1}},
    depthTest:false,depthWrite:false,transparent:true,premultipliedAlpha:true,
    vertexShader:`uniform vec4 rect; varying vec2 coord;
    void main(){
      coord=vec2(uv.x,1.-uv.y);
      gl_Position=vec4(rect.xy+position.xy*rect.zw,0.,1.);
    }`,
    fragmentShader:`uniform sampler2D photo;uniform float alpha;varying vec2 coord;
    void main(){gl_FragColor=texture2D(photo,coord)*alpha;}`
  });
  const plane=new T.Mesh(geometry,mat);
  plane.frustumCulled=false;
  return plane;
}

export async function pictureScene(scene,project){
  project??=await projectStore();
  if(!project)throw Error('Сохранённая сцена не найдена.');
  const geometry=new T.PlaneGeometry(1,1),planes=[];
  const effects=weather(scene);
  const cache=new Map();
  // Only changed files are decoded. Edits, dragging and reordering reuse GPU storage.
  async function replace(next,reframe=false){
    const items=[next.background,...next.layers];
    const wanted=new Set(items.map(item=>item.source));
    const added=[];
    let pixels=0;
    try{
      for(const src of wanted){
        if(!cache.has(src)){
          cache.set(src,await asset(src));
          added.push(src);
        }
        pixels+=cache.get(src).pixels;
        if(pixels>24000000)throw Error('Для этой сцены слишком много крупных картинок. Уменьшите их размер.');
      }
    }catch(err){
      for(const src of added){cache.get(src).texture.dispose();cache.delete(src);}
      throw err;
    }
    // A replacement picture may have a completely different aspect ratio.
    // Rebind existing pins to the new crop at their current screen positions.
    // Undo and redo already contain the correct pins for their own image.
    if(reframe){
      const aspect=window.screen.width/window.screen.height;
      const crop=bg=>placement(bg,cache.get(bg.source).ratio,aspect,neutral);
      const before=crop(update.project.background),after=crop(next.background);
      for(const obj of next.layers){
        const rect=placement(obj,cache.get(obj.source).ratio,aspect,neutral,0,0,before);
        if(obj.pinX!=null)setPin(obj,'x',true,rect,after);
        if(obj.pinY!=null)setPin(obj,'y',true,rect,after);
      }
    }
    // Older saved examples have no pin keys. Preserve their edited location,
    // and honour an explicit unlock (null) in subsequent saves.
    if(next.background.source==='fuji.png'){
      for(const obj of next.layers){
        if(obj.source!=='sail.svg'||obj.pinY!==undefined)continue;
        const aspect=window.screen.width/window.screen.height;
        const back=placement(next.background,cache.get(next.background.source).ratio,aspect,neutral);
        obj.anchorY=72;
        setPin(obj,'y',true,placement(obj,cache.get(obj.source).ratio,aspect,neutral),back);
      }
    }
    for(const [source,entry] of cache){
      if(!wanted.has(source)){entry.texture.dispose();cache.delete(source);}
    }
    while(planes.length>items.length){
      const p=planes.pop();
      scene.remove(p);p.material.dispose();
    }
    items.forEach((item,i)=>{
      if(!planes[i]){
        const p=quad(geometry);
        p.renderOrder=i;
        planes.push(p);scene.add(p);
      }
      planes[i].material.uniforms.photo.value=cache.get(item.source).texture;
    });
    update.project=next;
  }
  function update(time,aspect,eye,options){
    const {background,layers,effects:fx}=update.project;
    const view=update.arranging?neutral:viewpoint(eye,options.distance);
    const back=placement(background,cache.get(background.source).ratio,aspect,view);
    for(let i=0;i<planes.length;i++){
      const p=planes[i],item=i===0?background:layers[i-1];
      p.visible=!item.hidden && item.opacity!==0;
      if(!p.visible)continue;
      const r=i===0?back:placement(item,cache.get(item.source).ratio,aspect,view,
        update.arranging?0:time,update.arranging?0:i*.9,back);
      const u=p.material.uniforms;
      u.rect.value.set(2*r.x-1,1-2*r.y,2*r.w,2*r.h);
      u.alpha.value=i===0?1:item.opacity/100;
    }
    effects(time,aspect,view,fx);
  }
  update.asset=item=>cache.get(item.source);
  update.releasePreviews=()=>{for(const entry of cache.values())entry.release();};
  update.still=()=>{
    const p=update.project,f=p.effects;
    return !(f.snow||f.rain||f.rays||f.mist||f.lights||f.petals) &&
      (update.arranging||!p.layers.some(hasMotion));
  };
  update.replace=replace;
  await replace(project);
  return update;
}
