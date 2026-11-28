import { VERSION, validateMessage, signalJSON } from './core.js';
import { roomAddress, randomHex, proof, sameProof } from './crypto.js';

const SIGNAL = 'wss://0.peerjs.com/peerjs';
export const DEFAULT_ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
const encode = value => btoa(unescape(encodeURIComponent(JSON.stringify(value))));
const decode = value => JSON.parse(decodeURIComponent(escape(atob(value.trim()))));

// One peer connection carries voice, camera and reliable, ordered application data.
// PeerServer is only a rendezvous transport; we use a small signed wire protocol,
// not the PeerJS client library. No remote JavaScript or runtime dependencies.
export class RoomTransport extends EventTarget {
  constructor() {
    super();
    this.tracks = {}; this.remoteStream = new MediaStream(); this.generation = 0;
    this.connected = false; this.receiving = new Map(); this.queue = []; this.offset = 0;
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  status(text) { this.emit('status', text); }
  fail(text) { this.status(text); this.emit('error', text); }
  async start({ code, role, mode = 'auto', iceServers = DEFAULT_ICE, name = 'You', lobby=false }) {
    this.stop();
    const startToken=this.startToken;
    this.code = code; this.role = role; this.mode = mode; this.name = name;this.lobby=lobby;this.invitationLocked=false;
    this.ice = iceServers; this.address = await roomAddress(code);
    if(startToken!==this.startToken)return;
    this.id = role === 'host' ? this.address : `tg-guest-${randomHex(12)}`;
    this.stopped = false;
    if (mode === 'auto') this.openSignal();
    else this.status('Manual pairing ready');
  }
  openSignal() {
    if (this.stopped) return;
    const socket = new WebSocket(`${SIGNAL}?key=peerjs&id=${this.id}&token=${randomHex(16)}&version=1.5.5`);
    this.socket = socket;
    this.status(this.role === 'host' ? 'Opening your room…' : 'Finding your friend…');
    let opened = false;
    clearTimeout(this.signalTimeout);
    this.signalTimeout = setTimeout(() => { if (!opened) { socket.close(); this.status('Signaling unavailable. Try manual pairing.'); } }, 15000);
    socket.onmessage = async event => {
      if (this.socket !== socket || this.stopped) return;
      if (typeof event.data !== 'string' || event.data.length > 200000) return;
      try {
        const m = JSON.parse(event.data);
        if (m.type === 'OPEN') {
          opened = true; clearTimeout(this.signalTimeout);
          this.status(this.connected ? 'Connected' : this.role === 'host' ? 'Room open · waiting for your friend' : 'Calling your friend…');
          this.heartbeat = setInterval(() => this.signalSend({ type:'HEARTBEAT' }), 5000);
          if(this.role==='host')this.emit('listening');
          if (this.role === 'guest' && !this.connected) await this.callHost();
        } else if (m.type === 'ID-TAKEN') {
          this.status('This room is already open. Close the other host window or join as your friend.');
          this.noSignalRetry = true;
          this.emit('occupied');
        } else if (m.type === 'ERROR') {
          this.status('The public connection service is unavailable. Try manual pairing.');
        } else if (['OFFER','ANSWER'].includes(m.type) && m.payload?.app === 'together-1') {
          await this.receiveSignal(m.payload.envelope, m.src);
        } else if (m.type === 'EXPIRE' && !this.connected) {
          if(this.lobby&&m.payload?.app==='together-closed'&&m.payload.reason==='locked'){this.emit('closed-invitation');return;}
          this.status('Waiting for your friend to open the room…');
        }
      } catch (error) { this.fail(`Pairing failed: ${error.message}`); }
    };
    socket.onerror = () => this.status('Connection service unreachable. Retrying; manual pairing is available.');
    socket.onclose = event => {
      clearInterval(this.heartbeat); clearTimeout(this.signalTimeout);
      if (this.socket !== socket) return;
      this.emit('signaling-closed');
      this.signalFailures = opened ? 0 : (this.signalFailures || 0) + 1;
      if (!this.stopped && !this.noSignalRetry) {
        if (this.signalFailures >= 3) {
          clearTimeout(this.callRetry); this.callPending = false;
          this.fail(`Public pairing failed after 3 attempts (WebSocket close ${event.code}). Use Connection help → Run connection test. Existing connected calls are unaffected.`);
        } else {
          if (!this.connected) this.status(`Pairing service disconnected (${event.code}) · retrying…`);
          this.signalRetry = setTimeout(() => this.openSignal(), 6000);
        }
      }
    };
  }
  signalSend(m) { if (this.socket?.readyState !== WebSocket.OPEN) return false; this.socket.send(JSON.stringify(m)); return true; }
  checkCandidates(pc) {
    const candidates=pc.localDescription?.sdp.match(/^a=candidate:.*$/gm) || [];
    if (!candidates.length) throw new Error('No WebRTC network candidates were available. Check Brave WebRTC/privacy settings, VPN or firewall.');
    const types=[...new Set(candidates.map(c=>c.match(/ typ (\w+)/)?.[1]).filter(Boolean))];
    this.status(`Network paths gathered: ${types.join(', ')} · preparing pairing`);
  }
  async envelope(kind, description) {
    const body = { v:VERSION, kind, session:this.session, sdp:description.sdp, from:this.id, room:this.address };
    return { body, signature:await proof(this.code, 'signal', signalJSON(body), '') };
  }
  signalPayload(envelope) {
    // The hosted PeerServer validates the PeerJS wire shape. Keep our signed
    // envelope as an extension while supplying the required routing fields.
    return {app:'together-1',envelope,type:'data',connectionId:`tg_${envelope.body.session}`,
      label:'together-v1',reliable:true,serialization:'json',browser:'Chrome',
      sdp:{type:envelope.body.kind,sdp:envelope.body.sdp}};
  }
  async verifySignal(e) {
    if (!e || typeof e.body?.sdp !== 'string' || e.body.sdp.length > 100000 || e.body.room !== this.address ||
      e.body.v !== VERSION || !['offer','answer'].includes(e.body.kind) || !/^[a-f0-9]{32}$/.test(e.body.session) ||
      typeof e.body.from !== 'string' || e.body.from.length > 100) throw new Error('Invalid pairing invitation.');
    if (!sameProof(e.signature, await proof(this.code, 'signal', signalJSON(e.body), ''))) {
      throw new Error('Pairing code does not match. Use the same room code on both devices.');
    }
    return e.body;
  }
  async callHost() {
    if (this.stopped || this.connected || this.callPending || this.signalFailures >= 3) return;
    this.callPending = true;
    try {
      this.session = randomHex(16); const pc = this.createConnection(true);
      await pc.setLocalDescription(await pc.createOffer());
      await this.gather(pc);
      if (this.stopped || this.pc !== pc) return;
      this.checkCandidates(pc);
      const envelope = await this.envelope('offer', pc.localDescription);
      if (!this.signalSend({ type:'OFFER', dst:this.address, payload:this.signalPayload(envelope) })) throw new Error('Pairing service disconnected before the invitation was sent.');
      this.status('Invitation sent · waiting for the host to answer…');
      clearTimeout(this.callRetry);
      this.callRetry = setTimeout(() => { this.callPending = false; if (!this.connected) this.callHost().catch(e => this.emit('error', e.message)); }, 18000);
    } catch (e) { this.callPending = false; this.fail(`Could not create connection: ${e.message}`); clearTimeout(this.callRetry); if (!this.stopped) this.callRetry = setTimeout(() => this.callHost(), 6000); }
  }
  async receiveSignal(envelope, source) {
    const body=await this.verifySignal(envelope);
    if(this.stopped || body.from!==source)return;
    if(this.lobby&&body.closed===true){this.emit('closed-invitation');return;}
    if(this.lobby&&body.kind==='offer'&&this.invitationLocked){
      if(Date.now()-(this.lastClosedReply||0)<300)return;this.lastClosedReply=Date.now();
      const denied={v:VERSION,kind:'answer',session:body.session,sdp:body.sdp,from:this.id,room:this.address,closed:true};
      const response={body:denied,signature:await proof(this.code,'signal',signalJSON(denied),'')};
      this.signalSend({type:'ANSWER',dst:source,payload:this.signalPayload(response)});return;
    }
    if(this.lobby&&body.kind==='offer'&&this.pc&&['new','connecting','connected'].includes(this.pc.connectionState))return;
    if (body.kind === 'offer' && this.role === 'host') {
      if (this.connected || this.answering) return;
      this.status('Friend found · preparing direct connection…');
      this.answering = true;
      try {
        this.session = body.session; const pc = this.createConnection(false);
        await pc.setRemoteDescription({ type:'offer', sdp:body.sdp });
        await this.attachTracks();
        await pc.setLocalDescription(await pc.createAnswer());
        await this.gather(pc);
        if (this.pc !== pc || this.stopped) return;
        this.checkCandidates(pc);
        if (!this.signalSend({ type:'ANSWER', dst:source, payload:this.signalPayload(await this.envelope('answer', pc.localDescription)) })) throw new Error('Pairing service disconnected before the host could answer. Retry the connection.');
        this.status('Connecting directly…');
      } finally { this.answering = false; }
    } else if (body.kind === 'answer' && this.role === 'guest' && body.session === this.session && this.pc?.signalingState === 'have-local-offer') {
      await this.pc.setRemoteDescription({ type:'answer', sdp:body.sdp });
      this.status('Connecting directly…');
    }
  }
  createConnection(offerer) {
    this.disposeConnection();
    const pc = new RTCPeerConnection({ iceServers:this.ice, bundlePolicy:'max-bundle' });
    this.pc = pc; this.generation++; const generation = this.generation;
    this.authenticated = false; this.peerReady = false; this.localReady = false;
    this.localNonce = randomHex(); this.remoteNonce = null; this.offset = 0;
    this.remoteStream = new MediaStream();
    pc.ontrack = event => {
      if (this.pc !== pc) return;
      if(this.lobby){event.track.stop();return;}
      this.remoteStream.addTrack(event.track);
      this.emit('stream', this.remoteStream);
    };
    pc.ondatachannel = e => this.bindChannel(e.channel);
    pc.oniceconnectionstatechange = () => { if (this.pc === pc && !this.connected) this.status(`Direct connection: ${pc.iceConnectionState}`); };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (['failed','closed','disconnected'].includes(pc.connectionState)) {
        clearTimeout(this.disconnectTimeout);
        this.disconnectTimeout = setTimeout(() => {
          if (this.pc === pc && !['connected','connecting'].includes(pc.connectionState)) this.connectionLost();
        }, pc.connectionState === 'failed' ? 0 : 5000);
      }
    };
    if (offerer) {
      for (const kind of (this.lobby?[]:['audio','video'])) {
        const transceiver = pc.addTransceiver(this.tracks[kind] || kind, { direction:'sendrecv' });
        this.setCodec(transceiver, kind);
      }
      this.bindChannel(pc.createDataChannel('together-v1', { ordered:true }));
    }
    this.authTimeout = setTimeout(() => {
      if (this.generation === generation && !this.connected) {
        const phase = this.pc?.connectionState;
        this.connectionLost();
        this.fail(`Connection timed out (${phase || 'no answer'}). Retry, use manual pairing, or check Brave WebRTC settings.`);
      }
    }, this.mode === 'manual' ? 600000 : 35000);
    return pc;
  }
  setCodec(transceiver, kind) {
    const codecs = RTCRtpSender.getCapabilities?.(kind)?.codecs;
    if (!codecs || !transceiver.setCodecPreferences) return;
    const preferred = kind === 'audio' ? 'audio/opus' : 'video/VP8';
    try { transceiver.setCodecPreferences([...codecs.filter(c => c.mimeType === preferred), ...codecs.filter(c => c.mimeType !== preferred)]); } catch { /* platform default */ }
  }
  async attachTracks() {
    if(this.lobby){
      for(const t of this.pc?.getTransceivers() || []){await t.sender.replaceTrack(null);t.direction='inactive';}
      return;
    }
    for (const transceiver of this.pc?.getTransceivers() || []) {
      const kind = transceiver.receiver.track.kind;
      this.setCodec(transceiver, kind);
      if (this.tracks[kind]) await transceiver.sender.replaceTrack(this.tracks[kind]);
      transceiver.direction = 'sendrecv';
    }
    await this.limitBandwidth();
  }
  async setTrack(kind, track) {
    if(this.lobby)throw new Error('The invitation doorbell cannot send microphone or camera tracks.');
    this.tracks[kind] = track;
    const transceiver = this.pc?.getTransceivers().find(t => t.receiver.track.kind === kind);
    if (transceiver) await transceiver.sender.replaceTrack(track);
    await this.limitBandwidth();
  }
  async limitBandwidth() {
    for (const sender of this.pc?.getSenders() || []) {
      if (!sender.track) continue;
      try {
        const p = sender.getParameters();
        if (!p.encodings?.length) continue;
        p.encodings[0].maxBitrate = sender.track.kind === 'audio' ? 64000 : 450000;
        if (sender.track.kind === 'video') p.encodings[0].maxFramerate = 20;
        await sender.setParameters(p);
      } catch { /* Some browsers cannot change encodings until negotiation completes. */ }
    }
  }
  gather(pc) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise(resolve => {
      const done = () => { clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', check); resolve(); };
      const check = () => { if (pc.iceGatheringState === 'complete') done(); };
      const timer = setTimeout(done, 9000);
      pc.addEventListener('icegatheringstatechange', check);
    });
  }
  async manualOffer() {
    this.session = randomHex(16);
    const pc = this.createConnection(true);
    await pc.setLocalDescription(await pc.createOffer()); await this.gather(pc);
    this.checkCandidates(pc);
    return encode(await this.envelope('offer', pc.localDescription));
  }
  async manualImport(token) {
    if (token.length > 150000) throw new Error('Invitation is too large.');
    const body = await this.verifySignal(decode(token));
    if (body.kind === 'offer' && this.role === 'guest') {
      this.session = body.session; const pc = this.createConnection(false);
      await pc.setRemoteDescription({ type:'offer', sdp:body.sdp }); await this.attachTracks();
      await pc.setLocalDescription(await pc.createAnswer()); await this.gather(pc);
      this.checkCandidates(pc);
      return encode(await this.envelope('answer', pc.localDescription));
    }
    if (body.kind === 'answer' && this.role === 'host' && body.session === this.session && this.pc?.signalingState === 'have-local-offer') {
      await this.pc.setRemoteDescription({ type:'answer', sdp:body.sdp }); return '';
    }
    throw new Error('Host creates the invitation. Friend imports it and sends the reply back.');
  }
  fingerprints() {
    return [this.pc.localDescription?.sdp, this.pc.remoteDescription?.sdp]
      .map(s => s?.match(/a=fingerprint:([^\r\n]+)/)?.[1] || '').sort().join('|');
  }
  bindChannel(dc) {
    this.dc = dc; dc.bufferedAmountLowThreshold = 32768;
    dc.onbufferedamountlow = () => this.flush();
    const hello = () => {
      if (this.dc !== dc || this.connected || dc.readyState !== 'open') return;
      this.status('Direct channel open · verifying room code…');
      this.raw({ v:VERSION, type:'hello', nonce:this.localNonce, name:this.name.slice(0,40) });
    };
    dc.onopen = hello;
    // Incoming channels may already be open when their handler is installed.
    // Retry the hello until authentication finishes; never depend on one event.
    if (dc.readyState === 'open') queueMicrotask(hello);
    clearInterval(this.handshakeTimer);
    this.handshakeTimer = setInterval(hello, 1000);
    dc.onmessage = async e => {
      try {
        if (this.dc !== dc) return;
        if (typeof e.data !== 'string' || e.data.length > 18000) return;
        let m = JSON.parse(e.data);
        if (m.chunk) { if (!this.authenticated) return; m = this.reassemble(m); if (!m) return; }
        if (!validateMessage(m)) return;
        if (m.type === 'hello') {
          if (this.remoteNonce && this.remoteNonce !== m.nonce) return;
          this.remoteNonce = m.nonce; this.remoteName = m.name;
          const signature = await proof(this.code, this.localNonce, this.remoteNonce, this.fingerprints());
          if (this.dc !== dc) return;
          this.raw({ v:VERSION, type:'proof', proof:signature });
        } else if (m.type === 'proof' && this.remoteNonce) {
          const expected = await proof(this.code, this.remoteNonce, this.localNonce, this.fingerprints());
          if (this.dc !== dc) return;
          if (!sameProof(m.proof, expected)) {
            this.status('Room authentication failed.'); this.connectionLost(); return;
          }
          this.authenticated = true; this.localReady = true;
          this.raw({ v:VERSION, type:'ready' }); this.finishConnection();
        } else if (m.type === 'ready') { this.peerReady = true; this.finishConnection(); }
        else if (this.connected) {
          if (m.type === 'ping') this.send({ type:'pong', t:m.t, remote:Date.now() });
          else if (m.type === 'pong') {
            const rtt = Date.now() - m.t;
            if (rtt >= 0 && rtt < 4000) {
              this.offset = m.remote - (m.t + Date.now()) / 2;
              this.emit('latency', Math.round(rtt));
            }
          } else this.emit('message', m);
        }
      } catch (e) { this.emit('error', e.message); }
    };
    dc.onclose = () => { if (this.dc === dc) this.connectionLost(); };
    dc.onerror = () => this.emit('error', 'Peer connection interrupted.');
  }
  finishConnection() {
    if (!this.localReady || !this.peerReady || this.connected) return;
    this.connected = true; this.callPending = false;
    clearTimeout(this.callRetry); clearTimeout(this.authTimeout); clearInterval(this.handshakeTimer);
    this.status('Connected'); this.emit('connected', { name:this.remoteName });
    this.send({ type:'ping', t:Date.now() });
    this.pingTimer = setInterval(() => this.send({ type:'ping', t:Date.now() }), 3000);
    this.limitBandwidth();
  }
  send(m) {
    if (!this.connected) return false;
    const value = JSON.stringify({ ...m, v:VERSION });
    if (value.length > 350000) return false;
    if (value.length <= 12000) this.queue.push(value);
    else {
      const id = randomHex(8), total = Math.ceil(value.length / 12000);
      for (let i = 0; i < total; i++) this.queue.push(JSON.stringify({ chunk:id, i, total, data:value.slice(i*12000, (i+1)*12000) }));
    }
    if (this.queue.length > 160) { this.queue = []; this.emit('error', 'Too many messages. Wait a moment and try again.'); return false; }
    this.flush(); return true;
  }
  raw(m) { if (this.dc?.readyState === 'open') this.dc.send(JSON.stringify(m)); }
  flush() {
    while (this.dc?.readyState === 'open' && this.queue.length && this.dc.bufferedAmount < 65536) this.dc.send(this.queue.shift());
  }
  reassemble(m) {
    for (const [id, packet] of this.receiving) if (Date.now() - packet.at > 15000) this.receiving.delete(id);
    if (!/^[a-f0-9]{16}$/.test(m.chunk) || !Number.isInteger(m.i) || !Number.isInteger(m.total) || m.total < 1 || m.total > 30 || m.i < 0 || m.i >= m.total || typeof m.data !== 'string' || m.data.length > 12000) return null;
    if (!this.receiving.has(m.chunk)) {
      if (this.receiving.size >= 4) return null;
      this.receiving.set(m.chunk, { at:Date.now(), total:m.total, parts:new Map() });
    }
    const p = this.receiving.get(m.chunk);
    if (p.total !== m.total) return null;
    p.parts.set(m.i, m.data);
    if (p.parts.size !== p.total) return null;
    this.receiving.delete(m.chunk);
    return JSON.parse(Array.from({length:p.total}, (_,i) => p.parts.get(i)).join(''));
  }
  connectionLost() {
    const wasConnected = this.connected; this.connected = false;
    this.disposeConnection();
    if (wasConnected) this.emit('disconnected');
    if (this.stopped) return;
    this.status(this.mode === 'manual' ? 'Disconnected · pair again to reconnect' : 'Friend disconnected · waiting to reconnect…');
    if (this.mode === 'auto' && this.role === 'guest') {
      this.callPending = false; clearTimeout(this.callRetry);
      this.callRetry = setTimeout(() => this.callHost(), 2500);
    }
  }
  disposeConnection() {
    clearInterval(this.handshakeTimer); clearTimeout(this.authTimeout); clearTimeout(this.disconnectTimeout); clearInterval(this.pingTimer);
    this.queue = []; this.receiving.clear();
    const dc = this.dc; this.dc = null; if (dc) { dc.onclose = null; dc.onmessage = null; dc.onopen = null; dc.close(); }
    const pc = this.pc; this.pc = null; if (pc) { pc.onconnectionstatechange = null; pc.close(); }
  }
  stop() {
    this.startToken=(this.startToken||0)+1;
    this.stopped = true; this.connected = false; this.callPending = false; this.noSignalRetry = false; this.signalFailures = 0;
    clearTimeout(this.callRetry); clearTimeout(this.signalRetry); clearTimeout(this.signalTimeout); clearInterval(this.heartbeat);
    if (this.socket) { this.socket.onclose = null; this.socket.close(); this.socket = null; }
    this.disposeConnection();
  }
}
