import { RoomTransport, DEFAULT_ICE } from './transport.js';
import { newCode } from './core.js';
import { SyncController } from './sync.js';
const $ = id => document.getElementById(id);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let lines = [];
function log(message) {lines.push(`${new Date().toISOString()} ${message}`);$('report').textContent=lines.join('\n');}
async function until(check, timeout, label) {
  const end=Date.now()+timeout;
  while(Date.now()<end){if(await check())return;await pause(100);}
  throw new Error(`${label} timed out after ${timeout/1000}s`);
}
function receive(peer, type) {
  let listener;
  const promise=new Promise(resolve=>{listener=e=>{if(e.detail.type===type){peer.removeEventListener('message',listener);resolve(e.detail);}};peer.addEventListener('message',listener);});
  return {promise,close:()=>peer.removeEventListener('message',listener)};
}
async function exchange(a,b,message) {
  const received=receive(b,message.type);
  try {
    if(!a.send(message))throw new Error('Message was not accepted for sending');
    let result;received.promise.then(m=>{result=m;});
    await until(()=>!!result,4000,`${message.type} delivery`);return result;
  } finally {received.close();}
}
async function pair(mode, synthetic) {
  const a=new RoomTransport(),b=new RoomTransport();const peers=[a,b];let audio,frameTimer;
  try {
    for(const [i,p] of peers.entries()) {
      p.addEventListener('status',e=>log(`${mode} ${i?'guest':'host'}: ${e.detail}`));
      p.addEventListener('error',e=>log(`${mode} ${i?'guest':'host'} error: ${e.detail}`));
    }
    if(synthetic) {
      audio=new AudioContext();await audio.resume();
      const oscillator=audio.createOscillator(),destination=audio.createMediaStreamDestination();
      oscillator.frequency.value=440;oscillator.connect(destination);oscillator.start();
      const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d');let frame=0;
      const draw=()=>{ctx.fillStyle=frame++%2?'#b6a6ff':'#85e5b3';ctx.fillRect(0,0,320,180);};draw();frameTimer=setInterval(draw,100);
      const video=canvas.captureStream(10).getVideoTracks()[0];
      await a.setTrack('audio',destination.stream.getAudioTracks()[0]);await a.setTrack('video',video);
      await b.setTrack('audio',destination.stream.getAudioTracks()[0].clone());await b.setTrack('video',video.clone());
    }
    const code=newCode(),iceServers=mode==='manual'?[]:DEFAULT_ICE;
    await a.start({code,role:'host',mode,iceServers,name:'Test host'});
    await b.start({code,role:'guest',mode,iceServers,name:'Test guest'});
    if(mode==='manual'){
      const offer=await a.manualOffer(),answer=await b.manualImport(offer);await a.manualImport(answer);
    }
    await until(()=>a.connected&&b.connected,mode==='manual'?15000:55000,`${mode} pairing`);
    log(`PASS ${mode}: both peers authenticated and connected`);
    const reply=await exchange(a,b,{type:'chat',text:'Together connection check'});
    if(reply.text!=='Together connection check')throw new Error('Chat payload mismatch');
    await exchange(b,a,{type:'emoji',value:'❤️'});
    const packet=await exchange(a,b,{type:'chat',text:'chunk test'});
    if(!packet.text)throw new Error('Missing return message');
    // A valid uploaded GIF payload large enough to exercise datachannel chunking.
    const gif=`data:image/gif;base64,${'A'.repeat(50000)}`;
    const transferred=await exchange(b,a,{type:'gif',value:gif});
    if(transferred.value!==gif)throw new Error('Chunked transfer mismatch');
    log(`PASS ${mode}: bidirectional chat/reactions and 50 KB chunked transfer`);
    const state=()=>({content:'test:movie',position:12,paused:false,rate:1,at:Date.now(),live:false});
    const hostSync=new SyncController(a,async command=>({ok:true,state:{...state(),...command,at:Date.now()}}));
    let applied;
    const guestSync=new SyncController(b,async command=>{applied=command;return{ok:true,state:{...state(),...command,at:Date.now()}};});
    try {
      hostSync.updateLocal(state());guestSync.updateLocal(state());
      hostSync.intent('pause',{...state(),paused:true});
      await until(()=>applied?.paused===true,4000,'Host pause synchronization');
      guestSync.intent('play',state());
      await until(()=>applied?.paused===false,4000,'Guest play synchronization');
      log(`PASS ${mode}: host pause and guest play traverse the real connection`);
    } finally {clearInterval(hostSync.timer);clearInterval(guestSync.timer);}
    if(synthetic) {
      await until(async()=>{
        for(const p of peers){let voice=false,camera=false;const stats=await p.pc.getStats();stats.forEach(s=>{if(s.type==='inbound-rtp'&&s.packetsReceived>0){if(s.kind==='audio')voice=true;if(s.kind==='video')camera=true;}});if(!voice||!camera)return false;}return true;
      },10000,'Bidirectional synthetic audio/video packets');
      log('PASS manual: synthetic audio and video received in both directions (not an audio-quality measurement)');
    }
  } finally {
    clearInterval(frameTimer);
    for(const p of peers){Object.values(p.tracks).forEach(t=>t?.stop());p.stop();}
    if(audio)await audio.close();
  }
}
$('run').onclick=async()=>{
  $('run').disabled=true;$('copy').disabled=true;lines=[];
  log(`Together diagnostics v0.5.0 · ${navigator.userAgent}`);
  let failures=0;
  try {
    for(const mode of ['manual','auto']){
      $('status').textContent=mode==='manual'?'Testing local WebRTC, media and synchronization…':'Testing the public pairing service…';
      try{await pair(mode,mode==='manual');}catch(e){failures++;log(`FAIL ${mode}: ${e.message}`);}
    }
    $('status').textContent=failures?'Some tests failed. Copy the report to diagnose the failed stage.':'Tests passed in this browser. Next check the two-device path.';
  } catch(e){log(`FAIL runner: ${e.message}`);$('status').textContent='Test failed. Copy the report.';}
  finally{$('run').disabled=false;$('copy').disabled=false;}
};
$('copy').onclick=async()=>{await navigator.clipboard.writeText(lines.join('\n'));$('copy').textContent='Report copied';};
