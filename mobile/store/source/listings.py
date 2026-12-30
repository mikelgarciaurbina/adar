#!/usr/bin/env python3
"""Writes apple/listing.md, google/listing.md and index.html (all of it on one page) from texts.json and alt-texts.json, and checks every limit."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.dirname(HERE)
texts = json.load(open(os.path.join(HERE, 'texts.json'))); alts = json.load(open(os.path.join(HERE, 'alt-texts.json')))
bad = []
for store, title in (('apple', 'App Store Connect: texts to paste'), ('google', 'Play Console: texts to paste')):
    out = [f'# {title}', '', 'Made by `source/listings.py` from `source/texts.json`. Text in [BRACKETS] is for you to fill in.', '']
    for name, limit, unit, text in texts[store]:
        n = len(text.encode()) if unit == 'bytes' else len(text)
        if n > limit: bad.append(f'{store} {name}: {n} of {limit}')
        size = '' if text.startswith('http') else f' ({n} of {limit} {"bytes" if unit == "bytes" else "characters"})'
        out += [f'## {name}{size}', '', '```text', text, '```', '']
    if store == 'google':
        out += ['## Alt text of each picture (up to 140 characters)', '', '| Picture | Alt text |', '| --- | --- |'] + [f'| {k} | {v} |' for k, v in alts.items()] + ['']
        bad += [f'alt {k}: {len(v)}' for k, v in alts.items() if len(v) > 140]
    open(os.path.join(OUT, store, 'listing.md'), 'w').write('\n'.join(out))
apple = ' '.join(t for *_, t in texts['apple']).lower(); google = ' '.join(t for n, *_, t in texts['google']).lower()
bad += [f'Apple text names {w}' for w in ('android', 'google', 'play store') if w in apple] + [f'Google text names {w}' for w in ('iphone', 'ipad', 'app store', 'ios ') if w in google]

# One page to look at every picture and copy every text: open index.html in a browser.
from html import escape
FOLDERS = [('apple', 'App Store', [('iphone-medium-1206x2622', 'iPhone, medium screen', 'Required'), ('ipad-13-inch-2752x2064', 'iPad 13"', 'Required'), ('iphone-large-1320x2868', 'iPhone, large screen', 'Optional'), ('iphone-duo-outer-1398x2034', 'iPhone Duo, outer screen', 'Required from April 2027'), ('creative-assets', 'Creative assets: header, search results and universal', 'Optional')]),
           ('google', 'Google Play', [('.', 'Icon and feature graphic', 'Required'), ('phone-1440x2560', 'Phone', 'Required'), ('tablet-2560x1440', 'Tablet', 'Recommended'), ('foldable', 'Foldable', 'Recommended')])]
body = []
for store, title, folders in FOLDERS:
    body.append(f'<h1 id="{store}">{title}</h1>')
    for folder, name, need in folders:
        base = os.path.join(OUT, store, folder)
        pics = sorted(f for f in os.listdir(base) if f.endswith('.png')) if os.path.isdir(base) else []
        if not pics: continue
        body.append(f'<h2>{escape(name)} <small>{need} · {len(pics)} pictures · {store}/{"" if folder == "." else folder}</small></h2><div class="row">')
        body += [f'<a href="{store}/{folder}/{f}"><img loading="lazy" src="{store}/{folder}/{f}" alt="{escape(f)}"><span>{f}</span></a>' for f in pics]
        body.append('</div>')
    body.append('<h2>Texts</h2>')
    for name, limit, unit, text in texts[store]:
        n = len(text.encode()) if unit == 'bytes' else len(text)
        body.append(f'<section><header><b>{escape(name)}</b><small>{n} of {limit}</small><button>Copy</button></header><pre>{escape(text)}</pre></section>')
    if store == 'google':
        body.append('<h2>Alt texts <small>up to 140 characters</small></h2>')
        body += [f'<section><header><b>{escape(k)}</b><small>{len(v)} of 140</small><button>Copy</button></header><pre>{escape(v)}</pre></section>' for k, v in alts.items()]
fonts = sorted(os.listdir(os.path.join(HERE, 'fonts')))
font = next(f for f in fonts if f.lower().startswith('geist') and 'mono' not in f.lower())
page = """<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Adar Mobile: store kit</title><style>
@font-face{font-family:Geist;src:url(source/fonts/%s);font-weight:100 900}
:root{color-scheme:dark}body{margin:0 auto;max-width:1500px;padding:32px 40px 90px;background:#0A0D0C;color:#F4F1EA;font:15px/1.5 Geist,system-ui}
nav{position:sticky;top:0;padding:12px 0;background:#0A0D0C;z-index:1}nav a{margin-right:18px}a{color:#C5F56A;text-decoration:none}h1{font-size:34px;letter-spacing:-.03em;margin:44px 0 0;scroll-margin-top:44px}
h2{font-size:18px;margin:34px 0 12px}small{color:#9AA39C;font-weight:400;font-size:13px;margin-left:8px}.row{display:flex;gap:12px;overflow-x:auto;padding-bottom:12px}.row a{flex:none;color:#9AA39C;font-size:12px}
.row img{display:block;height:440px;width:auto;border-radius:10px;border:1px solid #262C28;margin-bottom:6px}section{border:1px solid #262C28;border-radius:10px;margin:10px 0;overflow:hidden}
header{display:flex;align-items:center;gap:4px;padding:8px 8px 8px 14px;background:#141816}button{margin-left:auto;font:inherit;font-size:13px;background:#C5F56A;color:#0A0D0C;border:0;border-radius:7px;padding:5px 14px;cursor:pointer}button:focus-visible{outline:2px solid #F4F1EA;outline-offset:2px}
pre{margin:0;padding:12px 14px;white-space:pre-wrap;font:14px/1.55 Geist,system-ui}</style><nav><a href="#apple">App Store</a><a href="#google">Google Play</a></nav>%s
<script>document.onclick=async e=>{const b=e.target.closest('button');if(!b)return;const t=b.closest('section').querySelector('pre');try{await navigator.clipboard.writeText(t.textContent)}catch{getSelection().selectAllChildren(t);document.execCommand('copy')}b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1200)}</script></html>""" % (font, '\n'.join(body))
open(os.path.join(OUT, 'index.html'), 'w').write(page)
print('\n'.join(bad) or 'Every text is within its limit'); sys.exit(bool(bad))
