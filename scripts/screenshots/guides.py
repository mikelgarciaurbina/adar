# The projects of the website's pictures that have no agents in them: the guides' and the light theme's.
#   python3 -I guides.py <workdir> <scene>…      (guides.sh runs this)
# One home folder per scene, their dates counted back from now: work (one change to review, one to stage by lines, one
# with a conflict), graph (search and tree), undo, light, pulls (with a stand-in for GitHub's API) and recover.
import os,subprocess,shutil,datetime,sys,json
HERE=os.path.dirname(os.path.abspath(__file__)); S=os.path.realpath(sys.argv[1]); NOW=datetime.datetime.now().replace(microsecond=0); TODAY=NOW.replace(hour=0,minute=0,second=0)
P={'ag':('Ane Goñi','ane@example.com'),'jr':('Jon Ruiz','jon@example.com'),'mg':('Miren García','miren@example.com')}
class R:
    def __init__(s,path,origin=None):
        s.p=path; os.makedirs(path,exist_ok=True); s.g('init','-q','-b','main'); s.g('config','user.name',P['ag'][0]); s.g('config','user.email',P['ag'][1])
        if origin: subprocess.run(['git','init','-q','--bare','-b','main',origin],check=True); s.g('remote','add','origin',origin)
    def when(s,at):
        if isinstance(at,(int,float)): return NOW-datetime.timedelta(minutes=at)
        h,m=at[1].split(':'); return TODAY-datetime.timedelta(days=at[0])+datetime.timedelta(hours=int(h),minutes=int(m))
    def g(s,*a,at=(1,'09:00'),who='ag',inp=None,ok=True):
        t=s.when(at).strftime('%Y-%m-%dT%H:%M:%S'); n,e=P[who]
        env={**os.environ,'GIT_CONFIG_GLOBAL':'/dev/null','GIT_CONFIG_NOSYSTEM':'1','GIT_AUTHOR_DATE':t,'GIT_COMMITTER_DATE':t,'GIT_AUTHOR_NAME':n,'GIT_AUTHOR_EMAIL':e,'GIT_COMMITTER_NAME':n,'GIT_COMMITTER_EMAIL':e}
        r=subprocess.run(['git',*a],cwd=s.p,env=env,input=inp,text=True,capture_output=True)
        if ok and r.returncode: raise SystemExit(f'git {a}: {r.stderr}{r.stdout}')
        return r.stdout.strip()
    def w(s,files):
        for f,t in files.items():
            q=f'{s.p}/{f}'; os.makedirs(os.path.dirname(q),exist_ok=True); open(q,'w').write(t)
    def c(s,msg,files,at,who='ag'): s.w(files); s.g('add','-A'); s.g('commit','-q','-F','-',inp=msg,at=at,who=who); return s.g('rev-parse','HEAD')
    def on(s,b,*new,at=(1,'09:00')): s.g('checkout','-q',*(['-b',b,*new[1:]] if new else [b]),at=at)
    def track(s,*b):
        for x in b: s.g('branch','-q','-u','origin/'+x,x)

STAY="export type Booking = {\n  nights: number\n%s}\n\n%sexport function acceptsStay(booking: Booking) {\n  const { nights%s } = booking\n  return %s\n}\n\nexport function calculateTotal(nights: number, rate: number) {\n%s  const amount = nights * rate\n  return amount\n}\n"
stay=lambda rule,trace='',more='  holiday: boolean\n',before='',also='': STAY%(more,before,also,rule,trace)
def booking(h,origin,weekends):
    "The app the guides talk about. `weekends`: whether the agent's worktree starts at main or at the commit before."
    r=R(h+'booking-web',origin)
    r.c('Start the booking app',{'README.md':'# booking-web\n','src/checkout.ts':stay('nights > 2')},(17,'10:12'))
    r.c('List available rooms',{'src/rooms.ts':'export const available = (rooms: { free: boolean }[]) => rooms.filter((room) => room.free)\n'},(16,'11:40'),'jr')
    def branch(name,msg,files,at,who,merged): r.on(name,True); r.c(msg,files,at,who); r.on('main'); r.g('merge','-q','--no-ff',name,'-m','Merge '+name,at=merged)
    branch('fix/tax','Apply the local tax rate',{'src/tax.ts':'export const tax = 0.1\n'},(14,'16:05'),'mg',(13,'10:20'))
    branch('fix/currency','Validate the currency',{'src/currency.ts':"export const valid = (code: string) => ['EUR', 'USD'].includes(code)\n"},(12,'12:31'),'jr',(11,'17:20'))
    branch('feat/cart','Keep the cart between visits',{'src/cart.ts':"export const KEY = 'cart'\n"},(6,'16:48'),'mg',(5,'10:04')); r.g('tag','v1.2.0')
    r.c('Extract the minimum stay rule',{'src/rules.ts':'export const minNights = 1\n'},(4,'12:16')); r.g('branch','fix/guests')
    two=r.c('Require two nights for a weekend',{'src/rules.ts':'export const minNights = 2\n'},(3,'09:40'),'jr')
    accept=r.c('Accept two-night bookings',{'src/checkout.ts':stay('nights >= 1')},(1,'10:39'))
    r.on('feat/holiday',True,two); r.c('Ask for three nights on holidays',{'src/holiday.ts':'export const holidayNights = 3\n'},(1,'12:40'),'mg')
    r.on('feat/guests',True,accept); r.c('Set the default number of guests',{'src/guests.ts':'export const guests = 2\n'},(0,'07:20'),'jr'); r.on('main')
    r.g('push','-q','origin','--all'); r.track('main','feat/holiday','feat/guests','feat/cart','fix/tax','fix/currency','fix/guests')
    r.c('Show the price per night',{'src/price.ts':'export const perNight = (total: number, nights: number) => total / nights\n'},(0,'07:52'))
    r.g('worktree','add','-q','-b','agent/weekends',h+'weekends','main' if weekends else accept)
    q=R.__new__(R); q.p=h+'weekends'
    q.w({'src/checkout.ts':stay('nights >= MIN_NIGHTS',more='  holiday: boolean\n  arrival: Date\n',before='/** A weekend takes two nights. */\nconst MIN_NIGHTS = 2\n\n'),
         'src/checkout.test.ts':'import { acceptsStay } from "./checkout"\n\ntest("weekend bookings", () => {\n  const arrival = new Date("2026-12-19")\n  expect(acceptsStay({ nights: 1, holiday: false, arrival })).toBe(false)\n  expect(acceptsStay({ nights: 2, holiday: false, arrival })).toBe(true)\n})\n'})
    return r,accept
def checkout(h):
    "One file with a fix and a trace left in it."
    r=R(h+'checkout'); r.c('Start the checkout',{'README.md':'# checkout\n','src/checkout.ts':stay('nights >= 1')},(6,'10:10')); r.c('Ask for more than two nights',{'src/checkout.ts':stay('nights > 2')},(2,'11:25'),'jr'); r.on('fix/validation',True)
    r.w({'README.md':'# checkout\n\nStays of two nights or more.\n','src/checkout.ts':stay('nights >= 2','  console.log(nights)\n')})
def reservations(h):
    "Two rules for the same line."
    r=R(h+'reservations'); r.c('Start the reservations',{'src/checkout.ts':stay('nights >= 1',also=', holiday')},(6,'12:00'))
    r.on('feat/holiday',True); r.c('Ask for three nights on holidays',{'src/checkout.ts':stay('holiday ? nights >= 3 : nights >= 1',also=', holiday')},(2,'16:30'),'mg'); r.on('main'); r.c('Ask for two nights',{'src/checkout.ts':stay('nights >= 2',also=', holiday')},(1,'09:50'))
    r.g('merge','feat/holiday',ok=False)

def work(d,h): booking(h,d+'/origin.git',False); checkout(h); reservations(h)
def graph(d,h):
    r,accept=booking(h,d+'/origin.git',False); checkout(h)
    r.g('worktree','add','-q','-b','fix/checkout',h+'checkout-fix',accept); q=R.__new__(R); q.p=h+'checkout-fix'; q.w({'src/checkout.ts':stay('nights >= 2')})
def undo(d,h): booking(h,d+'/origin.git',True); checkout(h)
def light(d,h):
    r=R(h+'shop',d+'/origin.git'); RATES='export const nightly = (base: number) => base * 1.1\n'
    r.c('Set up the shop',{'README.md':'# shop\n'},(17,'10:12')); rooms=r.c('List the rooms',{'src/lib/rooms.ts':'export const rooms = []\n'},(17,'12:40'))
    r.on('feature/cart',True); r.c('Add the cart',{'src/lib/cart.ts':'export const cart = []\n'},(16,'09:30'),'jr'); r.c('Show the total',{'src/lib/total.ts':'export const total = (n: number[]) => n.reduce((a, b) => a + b, 0)\n'},(16,'11:15'),'jr'); r.on('main')
    r.c('Faster home page',{'src/pages/home.ts':"export const title = 'Shop'\n"},(16,'13:05')); r.g('merge','-q','--no-ff','feature/cart','-m','Merge feature/cart',at=(15,'10:00'))
    r.c('Write the plan down',{'docs/plan.md':'# Plan\n\n1. Rates\n2. Search\n'},(15,'12:20'),'mg'); r.g('tag','v1.3.0')
    r.on('fix/time-zone',True); r.c('Use the hotel’s time zone',{'src/lib/zone.ts':"export const zone = 'Europe/Madrid'\n"},(15,'16:10'),'mg'); r.on('main')
    r.c('Search by date',{'src/lib/search.ts':'export const search = (from: Date) => from\n'},(14,'10:30'))
    r.on('feature/login',True); r.c('Sign in with a link',{'src/lib/login.ts':"export const link = '/login'\n"},(14,'12:15')); r.c('Keep the session for a week',{'src/lib/session.ts':'export const WEEK = 7 * 24 * 3600\n'},(14,'16:45')); r.on('main')
    r.c('Remember the last search',{'src/lib/last.ts':"export const KEY = 'search'\n",'src/lib/rates.ts':RATES},(14,'17:30'),'jr'); r.g('push','-q','origin','--all'); r.g('push','-q','origin','--tags'); r.track('main','feature/cart','feature/login','fix/time-zone')
    r.c('Round prices to two decimals',{'src/lib/rates.ts':'const round = (n: number) => Math.round(n * 100) / 100\n\n'+RATES.replace('base * 1.1','round(base * 1.1)')},(4,'09:35'))
    r.w({'docs/plan.md':'# Plan\n\n1. Rates, with their tests\n2. Search\n','src/lib/rates.ts':'const TAX = 0.1\nconst round = (n: number) => Math.round(n * 100) / 100\n\nexport const nightly = (base: number) => round(base * (1 + TAX))\n','src/lib/rates.test.ts':"import { nightly } from './rates'\n\ntest('rounds', () => expect(nightly(99.99)).toBe(109.99))\n"})
def pulls(d,h):
    r=R(d+'/seed',d+'/origin.git'); H=60; D=24*H
    DASH="import { %s } from '../tabs'\n\nexport function Dashboard({ group }: { group: string }) {\n  const tabs = useTabs(group)\n  return (\n    <ul>\n      {tabs.map((t) => (\n        <Row key={t.path} tab={t} status={%s(t.path)} />\n      ))}\n    </ul>\n  )\n}\n"
    r.c('Set up the site',{'README.md':'# booking-web\n','src/app.ts':'export function app() {\n  const tabs = openTabs()\n  return render(tabs)\n}\n'},9*D)
    r.on('ane/dashboard',True); r.c('Add a dashboard per group',{'src/workspaces/Dashboard.tsx':DASH%('useTabs','readStatus')},3*D+5*H); r.c('Show the status of each tab',{'src/app.ts':'export function app() {\n  const tabs = openTabs()\n  if (tabs.grouped) return dashboard(tabs)\n  return render(tabs)\n}\n'},3*D+3*H)
    reviewed=r.c('Pull every repository at once',{'src/workspaces/pullAll.ts':'export async function pullAll(repos: string[]) {\n  for (const r of repos) await pull(r)\n}\n'},3*D+2.5*H)
    r.c('Reuse the status each tab has',{'src/workspaces/Dashboard.tsx':DASH%('useTabs, useTabStatus','useTabStatus')},8.6*H); r.c('Count the tabs of a group',{'src/workspaces/count.ts':'export const count = (tabs: { hidden: boolean }[]) => tabs.filter((t) => !t.hidden).length\n'},8.4*H)
    for b,m,f,t,at,who in (('jon/hold','Hold a room while paying','src/rooms/hold.ts','export const MINUTES = 10\n',9.2*H,'jr'),('marta/card','Remember the last card','src/cards/last.ts',"export const KEY = 'card'\n",10*H,'mg'),('marta/round','Round prices per currency','src/rates/round.ts','export const round = Math.round\n',2*D,'mg')): r.on(b,True,'main'); r.c(m,{f:t},at,who)
    r.on('main'); r.g('push','-q','origin','--all')
    subprocess.run(['git','clone','-q',d+'/origin.git',h+'booking-web'],check=True); q=R.__new__(R); q.p=h+'booking-web'; q.g('remote','set-url','origin','git@github.com:acme/booking-web.git'); q.g('config','user.name','Marta Gil'); q.g('config','user.email','marta@example.com')
    iso=lambda ago:(datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(minutes=ago)).strftime('%Y-%m-%dT%H:%M:%SZ')
    json.dump({'reviewed':reviewed,'at':{'opened':iso(3*D+4*H),'approved':iso(27*H),'review':iso(26*H),'reply':iso(8*H),'jon':iso(9*H),'asked':iso(28*H)}},open(d+'/demo.json','w'))
    os.makedirs(d+'/ghcfg'); open(d+'/ghcfg/hosts.yml','w').write('github.com:\n    user: marta\n    git_protocol: ssh\n')
    b=d+'/bin/'; open(b+'gh','w').write('#!/bin/sh\ncase "$1 $2" in\n  "auth token") echo "gho_demo_token_aaaaaaaaaaaaaaaaaaaaaaaaaaaa" ;;\n  "auth status") echo "Logged in to github.com account marta" ;;\n  *) exit 1 ;;\nesac\n'); open(b+'glab','w').write('#!/bin/sh\nexit 1\n')
    open(b+'ssh','w').write(f'#!/bin/sh\n# origin is served from the bare repository beside this\nfor a in "$@"; do last="$a"; done\ncase "$last" in *upload-pack*) exec git-upload-pack "{d}/origin.git";; *receive-pack*) exec git-receive-pack "{d}/origin.git";; esac\nexit 1\n')
    for f in ('gh','glab','ssh'): os.chmod(b+f,0o755)
def recover(d,h):
    "Seven commits no branch has. The one the guide names, 437a873, keeps its id: `nonce` looks for a number that gives it."
    r=R(h+'booking-web',d+'/origin.git'); D=24*60; one=lambda m,f,at: r.c(m,{f:f'// {m}\n'},at)
    for i,(m,f) in enumerate((('Start the booking app','src/app.ts'),('List available rooms','src/rooms.ts'),('Show the price of each room','src/price.ts'))): one(m,f,(9-i)*D)
    r.g('tag','v1.0.0'); r.c('Check the length of a stay',{'src/checkout.ts':'export type Booking = { nights: number; weekend: boolean }\n\nexport const accepts = (booking: Booking) => booking.nights >= 1\n'},D+60)
    r.g('checkout','-q','--detach',at=7.5*60); one('Format totals in euros','src/format.ts',7.4*60); one('Calculate tax on the subtotal','src/subtotal.ts',7.2*60); r.on('main',at=7*60)
    r.on('feature/receipts',True,at=6*60); one('Translate the receipt template','src/receipt.ts',5.6*60); one('Export a receipt as PDF','src/pdf.ts',5.4*60); r.on('main',at=5.3*60); r.g('branch','-q','-D','feature/receipts',at=5.2*60)
    one('Calculate the booking total','src/total.ts',70); one('Apply the early booking discount','src/discount.ts',55)
    r.w({'src/checkout.ts':'export type Booking = { nights: number; weekend: boolean }\n\nexport const accepts = (booking: Booking) => booking.nights >= (booking.weekend ? 2 : 1)\n'}); r.g('add','-A')
    who=f'{P["ag"][0]} <{P["ag"][1]}> {int(r.when(40).timestamp())} {datetime.datetime.now().astimezone().strftime("%z")}'
    pre=f'tree {r.g("write-tree")}\nparent {r.g("rev-parse","HEAD")}\nauthor {who}\ncommitter {who}\nnonce '; post='\n\nRequire two nights for weekend bookings\n'
    n=subprocess.run([S+'/nonce',pre,post,'437a873'],capture_output=True,text=True); assert n.returncode==0,n.stderr
    sha=r.g('hash-object','-t','commit','-w','--stdin',inp=pre+n.stdout.strip()+post); assert sha.startswith('437a873'),sha
    r.g('reset','-q','--hard',sha,at=40); r.g('reset','-q','--hard','HEAD~3',at=29); r.g('push','-q','origin','main','--tags'); r.track('main')

for n in sys.argv[2:]:
    d=f'{S}/{n}'; shutil.rmtree(d,ignore_errors=True); h=d+'/home/Projects/'
    for f in ('home/Projects','bin','ud','shots'): os.makedirs(f'{d}/{f}')
    open(d+'/home/.zshrc','w').write(f'export PATH="{d}/bin:$PATH"\nPROMPT="%F{{green}}%1~%f %# "\n'); open(d+'/home/.gitconfig','w').write('[user]\n\tname = Ane Goñi\n\temail = ane@example.com\n[commit]\n\tgpgsign = false\n')
    globals()[n](d,h); print('made',n)
