#!/usr/bin/env python3
"""Draws every store picture and checks it against each store's limits.
   python3 export.py [apple|google|raw|check] [part of a folder's name]
   Run it once per folder, at the same time, to finish sooner."""
import os, subprocess, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.dirname(HERE)
P = lambda set_, names, size, scale='': [(f'{i + 1:02d}-{n}', f'compose.html?set={set_}&n={i}', size, scale) for i, n in enumerate(names)]
PHONE = ['agents', 'permission', 'terminal', 'graph', 'diff', 'commit', 'review', 'private']
APPLE = {
    'iphone-medium-1206x2622': P('iphone', PHONE, (1206, 2622)),
    'iphone-large-1320x2868': P('iphone', PHONE, (1320, 2868), 1320 / 1206),
    'ipad-13-inch-2752x2064': P('ipad', ['agents', 'permission', 'graph', 'diff', 'review'], (2752, 2064)),
    'iphone-duo-outer-1398x2034': P('duo', ['agents', 'permission', 'terminal', 'graph', 'diff'], (1398, 2034)),
    'creative-assets': [('product-page-header-3840x1646', 'compose.html?set=header&n=0', (3840, 1646), ''),
                        ('search-results-3840x2560', 'compose.html?set=search&n=0', (3840, 2560), ''),
                        ('universal-5244x2950', 'compose.html?set=universal&n=0', (5244, 2950), '')],
}
GOOGLE = {
    '.': [('icon-512x512', 'icon.html', (512, 512), ''), ('feature-graphic-1024x500', 'compose.html?set=feature&n=0', (1024, 500), .5)],
    'phone-1440x2560': P('play', PHONE, (1440, 2560)),
}
# On large screens Google wants the app alone, with no words added: these are the captures as they are.
RAW = {
    'tablet-2560x1440': ['t-card', 't-graph', 't-diff-l', 't-review'],
    'foldable': ['w-card', 'sq-graph', 'o-agents', 'sq-diff-l', 'w-review', 'o-graph'],
}
RAW_NAMES = {'card': 'permission', 'graph': 'graph', 'diff-l': 'diff', 'review': 'review', 'commit': 'commit', 'agents': 'agents'}

def flat(path, size):
    i = Image.open(path).convert('RGBA' if 'icon-' in path else 'RGB')  # Google asks for a 32-bit icon
    if abs(i.width - size[0]) > 2 or abs(i.height - size[1]) > 2: i = i.resize(size, Image.LANCZOS)
    elif i.size != size: i = i.crop((0, 0, *size)) if i.width >= size[0] and i.height >= size[1] else i.resize(size, Image.LANCZOS)
    i.save(path)

def draw(store, groups):
    for folder, pictures in groups.items():
        out = os.path.join(OUT, store, folder)
        jobs = [f'{n}={page}@{w}x{h}' + (f'@{s}' if s else '') for n, page, (w, h), s in pictures]
        subprocess.run(['node', 'render.mjs', out, *jobs], cwd=HERE, check=True)
        for n, _, size, _ in pictures: flat(os.path.join(out, n + '.png'), size)

def raw():
    for folder, shots in RAW.items():
        out = os.path.join(OUT, 'google', folder); os.makedirs(out, exist_ok=True)
        for k, s in enumerate(shots):
            i = Image.open(os.path.join(HERE, 'captures', s + '.png')).convert('RGB')
            i.save(os.path.join(out, f'{k + 1:02d}-{RAW_NAMES[s.split("-", 1)[1]]}-{i.width}x{i.height}.png'))

def check():
    bad = 0; total = 0
    def say(ok, path, why):
        nonlocal bad
        if not ok: bad += 1; print('  WRONG', os.path.relpath(path, OUT), why)
    for store in ('apple', 'google'):
        for base, _, files in sorted(os.walk(os.path.join(OUT, store))):
            pics = sorted(f for f in files if f.endswith('.png'))
            for f in pics:
                p = os.path.join(base, f); i = Image.open(p); w, h = i.size; mb = os.path.getsize(p) / 1e6; total += 1
                want = f.rsplit('-', 1)[-1][:-4] if 'x' in f.rsplit('-', 1)[-1] else os.path.basename(base).rsplit('-', 1)[-1]
                say(f'{w}x{h}' == want, p, f'is {w}x{h}, not {want}')
                say(i.mode == 'RGB' or ('icon-' in f and i.getextrema()[3] == (255, 255)), p, 'has transparency: ' + i.mode)
                if store == 'google':
                    say(mb <= (1 if 'icon' in f else 8), p, f'weighs {mb:.1f} MB')
                    long, short = max(w, h), min(w, h)
                    if 'phone' in base: say(1080 <= short and long <= 3840 and long * 9 == short * 16, p, 'is not 16:9')
                    if 'tablet' in base: say(1080 <= short and long <= 7680 and long * 9 == short * 16, p, 'is not 16:9')
                    if 'foldable' in base: say(960 <= short and long <= 3840 and (w, h) and any(abs(w / h - r) < .001 for r in (1, 4 / 3, 10 / 16)), p, 'is not 1:1, 4:3 or 10:16')
            if pics:
                n = len(pics); name = os.path.relpath(base, OUT)
                low, high = (1, 10) if store == 'apple' else (4, 8) if 'tablet' in name else (3, 8) if 'foldable' in name else (2, 8)
                say(low <= n <= high, base, f'has {n} pictures')
                print(f'{name}: {n}')
    print(f'{total} pictures, {bad} wrong'); return bad

what = sys.argv[1] if len(sys.argv) > 1 else 'all'
part = sys.argv[2] if len(sys.argv) > 2 else ''
pick = lambda groups: {k: v for k, v in groups.items() if part in k}
if what in ('all', 'apple'): draw('apple', pick(APPLE))
if what in ('all', 'google'): draw('google', pick(GOOGLE))
if what in ('all', 'raw'): raw()
if what in ('all', 'check'): sys.exit(1 if check() else 0)
