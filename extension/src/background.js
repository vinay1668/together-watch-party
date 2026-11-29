import * as library from './library-store.js';
import {validMediaData,safeWatchURL} from './core.js';
const supported=url=>!!safeWatchURL(url);
const state=async()=>(await chrome.storage.session.get('dockSession')).dockSession;
const engineURL=chrome.runtime.getURL('engine.html');
const views=new Map();let creating,lastSnapshot;
const isEngine=sender=>sender.url===engineURL;
const isView=sender=>sender.url?.startsWith(chrome.runtime.getURL('room.html'));
async function ensureEngine(){
 if(creating)return creating;
 creating=(async()=>{if(!await chrome.offscreen.hasDocument())await chrome.offscreen.createDocument({url:'engine.html',reasons:['WEB_RTC','USER_MEDIA','AUDIO_PLAYBACK'],justification:'Keep the approved watch-party call and audio alive while video tabs navigate or the sidebar closes.'});})();
 try{await creating;}finally{creating=null;}
}
async function engine(m){await ensureEngine();return chrome.runtime.sendMessage(m);}
async function ensure(tabId,toggle=false){
 try{await chrome.scripting.executeScript({target:{tabId},files:['src/dock.js']});await chrome.tabs.sendMessage(tabId,{target:'dock',type:toggle?'toggle':'open'});}catch{}
}
async function owner(tabId){
 const current=await state();await chrome.storage.session.set({preferredTab:tabId,dockSession:{...current,ownerTabId:tabId,expanded:true}});
 await engine({target:'engine-tab-context',tabId});
}
chrome.action.onClicked.addListener(async tab=>{
 if(supported(tab.url)){await owner(tab.id);await ensure(tab.id,true);}
 else {const url=chrome.runtime.getURL('room.html');const t=(await chrome.tabs.query({})).find(t=>t.url===url);if(t)await chrome.tabs.update(t.id,{active:true});else await chrome.tabs.create({url});}
});
chrome.runtime.onConnect.addListener(port=>{
 if(port.name!=='together-view'||!isView(port.sender))return;
 const id=crypto.randomUUID(),tabId=port.sender.tab?.id;views.set(id,{port,tabId});let queue=Promise.resolve();
 port.onMessage.addListener(m=>{queue=queue.then(async()=>{
  try{
   if(m.kind==='answer')await engine({target:'engine-view',kind:'answer',viewId:id,description:m.description});
   if(m.kind==='action'){
    const current=await state();if(!current?.ownerTabId&&tabId)await owner(tabId);
    await engine({target:'engine-view',kind:'action',viewId:id,tabId,action:m.action});
   }
  }catch(e){try{port.postMessage({kind:'error',message:e.message});}catch{}}
 });});
 port.onDisconnect.addListener(()=>{views.delete(id);chrome.runtime.sendMessage({target:'engine-view',kind:'detach',viewId:id}).catch(()=>{});});
 (async()=>{await ensureEngine();if(lastSnapshot)port.postMessage({kind:'state',state:lastSnapshot});await engine({target:'engine-view',kind:'attach',viewId:id,tabId});})().catch(()=>{});
});
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
 if(sender.id!==chrome.runtime.id)return;
 if(m.target==='view-state'&&isEngine(sender)){lastSnapshot=m.state;for(const {port} of views.values()){try{port.postMessage({kind:'state',state:m.state});}catch{}}return;}
 if(m.target==='view-media'&&isEngine(sender)){try{views.get(m.viewId)?.port.postMessage({kind:'media',description:m.description});}catch{}return;}
 if(m.target==='view-command'&&isEngine(sender)){for(const [id,{port}] of views){if(m.viewId&&m.viewId!==id)continue;{try{port.postMessage({kind:m.kind,detail:m.detail});}catch{}}}return;}
 if(m.target==='engine-api'&&isEngine(sender)){
  (async()=>{
   const a=m.args||[];
   switch(m.method){
    case 'storage.local.get':return chrome.storage.local.get(a[0]);case 'storage.local.set':return chrome.storage.local.set(a[0]);case 'storage.session.get':return chrome.storage.session.get(a[0]);
    case 'tabs.query':return chrome.tabs.query(a[0]);case 'tabs.get':return chrome.tabs.get(a[0]);
    case 'tabs.create':if(!safeWatchURL(a[0]?.url)&&!a[0]?.url?.startsWith(chrome.runtime.getURL('')))throw new Error('Unsupported tab URL');return chrome.tabs.create(a[0]);
    case 'tabs.update':if(a[1]?.url&&!safeWatchURL(a[1].url))throw new Error('Unsupported video URL');return chrome.tabs.update(a[0],a[1]);
    case 'tabs.sendMessage':return chrome.tabs.sendMessage(a[0],a[1]);
    case 'scripting.executeScript':if(JSON.stringify(a[0]?.files)!=='["src/player.js"]')throw new Error('Unsupported script');return chrome.scripting.executeScript(a[0]);
    default:throw new Error('Unsupported browser operation');
   }
  })().then(value=>reply({value})).catch(error=>reply({error:error.message}));return true;
 }
 if(m.target==='library'){
  if(!isEngine(sender)&&!isView(sender))return;
  (async()=>{
   if(m.type==='list')return library.assets();if(m.type==='remove'&&typeof m.asset==='string')return library.removeAsset(m.asset);
   const a=m.asset;if(m.type==='save'&&a&&typeof a.id==='string'&&a.id.length<=50&&typeof a.name==='string'&&a.name.length<=60&&['audio','gif'].includes(a.kind)&&validMediaData(a.data,a.kind==='gif'?'gif':'audio')){
    const list=await library.assets();if(list.length>=24&&!list.some(i=>i.id===a.id))throw new Error('Your local library is full.');return library.saveAsset(a);
   }throw new Error('Invalid library request');
  })().then(value=>reply({value})).catch(error=>reply({error:error.message}));return true;
 }
 if(m.target!=='dock-service')return;
 (async()=>{
  const current=await state();const tabId=isEngine(sender)?current?.ownerTabId:sender.tab?.id;
  if(m.type==='context')return {tabId,state:current};
  if(m.type==='player-ready'&&sender.tab&&supported(sender.tab.url)&&current?.ownerTabId===sender.tab.id){await owner(sender.tab.id);return {ok:true};}
  if(m.type==='claim'&&isEngine(sender)){if(!tabId)throw new Error('Open Together on your video tab.');const next={...current,running:true};await chrome.storage.session.set({dockSession:next});return next;}
  if(m.type==='leave'&&isEngine(sender)){await chrome.storage.session.set({dockSession:{...current,running:false,mic:false,camera:false}});return {ok:true};}
  if(m.type==='media'&&isEngine(sender)){await chrome.storage.session.set({dockSession:{...current,mic:!!m.mic,camera:!!m.camera}});return {ok:true};}
  if(m.type==='navigate'&&isEngine(sender)&&current?.running){
   const url=safeWatchURL(m.url);if(!url)throw new Error('Unsupported video URL');
   const bound=tabId?await chrome.tabs.get(tabId).catch(()=>null):null;
   const next=bound&&supported(bound.url)?await chrome.tabs.update(bound.id,{url,active:true}):await chrome.tabs.create({url,active:true});
   await owner(next.id);return {ok:true,tabId:next.id};
  }
  return {ok:false};
 })().then(reply).catch(error=>reply({error:error.message}));return true;
});
chrome.tabs.onUpdated.addListener(async(tabId,change,tab)=>{
 if(change.status!=='complete'||!supported(tab.url))return;
 const current=await state();if(current?.ownerTabId===tabId||(current?.running&&tab.active)){await owner(tabId);await ensure(tabId);}
});
chrome.tabs.onActivated.addListener(async info=>{const current=await state();if(!current?.running)return;const tab=await chrome.tabs.get(info.tabId).catch(()=>null);if(tab&&supported(tab.url)){await owner(tab.id);await ensure(tab.id);}});
chrome.tabs.onRemoved.addListener(async tabId=>{chrome.runtime.sendMessage({target:'engine-tab-removed',tabId}).catch(()=>{});const current=await state();if(current?.ownerTabId===tabId)await chrome.storage.session.set({dockSession:{...current,ownerTabId:null}});});
