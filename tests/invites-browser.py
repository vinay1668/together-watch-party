#!/usr/bin/env python3
"""Live-public-service admission tests, isolated Brave profile, no capture."""
import asyncio,tempfile
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[1]
async def main():
 async with async_playwright() as p:
  with tempfile.TemporaryDirectory(prefix='together-invites-') as temp:
   ctx=await p.chromium.launch_persistent_context(temp,executable_path='/usr/bin/brave-browser',headless=True,args=[f'--load-extension={ROOT/"extension"}',f'--disable-extensions-except={ROOT/"extension"}'])
   try:
    w=ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker');page=await ctx.new_page()
    await page.goto(f'chrome-extension://{w.url.split("/")[2]}/diagnostics.html')
    page.on('console',lambda m:print(m.text,flush=True) if m.text.startswith(('PASS','FAIL')) else None)
    results=await page.evaluate('''async()=>{
      const {QuickInvite,newShortCode}=await import('./src/invites.js');
      const {RoomTransport}=await import('./src/transport.js');const {newCode}=await import('./src/core.js');
      const all=[],log=[];const check=(v,m)=>{if(!v)throw new Error(m);};
      const until=async fn=>{const end=Date.now()+40000;while(Date.now()<end){if(fn())return;await new Promise(r=>setTimeout(r,100));}throw new Error('Timed out waiting for admission stage');};
      const pass=m=>{log.push(m);console.log('PASS '+m);};
      const create=()=>{const q=new QuickInvite();all.push(q);return q;};
      const privateHost=new RoomTransport(),privateGuest=new RoomTransport();all.push(privateHost,privateGuest);
      const secret=newCode(),host=create();await privateHost.start({code:secret,role:'host',name:'Host'});
      await host.host(secret,{code:newShortCode(),name:'Host'});await until(()=>host.ready);
      try{
        const collision=create();await collision.host(newCode(),{code:host.code,name:'Other host'});await until(()=>collision.ready);
        check(collision.code!==host.code,'Occupied code was reused');pass('occupied short code is rejected and rerolled without changing the original host');collision.stop();
        const rejected=create();let rejectedGrant=false;rejected.addEventListener('grant',()=>rejectedGrant=true);
        await rejected.join(host.code,{name:'Friend'});await until(()=>host.pending&&rejected.check);
        check(!privateHost.connected,'Private room connected before approval');
        check(host.peer.pc.getSenders().length===0&&rejected.peer.pc.getSenders().length===0,'Doorbell negotiated media');
        check(host.peer.remoteStream.getTracks().length===0,'Unapproved media arrived');
        pass('guessing the number exposes no private room key, movie, chat or media');
        const stale=host.pending.id;host.reject(stale);await until(()=>rejected.stopped);check(!rejectedGrant,'Declined guest got key');check(!host.approve(stale),'Stale approval succeeded');
        pass('decline stops the guest and stale approvals are refused');
        const guest=create();let grant;guest.addEventListener('grant',e=>grant=e.detail);
        await guest.join(host.code,{name:'Real friend'});await until(()=>host.pending&&guest.check);
        check(host.pending.check===guest.check,'Verification values differ');check(!grant,'Private key leaked before approval');
        check(host.approve(host.pending.id),'Approval failed');await until(()=>grant);
        check(grant.secret===secret&&host.locked,'Grant mismatch or invitation not locked');
        await privateGuest.start({code:grant.secret,role:'guest',name:'Real friend'});await until(()=>privateHost.connected&&privateGuest.connected);
        pass('compared approval grants the private invitation and connects the separate encrypted room');
        const intruder=create();let leak=false;intruder.addEventListener('grant',()=>leak=true);
        await intruder.join(host.code,{name:'Real friend'});await until(()=>intruder.stopped);
        check(!leak&&privateHost.connected&&privateGuest.connected,'Locked code admitted a third peer or disturbed the call');
        pass('locked code rejects another identically named guest without disturbing the call');
        return log;
      }finally{all.forEach(p=>p.stop());}
    }''')
    (ROOT/'test-results/invites-live.log').write_text('\n'.join('PASS '+r for r in results)+'\n')
   finally:await ctx.close()
asyncio.run(main())
