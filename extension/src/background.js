import * as library from './library-store.js';
import {validMediaData} from './core.js';
const supported = url => /^https:\/\/([\w-]+\.)*(youtube\.com|netflix\.com|hotstar\.com|jiohotstar\.com)\//.test(url || '');
const state = async () => (await chrome.storage.session.get('dockSession')).dockSession;
async function ensure(tabId, toggle = false) {
  try {
    await chrome.scripting.executeScript({target:{tabId},files:['src/dock.js']});
    await chrome.tabs.sendMessage(tabId,{target:'dock',type:toggle?'toggle':'open'});
  } catch { /* The page may still be navigating. onUpdated retries after load. */ }
}
chrome.action.onClicked.addListener(async tab => {
  const current=await state();
  if(current?.running && current.ownerTabId!==tab.id){
    const owner=await chrome.tabs.get(current.ownerTabId).catch(()=>null);
    if(owner){await chrome.windows.update(owner.windowId,{focused:true});await chrome.tabs.update(owner.id,{active:true});await ensure(owner.id);return;}
  }
  if(supported(tab.url)) {
    await chrome.storage.session.set({preferredTab:tab.id,dockSession:{...current,ownerTabId:tab.id,expanded:true}});
    await ensure(tab.id,true);
  } else {
    const url=chrome.runtime.getURL('room.html');
    const existing=(await chrome.tabs.query({})).find(t=>t.url===url);
    if(existing)await chrome.tabs.update(existing.id,{active:true});else await chrome.tabs.create({url});
  }
});
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(m.target==='library'){
    if(!sender.url?.startsWith(chrome.runtime.getURL('')))return;
    (async()=>{
      if(m.type==='list')return await library.assets();
      if(m.type==='remove'&&typeof m.asset==='string')return await library.removeAsset(m.asset);
      const a=m.asset;
      if(m.type==='save'&&a&&typeof a.id==='string'&&a.id.length<=50&&typeof a.name==='string'&&a.name.length<=60&&['audio','gif'].includes(a.kind)&&validMediaData(a.data,a.kind==='gif'?'gif':'audio')){
        const list=await library.assets();if(list.length>=24&&!list.some(item=>item.id===a.id))throw new Error('Your local library is full.');
        return await library.saveAsset(a);
      }
      throw new Error('Invalid library request.');
    })().then(value=>reply({value})).catch(error=>reply({error:error.message}));return true;
  }
  if(m.target!=='dock-service')return;
  (async()=>{
    const current=await state();
    if(m.type==='context')return {tabId:sender.tab?.id,state:current};
    if(m.type==='claim'){
      const ownerTabId=sender.tab?.id;
      if(!ownerTabId)throw new Error('The room must belong to a browser tab.');
      if(current?.running && current.ownerTabId!==ownerTabId)throw new Error('Your room is already open in another tab. Click Together there.');
      const next={...current,ownerTabId,running:true,expanded:true};
      await chrome.storage.session.set({dockSession:next});return next;
    }
    if(m.type==='leave' && current?.ownerTabId===sender.tab?.id){await chrome.storage.session.set({dockSession:{...current,running:false,mic:false,camera:false}});return {ok:true};}
    if(m.type==='media' && current?.ownerTabId===sender.tab?.id){await chrome.storage.session.set({dockSession:{...current,mic:!!m.mic,camera:!!m.camera}});return {ok:true};}
    if(m.type==='transfer' && current?.ownerTabId===sender.tab?.id && current.running){
      const next=await chrome.tabs.get(m.tabId);
      if(!supported(next.url)&&!supported(next.pendingUrl))throw new Error('Choose a supported video website.');
      await chrome.storage.session.set({preferredTab:next.id,dockSession:{...current,ownerTabId:next.id,expanded:true}});
      if(sender.tab.id!==next.id)await chrome.tabs.sendMessage(sender.tab.id,{target:'dock',type:'remove'}).catch(()=>{});
      if(next.status==='complete')await ensure(next.id);
      return {ok:true};
    }
    return {ok:false};
  })().then(reply).catch(e=>reply({error:e.message}));return true;
});
chrome.tabs.onUpdated.addListener(async(tabId,change,tab)=>{
  if(change.status!=='complete'||!supported(tab.url))return;
  const current=await state();if(current?.ownerTabId===tabId)await ensure(tabId);
});
chrome.tabs.onRemoved.addListener(async tabId=>{const current=await state();if(current?.ownerTabId===tabId)await chrome.storage.session.remove('dockSession');});
