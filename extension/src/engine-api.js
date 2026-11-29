// Offscreen documents intentionally expose only chrome.runtime. Keep the small
// set of browser operations in the worker, not in a streaming page or generic RPC.
const runtime=globalThis.chrome.runtime;
const call=async(method,...args)=>{const r=await runtime.sendMessage({target:'engine-api',method,args});if(r?.error)throw new Error(r.error);return r?.value;};
const removed=[];
runtime.onMessage.addListener(m=>{if(m.target==='engine-tab-removed')for(const fn of removed)fn(m.tabId);});
export const api={runtime,
 storage:{local:{get:key=>call('storage.local.get',key),set:value=>call('storage.local.set',value)},session:{get:key=>call('storage.session.get',key)}},
 tabs:{query:query=>call('tabs.query',query),get:id=>call('tabs.get',id),create:opts=>call('tabs.create',opts),update:(id,opts)=>call('tabs.update',id,opts),sendMessage:(id,m)=>call('tabs.sendMessage',id,m),onRemoved:{addListener:fn=>removed.push(fn)}},
 scripting:{executeScript:opts=>call('scripting.executeScript',opts)}
};
