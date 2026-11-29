const runtime=chrome.runtime;let port,pc;const streams={remote:new MediaStream(),local:new MediaStream()};
let sending=Promise.resolve();
const send=action=>{sending=sending.then(()=>port.postMessage({kind:'action',action})).catch(()=>{});};
// Keyed, conservative DOM reconciliation keeps focused inputs, video elements,
// GIFs, scroll positions and the current PiP element alive across UI updates.
function morph(current,next){
 if(current.nodeType!==next.nodeType||(current.nodeType===1&&(current.tagName!==next.tagName||current.id!==next.id))){current.replaceWith(next.cloneNode(true));return;}
 if(current.nodeType===3){if(current.data!==next.data)current.data=next.data;return;}
 if(current.nodeType!==1)return;
 for(const a of [...current.attributes])if(!next.hasAttribute(a.name)&&!(a.name==='open'&&current.tagName==='DIALOG'))current.removeAttribute(a.name);
 for(const a of next.attributes)if(!(a.name==='open'&&current.tagName==='DIALOG')&&current.getAttribute(a.name)!==a.value)current.setAttribute(a.name,a.value);
 const old=[...current.childNodes],fresh=[...next.childNodes];
 for(let i=0;i<fresh.length;i++){if(!current.childNodes[i])current.append(fresh[i].cloneNode(true));else morph(current.childNodes[i],fresh[i]);}
 while(current.childNodes.length>fresh.length)current.lastChild.remove();
}
function apply(state){
 document.body.append(document.getElementById('toast'));const parser=new DOMParser();
 for(const [selector,html] of [['.app',state.html],['#settings-dialog',state.dialog],['#toast',state.toast]]){
  const desired=parser.parseFromString(html,'text/html').body.firstElementChild;const current=document.querySelector(selector);
  if(current&&desired)morph(current,desired);
 }
 document.body.className=state.bodyClass;
 for(const [id,p] of Object.entries(state.fields)){const e=document.getElementById(id);if(!e)continue;if(e.type!=='file'&&document.activeElement!==e&&e.value!==p.value)e.value=p.value;if(e.type==='checkbox')e.checked=p.checked;}
 const dialog=document.querySelector('dialog');if(state.dialogOpen&&!dialog.open)dialog.showModal();if(!state.dialogOpen&&dialog.open)dialog.close();
 if(state.dialogOpen)dialog.append(document.getElementById('toast'));
 bindMedia();
}
function bindMedia(){
 const remote=document.getElementById('remote-video'),local=document.getElementById('local-video'),audio=document.getElementById('remote-audio');
 if(remote.srcObject!==streams.remote)remote.srcObject=streams.remote;
 if(local.srcObject!==streams.local)local.srcObject=streams.local;
 if(audio.srcObject!==streams.remote)audio.srcObject=streams.remote;
 // The persistent engine owns speaker output, avoiding duplicated audio.
 remote.muted=true;local.muted=true;audio.muted=true;
}
async function receiveMedia(description){
 pc?.close();pc=new RTCPeerConnection({iceServers:[],bundlePolicy:'max-bundle'});
 streams.remote=new MediaStream();streams.local=new MediaStream();
 pc.ontrack=e=>{(e.transceiver.mid==='2'?streams.local:streams.remote).addTrack(e.track);bindMedia();};
 await pc.setRemoteDescription(description);await pc.setLocalDescription(await pc.createAnswer());
 if(pc.iceGatheringState!=='complete')await new Promise(resolve=>{const timer=setTimeout(resolve,2000);pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timer);resolve();}};});
 port.postMessage({kind:'answer',description:pc.localDescription.toJSON()});
}
function start(){
 port=runtime.connect({name:'together-view'});
 port.onMessage.addListener(m=>{
  if(m.kind==='state')apply(m.state);
  if(m.kind==='media')receiveMedia(m.description).catch(e=>localError(e.message));
  if(m.kind==='clipboard')navigator.clipboard.writeText(m.detail.text).catch(()=>localError('Clipboard access was blocked.'));
  if(m.kind==='file')document.getElementById(m.detail.id)?.click();
 });
 port.onDisconnect.addListener(()=>{pc?.close();setTimeout(start,1000);});
}
function localError(text){send({type:'notice',text});const e=document.getElementById('toast');e.textContent=text;e.hidden=false;setTimeout(()=>{e.hidden=true;},7000);}
async function permission(kind){
 const control=document.getElementById(kind==='audio'?'mic':'camera');if(control.getAttribute('aria-pressed')==='true')return true;
 try{if((await navigator.permissions.query({name:kind==='audio'?'microphone':'camera'})).state==='granted')return true;}catch{}
 const device=document.getElementById(kind==='audio'?'mic-device':'camera-device')?.value;
 try{const stream=await navigator.mediaDevices.getUserMedia({[kind]:device?{deviceId:{exact:device}}:true});stream.getTracks().forEach(t=>t.stop());return true;}
 catch(e){const label=kind==='audio'?'Microphone':'Camera';localError(e.name==='NotFoundError'?`${label} not found. ${kind==='video'?'Your microphone can keep working. Select a camera in settings.':'Choose a microphone in settings.'}`:e.name==='NotAllowedError'?`${label} permission is blocked. Allow it for Together in Brave.`:e.name==='NotReadableError'?`${label} is busy or unavailable. Close other apps using it.`:`${label}: ${e.message}`);return false;}
}
document.addEventListener('click',async e=>{
 const summary=e.target.closest('summary');if(summary){e.preventDefault();send({type:'details',index:[...document.querySelectorAll('details')].indexOf(summary.parentElement)});return;}
 const button=e.target.closest('button');if(!button||button.disabled||button.closest('#settings-dialog')?.hidden)return;
 if(button.id==='collapse-panel'){const c=await runtime.sendMessage({target:'dock-service',type:'context'});if(c.tabId)await chrome.tabs.sendMessage(c.tabId,{target:'dock',type:'collapse'});return;}
 if(button.id==='float-camera'){
  try{const v=document.getElementById('remote-video');if(v.hidden||!v.videoWidth)throw new Error('Your friend needs to enable their camera first.');if(document.pictureInPictureElement)await document.exitPictureInPicture();else await v.requestPictureInPicture();}catch(error){localError(error.message);}return;
 }
 if(button.id==='mic'&&!await permission('audio'))return;
 if(button.id==='camera'&&!await permission('video'))return;
 if(button.id==='ptt'&&document.getElementById('mic').getAttribute('aria-pressed')!=='true'&&!await permission('audio'))return;
 if(button.type==='submit'&&button.closest('form'))return;
 const path=button.id?{id:button.id}:{parent:button.parentElement.id,index:[...button.parentElement.children].indexOf(button)};
 send({type:'click',...path,shiftKey:e.shiftKey});
});
for(const type of ['input','change'])document.addEventListener(type,async e=>{
 const el=e.target;if(!el.id||!el.matches('input,textarea,select'))return;
 if(el.type==='file'&&type==='change'&&el.files[0]){
  const f=el.files[0];if(f.size>240*1024)return localError('Choose a file smaller than 240 KB.');
  const bytes=new Uint8Array(await f.arrayBuffer());let binary='';for(const b of bytes)binary+=String.fromCharCode(b);
  send({type:'upload',id:el.id,name:f.name,mime:f.type,data:btoa(binary)});el.value='';return;
 }
 if(el.type!=='file')send({type,id:el.id,value:el.value,checked:el.checked});
});
document.addEventListener('submit',e=>{e.preventDefault();send({type:'submit',id:e.target.id});});
document.addEventListener('cancel',e=>{if(e.target.id==='settings-dialog'){e.preventDefault();send({type:'click',id:'settings-close'});}},true);
for(const type of ['pointerdown','pointerup','pointercancel'])document.addEventListener(type,e=>{if(e.target.closest('#talk')){e.preventDefault();send({type:'talk',down:type==='pointerdown'});}});
for(const type of ['keydown','keyup'])document.addEventListener(type,e=>{if(e.code==='Space'&&!e.target.matches('input,textarea,select,button')){e.preventDefault();send({type:'talk',down:type==='keydown'});}});
window.addEventListener('blur',()=>send({type:'talk',down:false}));
start();
