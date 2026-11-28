export class MediaController extends EventTarget {
  constructor(transport) {
    super(); this.transport = transport; this.local = new MediaStream(); this.muted = true; this.deafened = false;
    this.pushToTalk = false; this.talking = false; this.streams = []; this.levels = {};
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, {detail})); }
  async enableMic(deviceId = '') {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: {
      echoCancellation:true, noiseSuppression:true, autoGainControl:true,
      channelCount:{ ideal:1 }, sampleRate:{ ideal:48000 }, latency:{ ideal:.01 },
      ...(deviceId ? {deviceId:{exact:deviceId}} : {})
    }, video:false });
    const track = stream.getAudioTracks()[0];
    const old = this.local.getAudioTracks()[0];
    track.enabled = !this.deafened && (!this.pushToTalk || this.talking);
    try { await this.transport.setTrack('audio', track); }
    catch (error) { track.stop(); throw error; }
    if (old) this.local.removeTrack(old);
    this.local.addTrack(track); this.muted = false; this.updateMic();
    old?.stop();
    track.onended = () => { this.muted = true; this.emit('change'); };
    this.meter(stream, 'local'); this.emit('change'); return stream;
  }
  async toggleCamera() {
    const old = this.local.getVideoTracks()[0];
    if (old) { this.local.removeTrack(old); await this.transport.setTrack('video', null); old.stop(); }
    else {
      const stream = await navigator.mediaDevices.getUserMedia({ audio:false, video:{ width:{ideal:640,max:640}, height:{ideal:360,max:360}, frameRate:{ideal:20,max:20}, facingMode:'user' } });
      const track = stream.getVideoTracks()[0];
      try { await this.transport.setTrack('video', track); }
      catch (error) {track.stop();throw error;}
      this.local.addTrack(track);
      track.onended = () => { this.local.removeTrack(track); this.transport.setTrack('video', null); this.emit('change'); };
    }
    this.emit('change');
  }
  updateMic() {
    const track = this.local.getAudioTracks()[0];
    if (track) track.enabled = !this.muted && !this.deafened && (!this.pushToTalk || this.talking);
  }
  async toggleMic() {
    if (!this.local.getAudioTracks().some(t => t.readyState === 'live')) return this.enableMic(this.deviceId);
    this.muted = !this.muted; this.updateMic(); this.emit('change');
  }
  setPTT(down) { this.talking = down; this.updateMic(); this.emit('change'); }
  async context() {
    if (!this.audioContext) this.audioContext = new AudioContext({ latencyHint:'interactive' });
    if (this.audioContext.state === 'suspended') await this.audioContext.resume();
    return this.audioContext;
  }
  async meter(stream, name) {
    try {
      const ctx = await this.context(); this.levels[name]?.source.disconnect();
      const source = ctx.createMediaStreamSource(stream), analyser = ctx.createAnalyser(); analyser.fftSize = 256;
      source.connect(analyser); this.levels[name] = { source, analyser, values:new Uint8Array(256) };
      if (!this.meterTimer) this.meterTimer = setInterval(() => {
        const result = {};
        for (const [key,m] of Object.entries(this.levels)) {
          m.analyser.getByteTimeDomainData(m.values);
          result[key] = Math.sqrt(m.values.reduce((a,v) => a + ((v-128)/128)**2, 0) / m.values.length);
        }
        this.emit('levels', result);
      }, 100);
    } catch { /* Meter failure must never stop voice. */ }
  }
  stop() {
    this.local.getTracks().forEach(t => t.stop()); this.local = new MediaStream();
    this.transport.tracks = {}; this.muted = true;
    clearInterval(this.meterTimer); this.meterTimer = null;
    this.audioContext?.close(); this.audioContext = null; this.levels = {}; this.emit('change');
  }
}
