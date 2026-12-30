import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decode, frame, MAX_INPUT, type Inbound, type Outbound } from '@adar/mobile-protocol'
import { Terminals, type TerminalSink } from '../src/connection/streams'
import { terminalLinks } from '../src/features/terminalLinks'
import { gridOffset, reading, splitAt, bookmarkKey, revealAxis, terminalFit } from '../src/features/terminalPosition'
import { combine, formatPaste, pasteSummary, pathLocation, isTerminalReply, needsPasteReview } from '../src/features/terminalKeys'

function fixture(accept: (msg: Inbound | ArrayBuffer) => boolean = () => true) {
  const calls: (Inbound | ArrayBuffer)[] = []
  const stream = new Terminals(m => { calls.push(m); return accept(m) })
  let text = ''
  let keyboard = false
  let gaps = 0
  const errors: string[] = []
  const sink: TerminalSink = {
    reset(_c, _r, gap) { text = ''; if (gap) gaps++ },
    data(s) { text += s }, resize() {}, control(v) { keyboard = v }, error(message) { errors.push(message) }
  }
  const start: Outbound = { type:'stream',id:'s',channel:4,cols:100,rows:30,from:0,reset:true,gap:false,startedAt:123 }
  const granted: Outbound = { type:'control', id:'s', by:'iPad', epoch:256, version:1, request:1 }
  const stop = stream.watch('project','s',sink)
  stream.open()
  stream.event(start)
  stream.event({type:'control',id:'s',by:'',epoch:0,version:0})
  return { stream,calls,errors,text:() => text,keyboard:() => keyboard,gaps:() => gaps, granted, start, stop }
}

test('a session ending with incomplete output is explicit and drops control', () => {
  const {stream, errors, granted, keyboard} = fixture()
  stream.take('s',0)
  stream.event(granted)
  stream.event({type:'end',id:'s',gap:true})
  assert.match(errors[0], /is missing/)
  assert.equal(keyboard(),false)
})

test('what a program asked of its terminal arrives before its output', () => {
  const calls: (string|undefined)[] = []
  const stream = new Terminals(() => true)
  stream.watch('project','s',{ reset:(...given) => { calls.push(given[5]) }, data() {}, resize() {}, control() {}, error() {} })
  stream.open()
  const start = { type:'stream',id:'s',channel:4,cols:80,rows:24,from:9,reset:true,gap:false,startedAt:1 } as const
  stream.event({...start,initial:'\x1b[?1049h',mouse:'\x1b[?1000h\x1b[?1006h'})
  stream.event({...start,initial:'\x1b[?1049h'})
  assert.deepEqual(calls,['\x1b[?1049h\x1b[?1000h\x1b[?1006h','\x1b[?1049h'])
})

test('no keyboard before the grant, duplicate request, or keystrokes after revocation', () => {
  const {stream,calls,keyboard,granted} = fixture()
  assert.equal(stream.type('s','danger'),false)
  assert.equal(stream.take('s',0),true)
  assert.equal(stream.take('s',0),false)
  assert.equal(stream.type('s','danger'),false)
  stream.event(granted)
  assert.equal(keyboard(),true)
  assert.equal(stream.type('s','ñ東京👋'),true)
  const input = calls.at(-1) as ArrayBuffer
  assert.deepEqual(decode(input,MAX_INPUT),{channel:4,epoch:256,seq:1,data:'ñ東京👋'})
  stream.event({...granted,epoch:0,by:'',version:2,request:undefined})
  assert.equal(keyboard(),false)
  assert.equal(stream.type('s','\r'),false)
  assert.equal(stream.take('s',1),false)
  assert.equal(stream.take('s',2),true)
})

test('a locally dropped frame or rejected keystroke releases control before any later Return', () => {
  for (const failure of ['oversize','empty','socket','mac']) {
    const {stream,calls,keyboard,granted}=fixture(data => failure!=='socket' || !(data instanceof ArrayBuffer))
    stream.take('s',0)
    stream.event(granted)
    if (failure==='mac') stream.event({ type:'error', id:'s', op:'input', message:'input refused' })
    else assert.equal(stream.type('s',failure==='oversize'?'⚡️'.repeat(30000):failure==='empty'?'':'b'),false)
    assert.equal(keyboard(),false)
    assert.deepEqual(calls.at(-1),{type:'release',id:'s'})
    assert.equal(stream.type('s','\r'),false)
    assert.equal(stream.owns('s'),false)
  }
})
test('input does not survive losing focus, a late grant, or reconnect', () => {
  const {stream,granted,calls,start,keyboard} = fixture()
  stream.take('s',0)
  stream.release()
  stream.event(granted)
  assert.equal(keyboard(),false)
  assert.deepEqual(calls.at(-1),{type:'release',id:'s'})
  stream.take('s',1)
  stream.event({...granted,request:2})
  assert.equal(stream.type('s','a'),true)
  stream.binary(frame(4,0,0,'hi👋'))
  stream.lost()
  assert.equal(stream.type('s','b'),false)
  const count = calls.length
  stream.open()
  assert.deepEqual(calls.slice(count),[{type:'watch',id:'s',project:'project',from:4,startedAt:123}])
  stream.event({...start,reset:false,from:4,channel:55})
  assert.equal(stream.type('s','c'),false)
})
test('the keyboard is asked for when there is something to type, once however many keys wait for it', async () => {
  const {stream,calls,granted,keyboard} = fixture()
  const keys = [stream.acquire('s'),stream.acquire('s')]
  assert.deepEqual(calls.filter(c => !(c instanceof ArrayBuffer) && c.type==='take'),[{type:'take',id:'s',version:0,request:1}])
  stream.event(granted)
  assert.deepEqual(await Promise.all(keys),[256,256])
  assert.equal(keyboard(),true)
  const count = calls.length
  assert.equal(await stream.acquire('s'),256)
  assert.equal(calls.length,count)
  assert.equal(await stream.acquire('another'),undefined)
})
test('asking for the keyboard goes on from who had it a moment ago, and only once', async () => {
  const {stream,calls} = fixture()
  const takes = () => calls.flatMap(c => !(c instanceof ArrayBuffer) && c.type==='take' ? [[c.version,c.request]] : [])
  const refused: Outbound = {type:'error',op:'take',message:'changed',id:'s'}
  const wait = stream.acquire('s')
  stream.event({type:'control',id:'s',by:'',epoch:0,version:4})
  stream.event(refused)
  assert.deepEqual(takes(),[[0,1],[4,2]])
  stream.event({type:'control',id:'s',by:'iPad',epoch:300,version:5,request:2})
  assert.equal(await wait,300)
  stream.release()
  const denied = stream.acquire('s')
  stream.event(refused)
  assert.equal(await denied,undefined)
  assert.equal(takes().length,3)
})
test('a key that was waiting is dropped when the terminal is left, the connection is lost or the Mac says nothing', async t => {
  t.mock.timers.enable({apis:['setTimeout']})
  for (const leave of ['release','lost','stop','silence','end'] as const) {
    const {stream,calls,granted,keyboard,stop} = fixture()
    const wait = stream.acquire('s')
    if (leave==='release') stream.release()
    else if (leave==='lost') stream.lost()
    else if (leave==='stop') stop()
    else if (leave==='end') stream.event({type:'end',id:'s',gap:false})
    else t.mock.timers.tick(5000)
    assert.equal(await wait,undefined,leave)
    // The grant that comes too late is given back and types nothing.
    stream.event(granted)
    assert.equal(keyboard(),false,leave)
    assert.ok(!calls.some(c => c instanceof ArrayBuffer),leave)
  }
})
test('only the Mac or another device taking the keyboard is told apart from letting go of it', () => {
  const taken: (boolean|undefined)[] = []
  const {stream,granted} = fixture()
  stream.watch('project','s',{reset(){},data(){},resize(){},error(){},control(value,_by,away) { if (!value) taken.push(away) }})
  stream.open()
  stream.event({type:'stream',id:'s',channel:5,cols:100,rows:30,from:0,reset:true,gap:false,startedAt:123})
  stream.event({type:'control',id:'s',by:'',epoch:0,version:0})
  taken.length=0
  stream.take('s',0)
  stream.event(granted)
  stream.release()
  assert.ok(taken.length && taken.every(v => !v))
  stream.event({type:'control',id:'s',by:'',epoch:0,version:2})
  taken.length=0
  stream.take('s',2)
  stream.event({...granted,version:3,request:2})
  stream.event({type:'control',id:'s',by:'',epoch:0,version:4})
  assert.deepEqual(taken,[true])
})
test('a failed take can be retried and does not make the old grant usable', () => {
  const {stream,granted,keyboard} = fixture(msg => msg instanceof ArrayBuffer || msg.type!=='take' || msg.request!==1)
  assert.equal(stream.take('s',0),false)
  assert.equal(stream.take('s',0),true)
  stream.event(granted)
  assert.equal(keyboard(),false)
  stream.event({...granted,request:2})
  assert.equal(keyboard(),true)
})

test('narrowing is explicit, never enlarges the grid, and cannot use a past lease',()=>{
  const {stream,calls,keyboard,granted}=fixture()
  assert.equal(stream.width('s',256,100,60),false)
  stream.take('s',0)
  stream.event(granted)
  assert.equal(stream.width('s',255,100,60),false)
  assert.equal(stream.width('s',256,100,60),true)
  assert.deepEqual(calls.at(-1),{type:'width',id:'s',epoch:256,expected:100,cols:60})
  stream.event({type:'error',op:'width',id:'s',message:'changed'})
  assert.equal(keyboard(),true)
  stream.release()
  assert.equal(stream.width('s',256,60,null),false)
  const {shared,local}=terminalFit(390,140,14)
  assert.ok(shared<45 && shared>37 && local<5)
  assert.deepEqual(terminalFit(920,60,14),{local:14,shared:60})
})
test('fitting a wide terminal keeps the same cells visible or resets the offset if the grid now fits', () => {
  assert.equal(gridOffset(872,8,2.6,140,390),0)
  assert.equal(gridOffset(617,19,6,58,616),0)
  assert.equal(gridOffset(150,15,12,80,480),120)
  assert.equal(gridOffset(412,12,8,80,480),176)
  assert.equal(gridOffset(0,0,12,58,0),0)
})
test('a stale takeover is refused without breaking observation', () => {
  const {stream,text,keyboard} = fixture()
  stream.take('s',0)
  stream.event({type:'control',id:'s',by:'other',epoch:0,version:23})
  stream.event({type:'error',op:'take',message:'changed',id:'s'})
  assert.equal(keyboard(),false)
  assert.equal(stream.binary(frame(4,0,0,'still here')),true)
  assert.equal(text(),'still here')
  assert.equal(stream.take('s',0),false)
  assert.equal(stream.take('s',23),true)
})
test('missing history resubscribes by offset and reports an explicit gap without duplicate text', () => {
  const {stream,calls,start,text,gaps,stop} = fixture()
  stream.binary(frame(4,0,0,'one'))
  stream.binary(frame(4,0,20,'bad'))
  assert.deepEqual(calls.at(-1),{type:'watch',id:'s',project:'project',from:3,startedAt:123})
  stream.event({...start,reset:true,gap:true,from:10,channel:88})
  stream.binary(frame(4,0,3,'old'))
  stream.binary(frame(88,0,10,'latest'))
  assert.equal(text(),'latest')
  assert.equal(gaps(),1)
  stop()
  assert.equal(stream.binary(frame(88,0,16,'old')),true)
  assert.equal(text(),'latest')
})
test('a gap in the middle of a watch keeps the keyboard, under its new epoch', () => {
  const {stream,calls,start,text,gaps,granted,keyboard} = fixture()
  stream.take('s',0)
  stream.event(granted)
  stream.type('s','a')
  stream.binary(frame(4,0,0,'one'))
  const count=calls.length
  // The Mac skips what this phone could not take in time, on the same channel.
  stream.event({...start,reset:true,gap:true,from:900})
  assert.equal(stream.type('s','x'),false)
  stream.event({...granted,epoch:300,version:2})
  stream.binary(frame(4,0,900,'latest'))
  assert.equal(calls.length,count)
  assert.equal(text(),'latest')
  assert.equal(gaps(),1)
  assert.equal(keyboard(),true)
  assert.equal(stream.type('s','b'),true)
  assert.deepEqual(decode(calls.at(-1) as ArrayBuffer,MAX_INPUT),{channel:4,epoch:300,seq:1,data:'b'})
})
test('malformed binary frames, bad UTF-8 and unbounded input fail closed', () => {
  const {stream} = fixture()
  for (const bad of [frame(0,0,0,'x'),frame(4,1,1,'bad'),frame(4,0,NaN,'x'),frame(4,0,1.3,'y'),new ArrayBuffer(16)]) {
    assert.equal(stream.binary(bad),false)
  }
  const bad = frame(3,0,0,'z')
  new Uint8Array(bad)[16] = 0xff
  assert.equal(stream.binary(bad),false)
})
test('a keyboard shortcut does not get mistaken for a protocol response or multiline paste', () => {
  for (const t of ['\x1bP','\x1b]','\x1b\r','\x1b[1;2R']) {
    assert.equal(isTerminalReply(t,'F3'),false)
    assert.equal(needsPasteReview(t),false)
  }
  for (const t of ['\x1b[1;2R','\x1bP1$r0m\x1b\\','\x1b]11;rgb:0/0/0\x07','\x1b[?2026;2$y','\x1b[I'])
    assert.equal(isTerminalReply(t,'a'),true)
  assert.equal(needsPasteReview('a\nb'),true)
  assert.equal(needsPasteReview('a\r'),true)
})
test('accessory keys and explicit paste distinguish typed text, commands, controls and composed text', () => {
  assert.equal(combine('c','ctrl'),'\x03')
  assert.equal(combine('\x1b[A','ctrl'),'\x1b[1;5A')
  assert.equal(combine('émañana','ctrl'),'émañana')
  assert.equal(combine('二人','alt'),'二人')
  assert.equal(combine('b','alt'),'\x1bb')
  assert.equal(pasteSummary('a\nb\n').trailing,true)
  assert.equal(pasteSummary('a\r').multiline,true)
  for (const bad of ['\x1b[201~','a\u202eb','\x00']) assert.equal(pasteSummary(bad).controls,true)
  assert.equal(formatPaste('a\r\nb\n',true),'\x1b[200~a\rb\r\x1b[201~')
  assert.equal(formatPaste('élève',false),'élève')
  assert.deepEqual(pathLocation('./src/app.ts:42:2'),{path:'src/app.ts',line:42,column:2})
  for (const bad of ['../foo','./.git/config','/root/a','file:///hidden','~/.gitconfig','a\\b']) assert.equal(pathLocation(bad),null)
})
test('An old selection cannot subscribe to a new process with a reused terminal ID',()=>{
  const {stream,start,calls}=fixture()
  let error=''
  const sink:TerminalSink={reset(){},data(){assert.fail('wrong process')},control(value){assert.ok(!value)},resize(){},error(message){error=message}}
  stream.watch('project','s',sink,123)
  assert.deepEqual(calls.at(-1),{type:'watch',id:'s',project:'project',from:undefined,startedAt:123})
  stream.event({...start,startedAt:124})
  assert.match(error,/process/)
  assert.deepEqual(calls.at(-1),{type:'unwatch',id:'s'})
  assert.equal(stream.take('s',0),false)
  stream.binary(frame(4,0,0,'new'))
})
test('Split a replay at the rendered UTF-16 offset, retaining only numeric viewport information',()=>{
  const valid={offset:40,behind:4,row:2.5,col:1.75,cols:80,rows:24}
  const point=reading({...valid,output:'private'})
  assert.deepEqual(point,valid)
  assert.equal(reading({...point,rows:-1}),undefined)
  assert.equal(reading({...point,row:Infinity}),undefined)
  assert.equal(reading({...point,offset:2.5}),undefined)
  assert.deepEqual(splitAt('α🦕β\r\n',43,point),['α🦕',point,'β\r\n'])
  assert.deepEqual(splitAt('old',39,point),['old'])
  assert.deepEqual(splitAt('last',40,point),['last',point,''])
  assert.deepEqual(splitAt('new',46,point),['new'])
  assert.notEqual(bookmarkKey('p','term',1),bookmarkKey('p','term',2))
})
test('a search result is visible within a much larger PTY, including column 110',()=>{
  assert.equal(revealAxis(0,320,880,32),736)
  assert.equal(revealAxis(736,320,880,32),736)
  assert.equal(revealAxis(736,320,8,32),0)
  assert.equal(revealAxis(0,320,512,640),500)
  assert.equal(revealAxis(600,150,300,16),233)
})
test('Mobile taps and the visible links menu recognize paths, line numbers and local URLs',()=>{
  const text='📦 (src/árbol.ts:42:3) en http://localhost:3000/api/v1. ./path/test.js:9'
  const result=terminalLinks(text)
  assert.deepEqual(result.map(r=>r.text),['src/árbol.ts:42:3','http://localhost:3000/api/v1','./path/test.js:9'])
  for(const entry of result) assert.equal(text.slice(entry.start,entry.end),entry.text)
  assert.deepEqual(terminalLinks('normal text'),[])
  assert.deepEqual(terminalLinks('ver (https://example.org/Page_(help)). http://[::1]').map(t=>t.text),
    ['https://example.org/Page_(help)','http://[::1]'])
})
