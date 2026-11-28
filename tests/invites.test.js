import {assert,equal,test,done} from './harness.js';
import {shortCode,newShortCode,lobbyKey,connectionCheck,QuickInvite} from '../extension/src/invites.js';
import {normalizedCode,validateMessage} from '../extension/src/core.js';
await test('spoken six digits normalize spaces and separators',()=>equal(shortCode('123 456'),'123456'));
await test('one to three digits cannot become public join codes',()=>{for(const value of ['1','12','123','1234567','12a456']){let failed=false;try{shortCode(value);}catch{failed=true;}assert(failed);}});
await test('short number is not accepted as a private room key',()=>{let failed=false;try{normalizedCode('123456');}catch{failed=true;}assert(failed);});
await test('generated join codes contain six digits without leading zero',()=>{for(let i=0;i<100;i++)assert(/^[1-9]\d{5}$/.test(newShortCode()));});
await test('doorbell address derivation is deterministic and separated by number',async()=>{equal(await lobbyKey('123 456'),await lobbyKey('123456'));assert(await lobbyKey('123456')!==await lobbyKey('123457'));});
await test('check value binds the actual connection certificates',async()=>{const p={fingerprints:()=> 'certificates-A'};const check=await connectionCheck(p);assert(/^[A-F0-9]{4} [A-F0-9]{4}$/.test(check));assert(check!==await connectionCheck({fingerprints:()=> 'certificates-B'}));});
function fixture(){const q=new QuickInvite(),sent=[];q.stopped=false;q.secret='TG-01234567-89ABCDEF-01234567-89ABCDEF';q.pending={id:'request-A',check:'ABCD 1234'};q.peer={connected:true,send:m=>{sent.push(m);return true;},stop(){},connectionLost(){}};return{q,sent};}
await test('stale or absent request cannot be approved',()=>{const{q,sent}=fixture();assert(!q.approve('request-B'));assert(!q.approve(null));equal(sent,[]);q.stop();});
await test('approval sends the private invitation only to the pending connection and locks',()=>{const{q,sent}=fixture();assert(q.approve('request-A'));equal(sent,[{type:'invite-grant',secret:q.secret,check:'ABCD 1234'}]);assert(q.locked);assert(q.peer.invitationLocked);assert(!q.approve('request-A'));q.stop();});
await test('failed send cannot mark invitation approved',()=>{const{q}=fixture();q.peer.send=()=>false;assert(!q.approve('request-A'));assert(!q.locked);q.stop();});
await test('decline sends no private key',()=>{const{q,sent}=fixture();assert(q.reject('request-A'));equal(sent,[{type:'invite-denied'}]);assert(!q.pending);q.stop();});
await test('locking for an already trusted friend rejects a pending stranger',()=>{const{q,sent}=fixture();q.lock();equal(sent,[{type:'invite-denied'}]);assert(q.peer.invitationLocked);assert(!q.pending);q.stop();});
await test('grant schema rejects short keys and malformed check values',()=>{assert(!validateMessage({v:1,type:'invite-grant',secret:'123456',check:'ABCD 1234'}));assert(!validateMessage({v:1,type:'invite-grant',secret:'TG-01234567-89ABCDEF-01234567-89ABCDEF',check:'1234'}));assert(validateMessage({v:1,type:'invite-grant',secret:'TG-01234567-89ABCDEF-01234567-89ABCDEF',check:'ABCD 1234'}));});
await test('reservation stops explicitly after bounded collision retries',async()=>{const q=new QuickInvite();q.stopped=false;q.attempts=8;let error='';q.addEventListener('error',e=>error=e.detail);await q.reserve();assert(error.includes('Could not reserve'));q.stop();});
done();
