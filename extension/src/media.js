export function captureError(error,kind){
 const label=kind==='video'?'Camera':'Microphone';
 const suffix=kind==='video'?' Your microphone can keep working.':'';
 const text={NotFoundError:`${label} not found. Choose an available ${label.toLowerCase()} in settings.`,NotAllowedError:`${label} permission is blocked. Allow it for Together in Brave.`,NotReadableError:`${label} is busy or unavailable. Close other apps using it and retry.`,OverconstrainedError:`The selected ${label.toLowerCase()} or capture setting is unavailable. Try system default.`}[error.name]||`${label} could not start: ${error.message}`;
 return new Error(text+suffix);
}
export class MediaController extends EventTarget {
  constructor(transport) {
    super(); this.transport = transport; this.local = new MediaStream(); this.muted = true; this.deafened = false;
    this.pushToTalk = false; this.talking = false; this.streams = []; this.levels = {};this.captureGeneration=0;
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, {detail})); }
  async enableMic(deviceId = '') {
    const generation=this.captureGeneration;let stream;try{stream=await navigator.mediaDevices.getUserMedia({ audio: {
      echoCancellation:true, noiseSuppression:true, autoGainControl:true,
      channelCount:{ ideal:1 }, sampleRate:{ ideal:48000 }, latency:{ ideal:.01 },
      ...(deviceId ? {deviceId:{exact:deviceId}} : {})
    }, video:false });}catch(e){throw captureError(e,'audio');}
    if(generation!==this.captureGeneration){stream.getTracks().forEach(t=>t.stop());throw new Error('Microphone request cancelled.');}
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
  async enableCamera(deviceId=''){
    const generation=this.captureGeneration;let stream;
    try{
      try{stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{width:{ideal:640},height:{ideal:360},frameRate:{ideal:20},...(deviceId?{deviceId:{exact:deviceId}}:{})}});}
      catch(e){if(e.name!=='OverconstrainedError'||e.constraint==='deviceId')throw e;stream=await navigator.mediaDevices.getUserMedia({audio:false,video:deviceId?{deviceId:{exact:deviceId}}:true});}
    }catch(e){throw captureError(e,'video');}
    if(generation!==this.captureGeneration){stream.getTracks().forEach(t=>t.stop());throw new Error('Camera request cancelled.');}
    const track=stream.getVideoTracks()[0],old=this.local.getVideoTracks()[0];
    if(!track){stream.getTracks().forEach(t=>t.stop());throw new Error('Camera returned no video track. Your microphone can keep working.');}
    try{await this.transport.setTrack('video',track);}catch(e){track.stop();throw e;}
    if(old)this.local.removeTrack(old);this.local.addTrack(track);old?.stop();
    track.onended=()=>{
      this.local.removeTrack(track);this.transport.setTrack('video',null).catch(()=>{});
      this.emit('error',{kind:'video',message:'Camera stopped or disconnected. Your microphone can keep working. Select a camera and retry.'});this.emit('change');
    };
    this.emit('change');
  }
  async toggleCamera(){
    const old=this.local.getVideoTracks()[0];
    if(!old||old.readyState!=='live'){if(old)this.local.removeTrack(old);return this.enableCamera(this.cameraDeviceId);}
    await this.transport.setTrack('video',null);this.local.removeTrack(old);old.stop();this.emit('change');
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
    this.captureGeneration++;this.local.getTracks().forEach(t => t.stop()); this.local = new MediaStream();
    this.transport.tracks = {}; this.muted = true;
    clearInterval(this.meterTimer); this.meterTimer = null;
    this.audioContext?.close(); this.audioContext = null; this.levels = {}; this.emit('change');
  }
}
