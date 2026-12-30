# The projects of the website's pictures that have agents in them: a shop, a chain of hotels and some dotfiles.
#   python3 -I projects.py <workdir> <scene>…      (projects.sh runs this)
# One home folder per scene: window (every project open), ask and commands (three of them), parallel (one project in three
# worktrees).
import os,subprocess,shutil,datetime,sys,json,textwrap
S=os.path.realpath(sys.argv[1]); TODAY=datetime.datetime.now().replace(hour=0,minute=0,second=0,microsecond=0)
P={'ag':('Ana García','ana@example.com'),'jr':('Jon Ruiz','jon@example.com'),'mg':('Miren Goñi','miren@example.com'),'lp':('Luis Pérez','luis@example.com')}
CLAUDE='\n\nCo-Authored-By: Claude <noreply@anthropic.com>'; CODEX='\n\nCo-Authored-By: Codex <noreply@openai.com>'
class R:
    def __init__(s,path,origin=None):
        s.p=path; os.makedirs(path,exist_ok=True); s.g('init','-q','-b','main'); s.g('config','user.name',P['ag'][0]); s.g('config','user.email',P['ag'][1])
        if origin: os.makedirs(os.path.dirname(origin),exist_ok=True); subprocess.run(['git','init','-q','--bare','-b','main',origin],check=True); s.g('remote','add','origin',origin)
    def g(s,*a,at=(1,'09:00'),who='ag',inp=None):
        h,m=at[1].split(':'); t=(TODAY-datetime.timedelta(days=at[0])+datetime.timedelta(hours=int(h),minutes=int(m))).strftime('%Y-%m-%dT%H:%M:%S'); n,e=P[who]
        env={**os.environ,'GIT_CONFIG_GLOBAL':'/dev/null','GIT_CONFIG_NOSYSTEM':'1','GIT_AUTHOR_DATE':t,'GIT_COMMITTER_DATE':t,'GIT_AUTHOR_NAME':n,'GIT_AUTHOR_EMAIL':e,'GIT_COMMITTER_NAME':n,'GIT_COMMITTER_EMAIL':e}
        r=subprocess.run(['git',*a],cwd=s.p,env=env,input=inp,text=True,capture_output=True)
        if r.returncode: raise SystemExit(f'git {a}: {r.stderr}{r.stdout}')
        return r.stdout.strip()
    def w(s,files):
        for f,t in files.items():
            q=f'{s.p}/{f}'; os.makedirs(os.path.dirname(q),exist_ok=True); open(q,'w').write(t)
    def c(s,msg,files,day,time,who='ag'): s.w(files); s.g('add','-A'); s.g('commit','-q','-F','-',inp=msg,at=(day,time),who=who)
    def on(s,b,new=False,frm=None): s.g('checkout','-q',*(['-b'] if new else []),b,*([frm] if frm else []))
    def merge(s,b,day,time,who): s.g('merge','-q','--no-ff',b,'-m','Merge '+b,at=(day,time),who=who); s.g('branch','-q','-D',b)
    def push(s,*b): s.g('push','-q','-u','origin',*b,'--tags')

PKG='{\n  "name": "%s",\n  "version": "2.4.0",\n  "private": true,\n  "scripts": { "dev": "vite", "test": "vitest run", "lint": "eslint src" }\n}\n'
RATES="import type { Rate } from './types'\n\nexport function price(rate: Rate): number {\n  return Math.round((rate.base + rate.base * 0.1) * 100) / 100\n}\n"
RATES2="import type { Rate } from './types'\n\nconst TAX = 0.1\nconst round = (n: number) => Math.round(n * 100) / 100\n\nexport function price(rate: Rate): number {\n  const tax = rate.base * TAX\n  return round(rate.base + tax)\n}\n"
TEST="import { expect, it } from 'vitest'\nimport { price } from './rates'\n\nit('adds the tax once', () => {\n  expect(price({ base: 100 })).toBe(110)\n})\n\nit('rounds to two decimals', () => {\n  expect(price({ base: 99.99 })).toBe(109.99)\n})\n"
def storefront(h):
    r=R(h+'/Projects/storefront',h+'/../origins/storefront.git')
    r.c('Set up the shop',{'package.json':PKG%'storefront','README.md':'# storefront\n\nThe shop: products, cart and prices.\n','.gitignore':'node_modules/\n.env\n','src/lib/types.ts':'export interface Rate {\n  base: number\n}\n','src/pages/home.ts':"export const title = 'Shop'\n"},9,'10:12')
    r.c('Show the price with taxes',{'src/lib/rates.ts':RATES},8,'11:40','jr')
    r.c('Search by name',{'src/lib/search.ts':'export const search = (names: string[], text: string) => names.filter((n) => n.includes(text))\n'},6,'16:05','mg')
    r.c('Keep the cart between visits',{'src/lib/cart.ts':"export const KEY = 'cart'\n\nexport const load = () => JSON.parse(localStorage.getItem(KEY) ?? '[]')\n",'src/pages/cart.ts':"import { load } from '../lib/cart'\n\nexport const cart = load()\n"},4,'12:31','jr'); r.push('main')
    r.on('feature/taxes',True); r.c('Round the prices',{'src/lib/rates.ts':RATES.replace("import type","// Prices are shown with two decimals\nimport type")},2,'17:20'); r.push('feature/taxes')
    return r
CHARGE="""import { luhn } from './luhn'
import type { Card, Charge, Result } from './types'

const ATTEMPTS = 3

export function valid(card: Card): boolean {
  return luhn(card.number) && card.month >= 1 && card.month <= 12
}

export async function charge(card: Card, amount: number): Promise<Result> {
  if (!valid(card)) return { ok: false, reason: 'card' }
  for (let i = 0; i < ATTEMPTS; i++) {
    const result = await send({ card, amount })
    if (result.ok) return result
  }
  return { ok: false, reason: 'network' }
}

async function send(charge: Charge): Promise<Result> {
  const answer = await fetch('/api/charge', {
    method: 'POST',
    body: JSON.stringify(charge)
  })
  return answer.json()
}
"""
def payments(h):
    r=R(h+'/Projects/payments',h+'/../origins/payments.git')
    r.c('Set up the payments',{'package.json':PKG%'payments','README.md':'# payments\n','.gitignore':'.env\n','docs/errors.md':'# Errors\n','src/index.ts':"export { charge } from './card/charge'\n",'src/refunds.ts':'export const refund = (id: string) => id\n','src/card/types.ts':'export interface Card { number: string; month: number }\nexport interface Charge { card: Card; amount: number }\nexport type Result = { ok: true } | { ok: false; reason: string }\n','src/card/luhn.ts':"export const luhn = (n: string) => [...n].reverse().reduce((sum, d, i) => sum + (i % 2 ? [0, 2, 4, 6, 8, 1, 3, 5, 7, 9][+d] : +d), 0) % 10 === 0\n"},9,'09:30','mg')
    r.c('Charge a card',{'src/card/charge.ts':CHARGE.replace('const ATTEMPTS = 3\n\n','').replace('  for (let i = 0; i < ATTEMPTS; i++) {\n    const result = await send({ card, amount })\n    if (result.ok) return result\n  }\n','  const result = await send({ card, amount })\n  if (result.ok) return result\n')},7,'15:10'); r.push('main')
    r.on('fix/retries',True); r.c('Try a charge three times',{'src/card/charge.ts':CHARGE},1,'18:02'); r.w({'.env':'PAYMENTS_KEY=test_key_for_the_demo\n'})
    return r
def booking(h,worktrees=False):
    r=R(h+'/Projects/booking-web',h+'/../origins/booking-web.git'); f=lambda n,t: {n:t}
    r.c('Start the booking app',{'package.json':PKG%'booking-web','README.md':'# booking-web\n','src/log/01.ts':'export const first = 1\n','src/log/02.ts':'export const second = 2\n'},11,'09:42')
    r.c('List the rooms',f('src/rooms/list.ts','export const rooms = []\n'),11,'16:20','jr')
    r.on('feature/cart',True); r.c('Add the cart',f('src/cart.ts','export const cart = []\n'),11,'17:48','jr'); r.on('main')
    r.c('Faster home page',f('src/home.ts','export const lazy = true\n'),10,'10:15','mg')
    r.on('feature/cart'); r.c('Show the total',f('src/total.ts','export const total = 0\n'),10,'12:30','jr'); r.on('main'); r.merge('feature/cart',10,'17:05','ag'); r.g('tag','v1.2.0')
    r.on('fix/time-zone',True); r.c('Use the hotel’s time zone',f('src/zone.ts',"export const zone = 'Europe/Madrid'\n"),9,'09:50','mg'); r.on('main')
    r.c('Search by date',f('src/search.ts','export const search = (date: Date) => date\n'),9,'11:12')
    r.on('feature/map',True); r.c('Draw the map',f('src/map/map.ts','export const map = true\n'),9,'18:21','lp'); r.on('main')
    r.c('Remember the last search',f('src/last.ts','export const last = null\n'),8,'09:33','jr'); r.merge('fix/time-zone',8,'13:40','mg')
    r.on('feature/map'); r.c('Pin every hotel',f('src/map/pins.ts','export const pins = []\n'),7,'10:26','lp'); r.on('main')
    r.on('claude/rooms-by-floor',True); r.c('Group the rooms by floor'+CLAUDE,f('src/rooms/group.ts','export const group = (floor: number) => floor\n'),7,'12:18'); r.on('main')
    r.c('Validate the currency',f('src/currency.ts',"export const currency = 'EUR'\n"),7,'16:44','mg'); r.g('tag','v1.3.0')
    r.on('feature/map'); r.c('Zoom to the city',f('src/map/zoom.ts','export const zoom = 13\n'),6,'10:36','lp'); r.on('main'); r.merge('feature/map',6,'13:15','lp')
    r.on('claude/rooms-by-floor'); r.c('Fold the empty floors'+CLAUDE,f('src/rooms/fold.ts','export const fold = true\n'),6,'17:52'); r.on('main')
    r.on('codex/holiday-rates',True); r.c('Ask for three nights on holidays'+CODEX,f('src/rooms/holidays.ts','export const nights = 3\n'),5,'11:16'); r.on('main')
    r.c('Accept two-night bookings',f('src/rooms/nights.ts','export const nights = 2\n'),5,'17:03','jr')
    r.on('fix/guests',True); r.c('Set the default number of guests',f('src/guests.ts','export const guests = 2\n'),4,'10:20','mg'); r.on('main')
    r.on('codex/holiday-rates'); r.c('Test the holiday rates'+CODEX,f('src/rooms/holidays.test.ts','// three nights\n'),4,'16:56'); r.on('main')
    r.c('Show the price per night',f('src/rooms/night.ts','export const perNight = true\n'),3,'09:47'); r.c('Say when a room is the last one',f('src/rooms/last.ts','export const last = 1\n'),3,'12:05','jr')
    r.push('main','codex/holiday-rates','fix/guests','claude/rooms-by-floor'); r.c('Round the prices to two decimals',f('src/round.ts','export const round = (n: number) => Math.round(n * 100) / 100\n'),1,'15:36')
    if worktrees:
        r.g('worktree','add','-q',h+'/Projects/rooms-by-floor','claude/rooms-by-floor'); r.g('worktree','add','-q',h+'/Projects/holiday-rates','codex/holiday-rates')
    else:
        r.w({'docs/prices.md':'# Prices\n\nWith two decimals.\n','src/rooms/price.ts':'export const price = (base: number) => base\n'}); r.g('add','-A')
        r.w({'src/rooms/price.test.ts':'// two decimals\n','src/log/02.ts':'export const second = 2\nexport const third = 3\n'})
    return r
def small(h,name,commits):
    r=R(f'{h}/Projects/{name}',f'{h}/../origins/{name}.git')
    for i,(m,f,t,who) in enumerate(commits): r.c(m,{f:t},len(commits)*2-i*2,'11:2%d'%i,who)
    r.push('main'); return r

SAY='say() { [ -n "$ADAR_SIGNALS" ] && printf \'%s %s\\n\' "$ADAR_TERMINAL" "$1" >> "$ADAR_SIGNALS"; }\n'
B='\033[1m'; N='\033[0m'; DIM='\033[2m'; G='\033[32m'; RED='\033[31m'; V='\033[35m'; C='\033[36m'
dot=lambda t: f'{G}●{N} {t}\n'
def session(ask,body): return f'\033[?25l\033[2J\033[3J\033[H{DIM}❯{N} {B}{ask}{N}\n\n{body}'
# What each stand-in prints: (task in the title, the session, the files it writes, the state it ends in)
CLAUDES={
 'storefront':('Take the tax out of the rate',session('Take the tax out of the rate, and test it',dot('The tax is inside the price. I will name it')+'  and test the rounding too.\n\n'+dot(f'Read {B}src/lib/rates.ts{N}')+'\n'+dot(f'Update {B}src/lib/rates.ts{N}')+f'  {DIM}⎿{N}  {RED}-   return Math.round((rate.base + rate.base * 0.1)…{N}\n     {G}+ const TAX = 0.1{N}\n     {G}+   const tax = rate.base * TAX{N}\n     {G}+   return round(rate.base + tax){N}\n\n'+dot(f'Write {B}src/lib/rates.test.ts{N}')+f"  {DIM}⎿{N}  {G}+ it('adds the tax once'){N}\n     {G}+ it('rounds to two decimals'){N}\n\n  Run {B}npm test{N}?\n\n  {V}❯ Yes{N}    Yes, always    No\n"),{'src/lib/rates.ts':RATES2,'src/lib/rates.test.ts':TEST},'asks Run npm test?'),
 'payments':('Wait between two attempts',session('Wait a little longer before each new attempt',dot(f'Update {B}src/card/charge.ts{N}')+f'  {DIM}⎿{N}  {G}+     await pause(200 * 2 ** i){N}\n\n  Done: 200, 400 and 800 ms.\n'),{'src/card/charge.ts':CHARGE.replace('    if (result.ok) return result\n  }\n','    if (result.ok) return result\n    await pause(200 * 2 ** i)\n  }\n').replace('async function send','const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))\n\nasync function send')},'finished'),
 'booking-web':('Show the rooms by floor',session('Show the rooms by floor',dot(f'Write {B}src/rooms/floors.ts{N}')),{'src/rooms/floors.ts':'export const floors = [1, 2, 3]\n'},''),
 'rooms-by-floor':('Show the rooms by floor',session('Show the rooms by floor',dot(f'Write {B}src/rooms/floors.ts{N}')),{'src/rooms/floors.ts':'export const floors = [1, 2, 3]\n'},''),
 'calendar':('Draw the calendar by weeks',session('Draw the calendar by weeks',dot(f'Read {B}src/month.ts{N}')),{},'')}
CODEXES={
 'storefront':('Translate the cart',session('Translate the cart to Basque',dot(f'Read {B}src/pages/cart.ts{N}')),{},''),
 'booking-web':('Test the holiday rates',session('Test the holiday rates',dot(f'Read {B}src/log/02.ts{N}')),{},''),
 'holiday-rates':('Test the holiday rates',session('Test the holiday rates',dot(f'Read {B}src/rooms/holidays.ts{N}')),{},''),
 'checkout':('Validate the card number',session('Validate the card number',dot(f'Write {B}src/validate.ts{N}')+dot(f'Write {B}src/validate.test.ts{N}')+'\n  Done, with its tests.\n'),{'src/validate.ts':'export const valid = (n: string) => n.length === 16\n','src/validate.test.ts':'// sixteen digits\n'},'finished')}
def agents(d):
    for name,table in (('claude',CLAUDES),('codex',CODEXES)):
        sh='#!/bin/sh\n# A stand-in: prints a session, writes the files it names and tells Adar its state. Never the real program.\n'+SAY+'D="$(dirname "$0")/../sessions/%s-$(basename "$PWD")"\nprintf \'\\033]0;%%s\\007\' "$(cat "$D/title")"\nsay working\nsleep 1.2\n[ -d "$D/files" ] && (cd "$D/files" && find . -type f) | while read -r f; do mkdir -p "$(dirname "$f")"; cat "$D/files/$f" > "$f"; done\ncat "$D/text"\nsleep .6\n[ -s "$D/state" ] && say "$(cat "$D/state")"\nstty -echo\nexec cat >/dev/null\n'%name
        open(f'{d}/bin/{name}','w').write(sh)
        for repo,(title,text,files,state) in table.items():
            q=f'{d}/sessions/{name}-{repo}'; os.makedirs(q); open(q+'/title','w').write(title); open(q+'/text','w').write(text); open(q+'/state','w').write(state)
            for f,t in files.items(): os.makedirs(os.path.dirname(f'{q}/files/{f}'),exist_ok=True); open(f'{q}/files/{f}','w').write(t)
    vite=f'\n {DIM}> storefront@2.4.0 dev{N}\n {DIM}> vite{N}\n\n  {G}VITE{N} ready in {B}412 ms{N}\n\n  {G}➜{N}  Local:   {C}http://localhost:5173/{N}\n  {G}➜{N}  Network: use {B}--host{N} to expose\n\n{DIM}10:42:07{N} {C}[vite]{N} {G}hmr update{N} /src/lib/rates.ts\n'
    test=f'\n {G}✓{N} src/lib/rates.test.ts {DIM}(2 tests){N}\n {G}✓{N} src/lib/cart.test.ts {DIM}(5 tests){N}\n\n Tests  {G}7 passed{N}\n'
    lint=f"\nsrc/lib/rates.ts\n  {DIM}12:9{N}  {RED}error{N}  'total' is never used  {DIM}no-unused-vars{N}\n\n{RED}✖ 1 problem{N}\n"
    for n,t in (('dev',vite),('test',test),('lint',lint)): open(f'{d}/sessions/npm-{n}','w').write(t)
    open(d+'/bin/npm','w').write('#!/bin/sh\nS="$(dirname "$0")/../sessions"\ncase "$1 $2" in\n  "run dev") cat "$S/npm-dev"; printf "\\033[?25l"; stty -echo; exec cat >/dev/null ;;\n  "run lint") sleep 1.2; cat "$S/npm-lint"; exit 1 ;;\n  *) sleep .3; cat "$S/npm-test" ;;\nesac\n')
    for f in ('claude','codex','npm'): os.chmod(f'{d}/bin/{f}',0o755)
def scene(name):
    d=f'{S}/{name}'; shutil.rmtree(d,ignore_errors=True); h=d+'/home'
    for x in ('home/Projects','bin','sessions','ud','shots'): os.makedirs(f'{d}/{x}')
    open(h+'/.zshrc','w').write(f'export PATH="{d}/bin:$PATH"\nPROMPT="%F{{green}}%1~%f %# "\nunsetopt beep\n'); open(h+'/.gitconfig','w').write('[commit]\n\tgpgsign = false\n[color]\n\tui = always\n')
    agents(d); return d,h
def window(h):
    storefront(h); payments(h); booking(h)
    small(h,'checkout',[('Start the checkout','src/pay.ts','export const pay = true\n','ag'),('Ask for the card','src/card.ts','export const card = true\n','jr')])
    small(h,'calendar',[('Start the calendar','src/month.ts','export const days = 31\n','mg'),('Mark today','src/today.ts','export const today = new Date()\n','ag')])
    small(h,'dotfiles',[('Keep the shell here','zshrc','# zsh\n','ag'),('Add the editor','editor.toml','theme = "dark"\n','ag')])
def three(h): storefront(h); payments(h); booking(h)
def parallel(h): storefront(h); payments(h); booking(h,True)
if __name__=='__main__':
    for n in sys.argv[2:]: d,h=scene(n); {'window':window,'parallel':parallel}.get(n,three)(h)
