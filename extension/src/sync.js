import { correction, projectedPosition, validState, safeWatchURL, contentIdentity } from './core.js';
export class SyncController extends EventTarget {
  constructor(transport, player) {
    super(); this.transport = transport; this.player = player; this.enabled = true;
    this.seq = 0; this.lastSeq = -1; this.local = null; this.target = null;this.expectedContent=null;this.proposedContent=null; this.pending = Promise.resolve();
    this.buffering = new Set(); this.resumeAfterBuffer = false;
    transport.addEventListener('message', e => this.receive(e.detail));
    transport.addEventListener('connected', () => { this.lastSeq = -1; this.seq = 0; this.target = null;this.expectedContent=null;this.proposedContent=null; this.buffering.clear(); this.resumeAfterBuffer = false; });
    transport.addEventListener('disconnected', () => { this.target = null;this.expectedContent=null;this.proposedContent=null; this.buffering.clear(); this.resumeAfterBuffer = false; });
    this.timer = setInterval(() => this.tick(), 1500);
  }
  status(text) { this.dispatchEvent(new CustomEvent('status', { detail:text })); }
  setEnabled(enabled, announce = true) {
    this.enabled = enabled; this.target = null;this.expectedContent=null;this.proposedContent=null; this.buffering.clear(); this.resumeAfterBuffer = false;
    this.dispatchEvent(new CustomEvent('enabled', {detail:enabled}));
    this.status(enabled ? 'Sync enabled' : 'Sync off · independent playback');
    if (announce) this.transport.send({type:'sync',enabled});
    if (enabled && this.transport.role === 'host' && this.local && this.transport.connected) this.commit(this.local);
  }
  updateLocal(state) {
    const previous=this.local;this.local = state;
    if(state&&previous&&state.content!==previous.content&&this.enabled&&this.transport.connected){
      if(this.expectedContent===state.content)this.expectedContent=null;
      else if(safeWatchURL(state.url)&&contentIdentity(state.url)===state.content)this.intent('navigate',state);
    }
    if (!state) this.status('Start a video in your attached tab');
    else if (state.live) this.status('Live streams are not supported yet');
    else if (!this.transport.connected) this.status('Ready when your friend joins');
  }
  intent(action, state) {
    if (!this.enabled || !this.transport.connected || !validState(state) || state.live) return;
    if(action!=='navigate'&&this.expectedContent&&state.content!==this.expectedContent)return;
    if(action==='navigate'){if(!safeWatchURL(state.url)||contentIdentity(state.url)!==state.content)return;this.buffering.clear();this.resumeAfterBuffer=false;if(this.transport.role==='guest'){this.proposedContent=state.content;this.proposalBaseSeq=this.lastSeq;}}
    if (action === 'pause') this.resumeAfterBuffer = false;
    if (this.transport.role === 'host') this.commit(state);
    else this.transport.send({ type:'intent', action, state });
  }
  commit(state) {
    if (!this.enabled) return;
    const next = { ...state, at:Date.now() };
    if (this.buffering.size) next.paused = true;
    this.target = next; this.seq++;
    this.navigate(next);
    this.transport.send({ type:'state', seq:this.seq, state:next });
    this.apply(next);
  }
  receive(m) {
    if (m.type === 'sync') { this.setEnabled(m.enabled, false); return; }
    if (!this.enabled) return;
    if (m.type === 'intent' && this.transport.role === 'host' && (this.local?.content === m.state.content || this.target?.content===m.state.content || (m.action==='navigate'&&safeWatchURL(m.state.url)&&contentIdentity(m.state.url)===m.state.content))) {
      if (m.action === 'pause') this.resumeAfterBuffer = false;
      const state = { ...m.state, at:m.state.at - this.transport.offset };
      this.commit({ ...state, position:projectedPosition(state, Date.now()) });
    }
    if (m.type === 'state' && this.transport.role === 'guest' && m.seq >= this.lastSeq) {
      if(this.proposedContent&&m.seq<=this.proposalBaseSeq&&m.state.content!==this.proposedContent)return;
      this.proposedContent=null;
      this.lastSeq = m.seq; this.target = { ...m.state, at:m.state.at - this.transport.offset };
      this.navigate(this.target);this.apply(this.target);
    }
    if (m.type === 'buffer' && this.transport.role === 'host' && this.local?.content === m.content) this.buffer('remote', m.waiting);
  }
  navigate(target){
    if(this.local?.content!==target.content&&safeWatchURL(target.url)&&this.expectedContent!==target.content){
      this.expectedContent=target.content;this.buffering.clear();this.resumeAfterBuffer=false;
      this.dispatchEvent(new CustomEvent('navigate',{detail:target}));
    }
  }
  localBuffer(waiting, content) {
    if (!this.enabled || !this.transport.connected) return;
    if (this.transport.role === 'host') this.buffer('local', waiting);
    else this.transport.send({ type:'buffer', waiting, content });
  }
  buffer(who, waiting) {
    if (!this.local || this.local.live) return;
    if (waiting) {
      if (!this.buffering.size) this.resumeAfterBuffer = !(this.target || this.local).paused;
      this.buffering.add(who); this.commit({ ...this.local, paused:true });
      this.status('Waiting for both players to buffer…');
    } else {
      this.buffering.delete(who);
      if (!this.buffering.size && this.resumeAfterBuffer) {
        this.resumeAfterBuffer = false; this.commit({ ...this.local, paused:false });
      }
    }
  }
  tick() {
    if (!this.enabled || !this.transport.connected || !this.local || this.local.live) return;
    if (this.transport.role === 'host') {
      if (!this.target) { this.commit(this.local); return; }
      if(this.target.content!==this.local.content){this.transport.send({type:'state',seq:this.seq,state:this.target});return;}
      // Publish the actual coordinator clock, keeping its chosen play/pause state.
      const state = { ...this.local, position:projectedPosition(this.local, Date.now()), paused:this.target.paused, rate:this.target.rate, at:Date.now() };
      this.transport.send({ type:'state', seq:this.seq, state });
      if (this.local.paused !== state.paused) this.apply(state);
    } else if (this.target&&!this.proposedContent) this.apply(this.target);
  }
  apply(target) {
    if (!this.local) return;
    const change = correction(this.local, target, Date.now());
    if (change.kind === 'mismatch') { this.status('Open the same video as your friend'); return; }
    if (change.kind === 'live') { this.status('Live streams are not supported yet'); return; }
    if (change.kind === 'steady') { this.status(`In sync · ${Math.abs(change.drift).toFixed(2)}s apart`); return; }
    this.pending = this.pending.then(async () => {
      if (!this.enabled || !this.transport.connected || !this.local || target.content !== this.local.content) return;
      const current = correction(this.local, target, Date.now());
      if (current.kind !== 'apply') return;
      const response = await this.player({ type:'apply', content:target.content, ...current });
      if (!response?.ok) this.status(response?.error || 'Player did not accept the command. Click play once in the video tab.');
      else { if (response.state) this.local = response.state; this.status('Playback synchronized'); }
    }).catch(e => this.status(e.message));
  }
  resync() {
    if (this.transport.role === 'host' && this.local) this.commit(this.local);
    else if (this.target) this.apply(this.target);
  }
}
