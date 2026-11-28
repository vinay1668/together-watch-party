(() => {
  if(globalThis.__togetherDock)return;globalThis.__togetherDock=true;
  let host,frame,handle,expanded=true,ownerTabId,originalMargin,opening;
  const service=m=>chrome.runtime.sendMessage({target:'dock-service',...m});
  function setExpanded(value){
    expanded=value;
    if(!host)return;
    host.toggleAttribute('data-open',value);handle.setAttribute('aria-expanded',String(value));
    handle.setAttribute('aria-label',value?'Collapse Together':'Expand Together');handle.textContent=value?'›':'‹';
    document.documentElement.style.setProperty('margin-right',value?'min(400px, calc(100vw - 48px))':originalMargin.value,value?'important':originalMargin.priority || '');
  }
  async function open(toggle=false){
    if(opening){await opening;return;}
    if(host?.isConnected){setExpanded(toggle?!expanded:true);return;}
    opening=mount();try{await opening;}finally{opening=null;}
  }
  async function mount(){
    const context=await service({type:'context'});ownerTabId=context.tabId;
    if(!ownerTabId)return;
    originalMargin={value:document.documentElement.style.getPropertyValue('margin-right'),priority:document.documentElement.style.getPropertyPriority('margin-right')};
    host=document.createElement('div');host.id='together-sidebar';
    const root=host.attachShadow({mode:'open'});const style=document.createElement('style');
    style.textContent=`:host{all:initial!important;position:fixed!important;inset:0 0 0 auto!important;width:0!important;z-index:2147483646!important;pointer-events:none!important;display:block!important}aside{position:absolute;right:0;top:0;height:100dvh;width:min(400px,calc(100vw - 48px));transform:translateX(100%);transition:transform .28s cubic-bezier(.2,.8,.2,1);background:#f9f8ff;box-shadow:-8px 0 40px #30285816;border-left:1px solid #e7e1f4;pointer-events:auto}iframe{width:100%;height:100%;border:0;display:block;color-scheme:light}button{position:absolute;right:0;top:42%;width:30px;height:62px;border:1px solid #e4dcf5;border-right:0;border-radius:15px 0 0 15px;background:#f4efff;color:#7855c9;box-shadow:-3px 3px 15px #30285812;font:30px/1 system-ui;pointer-events:auto;cursor:pointer;transition:right .28s cubic-bezier(.2,.8,.2,1),background .2s}button:hover{background:#e9ddff}button:focus-visible{outline:3px solid #a88ce7;outline-offset:2px}:host([data-open]) aside{transform:translateX(0)}:host([data-open]) button{right:min(400px,calc(100vw - 48px))}@media(prefers-reduced-motion:reduce){aside,button{transition:none}}`;
    const aside=document.createElement('aside');aside.setAttribute('aria-label','Together watch room');
    frame=document.createElement('iframe');frame.title='Together watch room';
    frame.allow='microphone; camera; autoplay; picture-in-picture; clipboard-write';
    frame.src=chrome.runtime.getURL(`room.html?dock=1&tabId=${ownerTabId}`);aside.append(frame);
    handle=document.createElement('button');handle.type='button';handle.onclick=()=>setExpanded(!expanded);handle.setAttribute('aria-controls','room');aside.id='room';
    root.append(style,aside,handle);document.documentElement.append(host);setExpanded(true);
  }
  function remove(){if(!host)return;document.documentElement.style.setProperty('margin-right',originalMargin.value,originalMargin.priority);host.remove();host=null;}
  chrome.runtime.onMessage.addListener((m,sender,reply)=>{
    if(sender.id!==chrome.runtime.id||m.target!=='dock')return;
    if(m.type==='remove'){remove();reply({ok:true});return;}
    if(m.type==='collapse'){setExpanded(false);reply({ok:true});return;}
    open(m.type==='toggle').then(()=>reply({ok:true})).catch(e=>reply({error:e.message}));return true;
  });
  document.addEventListener('fullscreenchange',()=>{
    if(!host)return;const full=document.fullscreenElement;
    // moveBefore preserves the iframe document and its live media when supported.
    const parent=full&&full.tagName!=='VIDEO'?full:document.documentElement;
    if(host.parentNode!==parent && parent.moveBefore)parent.moveBefore(host,null);
  });
  service({type:'context'}).then(c=>{if(c.state?.running&&c.state.ownerTabId===c.tabId)open();}).catch(()=>{});
})();
