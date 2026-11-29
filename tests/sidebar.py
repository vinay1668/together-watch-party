#!/usr/bin/env python3
"""Real embedded-sidebar integration, isolated Brave profiles and fake devices."""
import asyncio,json,os,re,secrets,shutil,tempfile
from pathlib import Path
from playwright.async_api import async_playwright
from fixture import FixtureServer
ROOT=Path(__file__).resolve().parents[1]
RESULTS=ROOT/'test-results'
CODE='TG-'+secrets.token_hex(16)
MODE=os.environ.get('TOGETHER_PAIRING','auto')
async def until(fn,timeout=30):
    end=asyncio.get_running_loop().time()+timeout
    while asyncio.get_running_loop().time()<end:
        result=await fn()
        if result:return result
        await asyncio.sleep(.1)
    raise AssertionError('Timed out waiting for sidebar test condition')
async def value(frame,expression):return await frame.evaluate('() => ('+expression+')')
async def panel(page):
    async def find():
        for f in page.frames:
            if '/room.html?dock=1' in f.url:
                try:
                    if await value(f,"document.querySelectorAll('#emoji-grid button').length===8"):return f
                except Exception:pass
        return None
    return await until(find)
async def async_url(page,part):return part in page.url
async def connected(frame):return await value(frame,"document.getElementById('connection-badge').classList.contains('connected')")
async def main():
    RESULTS.mkdir(exist_ok=True);contexts=[];errors=[]
    async with async_playwright() as p:
        with tempfile.TemporaryDirectory(prefix='together-sidebar-') as temp:
            server=FixtureServer(temp)
            try:
                for role in ['host','guest']:
                    executable=os.environ.get('TOGETHER_BROWSER') or shutil.which('brave-browser')
                    ctx=await p.chromium.launch_persistent_context(str(Path(temp)/role),**({'executable_path':executable} if executable else {'channel':'chromium'}),headless=True,viewport={'width':1440,'height':1000},args=[f'--load-extension={ROOT/"extension"}',f'--disable-extensions-except={ROOT/"extension"}','--enable-unsafe-extension-debugging','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required','--disable-brave-shields','--ignore-certificate-errors','--no-proxy-server',f'--host-resolver-rules=MAP www.youtube.com 127.0.0.1:{server.port}'])
                    contexts.append(ctx)
                    ctx.on('page',lambda page:page.on('pageerror',lambda error:errors.append(str(error))))
                    worker=ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker');eid=worker.url.split('/')[2]
                    seed=await ctx.new_page();await seed.goto(f'chrome-extension://{eid}/room.html')
                    await until(lambda:value(seed,"document.querySelectorAll('#emoji-grid button').length===8"))
                    await seed.evaluate('async prefs=>chrome.storage.local.set({preferences:prefs})',{'code':CODE if role=='host' or MODE=='manual' else 'TG-'+secrets.token_hex(16),'role':role,'name':role.title(),'mode':MODE,'cues':False,'invitesVersion':1,'trusted':MODE=='manual'})
                    await seed.close();await worker.evaluate('()=>chrome.offscreen.closeDocument()')
                    page=await ctx.new_page();await page.goto('https://www.youtube.com/watch?v=together-fixture' if role=='host' or MODE=='manual' else 'https://www.youtube.com/')
                    if role=='host':await page.evaluate('()=>document.querySelector("video").play()')
                    session=await ctx.new_cdp_session(page);target=(await session.send('Target.getTargetInfo'))['targetInfo']['targetId']
                    browser_cdp=await ctx.browser.new_browser_cdp_session()
                    targets=(await browser_cdp.send('Target.getTargets',{'filter':[{'type':'tab','exclude':False}]}))['targetInfos']
                    tab_target=next(t['targetId'] for t in targets if t.get('url')==page.url)
                    await browser_cdp.send('Extensions.triggerAction',{'id':eid,'targetId':tab_target})
                    frame=await panel(page)
                    setattr(ctx,'movie',page);setattr(ctx,'room',frame);setattr(ctx,'worker',worker)
                    await page.screenshot(path=str(RESULTS/f'sidebar-{role}-before.png'))
                    assert await worker.evaluate('async()=> (await chrome.windows.getAll()).length')==1,'Toolbar must not open a separate window'
                    if MODE=='auto' and role=='guest':await frame.locator('#room-code').fill(join_code)
                    await frame.locator('#connect').click()
                    if MODE=='auto' and role=='host':
                        await until(lambda:value(frame,"document.getElementById('join-number').textContent.replace(/\\s/g,'').length===6"))
                        join_code=re.sub(r'\s','',await frame.locator('#join-number').text_content())
                host,guest=contexts;hf,gf=host.room,guest.room
                if MODE=='auto':
                    await hf.locator('#join-request').wait_for(state='visible',timeout=45000)
                    await gf.locator('#guest-check-card').wait_for(state='visible',timeout=45000)
                    assert not await connected(hf) and not await connected(gf)
                    assert not any('watch?v=together-fixture' in p.url for p in guest.pages)
                    assert await hf.locator('#approve-guest').is_disabled()
                    await hf.locator('#reject-guest').click();await gf.locator('#setup').wait_for(state='visible')
                    assert not await connected(hf)
                    await gf.locator('#connect').click()
                    await hf.locator('#join-request').wait_for(state='visible',timeout=45000)
                    await gf.locator('#guest-check-card').wait_for(state='visible',timeout=45000)
                    print('PASS declined request returns to setup without private room admission',flush=True)
                    assert await hf.locator('#request-check').text_content()==await gf.locator('#guest-check').text_content()
                    await hf.locator('#check-compared').check();await hf.locator('#approve-guest').click()
                    print('PASS six-digit request stays outside the private room until compared host approval',flush=True)
                if MODE=='manual':
                    from playwright.async_api import expect
                    await hf.locator('#manual-create').click();await expect(hf.locator('#manual-token')).to_have_value(re.compile('.{100,}'),timeout=15000)
                    offer=await hf.locator('#manual-token').input_value();await gf.locator('#manual-token').fill(offer);await gf.locator('#manual-import').click();await expect(gf.locator('#manual-token')).not_to_have_value(offer,timeout=15000)
                    await hf.locator('#manual-token').fill(await gf.locator('#manual-token').input_value());await hf.locator('#manual-import').click()
                    await hf.locator('#settings-close').click()
                    # The initial guest frame can disappear during video handoff.
                async def new_guest():
                    for page in guest.pages:
                        if 'watch?v=together-fixture' in page.url:return page
                    return None
                guest.movie=await until(new_guest,45);gf=guest.room=await panel(guest.movie)
                await until(lambda:connected(hf),45);await until(lambda:connected(gf),45)
                if MODE=='manual':await gf.locator('#settings-close').click()
                await until(lambda:value(gf,"document.getElementById('attach').textContent==='Attached'"))
                await until(lambda:guest.movie.evaluate('()=>!document.querySelector("video").paused'))
                print('PASS toolbar opens embedded sidebar, no popup; guest follows the shared video and automatically plays',flush=True)
                await hf.locator('#chat-input').fill('hello sidebar');await hf.locator('#chat-form button').click();await gf.get_by_text('hello sidebar',exact=True).wait_for()
                for f in [hf,gf]:await f.locator('#mic').click();await f.locator('#camera').click()
                for f in [hf,gf]:await until(lambda f=f:value(f,"document.getElementById('remote-video').videoWidth>0"),20)
                print('PASS iframe microphone/camera tracks and chat',flush=True)
                doc=await value(hf,'performance.timeOrigin')
                await hf.locator('#collapse-panel').click()
                async def collapsed():return not await host.movie.locator('#together-sidebar').evaluate('(node)=>node.hasAttribute("data-open")')
                await until(collapsed)
                await until(lambda:connected(hf));await until(lambda:connected(gf))
                assert await value(hf,"document.getElementById('mic').getAttribute('aria-pressed')==='true'")
                await host.movie.screenshot(path=str(RESULTS/'sidebar-collapsed.png'))
                await host.movie.locator('#together-sidebar').locator('button').click()
                assert await value(hf,'performance.timeOrigin')==doc,'Collapsing must preserve the iframe and session'
                assert await value(hf,"document.getElementById('camera').getAttribute('aria-pressed')==='true'")
                print('PASS chevron collapse/expand preserves document, connection, mic and camera',flush=True)
                await guest.movie.evaluate('()=>{document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));document.querySelector("video").pause();}')
                await until(lambda:host.movie.evaluate('()=>document.querySelector("video").paused'))
                await host.movie.evaluate('()=>{document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));document.querySelector("video").currentTime=15;}')
                await until(lambda:guest.movie.evaluate('()=>Math.abs(document.querySelector("video").currentTime-15)<.8'))
                print('PASS embedded play/pause/seek after collapse',flush=True)
                await hf.locator('#tab-reactions').click();await hf.locator('#emoji-grid button').first.click();await until(lambda:guest.movie.evaluate('()=>!!document.getElementById("together-reactions")'))
                await gf.locator('#tab-gifs').click();await gf.locator('#gif-grid button').first.click();await hf.locator('#messages img').wait_for(state='attached')
                for name in ['chat','reactions','sounds','gifs']:await hf.locator(f'#tab-{name}').click();await hf.locator(f'#panel-{name}').wait_for(state='visible')
                await hf.locator('#settings-open').click();await hf.locator('#settings-dialog').wait_for();await hf.locator('#settings-close').click()
                await hf.locator('#tab-gifs').click()
                await hf.locator('#gif-file').set_input_files(str(ROOT/'extension/assets/gifs/love.gif'))
                await until(lambda:value(hf,"document.querySelectorAll('#gif-grid button').length===7"))
                await hf.locator('#tab-sounds').click()
                await hf.locator('#sound-file').set_input_files(str(ROOT/'extension/assets/sounds/bruh.wav'))
                await until(lambda:value(hf,"document.querySelectorAll('#sound-grid button').length===7"))
                print('PASS custom GIF and audio uploads through worker-owned storage',flush=True)
                await hf.locator('#tab-chat').click();await asyncio.sleep(.4)
                await host.movie.screenshot(path=str(RESULTS/'sidebar-connected.png'))
                print('PASS all activity tabs, reactions/GIFs, settings and bright UI',flush=True)
                host_engine=(await host.worker.evaluate('()=>chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"]})'))[0]['documentId']
                guest_engine=(await guest.worker.evaluate('()=>chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"]})'))[0]['documentId']
                counts=[(await f.locator('#connection-detail').text_content()).count(' Connected') for f in [hf,gf]]
                for chooser,other,name in [(guest,host,'guest-choice'),(host,guest,'host-choice'),(guest,host,'guest-choice')]:
                    if name=='host-choice':await chooser.movie.evaluate('(name)=>history.pushState({},"","/watch?v="+name)',name)
                    else:await chooser.movie.goto('https://www.youtube.com/watch?v='+name)
                    await chooser.movie.evaluate('()=>document.querySelector("video").play()')
                    await until(lambda:async_url(other.movie,name),40)
                    hf=host.room=await panel(host.movie);gf=guest.room=await panel(guest.movie)
                    for f in [hf,gf]:
                        await until(lambda f=f:connected(f))
                        await until(lambda f=f:value(f,"document.getElementById('remote-video').videoWidth>0"))
                        assert await value(f,"document.getElementById('mic').getAttribute('aria-pressed')==='true'")
                    for ctx in [host,guest]:await until(lambda ctx=ctx:ctx.movie.evaluate('()=>!document.querySelector("video").paused'))
                    assert (await host.worker.evaluate('()=>chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"]})'))[0]['documentId']==host_engine
                    assert (await guest.worker.evaluate('()=>chrome.runtime.getContexts({contextTypes:["OFFSCREEN_DOCUMENT"]})'))[0]['documentId']==guest_engine
                    assert [(await f.locator('#connection-detail').text_content()).count(' Connected') for f in [hf,gf]]==counts
                print('PASS either peer changes videos across full page navigation with the same engine/call, mic and camera',flush=True)
                await gf.locator('#camera').click();await until(lambda:value(gf,"document.getElementById('camera').getAttribute('aria-pressed')==='false'"))
                await gf.evaluate('''()=>{window.realQuery=navigator.permissions.query.bind(navigator.permissions);navigator.permissions.query=async()=>({state:'prompt'});window.realCapture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async c=>{if(c.video)throw new DOMException('Missing camera','NotFoundError');return window.realCapture(c);};}''')
                await gf.locator('#camera').click();await gf.get_by_text('Camera not found.',exact=False).first.wait_for()
                assert await value(gf,"document.getElementById('mic').getAttribute('aria-pressed')==='true'")
                await gf.evaluate('()=>{navigator.mediaDevices.getUserMedia=window.realCapture;navigator.permissions.query=window.realQuery;}')
                await gf.locator('#camera').click();await until(lambda:value(gf,"document.getElementById('camera').getAttribute('aria-pressed')==='true'"))
                print('PASS missing-camera error is camera-specific, mic stays live and camera can retry',flush=True)
                await gf.locator('#workspace-room').click();await gf.locator('.room-card').wait_for(state='visible')
                await hf.locator('#workspace-room').click();await hf.locator('.room-card').wait_for(state='visible')
                await gf.locator('#disconnect').click()
                if MODE=='auto':
                    await until(lambda:value(hf,"!document.getElementById('connection-badge').classList.contains('connected')"))
                    await gf.locator('#connect').click();await until(lambda:connected(hf),45);await until(lambda:connected(gf),45)
                    assert not await hf.locator('#join-request').is_visible()
                    print('PASS approved device reconnects with saved private invitation, no new public approval',flush=True)
                    await gf.locator('#workspace-room').click();await gf.locator('.room-card').wait_for(state='visible')
                    await gf.locator('#disconnect').click()
                await hf.locator('#disconnect').click()
                assert not errors,json.dumps(errors)
                print('PASS cleanup; no page errors',flush=True)
            except Exception:
                for i,ctx in enumerate(contexts):
                    if hasattr(ctx,'movie'):
                        print('PAGES',i,[page.url for page in ctx.pages],flush=True)
                        for page in ctx.pages:
                            for f in page.frames:
                                if '/room.html' in f.url:
                                    try:print('STATE',await f.locator('.app').evaluate('(e)=>({...e.dataset})'),flush=True);print('ROOM',i,await f.locator('#connection-status').text_content(),await f.locator('#connection-detail').text_content(),await f.locator('#sync-status').text_content(),flush=True)
                                    except Exception:pass
                        await ctx.movie.screenshot(path=str(RESULTS/f'sidebar-failure-{i}.png'))
                print('ERRORS',errors,flush=True);raise
            finally:
                for ctx in contexts:await asyncio.wait_for(ctx.close(),15)
                server.close()
if __name__=='__main__':asyncio.run(main())
