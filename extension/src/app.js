import {api as chrome} from './engine-api.js';
import {onAction,render,setViewStreams,viewCommand} from './engine-view.js';
import {icon} from './icons.js';
import { newCode, normalizedCode, MAX_FILE, EMOJIS, SOUNDS, GIFS, gifURL, validMediaData, safeWatchURL, contentIdentity, projectedPosition } from './core.js';
import {QuickInvite,newShortCode,shortCode} from './invites.js';
import { RoomTransport, DEFAULT_ICE } from './transport.js';
import { MediaController } from './media.js';
import { SyncController } from './sync.js';
import { assets, saveAsset, removeAsset, fileData } from './library.js';

const $ = id => document.getElementById(id);
const embedded=true;
let ownerTabId=null;
const dockService=message=>chrome.runtime.sendMessage({target:'dock-service',...message});
const transport = new RoomTransport(), media = new MediaController(transport), invite=new QuickInvite();
let prefs, role = 'host', tabId = null, currentState = null, remoteName = 'Your person', activePanel = 'chat', unread = 0;
let soundVolume = .35, friendVolume = 1, toastTimer, friendURL, remoteMedia = {mic:false,camera:false};
let customAssets = [], statsTimer, ducked = false, duckTimer, lastDuckRefresh = 0, lastEffect = 0, lastRemoteEffect = 0, busy = false;
let following = false, followedContent = '', queuedVideo = null, watchRetry = null, sessionMode='auto';
let initialized,attachRetry;
const connectionLog = [];
const activeSounds = new Set();
const sync = new SyncController(transport, player);
const soundLabels = {bruh:['🗿','Bass drop'], bonk:['🔨','Bonk'], crickets:['🦗','Crickets'], sad:['🎺','Sad trombone'], airhorn:['📣','Air horn'], wow:['✨','Cosmic wow']};
const gifLabels = {love:'love',laugh:'laugh',wow:'wow',dance:'dance',cry:'cry',popcorn:'popcorn'};

function toast(message) {
  ($('settings-dialog').open ? $('settings-dialog') : document.body).append($('toast'));
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5000);
}
function errorMessage(error) {
  const messages = { NotAllowedError:'Allow microphone/camera access when Brave asks. You can change access in the address bar.',
    NotFoundError:'The requested media device was not found. Check device settings.',
    NotReadableError:'That device is busy. Close other apps using it and try again.',
    OverconstrainedError:'That device is unavailable. Try the system default microphone.' };
  return messages[error.name] || error.message || 'Something went wrong. Try again.';
}
function safely(fn) { return async event => { try { await fn(event); } catch(e) { toast(errorMessage(e)); } }; }
function initial(name) { return (Array.from(name.trim())[0] || 'Y').toUpperCase(); }
function profile() {
  const name = $('display-name').value.trim().slice(0,40) || 'You';
  $('rail-initial').textContent = initial(name); $('local-avatar').textContent = initial(name);
  transport.name = name; return name;
}
function chooseRole(value) {
  role = value;
  for (const key of ['host','guest']) { $(`role-${key}`).classList.toggle('selected', key === role); $(`role-${key}`).setAttribute('aria-pressed', String(key === role)); }
  $('connect').firstChild.textContent = role === 'host' ? 'Open our room ' : 'Join our room ';
  $('room-code').readOnly=role==='host';
  $('room-code').value=role==='host'?(prefs?.shortCode || ''):(prefs?.lastJoinCode || prefs?.pendingJoinCode || '');
  $('role-hint').textContent=role==='host'?'Start hosting, then read the six digits to your friend. You approve who enters.':prefs?.trusted?'Enter a new code, or leave blank to reconnect to your saved private room.':'Enter the host’s six digits. They must approve you before anything is shared.';
}
async function player(message) {
  if (!tabId) return {ok:false,error:'Attach your video tab first.'};
  try { return await chrome.tabs.sendMessage(tabId, {target:'player',...message}); }
  catch { return {ok:false,error:'Video tab disconnected. Refresh it and attach again.'}; }
}

async function autoAttachHost() {
  if (tabId && currentState) return;
  await refreshTabs();
  const candidates = (await chrome.tabs.query({})).filter(t => safeWatchURL(t.url));
  const {preferredTab} = await chrome.storage.session.get('preferredTab');
  const chosen = candidates.find(t=>t.id===ownerTabId) || candidates.find(t => t.id === preferredTab) || candidates.find(t => t.active) || candidates[0];
  if (!chosen) return;
  $('video-tabs').value = String(chosen.id); await attach();
}
async function followVideo(state) {
  if(following){queuedVideo=state;return;}
  if(currentState?.content===state.content||!safeWatchURL(state.url)||followedContent===state.content)return;
  following=true;followedContent=state.content;
  try{
    $('sync-status').textContent='Switching video… your call stays connected';
    tabId=null;
    const result=await dockService({type:'navigate',url:state.url});
    if(result?.error)throw new Error(result.error);
    ownerTabId=result.tabId;await attachOwner();
  }catch(e){followedContent='';throw e;}finally{following=false;if(queuedVideo){const next=queuedVideo;queuedVideo=null;await followVideo(next);}}
}
async function attachOwner(){
  if(!ownerTabId)return;
  const tab=await chrome.tabs.get(ownerTabId).catch(()=>null);
  if(!tab||!safeWatchURL(tab.url))return;
  clearTimeout(attachRetry);
  try{await refreshTabs();$('video-tabs').value=String(ownerTabId);await attach();}
  catch(e){if(tab.status==='loading')attachRetry=setTimeout(()=>attachOwner().catch(()=>{}),600);else throw e;}
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(m.target==='engine-tab-context'){ownerTabId=m.tabId;attachOwner().then(()=>reply({ok:true})).catch(e=>reply({error:e.message}));return true;}
});

async function refreshTabs() {
  const tabs = (await chrome.tabs.query({})).filter(t => /^https?:/.test(t.url || ''));
  const previous = $('video-tabs').value; $('video-tabs').replaceChildren();
  const placeholder = document.createElement('option'); placeholder.value = ''; placeholder.textContent = 'Choose a video tab…'; $('video-tabs').append(placeholder);
  for (const t of tabs) {
    const option = document.createElement('option'); option.value = String(t.id); option.textContent = t.title || new URL(t.url).hostname; $('video-tabs').append(option);
  }
  const {preferredTab} = await chrome.storage.session.get('preferredTab');
  const desired = tabId || ownerTabId || Number(previous) || preferredTab;
  if (tabs.some(t => t.id === desired)) $('video-tabs').value = String(desired);
}
async function attach() {
  const next = Number($('video-tabs').value);
  if (!next) return toast('Open a video, then select its tab here.');
  if (tabId && tabId !== next) await player({type:'unbind'});
  try {
    await chrome.scripting.executeScript({ target:{tabId:next}, files:['src/player.js'] });
  } catch {
    // Declarative content scripts already run on the supported services. Other
    // sites need the activeTab grant obtained by clicking the extension there.
  }
  tabId = next;
  const response = await player({type:'bind'});
  if (!response?.ok) { tabId = null; throw new Error('Click the Together toolbar icon while on the video tab, then attach it again.'); }
  $('attach').textContent = 'Attached';
  updatePlayer(response.state); toast('Video ready. Your room stays connected when you collapse the sidebar.');
}
function updatePlayer(state) {
  currentState = state;if(state?.content===followedContent)followedContent='';sync.updateLocal(state);
  $('player-title').textContent = state?.title || 'Start a video in your attached tab.';
  icon($('play-pause'),state?.paused===false?'pause':'play');render();
}
chrome.runtime.onMessage.addListener((m, sender) => {
  if (m.target !== 'room' || sender.id !== chrome.runtime.id || sender.tab?.id !== tabId) return;
  if (m.type === 'player-state') updatePlayer(m.state);
  else if (m.type === 'player-intent') { updatePlayer(m.state); sync.intent(m.action, m.state); }
  else if (m.type === 'player-buffer') sync.localBuffer(m.waiting, m.content);
});
chrome.tabs.onRemoved.addListener(id => {
  if (id === tabId) { tabId = null; updatePlayer(null); $('attach').textContent = 'Attach'; $('sync-status').textContent = 'Video tab closed'; }
});
function iceOptions(){const iceServers=[...DEFAULT_ICE];if(prefs.turnURL)iceServers.push({urls:prefs.turnURL,username:prefs.turnUser,credential:prefs.turnPassword});return {iceServers,name:profile()};}
async function startPrivateRoom(secret){
  normalizedCode(secret);
  await transport.start({code:secret,role,mode:sessionMode,...iceOptions()});
  if(role==='host' && sessionMode!=='manual')await invite.host(secret,{...iceOptions(),code:prefs.shortCode});
}
async function connect({resume=false}={}) {
  if(busy)return;
  const entry=$('room-code').value.trim();
  sessionMode=prefs.mode || 'auto';const manual=sessionMode==='manual';
  if(role==='guest' && !manual && !resume && entry)shortCode(entry);
  if(role==='guest' && !manual && !entry && !prefs.trusted)throw new Error('Enter the host’s six-digit code.');
  busy=true;$('connect').disabled=true;
  try{
    prefs={...prefs,name:profile(),role};if(role==='guest'&&entry&&!manual)prefs.pendingJoinCode=shortCode(entry);await chrome.storage.local.set({preferences:prefs});
    const claim=await dockService({type:'claim'});if(claim?.error)throw new Error(claim.error);
    if(role==='host')await autoAttachHost();
    $('setup').hidden=true;$('connected-room').hidden=false;$('intro').hidden=true;
    $('connection-badge').className='connection-badge waiting';$('connection-badge').lastElementChild.textContent='WAITING';
    $('room-label').textContent=role==='host'?'Opening your private room…':'Requesting an invitation…';
    if(role==='host' || manual || (prefs.trusted && (resume || !entry || shortCode(entry)===prefs.lastJoinCode))){await startPrivateRoom(prefs.code);}
    else {await invite.join(entry,iceOptions());}
    if(manual){$('settings-dialog').showModal();$('manual-token').closest('details').open=true;}
  }catch(error){
    invite.stop();transport.stop();await dockService({type:'leave'});$('setup').hidden=false;$('connected-room').hidden=true;throw error;
  }finally{busy=false;$('connect').disabled=false;}
}
invite.addEventListener('status',e=>{$('connection-status').textContent=e.detail;});
invite.addEventListener('error',safely(async e=>{
  if(role==='guest'&&!transport.connected){
    invite.stop();await dockService({type:'leave'});$('setup').hidden=false;$('connected-room').hidden=true;$('guest-check-card').hidden=true;
    $('connection-badge').className='connection-badge';$('connection-badge').lastElementChild.textContent='NOT JOINED';
  }
  $('connection-status').textContent=e.detail;toast(e.detail);
}));
invite.addEventListener('unavailable',()=>{if(role==='host'){$('copy-code').disabled=true;if(!invite.locked)$('join-number-note').textContent='Reconnecting. Wait until this code is reserved again.';}});
invite.addEventListener('code',safely(async e=>{
  prefs.shortCode=e.detail.code;await chrome.storage.local.set({preferences:prefs});
  $('room-code').value=e.detail.code;$('join-number').textContent=e.detail.code.replace(/(...)(...)/,'$1 $2');
  $('join-number-card').hidden=false;$('copy-code').disabled=invite.locked;$('join-number-note').textContent=invite.locked?'Invitation locked. Only the approved device can reconnect.':'Read this number to your friend. Entry needs your approval.';
}));
invite.addEventListener('request',e=>{
  $('join-request').hidden=!e.detail;$('check-compared').checked=false;$('approve-guest').disabled=true;
  if(e.detail){$('request-name').textContent=e.detail.name;$('request-check').textContent=e.detail.check;}
});
invite.addEventListener('waiting',e=>{
  $('guest-check-card').hidden=false;$('guest-check').textContent=e.detail.check;
  $('connection-status').textContent='Waiting for host approval. Compare the check value over your other call.';
});
invite.addEventListener('locked',()=>{
  $('join-request').hidden=true;$('copy-code').disabled=true;
  $('join-number-note').textContent='Invitation locked. Only the approved device can reconnect.';
});
invite.addEventListener('grant',safely(async e=>{
  prefs={...prefs,code:e.detail.secret,lastJoinCode:e.detail.code,pendingJoinCode:'',trusted:true};
  await chrome.storage.local.set({preferences:prefs});$('guest-check-card').hidden=true;
  await startPrivateRoom(e.detail.secret);
}));
$('check-compared').onchange=()=>{$('approve-guest').disabled=!$('check-compared').checked;};
$('approve-guest').onclick=()=>{if($('check-compared').checked&&!invite.approve(invite.pending?.id))toast('That request expired. Ask your friend to try again.');};
$('reject-guest').onclick=()=>invite.reject(invite.pending?.id);
async function disconnect() {
  invite.stop();$('join-request').hidden=true;$('guest-check-card').hidden=true;$('join-number-card').hidden=true;
  clearTimeout(watchRetry); followedContent = '';
  await dockService({type:'leave'});
  await cue('leave'); transport.stop(); media.stop();
  clearInterval(statsTimer); clearTimeout(duckTimer); await setDucking(false);
  $('remote-audio').srcObject = null; $('remote-video').srcObject = null;
  remoteMedia = {mic:false,camera:false}; remoteName = 'Your person'; renderRemote();
  document.body.classList.remove('in-call','room-view');
  $('setup').hidden = false; $('connected-room').hidden = true; $('intro').hidden = false;
  $('connection-badge').className = 'connection-badge'; $('connection-badge').lastElementChild.textContent = 'OFFLINE';
  $('connection-status').textContent = 'You left the room. Your code is saved for next time.';
  $('people-count').textContent = '1 / 2'; $('latency').textContent = 'VOICE FIRST';
  $('footer-status').textContent = 'A private room, made for two.';
  $('friend-caption').textContent = 'Saving a seat for your person';
  $('friend-subcaption').textContent = 'A good movie is better together.';
  $('enable-playback').hidden = true; sync.target = null; sync.buffering.clear(); sync.resumeAfterBuffer = false;
}
transport.addEventListener('status', e => {
  $('connection-status').textContent = e.detail;
  connectionLog.push(`${new Date().toISOString()} ${e.detail}`);
  if (connectionLog.length > 40) connectionLog.shift();
  $('connection-detail').textContent = connectionLog.join('\n');
});
transport.addEventListener('error', e => { $('connection-status').textContent = e.detail; toast(e.detail); });
transport.addEventListener('connected', safely(async e => {
  if(role==='host')invite.lock();
  remoteName = e.detail.name || 'Your person';
  document.body.classList.add('in-call');
  $('connection-badge').className = 'connection-badge connected'; $('connection-badge').lastElementChild.textContent = 'CONNECTED';
  $('room-label').textContent = 'Just you two. Just right.'; $('people-count').textContent = '2 / 2';
  $('friend-caption').textContent = `${remoteName} is here`; $('friend-subcaption').textContent = 'Camera off. Good company on.';
  $('footer-status').textContent = 'Encrypted connection · no chat history stored';
  renderRemote(); updateMedia(); systemMessage(`${remoteName} joined the couch.`);
  if (transport.role === 'host') { transport.send({type:'sync',enabled:sync.enabled}); sync.resync(); }
  await cue('join');
  clearInterval(statsTimer); statsTimer = setInterval(inspectConnection, 3000);
}));
transport.addEventListener('disconnected', () => {
  $('connection-badge').className = 'connection-badge waiting'; $('connection-badge').lastElementChild.textContent = 'RECONNECTING';
  $('people-count').textContent = '1 / 2'; remoteMedia = {mic:false,camera:false}; renderRemote();
  $('remote-audio').srcObject = null; $('remote-video').srcObject = null;
  $('friend-caption').textContent = 'Waiting for your person to return';
  systemMessage(`${remoteName} disconnected. Playback is now local.`); cue('leave'); setDucking(false); clearInterval(statsTimer);
});
transport.addEventListener('latency', e => { $('latency').textContent = `${e.detail} MS`; });
transport.addEventListener('stream', safely(async e => {
  for(const track of e.detail.getVideoTracks())for(const event of ['mute','unmute','ended'])track.addEventListener(event,renderRemote);
  setViewStreams(media.local,e.detail).catch(()=>{});
  $('remote-video').srcObject = e.detail; $('remote-audio').srcObject = e.detail;
  $('remote-audio').volume = friendVolume; $('remote-audio').muted = media.deafened;
  try { await $('remote-audio').play(); $('enable-playback').hidden = true; }
  catch { $('enable-playback').hidden = false; }
  media.meter(e.detail, 'remote'); renderRemote();
}));
sync.addEventListener('navigate',safely(e=>followVideo(e.detail)));
sync.addEventListener('status', e => { $('sync-status').textContent = e.detail; });
sync.addEventListener('enabled', e => { $('sync-enabled').checked = e.detail; });

function renderRemote() {
  $('friend-label').textContent = remoteName;
  $('friend-avatar').textContent = transport.connected ? initial(remoteName) : '♡';
  const videoTrack=transport.remoteStream.getVideoTracks()[0];
  const camera = remoteMedia.camera && transport.connected && videoTrack?.readyState==='live' && !videoTrack.muted;
  if(transport.connected)$('friend-subcaption').textContent=remoteMedia.camera&&!camera?'Waiting for your friend’s camera…':'Camera off. Voice stays on.';
  $('camera-stage').classList.toggle('has-camera',camera);
  $('remote-video').hidden = !camera; $('remote-placeholder').hidden = camera;
  $('remote-media-label').textContent = transport.connected ? remoteMedia.mic ? '' : '· mic off' : '';
}
function updateMedia() {
  const micActive = !!media.local.getAudioTracks().find(t => t.enabled && t.readyState === 'live');
  const cameraActive = !!media.local.getVideoTracks().find(t => t.readyState === 'live');
  $('mic').setAttribute('aria-pressed', String(micActive)); $('mic').querySelector('small').textContent = micActive ? 'Mic on' : 'Mic off';
  $('mic').setAttribute('aria-label', micActive ? 'Mute microphone' : 'Enable microphone');
  $('camera').setAttribute('aria-pressed', String(cameraActive)); $('camera').querySelector('small').textContent = cameraActive ? 'Camera on' : 'Camera';
  $('camera').setAttribute('aria-label', cameraActive ? 'Turn camera off' : 'Enable camera');
  $('deafen').setAttribute('aria-pressed', String(media.deafened)); $('ptt').setAttribute('aria-pressed', String(media.pushToTalk));
  $('talk').hidden = !media.pushToTalk; $('local-video').hidden = !cameraActive; $('local-avatar').hidden = cameraActive;
  $('local-video').srcObject = media.local;setViewStreams(media.local,transport.remoteStream).catch(()=>{});
  $('remote-audio').muted = media.deafened;
  transport.send({type:'media', mic:micActive, camera:cameraActive});
  if(transport.connected)dockService({type:'media',mic:micActive,camera:cameraActive}).catch(()=>{});
}
media.addEventListener('change', updateMedia);
media.addEventListener('error',e=>{$('camera-status').hidden=false;$('camera-status').textContent=e.detail.message;toast(e.detail.message);});
media.addEventListener('levels', e => {
  const local = e.detail.local > .025 && !media.muted && !media.deafened && (!media.pushToTalk || media.talking);
  const remote = e.detail.remote > .025 && remoteMedia.mic && !media.deafened && transport.connected;
  $('local-speaking').classList.toggle('speaking', local); $('remote-speaking').classList.toggle('speaking', remote);
  if (remote && prefs.ducking !== false) {
    clearTimeout(duckTimer); setDucking(true); duckTimer = setTimeout(() => setDucking(false), 650);
  }
});
async function setDucking(value) {
  if (value === ducked && (!value || Date.now() - lastDuckRefresh < 1000)) return;
  lastDuckRefresh = Date.now();
  ducked = value; await player({type:'duck', enabled:value});
}
async function inspectConnection() {
  try {
    if (!transport.pc || !transport.connected) return;
    const reports = await transport.pc.getStats(); let pair, audio;
    reports.forEach(r => {
      if (r.type === 'transport' && r.selectedCandidatePairId) pair = reports.get(r.selectedCandidatePairId);
      if (r.type === 'inbound-rtp' && r.kind === 'audio') audio = r;
    });
    const candidate = pair && reports.get(pair.localCandidateId);
    const relayed = candidate?.candidateType === 'relay' || (pair && reports.get(pair.remoteCandidateId)?.candidateType === 'relay');
    $('footer-status').textContent = `${relayed ? 'Encrypted relay' : 'Encrypted peer connection'} · no chat history stored`;
    if (audio) $('latency').title = `Audio jitter: ${Math.round((audio.jitter || 0)*1000)} ms · packets lost: ${Math.max(0,audio.packetsLost || 0)}`;
  } catch { /* Stats are optional and do not interrupt the call. */ }
}
async function devices() {
  const available = await navigator.mediaDevices.enumerateDevices(); const select = $('mic-device');
  const current = select.value || prefs.micDevice || ''; select.replaceChildren();
  const base = document.createElement('option'); base.value = ''; base.textContent = 'System default'; select.append(base);
  available.filter(d => d.kind === 'audioinput').forEach((d,i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `Microphone ${i+1}`; select.append(o); });
  select.value = current;
  const cameras=$('camera-device'),selected=cameras.value||prefs.cameraDevice||'';cameras.replaceChildren();
  for(const [i,d] of [{deviceId:'',label:'System default'},...available.filter(d=>d.kind==='videoinput')].entries()){const option=document.createElement('option');option.value=d.deviceId;option.textContent=d.label||`Camera ${i}`;cameras.append(option);}cameras.value=selected;
}
async function playSound(src, isBoard = true) {
  if (media.deafened || (isBoard && prefs.soundboard === false) || soundVolume === 0) return;
  if (activeSounds.size >= 3) return;
  const audio = new Audio(src); audio.volume = isBoard ? soundVolume : Math.min(.25, soundVolume);
  activeSounds.add(audio);
  const finish = () => { activeSounds.delete(audio); };
  audio.onended = finish; audio.onerror = finish;
  setTimeout(() => { audio.pause(); finish(); }, 12000);
  try { await audio.play(); } catch { finish(); toast('Click a room control once to allow sound playback.'); }
}
async function cue(name) { if (prefs?.cues !== false) await playSound(`assets/sounds/${name}.wav`, false); }
function switchPanel(panel) {
  activePanel = panel;
  for (const key of ['chat','reactions','sounds','gifs']) {
    $(`panel-${key}`).hidden = key !== panel; $(`tab-${key}`).classList.toggle('selected', key === panel);
    $(`tab-${key}`).setAttribute('aria-selected', String(key === panel)); $(`tab-${key}`).tabIndex = key === panel ? 0 : -1;
  }
  if (panel === 'chat') { unread = 0; $('unread').hidden = true; $('messages').scrollTop = $('messages').scrollHeight; }
}
function trimMessages() { while ($('messages').children.length > 150) $('messages').firstElementChild.remove(); }
function systemMessage(text) {
  $('messages').querySelector('.chat-welcome')?.remove(); const line = document.createElement('div'); line.className = 'message system'; line.textContent = text;
  $('messages').append(line); trimMessages(); $('messages').scrollTop = $('messages').scrollHeight;
}
function addMessage({text, gif, self = false}) {
  $('messages').querySelector('.chat-welcome')?.remove();
  const row = document.createElement('div'); row.className = `message${self?' self':''}`;
  const avatar = document.createElement('div'); avatar.className = 'message-avatar'; avatar.textContent = initial(self ? profile() : remoteName);
  const content = document.createElement('div'); content.className = 'message-content';
  const meta = document.createElement('div'); meta.className = 'message-meta';
  const name = document.createElement('strong'); name.textContent = self ? profile() : remoteName;
  const time = document.createElement('time'); time.textContent = new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}); meta.append(name,time); content.append(meta);
  if (gif) { const img = document.createElement('img'); img.src = gif; img.alt = 'GIF reaction'; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; content.append(img); }
  else { const p = document.createElement('p'); p.textContent = text; content.append(p); }
  row.append(avatar,content); $('messages').append(row); trimMessages(); $('messages').scrollTop = $('messages').scrollHeight;
  if (!self && activePanel !== 'chat') { unread++; $('unread').textContent = String(unread); $('unread').hidden = false; }
}
async function gifSource(value) {
  if (!GIFS.includes(value)) return value;
  return fileData(await (await fetch(`assets/gifs/${value}.gif`)).blob());
}
async function showEffect(kind, value, self) {
  const display = kind === 'gif' ? await gifSource(value) : kind === 'sound' ? soundLabels[value]?.[0] || '♬' : kind === 'clip' ? '♬' : value;
  const node = document.createElement('div'); node.className = 'stage-reaction'; node.style.left = `${20+Math.random()*50}%`;
  if (kind === 'gif') { const img = document.createElement('img'); img.src = display; img.alt = 'GIF reaction'; img.referrerPolicy = 'no-referrer'; node.append(img); }
  else node.textContent = display;
  $('stage-reactions').append(node); setTimeout(() => node.remove(), 3000);
  await player({type:'reaction', kind:kind === 'gif' ? 'gif' : 'emoji', value:display, name:self ? profile() : remoteName});
  if (kind === 'sound') await playSound(`assets/sounds/${value}.wav`);
  if (kind === 'gif') addMessage({gif:display,self});
}
async function sendEffect(type, value, extra = {}) {
  if (Date.now() - lastEffect < 700) return;
  lastEffect = Date.now();
  const sent = transport.send({type,value,...extra});
  if (!sent) toast('Previewing locally. Connect with your friend to share it.');
  await showEffect(type,value,true);
  if (type === 'clip') await playSound(value);
}
transport.addEventListener('message', safely(async e => {
  const m = e.detail;
  if (m.type === 'chat') addMessage({text:m.text});
  else if (['emoji','gif','sound','clip'].includes(m.type)) {
    if (Date.now() - lastRemoteEffect < 500) return; lastRemoteEffect = Date.now();
    await showEffect(m.type,m.value,false);
    if (m.type === 'clip') await playSound(m.value);
  } else if (m.type === 'profile') { remoteName = m.name; renderRemote(); }
  else if (m.type === 'media') { remoteMedia = m; renderRemote(); }
  else if (m.type === 'state' && safeWatchURL(m.state.url)) {
    friendURL = m.state.url; $('open-friend-video').hidden = currentState?.content === m.state.content;
    if(sync.enabled)await followVideo(m.state);
  }
}));
function renderLibrary() {
  $('emoji-grid').replaceChildren();
  for (const emoji of EMOJIS) { const b = document.createElement('button'); b.textContent = emoji; b.setAttribute('aria-label',`Send ${emoji}`); b.onclick = safely(() => sendEffect('emoji',emoji)); $('emoji-grid').append(b); }
  $('sound-grid').replaceChildren();
  for (const sound of SOUNDS) soundTile(soundLabels[sound][0], soundLabels[sound][1], () => sendEffect('sound',sound));
  for (const a of customAssets.filter(a => a.kind === 'audio')) soundTile('♬',a.name,() => sendEffect('clip',a.data,{name:a.name}),a.id);
  renderGifs();
}
function soundTile(emoji,name,action,id) {
  const b = document.createElement('button'); b.className = 'sound-tile'; b.title = id ? 'Click to send. Shift-click to remove from your library.' : `Send ${name}`;
  const icon = document.createElement('span'); icon.textContent = emoji; const label = document.createElement('small'); label.textContent = name;
  b.append(icon,label); b.onclick = safely(async e => { if (id && e.shiftKey) await deleteAsset(id); else await action(); }); $('sound-grid').append(b);
}
function renderGifs() {
  const query = $('gif-search').value.trim().toLowerCase(); $('gif-grid').replaceChildren();
  const list = [...GIFS.map(id => ({id,name:gifLabels[id],data:`assets/gifs/${id}.gif`})), ...customAssets.filter(a => a.kind === 'gif')];
  for (const a of list.filter(a => a.name.toLowerCase().includes(query))) {
    const b = document.createElement('button'); b.className = 'gif-tile'; b.title = `Send ${a.name}${a.kind ? ' · Shift-click to remove' : ''}`;
    const img = document.createElement('img'); img.src = a.data; img.alt = a.name; img.loading = 'lazy';
    const label = document.createElement('small'); label.textContent = a.name; b.append(img,label);
    b.onclick = safely(async e => { if (a.kind && e.shiftKey) await deleteAsset(a.id); else await sendEffect('gif',a.kind ? a.data : a.id); }); $('gif-grid').append(b);
  }
  if (!$('gif-grid').children.length) { const p = document.createElement('p'); p.className = 'panel-hint'; p.textContent = 'No matching moods. Try uploading one.'; $('gif-grid').append(p); }
}
async function deleteAsset(id) { await removeAsset(id); customAssets = customAssets.filter(a => a.id !== id); renderLibrary(); toast('Removed from your local library.'); }
async function upload(file,kind) {
  if (!file) return;
  if (file.size > MAX_FILE) throw new Error('Choose a file smaller than 240 KB. Short clips keep voice fast.');
  if (customAssets.length >= 24) throw new Error('Your library is full. Shift-click an uploaded item to remove it.');
  const data = await fileData(file);
  if (!validMediaData(data,kind === 'gif' ? 'gif' : 'audio')) throw new Error('Use GIF/WebP images or WAV/MP3/OGG/WebM audio.');
  if (kind === 'audio') {
    const audio = new Audio(data);
    await new Promise((resolve,reject) => { const timeout = setTimeout(() => reject(new Error('Could not read the audio clip.')), 5000); audio.onloadedmetadata = () => { clearTimeout(timeout); resolve(); }; audio.onerror = () => {clearTimeout(timeout);reject(new Error('This audio format cannot be played.'));}; });
    if (!Number.isFinite(audio.duration) || audio.duration > 10) throw new Error('Keep soundboard clips under 10 seconds.');
  }
  const asset = {id:crypto.randomUUID(),name:file.name.replace(/\.[^.]+$/,'').slice(0,35),kind,data};
  await saveAsset(asset); customAssets.push(asset); renderLibrary(); toast('Added to your library. Click it to share.');
}
function populateSettings() {
  $('pairing-mode').value = prefs.mode || 'auto'; $('turn-url').value = prefs.turnURL || ''; $('turn-user').value = prefs.turnUser || ''; $('turn-password').value = prefs.turnPassword || '';
  $('friend-volume').value = Math.round(friendVolume*100); $('volume-value').value = `${Math.round(friendVolume*100)}%`;
  $('sound-volume').value = Math.round(soundVolume*100); $('sound-value').value = `${Math.round(soundVolume*100)}%`;
  $('soundboard-enabled').checked = prefs.soundboard !== false; $('cues-enabled').checked = prefs.cues !== false; $('ducking-enabled').checked = prefs.ducking !== false;
}
async function saveSettings() {
  const turnURL = $('turn-url').value.trim();
  if (turnURL && !/^turns?:[^\s]+$/.test(turnURL)) throw new Error('Use a turn: or turns: relay URL.');
  const previousMic = prefs.micDevice,previousCamera=prefs.cameraDevice;
  prefs = {...prefs, mode:$('pairing-mode').value, turnURL, turnUser:$('turn-user').value, turnPassword:$('turn-password').value,
    friendVolume,soundVolume,soundboard:$('soundboard-enabled').checked,cues:$('cues-enabled').checked,ducking:$('ducking-enabled').checked,micDevice:$('mic-device').value,cameraDevice:$('camera-device').value};
  media.deviceId = prefs.micDevice;media.cameraDeviceId=prefs.cameraDevice;
  if(media.local.getVideoTracks().length&&previousCamera!==prefs.cameraDevice)await media.enableCamera(prefs.cameraDevice);
  if (previousMic !== prefs.micDevice && media.local.getAudioTracks().length) await media.enableMic(prefs.micDevice);
  await chrome.storage.local.set({preferences:prefs});
  if (!prefs.ducking) await setDucking(false);
  $('settings-dialog').close(); toast('Settings saved.');
}

$('role-host').onclick = () => chooseRole('host'); $('role-guest').onclick = () => chooseRole('guest');
$('connect').onclick = safely(connect); $('disconnect').onclick = safely(disconnect);
$('copy-code').onclick=safely(async()=>{
  if(role!=='host'||!invite.ready||invite.locked)return toast('Start hosting to reserve a code, or reopen invitations in settings.');
  await copyText(invite.code);toast('Six-digit join code copied. You still approve the guest.');
});
$('show-code').onclick=()=>toast('This number is only for requesting entry. Your private room key stays hidden.');
$('display-name').onchange = safely(async () => { const name = profile(); prefs.name = name; await chrome.storage.local.set({preferences:prefs}); transport.send({type:'profile',name}); });
$('refresh-tabs').onclick = safely(refreshTabs); $('attach').onclick = safely(attach);
$('mic').onclick = safely(async () => { await media.context(); await media.toggleMic(); await devices(); await cue('mute'); });
$('camera').onclick=safely(async()=>{$('camera').disabled=true;try{await media.toggleCamera();$('camera-status').hidden=true;}catch(e){$('camera-status').hidden=false;$('camera-status').textContent=e.message;throw e;}finally{$('camera').disabled=false;render();}});
$('deafen').onclick = () => { media.deafened = !media.deafened; media.updateMic(); updateMedia(); if(media.deafened) { activeSounds.forEach(a => a.pause()); activeSounds.clear(); setDucking(false); } };
$('ptt').onclick = safely(async () => {
  media.pushToTalk = !media.pushToTalk; media.talking = false;
  if (media.pushToTalk && !media.local.getAudioTracks().some(t => t.readyState === 'live')) await media.enableMic(media.deviceId);
  media.updateMic(); updateMedia();
});
$('talk').onpointerdown = e => { e.preventDefault(); $('talk').setPointerCapture(e.pointerId); media.setPTT(true); };
for (const type of ['pointerup','pointercancel','lostpointercapture']) $('talk').addEventListener(type,() => media.setPTT(false));
document.addEventListener('keydown', e => { if (media.pushToTalk && e.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(e.target.tagName) && !e.repeat && !$('settings-dialog').open) {e.preventDefault();media.setPTT(true);} });
document.addEventListener('keyup', e => {if(e.code==='Space')media.setPTT(false);});
window.addEventListener('blur', () => media.setPTT(false));
$('enable-playback').onclick = safely(async () => { await $('remote-audio').play(); $('enable-playback').hidden = true; await media.context(); });
$('float-camera').onclick = safely(async () => {
  if (!remoteMedia.camera || !transport.connected) return toast('Your friend needs to turn their camera on first.');
  if (!document.pictureInPictureEnabled) return toast('Picture-in-picture is unavailable in this browser. Keep your room sidebar open.');
  if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await $('remote-video').requestPictureInPicture();
});
$('run-diagnostics').onclick = safely(() => chrome.tabs.create({url:chrome.runtime.getURL('diagnostics.html')}));
$('copy-diagnostics').onclick = safely(async () => { await copyText(connectionLog.join('\n')); toast('Connection log copied. No room code or media is included.'); });
$('retry-connect').onclick = safely(async () => { await disconnect(); await connect(); });
$('collapse-panel').onclick = safely(async()=>{if(embedded)await chrome.tabs.sendMessage(ownerTabId,{target:'dock',type:'collapse'});else toast('Click Together on a video tab to use the sidebar.');});
$('room-nav').onclick = () => window.scrollTo({top:0,behavior:'smooth'});
$('play-pause').onclick = safely(async () => {
  const result = await player({type:'read'}); if (!result?.state) return toast(result?.error || 'Start a video first.');
  const state = {...result.state, paused:!result.state.paused, at:Date.now()};
  const response = await player({type:'apply',...state}); if (!response.ok) throw new Error(response.error);
  updatePlayer(response.state); sync.intent(state.paused?'pause':'play',state);
});
$('back-ten').onclick = safely(async () => {
  const result = await player({type:'read'}); if (!result?.state) return toast('Attach a playing video first.');
  const state = {...result.state, position:Math.max(0,result.state.position-10),at:Date.now()};
  const response = await player({type:'apply',...state}); if(!response.ok) throw new Error(response.error);
  updatePlayer(response.state); sync.intent('seek',state);
});
$('resync').onclick = () => {if(!transport.connected)toast('Connect with your friend first.');else sync.resync();};
$('sync-enabled').onchange = () => sync.setEnabled($('sync-enabled').checked);
$('open-friend-video').onclick = safely(async () => { const url = safeWatchURL(friendURL); if(url) await chrome.tabs.create({url}); });
for (const key of ['chat','reactions','sounds','gifs']) {
  $(`tab-${key}`).onclick = () => switchPanel(key);
  $(`tab-${key}`).onkeydown = e => { if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const keys=['chat','reactions','sounds','gifs']; const index=e.key==='Home'?0:e.key==='End'?3:(keys.indexOf(key)+(e.key==='ArrowRight'?1:3))%4;switchPanel(keys[index]);$(`tab-${keys[index]}`).focus(); };
}
$('chat-form').onsubmit = safely(async e => {
  e.preventDefault(); const text = $('chat-input').value.trim(); if(!text)return;
  if(!transport.send({type:'chat',text}))return toast('Your friend needs to be connected before you can send a message.');
  addMessage({text,self:true}); $('chat-input').value = ''; switchPanel('chat');
});
$('gif-search').oninput = renderGifs;
$('gif-url-form').onsubmit = safely(async e => { e.preventDefault(); const url=gifURL($('gif-url').value);if(!url)throw new Error('Paste an HTTPS link ending in .gif or .webp.');await sendEffect('gif',url);$('gif-url').value=''; });
$('upload-sound').onclick=()=>viewCommand('file',{id:'sound-file'});$('upload-gif').onclick=()=>viewCommand('file',{id:'gif-file'});
$('sound-file').onchange = safely(async e => {await upload(e.target.files[0],'audio');e.target.value='';});
$('gif-file').onchange = safely(async e => {await upload(e.target.files[0],'gif');e.target.value='';});
$('settings-open').onclick = safely(async () => {populateSettings();await devices();$('settings-dialog').showModal();});
$('settings-close').onclick = () => $('settings-dialog').close(); $('settings-save').onclick = safely(saveSettings);
$('friend-volume').oninput = () => {friendVolume=Number($('friend-volume').value)/100;$('remote-audio').volume=friendVolume;$('volume-value').value=`${Math.round(friendVolume*100)}%`;};
$('sound-volume').oninput = () => {soundVolume=Number($('sound-volume').value)/100;$('sound-value').value=`${Math.round(soundVolume*100)}%`;};
$('new-room').onclick=safely(async()=>{
  if((!transport.stopped&&transport.code)||!invite.stopped)return toast('Leave first. A new private room revokes previously approved devices.');
  prefs={...prefs,code:newCode(),shortCode:newShortCode(prefs.shortCode),lastJoinCode:'',pendingJoinCode:'',trusted:false,role:'host'};
  await chrome.storage.local.set({preferences:prefs});chooseRole('host');toast('New private room created. Previous invitations no longer grant access.');
});
$('reopen-invite').onclick=safely(async()=>{
  if(prefs.mode==='manual')return toast('Short join codes need automatic pairing.');
  if(role!=='host'||transport.stopped)return toast('Start hosting first.');
  if(transport.connected)return toast('The room is full. Leave the current call before inviting another person.');
  await invite.host(prefs.code,{...iceOptions(),code:newShortCode(prefs.shortCode)});$('settings-dialog').close();
});
$('manual-key-copy').onclick=safely(async()=>{await copyText(prefs.code);toast('Private key copied for manual pairing only. Share it privately.');});
$('manual-key-import').onclick=safely(async()=>{const value=$('manual-key').value.trim();normalizedCode(value);prefs.code=value;prefs.trusted=true;await chrome.storage.local.set({preferences:prefs});$('manual-key').value='';toast('Private invitation saved for manual pairing.');});
$('manual-create').onclick = safely(async () => {
  if(transport.stopped || transport.mode!=='manual' || role!=='host')throw new Error('Choose manual pairing, save settings, then open the room as host.');
  $('manual-create').disabled=true;$('manual-copy').disabled=true;try{$('manual-token').value=await transport.manualOffer();toast('Invitation ready. Copy it to your friend.');}finally{$('manual-create').disabled=false;$('manual-copy').disabled=false;}
});
$('manual-copy').onclick = safely(async () => {if(!$('manual-token').value)return toast('Create or import an invitation first.');await copyText($('manual-token').value);toast('Pairing message copied.');});
$('manual-import').onclick = safely(async () => {
  if(transport.stopped || transport.mode!=='manual')throw new Error('Choose manual pairing, save settings, then open/join the room.');
  $('manual-import').disabled=true;$('manual-copy').disabled=true;try{const reply=await transport.manualImport($('manual-token').value);$('manual-token').value=reply;toast(reply?'Reply ready. Copy it back to the host.':'Reply accepted. Connecting…');}finally{$('manual-import').disabled=false;$('manual-copy').disabled=false;}
});
window.addEventListener('beforeunload', () => {invite.stop();player({type:'duck',enabled:false});player({type:'unbind'});transport.stop();media.stop();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)media.setPTT(false);});

async function init() {
  const stored = await chrome.storage.local.get('preferences');
  prefs = stored.preferences || {};
  const hadPrivate=!!prefs.code;
  if(!prefs.code){prefs.code=newCode();await chrome.storage.local.set({preferences:prefs});}
  if(!prefs.shortCode){prefs.shortCode=newShortCode();await chrome.storage.local.set({preferences:prefs});}
  if(!prefs.invitesVersion){prefs.trusted=hadPrivate&&prefs.role==='guest';prefs.invitesVersion=1;await chrome.storage.local.set({preferences:prefs});}
  $('room-code').value=prefs.shortCode; $('display-name').value=prefs.name || ''; chooseRole(prefs.role || 'host'); profile();
  soundVolume=Number.isFinite(prefs.soundVolume)?prefs.soundVolume:.35;friendVolume=Number.isFinite(prefs.friendVolume)?prefs.friendVolume:1;media.deviceId=prefs.micDevice || '';media.cameraDeviceId=prefs.cameraDevice||'';
  populateSettings(); switchPanel('chat'); customAssets=await assets();renderLibrary();await refreshTabs();
  if($('video-tabs').value) await attach();
  if(embedded){
    const {state,tabId:contextTab}=await dockService({type:'context'});ownerTabId=contextTab;await attachOwner();
    if(state?.running && state.ownerTabId===ownerTabId){
      // Existing offscreen calls are never restarted by a view attachment.
      await connect({resume:true});
      if(state.mic)await media.enableMic(media.deviceId).catch(e=>toast(errorMessage(e)));
      if(state.camera)await media.toggleCamera().catch(e=>toast(errorMessage(e)));
    }
  }
}
async function copyText(text){viewCommand('clipboard',{text});}
$('workspace-watch').onclick=()=>{document.body.classList.remove('room-view');$('workspace-watch').setAttribute('aria-pressed','true');$('workspace-room').setAttribute('aria-pressed','false');render();};
$('workspace-room').onclick=()=>{document.body.classList.add('room-view');$('workspace-room').setAttribute('aria-pressed','true');$('workspace-watch').setAttribute('aria-pressed','false');render();};
onAction(safely(async(action)=>{
  await initialized;
  if(!action||typeof action.type!=='string')return;
  if(action.type==='notice'){toast(String(action.text).slice(0,500));return;}
  if(action.type==='upload'){
    if(!['gif-file','sound-file'].includes(action.id)||typeof action.data!=='string'||action.data.length>330000)return;
    const bytes=Uint8Array.from(atob(action.data),c=>c.charCodeAt(0));
    await upload(new File([bytes],String(action.name).slice(0,100),{type:String(action.mime).slice(0,50)}),action.id==='gif-file'?'gif':'audio');return;
  }
  if(action.type==='talk'){media.setPTT(!!action.down);return;}
  if(action.type==='details'){const details=document.querySelectorAll('details')[action.index];if(details)details.open=!details.open;return;}
  let element=action.id?$(action.id):$(action.parent)?.children[action.index];
  if(!element||element.disabled)return;
  if(['input','change'].includes(action.type)){
    if(!element.matches('input,textarea,select'))return;
    if(element.type==='checkbox')element.checked=!!action.checked;else element.value=String(action.value||'').slice(0,150000);
    element.dispatchEvent(new Event(action.type,{bubbles:true}));
  }else if(action.type==='submit'&&element.matches('form'))element.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  else if(action.type==='click'&&element.matches('button'))element.dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:!!action.shiftKey}));
}));
initialized=init().then(render).catch(e=>{toast(errorMessage(e));render();});
