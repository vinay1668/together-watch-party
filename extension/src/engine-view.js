// The persistent call document projects its first-party UI to disposable sidebar
// views. No room key, browser cookie or arbitrary script is exposed to web pages.
const runtime=chrome.runtime;
const views=new Map();let previousSnapshot;const blobs=new Map();
let actionHandler,activeView,streams={remote:null,local:null},renderTimer;
export function onAction(fn){actionHandler=fn;}
export function viewCommand(kind,detail){runtime.sendMessage({target:'view-command',kind,detail,viewId:activeView}).catch(()=>{});}
function snapshot(){
 const fields={};for(const e of document.querySelectorAll('input,textarea,select'))fields[e.id]={value:e.value,checked:e.checked};
 const app=document.querySelector('.app').cloneNode(true);
 for(const img of app.querySelectorAll('img[src^="data:image/"]')){
  const data=img.getAttribute('src');let url=blobs.get(data);
  if(!url){const [prefix,encoded]=data.split(',');const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));url=URL.createObjectURL(new Blob([bytes],{type:prefix.slice(5).split(';')[0]}));blobs.set(data,url);if(blobs.size>256){const oldest=blobs.keys().next().value;URL.revokeObjectURL(blobs.get(oldest));blobs.delete(oldest);}}
  img.setAttribute('src',url);
 }
 const dialog=document.querySelector('dialog').cloneNode(true);dialog.querySelector('#toast')?.remove();
 return {html:app.outerHTML,dialog:dialog.outerHTML,toast:document.querySelector('#toast').outerHTML,fields,bodyClass:document.body.className,dialogOpen:document.querySelector('dialog').open};
}
export function render(){clearTimeout(renderTimer);renderTimer=setTimeout(()=>{const state=snapshot(),encoded=JSON.stringify(state);if(encoded===previousSnapshot)return;previousSnapshot=encoded;runtime.sendMessage({target:'view-state',state}).catch(()=>{});},60);}
new MutationObserver(render).observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});
function gather(pc){if(pc.iceGatheringState==='complete')return Promise.resolve();return new Promise(resolve=>{const timer=setTimeout(done,2000);function done(){clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);resolve();}function check(){if(pc.iceGatheringState==='complete')done();}pc.addEventListener('icegatheringstatechange',check);});}
export async function setViewStreams(local,remote){
 streams={local,remote};
 for(const {pc} of views.values()){
  const tracks=[remote?.getAudioTracks()[0],remote?.getVideoTracks()[0],local?.getVideoTracks()[0]];
  for(let i=0;i<3;i++)await pc.getTransceivers()[i]?.sender.replaceTrack(tracks[i]||null).catch(()=>{});
 }
}
async function attach(id){
 views.get(id)?.pc.close();const pc=new RTCPeerConnection({iceServers:[],bundlePolicy:'max-bundle'});views.set(id,{pc});
 const tracks=[streams.remote?.getAudioTracks()[0],streams.remote?.getVideoTracks()[0],streams.local?.getVideoTracks()[0]];
 for(const [i,kind] of ['audio','video','video'].entries())pc.addTransceiver(tracks[i]||kind,{direction:'sendonly'});
 await pc.setLocalDescription(await pc.createOffer());await gather(pc);
 if(views.get(id)?.pc!==pc)return;
 await runtime.sendMessage({target:'view-media',viewId:id,description:pc.localDescription.toJSON()});render();
}
runtime.onMessage.addListener((m,sender,reply)=>{
 if(sender.id!==runtime.id)return;
 if(m.target==='engine-view'){
  (async()=>{
   if(m.kind==='attach')await attach(m.viewId);
   if(m.kind==='detach'){views.get(m.viewId)?.pc.close();views.delete(m.viewId);}
   if(m.kind==='answer'){const p=views.get(m.viewId)?.pc;if(p?.signalingState==='have-local-offer')await p.setRemoteDescription(m.description);}
   if(m.kind==='action'){activeView=m.viewId;await actionHandler?.(m.action,m.tabId);render();}
   return {ok:true};
  })().then(reply).catch(e=>reply({error:e.message}));return true;
 }
});
