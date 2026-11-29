(() => {
  if (globalThis.__togetherPlayer) return;
  globalThis.__togetherPlayer = true;
  let bound = false, video, timer, observer, ignoreUntil = 0, buffering = false, lastURL = location.href;
  let overlay, shadow, originalVolume = null, duckLease = null;
  const send = payload => chrome.runtime.sendMessage({ target:'room', ...payload }).catch(() => {});
  function identity() {
    const u = new URL(location.href);
    if (/(^|\.)youtube\.com$/.test(u.hostname)) return `youtube:${u.searchParams.get('v') || u.pathname.split('/').filter(Boolean).pop() || ''}`;
    if (/(^|\.)netflix\.com$/.test(u.hostname)) return `netflix:${u.pathname.match(/\/watch\/(\d+)/)?.[1] || u.pathname}`;
    return `${u.hostname.replace(/^www\./,'')}:${u.pathname.replace(/\/$/,'')}`;
  }
  function candidates(root = document) {
    const result = [...root.querySelectorAll('video')];
    for (const e of root.querySelectorAll('*')) if (e.shadowRoot) result.push(...candidates(e.shadowRoot));
    return result;
  }
  function findVideo() {
    const list = [...document.querySelectorAll('video')];
    const found = (list.length ? list : candidates()).filter(v => v.getBoundingClientRect().width > 80)
      .sort((a,b) => (b.clientWidth*b.clientHeight) - (a.clientWidth*a.clientHeight))[0];
    if (found !== video) { detach(); video = found; if (video) attach(); }
  }
  function state() {
    if (!video) return null;
    const live = video.duration === Infinity;
    return { content:identity(), position:Number.isFinite(video.currentTime) ? video.currentTime : 0,
      paused:video.paused, rate:video.playbackRate, live, at:Date.now(), buffering,
      title:document.title.slice(0,200), url:location.href, duration:Number.isFinite(video.duration) ? video.duration : 0 };
  }
  function publish() {
    if (!bound) return;
    if (!video?.isConnected || lastURL !== location.href) { lastURL = location.href; findVideo(); }
    send({ type:'player-state', state:state() });
  }
  function changed(event) {
    if (!bound || performance.now() < ignoreUntil) return;
    if (location.hostname.endsWith('youtube.com') && document.querySelector('.html5-video-player.ad-showing')) return;
    const action = { play:'play', pause:'pause', seeked:'seek', ratechange:'rate' }[event.type];
    if (action) send({ type:'player-intent', action, state:state() });
  }
  function waiting() {
    setTimeout(() => {
      if (bound && video && !video.paused && !video.seeking && video.readyState < 3 && !buffering) {
        buffering = true; send({ type:'player-buffer', waiting:true, content:identity() });
      }
    }, 450);
  }
  function ready() {
    if (buffering) { buffering = false; send({ type:'player-buffer', waiting:false, content:identity() }); }
  }
  function attach() {
    for (const event of ['play','pause','seeked','ratechange']) video.addEventListener(event, changed);
    video.addEventListener('waiting', waiting); video.addEventListener('canplay', ready); video.addEventListener('playing', ready);
  }
  function detach() {
    if (!video) return;
    if (originalVolume !== null) { video.volume=originalVolume; originalVolume=null; }
    clearTimeout(duckLease);
    for (const event of ['play','pause','seeked','ratechange']) video.removeEventListener(event, changed);
    video.removeEventListener('waiting', waiting); video.removeEventListener('canplay', ready); video.removeEventListener('playing', ready);
    buffering = false;
  }
  function makeOverlay() {
    if (overlay?.isConnected) return;
    overlay = document.createElement('div'); overlay.id = 'together-reactions';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;overflow:hidden;';
    shadow = overlay.attachShadow({mode:'closed'});
    const css = document.createElement('style');
    css.textContent = `:host{all:initial}.reaction{position:absolute;bottom:8%;left:var(--x);font:48px system-ui;animation:rise 3.5s ease-out forwards;filter:drop-shadow(0 4px 10px #0008)}.reaction img{max-width:180px;max-height:150px;border-radius:18px}.reaction small{display:block;color:white;background:#232338;border-radius:12px;padding:6px 12px;font:13px system-ui;text-align:center}@keyframes rise{0%{transform:translateY(40px) scale(.6);opacity:0}12%{opacity:1;transform:translateY(0) scale(1)}80%{opacity:1}100%{transform:translateY(-260px) rotate(8deg);opacity:0}}@media(prefers-reduced-motion:reduce){.reaction{animation:none;opacity:1}}`;
    shadow.append(css); document.documentElement.append(overlay);
  }
  function reaction(m) {
    makeOverlay();
    const node = document.createElement('div'); node.className = 'reaction';
    node.style.setProperty('--x', `${15 + Math.random()*65}%`);
    if (m.kind === 'gif' && typeof m.value === 'string' && m.value.length < 350000 &&
      (/^data:image\/(gif|webp);base64,/.test(m.value) || /^https:\/\//.test(m.value))) {
      const img = document.createElement('img'); img.src = m.value; img.alt = 'GIF reaction'; img.referrerPolicy = 'no-referrer'; node.append(img);
    } else { node.textContent = typeof m.value === 'string' ? m.value.slice(0,12) : '🍿'; }
    if (m.name) { const label = document.createElement('small'); label.textContent = m.name.slice(0,40); node.append(label); }
    if (shadow.childElementCount > 12) shadow.children[1].remove();
    shadow.append(node); setTimeout(() => node.remove(), 3800);
  }
  document.addEventListener('fullscreenchange', () => {
    if (!overlay) return;
    const full = document.fullscreenElement;
    (full && full.tagName !== 'VIDEO' ? full : document.documentElement).append(overlay);
  });
  // A real local interaction takes priority over suppression of remote events.
  for (const type of ['pointerdown','keydown']) document.addEventListener(type, () => { ignoreUntil = 0; }, true);
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id || m.target !== 'player') return;
    (async () => {
      if (m.type === 'bind') {
        bound = true; findVideo(); clearInterval(timer); timer = setInterval(publish, 1000);
        observer?.disconnect(); observer = new MutationObserver(() => { if (!video?.isConnected) findVideo(); });
        observer.observe(document.documentElement, { childList:true, subtree:true });
        publish(); return { ok:true, state:state() };
      }
      if (m.type === 'unbind') { if(video && originalVolume !== null)video.volume=originalVolume;originalVolume=null;clearTimeout(duckLease);bound = false; clearInterval(timer); observer?.disconnect(); detach(); video = null; overlay?.remove(); return { ok:true }; }
      if (!bound) return { ok:false, error:'Attach this tab first.' };
      if (m.type === 'reaction') { reaction(m); return { ok:true }; }
      if (m.type === 'duck') {
        if (!video) return {ok:false};
        clearTimeout(duckLease);
        if (m.enabled) {
          if(originalVolume === null) originalVolume=video.volume;
          video.volume=originalVolume*.35;
          // Restore even if the extension window crashes or closes abruptly.
          duckLease=setTimeout(()=>{if(video && originalVolume!==null)video.volume=originalVolume;originalVolume=null;},2500);
        } else if(originalVolume!==null) {video.volume=originalVolume;originalVolume=null;}
        return {ok:true};
      }
      if (m.type === 'read') { findVideo(); return { ok:true, state:state() }; }
      if (m.type === 'apply') {
        if (!video) throw new Error('No video found. Start the video first.');
        if (m.content !== identity()) throw new Error('Open the same video on both computers.');
        if (!Number.isFinite(m.position) || m.position < 0 || !Number.isFinite(m.rate) || m.rate < .25 || m.rate > 4 || typeof m.paused !== 'boolean') throw new Error('Invalid playback command.');
        if (video.duration === Infinity) throw new Error('Live video sync is not supported yet.');
        ignoreUntil = performance.now() + 1800;
        if (m.paused) video.pause();
        if (Math.abs(video.currentTime - m.position) > .35) video.currentTime = Math.min(m.position, Number.isFinite(video.duration) ? Math.max(0, video.duration-.05) : m.position);
        if (video.playbackRate !== m.rate) video.playbackRate = m.rate;
        if (!m.paused) await video.play();
        return { ok:true, state:state() };
      }
      return { ok:false, error:'Unknown player command.' };
    })().then(reply).catch(e => reply({ ok:false, error:e.message }));
    return true;
  });
  chrome.runtime.sendMessage({target:'dock-service',type:'player-ready'}).catch(()=>{});
})();
