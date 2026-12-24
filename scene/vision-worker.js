// Classic worker: the MediaPipe Wasm bootstrap calls importScripts.
let detector,landmarks,profile,ProfileSearch,search,loading,session,nod;
function loadProfile(){
  if(!loading)loading=fetch('./lib/profile.bin').then(r=>{
    if(!r.ok)throw Error('profile');
    return r.arrayBuffer();
  }).then(bytes=>{search=new ProfileSearch(bytes);}).catch(()=>{});
}
async function init() {
  ({landmarks}=await import('./face.js'));
  const helpers=await import('./profile.js');
  const {NodBridge}=await import('./nod.js');
  nod=new NodBridge();
  profile=new helpers.ProfileBridge();
  ProfileSearch=helpers.ProfileSearch;
  const {FaceLandmarker,FilesetResolver}=await import('./lib/vision.js');
  const wasm=await FilesetResolver.forVisionTasks(new URL('./lib/wasm',location.href).href);
  const data=await fetch('./lib/face_landmarker.task');
  if(!data.ok) throw Error('face_landmarker.task');
  detector=await FaceLandmarker.createFromOptions(wasm,{
    baseOptions:{modelAssetBuffer:new Uint8Array(await data.arrayBuffer()),delegate:'CPU'},
    runningMode:'VIDEO', numFaces:1, minFaceDetectionConfidence:.49,
    minFacePresenceConfidence:.47, minTrackingConfidence:.5,
    outputFaceBlendshapes:false,outputFacialTransformationMatrixes:false
  });
  postMessage({ready:true});
}
init().catch(err=>postMessage({error:String(err)}));
onmessage=({data:{frame,time,debug,serial,base,reset}})=>{
  if(reset){nod.clear();profile.clear();return;}
  try {
    const {faceLandmarks:[points]}=detector.detectForVideo(frame,time);
    if(serial!==session){profile.clear();nod.clear();session=serial;}
    const w=frame.width,h=frame.height;
    let sample=points?landmarks(points,w,h):null;
    if(sample){
      nod.observe(frame,points,sample,time,base);
      profile.observe(sample,w,h,time);
      if(sample.side>.08)loadProfile();
    }else if(nod.ref){
      sample=nod.recover(frame,time);
    }else if(profile.last){
      loadProfile();
      if(search)sample=profile.recover(search,frame,time);
    }
    if(debug){
      const pick=ids=>ids.map(i=>[points[i].x,points[i].y]);
      const marks=sample?.nod?{nod:true}:sample?.profile?{box:profile.box}:sample && points?.length>=478 ? {
        face:pick([10,109,67,103,54,21,162,127,234,93,132,58,172,136,150,149,176,148,152,377,400,378,379,365,397,288,361,323,454,356,389,251,284,332,297,338]),
        eyes:pick([33,160,158,133,153,144,362,385,387,263,373,380]),
        irises:pick([468,473]),nose:pick([1])[0],center:[.5-sample.x/w,.5-sample.y/h]
      }:null;
      postMessage({sample,time,marks,frame,serial},[frame]);
    }else postMessage({sample,time,serial});
  } catch(err){postMessage({error:String(err)});}
  finally {frame.close();}
};
