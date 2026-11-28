import {RoomTransport,DEFAULT_ICE} from './transport.js';
import {normalizedCode} from './core.js';

export function shortCode(value){
  const result=String(value).replace(/[\s-]/g,'');
  if(!/^\d{6}$/.test(result))throw new Error('Enter the six-digit join code.');
  return result;
}
export function newShortCode(exclude=''){
  const limit=Math.floor(2**32/900000)*900000;let n;
  do{n=crypto.getRandomValues(new Uint32Array(1))[0];}while(n>=limit);
  const result=String(100000+n%900000);return result===exclude?newShortCode(exclude):result;
}
async function digest(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');}
export async function lobbyKey(code){return `TG-${(await digest('together-doorbell-v1:'+shortCode(code))).slice(0,32)}`;}
export async function connectionCheck(peer){
  // Use the actual DTLS certificates, not a guest name or controllable hello nonce.
  return (await digest('together-doorbell-check-v1:'+peer.fingerprints())).slice(0,8).toUpperCase().match(/.{4}/g).join(' ');
}

// The guessable code reaches ONLY this empty doorbell connection. The private
// room keeps its existing random 128-bit key and receives no unapproved peers.
export class QuickInvite extends EventTarget{
  constructor(){super();this.stopped=true;this.requests=[];}
  emit(type,detail){this.dispatchEvent(new CustomEvent(type,{detail}));}
  async host(secret,options={}){
    const privateKey=normalizedCode(secret);this.stop();this.stopped=false;this.secret=`TG-${privateKey.match(/.{8}/g).join('-')}`;this.options=options;this.role='host';this.attempts=0;this.locked=false;
    this.code=options.code?shortCode(options.code):newShortCode();await this.reserve();
  }
  async reserve(){
    if(this.stopped)return;
    if(++this.attempts>8){this.emit('error','Could not reserve a join code. Try again later.');return;}
    await this.startPeer('host',this.code);
  }
  async join(code,options={}){
    this.stop();this.stopped=false;this.role='guest';this.code=shortCode(code);this.options=options;this.locked=false;
    await this.startPeer('guest',this.code);
    this.joinTimer=setTimeout(()=>{if(!this.stopped){this.stop();this.emit('error','Join request expired. Ask the host to confirm their code and try again.');}},90000);
  }
  async startPeer(role,code){
    this.peer?.stop();const peer=new RoomTransport();this.peer=peer;this.ready=false;
    peer.addEventListener('listening',()=>{
      if(this.peer!==peer||this.stopped)return;
      if(this.locked)peer.invitationLocked=true;
      this.ready=true;this.emit('code',{code:this.code,ready:true});
    });
    peer.addEventListener('occupied',()=>{
      if(this.peer!==peer||this.stopped||role!=='host')return;
      this.code=newShortCode(this.code);this.emit('status','That number is occupied. Reserving a different number…');this.reserve().catch(e=>this.emit('error',e.message));
    });
    peer.addEventListener('signaling-closed',()=>{if(this.peer!==peer||this.stopped)return;this.ready=false;this.emit('unavailable');});
    peer.addEventListener('closed-invitation',()=>{if(this.peer!==peer)return;this.stop();this.emit('error','This invitation is locked. Ask the host for a fresh join code.');});
    peer.addEventListener('status',e=>{if(this.peer===peer&&!this.locked)this.emit('status',e.detail);});
    peer.addEventListener('error',e=>{if(this.peer===peer&&!this.stopped)this.emit('error',e.detail);});
    peer.addEventListener('connected',async()=>{
      if(this.stopped||this.peer!==peer)return;
      const check=await connectionCheck(peer);
      if(this.stopped||this.peer!==peer||!peer.connected)return;
      if(role==='guest'){this.check=check;this.emit('waiting',{check});return;}
      const now=Date.now();this.requests=this.requests.filter(t=>now-t<60000);
      if(this.locked||this.requests.length>=5){peer.send({type:'invite-denied'});setTimeout(()=>peer.connectionLost(),150);return;}
      this.requests.push(now);this.pending={id:peer.session,name:peer.remoteName||'Guest',check};
      this.emit('request',this.pending);clearTimeout(this.requestTimer);
      this.requestTimer=setTimeout(()=>this.reject(this.pending?.id),60000);
    });
    peer.addEventListener('disconnected',()=>{
      if(this.peer!==peer)return;clearTimeout(this.requestTimer);this.pending=null;this.emit('request',null);
    });
    peer.addEventListener('message',e=>{
      if(role!=='guest'||this.peer!==peer||this.stopped)return;
      if(e.detail.type==='invite-denied'){this.stop();this.emit('error','The host declined or closed this invitation.');}
      if(e.detail.type==='invite-grant'&&e.detail.check===this.check){
        const secret=e.detail.secret;this.stop();this.emit('grant',{secret,code});
      }
    });
    const key=await lobbyKey(code);if(this.stopped||this.peer!==peer)return;
    await peer.start({code:key,role,mode:'auto',name:this.options.name||'Guest',iceServers:this.options.iceServers||DEFAULT_ICE,lobby:true});
    if(this.locked)peer.invitationLocked=true;
  }
  approve(id){
    if(!id||this.pending?.id!==id||!this.peer?.connected||this.locked)return false;
    const check=this.pending.check;clearTimeout(this.requestTimer);
    if(!this.peer.send({type:'invite-grant',secret:this.secret,check}))return false;
    this.pending=null;
    this.lock();return true;
  }
  reject(id){
    if(!id||this.pending?.id!==id)return false;
    clearTimeout(this.requestTimer);this.pending=null;this.emit('request',null);
    const peer=this.peer;peer.send({type:'invite-denied'});
    this.rejectTimer=setTimeout(()=>{if(this.peer===peer)peer.connectionLost();},150);return true;
  }
  lock(){
    if(this.pending&&this.peer?.connected)this.peer.send({type:'invite-denied'});
    this.locked=true;this.pending=null;clearTimeout(this.requestTimer);
    if(this.peer)this.peer.invitationLocked=true;
    this.emit('request',null);this.emit('locked');
  }
  stop(){
    this.stopped=true;clearTimeout(this.joinTimer);clearTimeout(this.requestTimer);clearTimeout(this.rejectTimer);this.peer?.stop();this.peer=null;this.pending=null;this.ready=false;
  }
}
