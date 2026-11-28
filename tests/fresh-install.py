#!/usr/bin/env python3
"""Confirm separate fresh profiles have no names, trust, uploads or capture."""
import asyncio,tempfile,shutil
from pathlib import Path
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parents[1]
async def main():
    keys=[]
    async with async_playwright() as p:
        for _ in range(2):
            with tempfile.TemporaryDirectory(prefix='together-clean-install-') as profile:
                executable=shutil.which('brave-browser')
                ctx=await p.chromium.launch_persistent_context(profile,**({'executable_path':executable} if executable else {'channel':'chromium'}),headless=True,args=[f'--load-extension={ROOT/"extension"}',f'--disable-extensions-except={ROOT/"extension"}'])
                try:
                    await ctx.add_init_script('''window.captureRequests=0;navigator.mediaDevices.getUserMedia=async()=>{window.captureRequests++;throw new Error('Unexpected capture');};''')
                    worker=ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event('serviceworker')
                    page=await ctx.new_page();await page.goto(f'chrome-extension://{worker.url.split("/")[2]}/room.html')
                    for attempt in range(100):
                        if await page.evaluate('()=>document.querySelectorAll("#emoji-grid button").length===8'):break
                        await asyncio.sleep(.1)
                    else:raise AssertionError('Fresh UI did not initialize')
                    data=await page.evaluate('''async()=>{const p=(await chrome.storage.local.get('preferences')).preferences;const {assets}=await import('./src/library.js');return {key:p.code,name:document.getElementById('display-name').value,trusted:p.trusted,uploads:(await assets()).length,capture:window.captureRequests,mic:document.getElementById('mic').getAttribute('aria-pressed'),camera:document.getElementById('camera').getAttribute('aria-pressed')};}''')
                    assert data['name']=='' and data['trusted'] is False and data['uploads']==0 and data['capture']==0
                    assert data['mic']=='false' and data['camera']=='false';keys.append(data['key'])
                finally:await ctx.close()
    assert keys[0]!=keys[1]
    print('PASS independent fresh installs: empty names/library, no trusted guests, unique private keys, no capture')
if __name__=='__main__':asyncio.run(main())
