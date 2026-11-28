import {assert,equal,test,skip,done,events} from './harness.js';
events();
globalThis.MediaStream=class{getTracks(){return[];}};
const {RoomTransport}=await import('../extension/src/transport.js');
const {proof,roomAddress}=await import('../extension/src/crypto.js');
await test('chunk reassembly preserves order',()=>{const t=new RoomTransport(),message=JSON.stringify({v:1,type:'chat',text:'hello'}),mid=15;equal(t.reassemble({chunk:'a'.repeat(16),i:1,total:2,data:message.slice(mid)}),null);equal(t.reassemble({chunk:'a'.repeat(16),i:0,total:2,data:message.slice(0,mid)}),{v:1,type:'chat',text:'hello'});});
await test('huge chunk counts rejected',()=>{const t=new RoomTransport();equal(t.reassemble({chunk:'a'.repeat(16),i:0,total:100000,data:'x'}),null);equal(t.receiving.size,0);});
await test('inconsistent chunk counts rejected',()=>{const t=new RoomTransport();t.reassemble({chunk:'a'.repeat(16),i:0,total:3,data:'x'});equal(t.reassemble({chunk:'a'.repeat(16),i:1,total:2,data:'y'}),null);});
await test('incomplete messages expire',()=>{const t=new RoomTransport();t.receiving.set('a'.repeat(16),{at:Date.now()-16000,total:2,parts:new Map()});t.reassemble({chunk:'b'.repeat(16),i:0,total:2,data:'x'});assert(!t.receiving.has('a'.repeat(16)));});
await test('memory is bounded for partial transfers',()=>{const t=new RoomTransport();for(let i=0;i<20;i++)t.reassemble({chunk:String(i).padStart(16,'0'),i:0,total:2,data:'x'});equal(t.receiving.size,4);});
await test('already-open datachannels initiate authentication',async()=>{
  const t=new RoomTransport(),sent=[];t.name='Tester';t.localNonce='a'.repeat(64);
  const dc={readyState:'open',send:x=>sent.push(JSON.parse(x))};
  if(typeof globalThis.queueMicrotask==='undefined')globalThis.queueMicrotask=fn=>Promise.resolve().then(fn);
  t.bindChannel(dc);await Promise.resolve();clearInterval(t.handshakeTimer);
  equal(sent[0].type,'hello');equal(sent[0].nonce,t.localNonce);
});
await test('offline sends fail instead of reporting delivery',()=>{const t=new RoomTransport();assert(!t.send({type:'chat',text:'hi'}));});
await test('send queue yields to datachannel backpressure',()=>{const t=new RoomTransport(),sent=[];t.dc={readyState:'open',bufferedAmount:100000,send:x=>sent.push(x)};t.connected=true;assert(t.send({type:'chat',text:'hi'}));equal(sent.length,0);t.dc.bufferedAmount=0;t.flush();equal(sent.length,1);equal(JSON.parse(sent[0]).v,1);});
await test('doorbell refuses local media tracks',async()=>{const t=new RoomTransport();t.lobby=true;let rejected=false;try{await t.setTrack('audio',{});}catch{rejected=true;}assert(rejected);equal(t.tracks,{});});
await test('doorbell makes remotely offered media inactive',async()=>{const t=new RoomTransport();t.lobby=true;let replaced='unset';const transceiver={sender:{replaceTrack:async track=>{replaced=track;}},direction:'sendrecv'};t.pc={getTransceivers:()=>[transceiver]};await t.attachTracks();equal(replaced,null);equal(transceiver.direction,'inactive');});
await test('oversized outgoing packets rejected',()=>{const t=new RoomTransport();t.connected=true;assert(!t.send({type:'chat',text:'x'.repeat(400000)}));});
await test('missing network candidates fail explicitly instead of waiting',()=>{const t=new RoomTransport();let rejected=false;try{t.checkCandidates({localDescription:{sdp:'v=0\r\n'}});}catch(e){rejected=e.message.includes('No WebRTC network candidates');}assert(rejected);});
await test('candidate diagnostics omit IP addresses',()=>{const t=new RoomTransport();let status='';t.addEventListener('status',e=>status=e.detail);t.checkCandidates({localDescription:{sdp:'v=0\r\na=candidate:1 1 UDP 123 192.168.1.2 4321 typ host\r\n'}});assert(status.includes('host'));assert(!status.includes('192.168'));});
await test('public signaling payload includes required PeerServer fields',()=>{
  const t=new RoomTransport(),envelope={body:{session:'a'.repeat(32),kind:'offer',sdp:'v=0\r\n'}};
  const payload=t.signalPayload(envelope);equal(payload.type,'data');equal(payload.sdp,{type:'offer',sdp:envelope.body.sdp});assert(payload.connectionId);equal(payload.envelope,envelope);
});
if (globalThis.crypto?.subtle) {
  const code='TG-01234567-89ABCDEF-01234567-89ABCDEF';
  await test('cancelling during room address derivation cannot restart signaling',async()=>{const t=new RoomTransport();const start=t.start({code,role:'host',mode:'manual'});t.stop();await start;assert(t.stopped);assert(!t.socket);});
  await test('same permanent code resolves same rendezvous address',async()=>equal(await roomAddress(code),await roomAddress(code.toLowerCase())));
  await test('different room codes resolve different addresses',async()=>assert(await roomAddress(code)!==await roomAddress('TG-11234567-89ABCDEF-01234567-89ABCDEF')));
  await test('proof binds nonce and certificate fingerprint',async()=>{const a=await proof(code,'a','b','cert1');assert(a!==await proof(code,'a','b','cert2'));assert(a!==await proof(code,'b','a','cert1'));});
  await test('signed invitation rejects tampering',async()=>{const t=new RoomTransport();t.code=code;t.address=await roomAddress(code);t.id='test';t.session='a'.repeat(32);const envelope=await t.envelope('offer',{sdp:'v=0\r\n'});assert(await t.verifySignal(envelope));envelope.body.sdp='tampered';let rejected=false;try{await t.verifySignal(envelope);}catch{rejected=true;}assert(rejected);});
  await test('signed invitation survives relay JSON key reordering',async()=>{
    const t=new RoomTransport();t.code=code;t.address=await roomAddress(code);t.id='test';t.session='a'.repeat(32);
    const envelope=await t.envelope('offer',{sdp:'v=0\r\n'});
    envelope.body=Object.fromEntries(Object.entries(envelope.body).sort(([a],[b])=>a.localeCompare(b)));
    assert(await t.verifySignal(JSON.parse(JSON.stringify(envelope))));
  });
  await test('media messages are split into small frames',()=>{const t=new RoomTransport(),sent=[];t.dc={readyState:'open',bufferedAmount:0,send:x=>sent.push(JSON.parse(x))};t.connected=true;t.send({type:'gif',value:'x'.repeat(50000)});assert(sent.length>1);assert(sent.every(x=>x.data.length<=12000));});
  await test('two peers authenticate and exchange data through production handshake',async()=>{
    const a=new RoomTransport(),b=new RoomTransport(),errors=[];
    for(const [i,p] of [a,b].entries()){
      p.code=code;p.name=`Peer ${i}`;p.localNonce=String(i+1).repeat(64);
      p.pc={localDescription:{sdp:'a=fingerprint:sha-256 certificate\r\n'},remoteDescription:{sdp:'a=fingerprint:sha-256 certificate\r\n'},getSenders:()=>[],close(){}};
      p.addEventListener('error',e=>errors.push(e.detail));
    }
    const channel=()=>({readyState:'open',bufferedAmount:0,close(){this.readyState='closed';}});
    const x=channel(),y=channel();x.send=data=>queueMicrotask(()=>y.onmessage?.({data}));y.send=data=>queueMicrotask(()=>x.onmessage?.({data}));
    try {
      a.bindChannel(x);b.bindChannel(y);
      for(let i=0;i<200&&(!a.connected||!b.connected);i++)await new Promise(r=>setTimeout(r,5));
      equal(errors,[]);assert(a.connected&&b.connected,'Both peers must finish mutual authentication');
      let delivered;b.addEventListener('message',e=>delivered=e.detail);
      assert(a.send({type:'chat',text:'end-to-end protocol message'}));
      await new Promise(r=>setTimeout(r,10));equal(delivered.text,'end-to-end protocol message');
    } finally {a.stop();b.stop();}
  });
} else skip('6 WebCrypto/protocol tests (run with Node 22+ or browser harness)');
done();
