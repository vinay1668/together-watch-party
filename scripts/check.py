#!/usr/bin/env python3
"""Check package integrity, UI wiring and JavaScript syntax without dependencies."""
import json
import re
import shutil
import subprocess
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / 'extension'

class Document(HTMLParser):
    def __init__(self):
        super().__init__(); self.ids = []; self.local = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if 'id' in a: self.ids.append(a['id'])
        assert not any(k.startswith('on') for k in a), 'Inline event handlers violate MV3 CSP'
        if tag in ('script','link'):
            source = a.get('src') or a.get('href')
            if source: self.local.append(source)

def main():
    manifest = json.loads((EXT/'manifest.json').read_text())
    assert manifest['manifest_version'] == 3
    assert "'unsafe-eval'" not in json.dumps(manifest)
    html=(EXT/'room.html').read_text();assert not re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f]',html),'Invalid control characters in UI markup'
    document = Document(); document.feed(html)
    assert len(document.ids) == len(set(document.ids)), 'Duplicate HTML IDs'
    app = (EXT/'src/app.js').read_text()
    for element in re.findall(r"\$\('([^']+)'\)", app):
        assert element in document.ids, f'Unknown UI element {element}'
    for source in document.local:
        assert not source.startswith('http'), 'No remotely hosted code'
        assert (EXT/source).is_file(), f'Missing {source}'
    for path in [manifest['background']['service_worker'], *manifest['icons'].values()]:
        assert (EXT/path).is_file(), f'Missing manifest asset {path}'
    for script in manifest['content_scripts']:
        for path in script['js']: assert (EXT/path).is_file()
    for name in ['bruh','bonk','crickets','sad','airhorn','wow','join','leave','mute']:
        assert (EXT/f'assets/sounds/{name}.wav').is_file()
    for name in ['love','laugh','wow','dance','cry','popcorn']:
        path=EXT/f'assets/gifs/{name}.gif';assert path.is_file();assert path.stat().st_size < 240*1024
    files = [*EXT.rglob('*.js'), *ROOT.joinpath('tests').glob('*.js')]
    if shutil.which('node'):
        for path in files: subprocess.run(['node','--check',str(path)],check=True)
        engine='Node'
    elif shutil.which('gjs'):
        # Reflect.parse checks module syntax without executing browser-only APIs.
        script="const GLib=imports.gi.GLib; for(const path of ARGV){const [ok,bytes]=GLib.file_get_contents(path);Reflect.parse(new TextDecoder().decode(bytes),{target:'module'});}"
        subprocess.run(['gjs','-c',script,*map(str,files)],check=True)
        engine='GJS / SpiderMonkey'
    else: raise SystemExit('Install Node 22+ or GJS to run JavaScript syntax checks.')
    print(f'PASS manifest, UI wiring, assets, CSP and {len(files)} JavaScript files ({engine})')

if __name__ == '__main__': main()
