#!/usr/bin/env python3
"""Build a shareable ZIP with a stable top-level directory. No secrets or dev files."""
import json
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
subprocess.run([sys.executable,str(ROOT/'scripts/check.py')],check=True)
version=json.loads((ROOT/'extension/manifest.json').read_text())['version']
destination=ROOT/'dist';destination.mkdir(exist_ok=True)
archive=destination/f'together-{version}.zip'
with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as output:
    for path in sorted((ROOT/'extension').rglob('*')):
        if path.is_file() and path.suffix.lower() in {'.json','.js','.html','.css','.png','.gif','.wav'}:
            output.write(path,Path('Together')/path.relative_to(ROOT/'extension'))
    output.write(ROOT/'docs/INSTALL.md','INSTALL.txt')
print(f'Ready to share: {archive} ({archive.stat().st_size:,} bytes)')
