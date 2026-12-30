import test from 'node:test'
import assert from 'node:assert/strict'
import { arrows, barKeys, closesMenu, InputGate, inMenu, needsPasteReview, NEW_LINE, padKeys, shortcuts, TerminalInput, typedKey, wheelKeys } from '../src/features/terminalKeys'

test('Android IME commits rapid input before the next browser task, without replaying older edits', () => {
  const keys = new TerminalInput()
  const text = 'abcdef0123456789'.repeat(32)
  let result = ''
  for (const letter of text) {
    keys.keyBoundary()
    result += keys.edit('insertText',letter,false)?.value
    keys.keyBoundary()
  }
  assert.equal(result,text)
  assert.deepEqual(keys.edit('deleteContentBackward',null,false),{type:'input',value:'\x7f'})
  assert.deepEqual(keys.edit('deleteContentForward',null,false),{type:'input',value:'\x1b[3~'})
  assert.deepEqual(keys.edit('insertText','😺',false),{type:'input',value:'😺'})
})

test('physical keyboard events take precedence over a matching accessibility edit', () => {
  const keys = new TerminalInput()
  for (const [key,kind] of [['a','insertText'],['\r','insertLineBreak'],['\x7f','deleteContentBackward']]) {
    keys.keyBoundary()
    assert.equal(keys.key(key)?.value,key)
    assert.equal(keys.key(key),undefined)
    assert.equal(keys.edit(kind,key,false),undefined)
  }
  keys.keyBoundary()
  assert.equal(keys.edit('insertText','a',false)?.value,'a')
})

test('composed edits can change many times but send only the final character, once', () => {
  const keys = new TerminalInput()
  keys.start()
  for (const candidate of ['e','ë','é']) {
    keys.keyBoundary()
    assert.equal(keys.edit('insertCompositionText',candidate,true),undefined)
    keys.keyBoundary()
  }
  assert.equal(keys.end('é',false)?.value,'é')
  assert.equal(keys.edit('insertFromComposition','é',false),undefined)
  assert.equal(keys.end('é',true),undefined)
  assert.equal(keys.edit('insertText','é',false)?.value,'é')
  keys.start()
  keys.edit('insertCompositionText','に',true)
  assert.equal(keys.end('日',true)?.value,'日')
})

test('a cancelled composition, unverified edit or loss of control never commits a candidate', () => {
  const keys = new TerminalInput()
  keys.start()
  keys.edit('insertCompositionText','x',true)
  assert.equal(keys.end('',true),undefined)
  keys.start()
  keys.edit('insertCompositionText','x',true)
  assert.deepEqual(keys.end('y',false),{type:'refused'})
  keys.start()
  keys.edit('insertCompositionText','x',true)
  keys.reset()
  assert.equal(keys.end('x',true),undefined)
})

test('clipboard edits and control characters require paste review even when the IME emits insertText', () => {
  const keys = new TerminalInput()
  for (const text of ['\n','\r','echo uno\necho dos','\x1b[200~','\u202eabc']) {
    assert.equal(keys.edit('insertText',text,false)?.type,'paste')
  }
  assert.equal(keys.edit('insertFromPaste','one',false)?.type,'paste')
  assert.equal(keys.edit('historyUndo','one',false),undefined)
  assert.equal(keys.edit('insertLineBreak',null,false)?.value,'\r')
})

test('keyboard messages cannot arrive late from another lease or a hidden terminal behind a composer', () => {
  const gate = new InputGate()
  const key = { ticket: gate.update(11), seq: 1, text: '\r' }
  assert.equal(gate.read(key, 11), '\r')
  assert.equal(gate.update(11), key.ticket)
  assert.equal(gate.read(key, undefined), undefined)
  assert.equal(gate.read(key, 22), undefined)
  const next = { ticket: gate.update(22), seq: 1, text: 'a' }
  assert.equal(gate.read(key, 22), undefined)
  assert.equal(gate.fromEarlierTurn(key),true)
  assert.equal(gate.fromEarlierTurn(next),false)
  assert.equal(gate.read(next, 22), 'a')
  gate.update(undefined)
  gate.update(22)
  assert.equal(gate.read(next, 22), undefined)
  assert.equal(gate.fromEarlierTurn(next),true)
  assert.equal(gate.fromEarlierTurn({ticket:0}),false)
  assert.equal(gate.fromEarlierTurn('a'),false)
  assert.equal(gate.read('a', 22), undefined)
})

test('a missing, repeated or refused edit disarms Return until a new grant', () => {
  for (const bad of [{seq:3,text:'\r'}, {seq:1,text:'e'}, {seq:2}, {text:'\r'}]) {
    const gate = new InputGate()
    const ticket = gate.update(15)
    assert.equal(gate.read({ticket,seq:1,text:'e'},15),'e')
    assert.equal(gate.update(15),ticket)
    assert.equal(gate.read({ticket,...bad},15),null)
    assert.equal(gate.read({ticket,seq:2,text:'\r'},15),undefined)
    assert.equal(gate.matches(ticket,15),false)
    assert.equal(gate.beginPaste(15),undefined)
    const fresh = gate.update(16)
    assert.equal(gate.read({ticket,seq:2,text:'\r'},16),undefined)
    assert.equal(gate.read({ticket:fresh,seq:1,text:'x'},16),'x')
  }
})

test('Return cannot overtake clipboard access, and an old dialog cannot complete a new paste', () => {
  const gate = new InputGate()
  const ticket = gate.update(72)
  const paste = gate.beginPaste(72)!
  assert.equal(paste.current(),true)
  assert.equal(gate.beginPaste(72),undefined)
  assert.equal(gate.read({ticket,seq:1,text:'\r'},72),null)
  assert.equal(paste.current(),false)
  gate.update(undefined)
  const fresh = gate.update(72)
  const second = gate.beginPaste(72)!
  paste.finish()
  assert.equal(second.current(),true)
  second.finish()
  assert.equal(gate.read({ticket:fresh,seq:1,text:'\r'},72),'\r')
  const third = gate.beginPaste(72)!
  gate.update(99)
  assert.equal(third.current(),false)
})

test('recomposing a word does not duplicate its first letters, even if a candidate is shortened', () => {
  const keys = new TerminalInput()
  assert.equal(keys.edit('insertText','hol',false,' hol')?.value,'hol')
  keys.start()
  assert.equal(keys.choosing,true)
  keys.edit('insertCompositionText','hola',true,' hola')
  keys.edit('deleteContentBackward',null,true,' hol')
  assert.equal(keys.end('hol',false,' hol'),undefined)
  assert.equal(keys.choosing,false)
  keys.start()
  keys.edit('insertCompositionText','hola',true,' hola')
  assert.equal(keys.end('hola',false,' hola')?.value,'a')
  keys.start()
  keys.edit('insertCompositionText','holas',true,' holas')
  keys.edit('deleteContentBackward',null,true,' hola')
  assert.equal(keys.end('hola',false,' hola'),undefined)
  keys.start()
  keys.edit('insertCompositionText','holas',true,' holas')
  keys.edit('deleteContentBackward',null,true,' hola')
  keys.edit('deleteContentBackward',null,true,' hol')
  assert.equal(keys.end('hol',false,' hol')?.value,'\x7f')
})

test('erasing a whole recomposed word deletes it from the shell, with or without compositionend', () => {
  for (const kind of ['trusted','verified','erased']) {
    const keys = new TerminalInput()
    keys.edit('insertText','hol',false,' hol')
    keys.start()
    keys.edit('insertCompositionText','hola',true,' hola')
    keys.edit('deleteContentBackward',null,true,' ')
    const deletion = kind==='erased' ? keys.edit('deleteContentBackward',null,false,' ') : keys.end('',kind==='trusted',' ')
    assert.deepEqual(deletion,{type:'input',value:'\x7f'.repeat(3)})
    assert.equal(keys.choosing,false)
    assert.equal(keys.field,' ')
    assert.equal(keys.end('',true,' '),undefined)
    assert.equal(keys.edit('insertText','ls',false,' ls')?.value,'ls')
  }
  const keys = new TerminalInput()
  keys.edit('insertText','hol',false,' hol')
  keys.start()
  keys.edit('insertCompositionText','hola',true,' hola')
  assert.equal(keys.end('',true,' hol'),undefined)
  assert.equal(keys.field,' hol')
  keys.start()
  keys.edit('insertCompositionText','hola',true,' hola')
  assert.equal(keys.end('',false,' ')?.type,'refused')
})

test('a keyboard can replace the most recent word, one code point at a time', () => {
  const keys = new TerminalInput()
  keys.edit('insertText','teh',false,' teh')
  assert.equal(keys.edit('insertReplacementText','the',false,' the')?.value,'\x7f\x7fhe')
  assert.equal(keys.edit('insertText','🙂',false,' the🙂')?.value,'🙂')
  assert.equal(keys.edit('deleteWordBackward',null,false,' t')?.value,'\x7f\x7f\x7f')
  keys.reset()
  assert.equal(keys.field,' ')
  for (let i=0;i<2;i++) {
    assert.equal(keys.edit('deleteContentBackward',null,false,'')?.value,'\x7f')
    assert.equal(keys.field,' ')
  }
})

test('dictated or corrected text that comes only in the field is typed once', () => {
  const keys = new TerminalInput()
  // What WebKit sends for dictation: no kind and no data.
  assert.equal(keys.edit('',null,false,' git')?.value,'git')
  assert.equal(keys.edit('',null,false,' git'),undefined)
  assert.equal(keys.edit('',null,false,' git status ')?.value,' status ')
  assert.equal(keys.field,' git status ')
  assert.equal(keys.edit('',null,false,' git stash ')?.value,'\x7f\x7f\x7f\x7fsh ')
  assert.equal(keys.edit('insertText','x',false,' git stash x')?.value,'x')
  assert.equal(keys.edit('',null,false,' ')?.value,'\x7f'.repeat(11))
  assert.equal(keys.edit('insertText','teh',false,' teh')?.value,'teh')
  assert.equal(keys.edit('insertReplacementText',null,false,' the')?.value,'\x7f\x7fhe')
  assert.equal(keys.edit('insertReplacementText',null,false,' the'),undefined)
  assert.equal(keys.edit('insertFromComposition',null,false,' them')?.value,'m')
  const long = 'palabra '.repeat(40)
  keys.reset()
  assert.equal(keys.edit('',null,false,' '+long)?.value,long)
  assert.equal(keys.edit('',null,false,' '+long+'más')?.value,'más')
  // A key already sent by its own event is not sent again.
  keys.key('a')
  assert.equal(keys.edit('',null,false,' a'),undefined)
})

test('text lost with no way to know where it went stops the input, and several lines are reviewed', () => {
  const keys = new TerminalInput()
  assert.equal(keys.edit('',null,false)?.type,'refused')
  assert.equal(keys.edit('insertText',null,false,'')?.type,'refused')
  keys.edit('insertText','ls',false,' ls')
  assert.deepEqual(keys.edit('',null,false,' ls\nrm x'),{type:'paste',value:'\nrm x'})
  assert.equal(keys.field,' ')
  keys.edit('insertText','ls',false,' ls')
  assert.equal(keys.edit('',null,false,' cd\nrm x')?.type,'refused')
})

test('a missing compositionend after erasing a pending suggestion cannot block later typing', () => {
  const keys = new TerminalInput()
  keys.start()
  keys.edit('insertCompositionText','a',true,' a')
  assert.equal(keys.edit('deleteContentBackward',null,false,' '),undefined)
  assert.equal(keys.edit('insertText','x',false,' x')?.value,'x')
  keys.start()
  keys.edit('insertCompositionText','aa',true,' xaa')
  keys.edit('deleteContentBackward',null,true,' x')
  assert.equal(keys.keyBoundary('Enter'),undefined)
  assert.equal(keys.key('\r')?.value,'\r')
  assert.equal(keys.end('',true,' x'),undefined)
  assert.equal(keys.edit('insertText','😺',false,' 😺')?.value,'😺')
})

test('Enter cannot discard an uncommitted IME candidate and submit a prefix', () => {
  const keys = new TerminalInput()
  keys.start()
  keys.edit('insertCompositionText','texto',true,' texto')
  assert.deepEqual(keys.keyBoundary('Enter'),{type:'refused'})
  keys.start()
  keys.edit('insertCompositionText','texto',true,' texto')
  assert.deepEqual(keys.edit('insertLineBreak',null,false),{type:'refused'})
  keys.start()
  keys.edit('insertCompositionText','á',true,' á')
  assert.equal(keys.keyBoundary('Shift'),undefined)
  assert.equal(keys.end('á',true,' á')?.value,'á')
})

test('focus loss protects a pending candidate but allows completed edits and cancelled suggestions', () => {
  const keys = new TerminalInput()
  keys.edit('insertText','g',false,' g')
  keys.start()
  keys.edit('insertCompositionText','gi',true,' gi')
  assert.deepEqual(keys.blur(),{type:'refused'})
  assert.equal(keys.end('gi',true,' gi'),undefined)
  assert.equal(keys.field,' ')
  keys.start()
  keys.edit('insertCompositionText','ñ',true,' ñ')
  assert.equal(keys.end('ñ',true,' ñ')?.value,'ñ')
  assert.equal(keys.blur(),undefined)
  keys.start()
  keys.edit('insertCompositionText','z',true,' z')
  keys.edit('deleteContentBackward',null,true,' ')
  assert.equal(keys.blur(),undefined)
})

test('only the final composition edit is sent independent of insertion order, and multiline edits stop before input', () => {
  const keys = new TerminalInput()
  keys.start()
  keys.edit('insertCompositionText','d',true,' d')
  assert.equal(keys.edit('deleteCompositionText',null,true,' '),undefined)
  assert.equal(keys.edit('insertFromComposition','de',false,' de'),undefined)
  assert.equal(keys.end('de',false,' de')?.value,'de')
  assert.equal(keys.edit('insertFromComposition','de',false,' de'),undefined)
  assert.equal(keys.before('insertText','abc',false),undefined)
  assert.deepEqual(keys.before('insertText','abc\nxyz',false),{type:'paste',value:'abc\nxyz'})
})

test('Return starts a line in an agent, and runs the command in a shell', () => {
  assert.equal(typedKey('\r',true),NEW_LINE)
  assert.equal(typedKey('\r',false),'\r')
  for (const key of ['a','\x1b','\x7f','\t','\x03','\x1b[A']) assert.equal(typedKey(key,true),key)
  // It is one key, not a paste that has to be looked at first.
  assert.equal(needsPasteReview(NEW_LINE),false)
})

test('Return is no Send while an agent shows a menu', () => {
  assert.equal(inMenu({state:'needs-you'},false),true)
  assert.equal(inMenu({state:'working',request:{}},false),true)
  for (const state of ['working','finished',null] ) assert.equal(inMenu({state},false),false)
  // The Mac says it works after any key. A turn that ended has no menu left.
  assert.equal(inMenu({state:'working'},true),true)
  for (const state of ['finished',null] ) assert.equal(inMenu({state},true),false)
})

test('only an answer closes an agent’s menu, not moving in it nor writing a message', () => {
  for (const code of ['\r','\x1b','1','3']) assert.equal(closesMenu(code),true)
  // Claude Code keeps its menu after one Ctrl+C.
  for (const code of ['\x03','\x1b[A','\x1b[B','\t','h','hola',NEW_LINE,'\x1b[200~1\r2\x1b[201~','\x7f']) assert.equal(closesMenu(code),false)
})

test('the bar has every key once, and never a second way to send', () => {
  const codes = (agent: boolean) => barKeys(agent).map(([,code]) => code)
  const every = [...shortcuts.map(([,code]) => code).filter(code => code !== '\r'),'paste']
  for (const agent of [true,false]) assert.deepEqual(codes(agent).sort(),[...every].sort())
  // Unfolded they are the same ones, each in its place.
  assert.deepEqual([...padKeys.flat(),...arrows].map(([,code]) => code).sort(),[...every].sort())
  assert.deepEqual(barKeys(true).slice(0,3).map(([name]) => name),['Esc','↑','↓'])
})

test('a finger that scrolls turns the wheel of a program, and presses no key in an agent', () => {
  const wheel = { up:true, count:2, x:7, y:3, hears:'wheel' }
  for (const agent of [true,false]) assert.equal(wheelKeys(wheel,agent),'\x1b[<64;7;3M\x1b[<64;7;3M')
  assert.equal(wheelKeys({...wheel,up:false,count:1},true),'\x1b[<65;7;3M')
  // less, or vim without a mouse: what the Mac's own wheel sends them.
  assert.equal(wheelKeys({...wheel,hears:'arrows'},false),'\x1b[A\x1b[A')
  assert.equal(wheelKeys({...wheel,hears:'application',up:false},false),'\x1bOB\x1bOB')
  for (const hears of ['arrows','application']) assert.equal(wheelKeys({...wheel,hears},true),undefined)
  // The view shows what a program printed. It cannot choose what is typed.
  for (const bad of [null,'\r',{...wheel,hears:'\r'},{...wheel,hears:undefined},{...wheel,count:0},{...wheel,count:1001},{...wheel,count:1.5},
    {...wheel,x:'1M\r'},{...wheel,y:-1},{...wheel,up:1}]) assert.equal(wheelKeys(bad,false),undefined)
})
