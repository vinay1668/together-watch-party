import {assert,equal,test,done,events} from './harness.js';
events();
const {SyncController}=await import('../extension/src/sync.js');
const base=()=>({content:'youtube:one',position:25,paused:false,rate:1,at:Date.now(),live:false});
class Wire extends EventTarget {constructor(role){super();this.role=role;this.connected=true;this.offset=0;this.sent=[];}send(m){this.sent.push(m);return true;}}
function setup(role='host') {
  const wire=new Wire(role), applied=[];
  const sync=new SyncController(wire,async command=>{applied.push(command);return{ok:true,state:{...base(),...command,at:Date.now()}};});
  clearInterval(sync.timer);sync.local=base();return{wire,sync,applied};
}
await test('either guest can request pause',()=>{const {wire,sync}=setup('guest');sync.intent('pause',{...base(),paused:true});equal(wire.sent[0].type,'intent');equal(wire.sent[0].state.paused,true);});
await test('host sequences state changes',()=>{const{wire,sync}=setup();sync.intent('pause',{...base(),paused:true});sync.intent('play',base());equal(wire.sent.map(x=>x.seq),[1,2]);});
await test('host rejects a control request for another video',()=>{const{wire,sync}=setup();sync.receive({type:'intent',action:'pause',state:{...base(),content:'other',paused:true}});equal(wire.sent.length,0);});
await test('guest ignores stale sequence numbers',()=>{const{sync}=setup('guest');sync.receive({type:'state',seq:3,state:base()});sync.receive({type:'state',seq:2,state:{...base(),position:500}});equal(sync.lastSeq,3);assert(sync.target.position<100);});
await test('guest converts coordinator timestamps to local clock',()=>{const{wire,sync}=setup('guest');wire.offset=5000;const s=base();sync.receive({type:'state',seq:1,state:{...s,at:s.at+5000}});equal(sync.target.at,s.at);});
await test('buffering pauses the room and resumes when ready',()=>{const{wire,sync}=setup();sync.target=base();sync.buffer('remote',true);equal(wire.sent.at(-1).state.paused,true);sync.buffer('remote',false);equal(wire.sent.at(-1).state.paused,false);});
await test('room waits for both buffering players',()=>{const{wire,sync}=setup();sync.target=base();sync.buffer('remote',true);sync.buffer('local',true);sync.buffer('remote',false);equal(wire.sent.at(-1).state.paused,true);sync.buffer('local',false);equal(wire.sent.at(-1).state.paused,false);});
await test('manual pause cancels automatic buffer resume',()=>{const{wire,sync}=setup();sync.target=base();sync.buffer('remote',true);sync.intent('pause',{...base(),paused:true});sync.buffer('remote',false);equal(wire.sent.at(-1).state.paused,true);});
await test('guest pause also cancels automatic buffer resume',()=>{const{wire,sync}=setup();sync.target=base();sync.buffer('remote',true);sync.receive({type:'intent',action:'pause',state:{...base(),paused:true}});sync.buffer('remote',false);equal(wire.sent.at(-1).state.paused,true);});
await test('sync disable propagates across the room',()=>{const{wire,sync}=setup();sync.setEnabled(false);equal(wire.sent.at(-1),{type:'sync',enabled:false});equal(sync.target,null);sync.receive({type:'sync',enabled:true});assert(sync.enabled);});
await test('a paused room stays paused after buffering',()=>{const{wire,sync}=setup();sync.target={...base(),paused:true};sync.buffer('remote',true);sync.buffer('remote',false);equal(wire.sent.at(-1).state.paused,true);});
await test('sync toggle prevents remote changes',()=>{const{wire,sync}=setup();sync.enabled=false;sync.intent('pause',{...base(),paused:true});sync.receive({type:'intent',action:'pause',state:{...base(),paused:true}});equal(wire.sent.length,0);});
await test('disconnected timer never sends sync commands',()=>{const{wire,sync}=setup();wire.connected=false;sync.tick();equal(wire.sent.length,0);});
await test('live stream never sends time corrections',()=>{const{wire,sync}=setup();sync.local={...base(),live:true};sync.tick();equal(wire.sent.length,0);});
await test('remote apply errors are reported',async()=>{const wire=new Wire('guest');const sync=new SyncController(wire,async()=>({ok:false,error:'Autoplay blocked'}));clearInterval(sync.timer);sync.local=base();let status='';sync.addEventListener('status',e=>status=e.detail);sync.apply({...base(),paused:true});await sync.pending;equal(status,'Autoplay blocked');});
await test('heartbeat projects actual coordinator position',()=>{const{wire,sync}=setup();sync.local={...base(),at:Date.now()-1000};sync.target=base();sync.tick();assert(wire.sent[0].state.position>=25.9);});
await test('guest selects a different video without changing transport ownership',()=>{const{wire,sync}=setup('guest');const next={...base(),content:'youtube:two',url:'https://www.youtube.com/watch?v=two'};sync.updateLocal(next);equal(wire.sent.at(-1).action,'navigate');equal(wire.role,'guest');equal(wire.connected,true);});
await test('coordinator accepts guest video selection and opens the same URL',()=>{const{wire,sync}=setup();let destination;sync.addEventListener('navigate',e=>destination=e.detail.url);sync.receive({type:'intent',action:'navigate',state:{...base(),content:'youtube:two',url:'https://www.youtube.com/watch?v=two'}});equal(destination,'https://www.youtube.com/watch?v=two');equal(wire.sent.at(-1).state.content,'youtube:two');sync.tick();equal(wire.sent.at(-1).state.content,'youtube:two');});
await test('following a remote video does not propose it back',()=>{const{wire,sync}=setup('guest');const next={...base(),content:'youtube:two',url:'https://www.youtube.com/watch?v=two'};sync.receive({type:'state',seq:1,state:next});sync.updateLocal(next);equal(wire.sent.length,0);});
await test('remote video URL must match its content identity',()=>{const{wire,sync}=setup();sync.receive({type:'intent',action:'navigate',state:{...base(),content:'youtube:two',url:'https://www.youtube.com/watch?v=wrong'}});equal(wire.sent.length,0);});
await test('pending local selection ignores an old heartbeat',()=>{const{sync}=setup('guest');sync.lastSeq=3;sync.intent('navigate',{...base(),content:'youtube:two',url:'https://www.youtube.com/watch?v=two'});sync.receive({type:'state',seq:3,state:base()});equal(sync.proposedContent,'youtube:two');});
done();
