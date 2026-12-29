import assert from 'node:assert/strict'
import test from 'node:test'
import { accepts, asLF, endings, movePosition, withEndings } from '../src/features/editorModel'
import { guardDeparture, here, home, pop, resetNavigation, selectProject, show } from '../src/stores/navigation'

test('A replacement anchors visible text and both selections, on the LF offsets CodeMirror uses',()=>{
  const text='top\r\nabc\r\ndef\r\n'
  const state={cursor:9,top:4,gap:12,left:2,undo:'old',ranges:{main:1,ranges:[{anchor:4,head:6},{anchor:9,head:9}]}}
  const shift=movePosition(state,text,'extra\r\n'+text)
  assert.equal(shift.undo,undefined)
  assert.deepEqual(shift,{cursor:15,top:10,left:2,gap:12,ranges:{main:1,ranges:[{anchor:10,head:12},{anchor:15,head:15}]}})
  const shorter=movePosition(state,text,'top\r\n')
  assert.equal(shorter.top,4)
  assert.equal(shorter.cursor,4)
  assert.equal(shorter.ranges?.ranges[0].head,4)
})
test('EOL detection preserves a uniform format and explicit conversion is required for mixed text',()=>{
  for (const eol of ['\n','\r\n','\r'] as const) {
    const source=['a','b',''].join(eol)
    assert.equal(endings(source),eol)
    assert.equal(asLF(source),'a\nb\n')
    assert.equal(withEndings('a\nb\n',eol),source)
  }
  for(const s of ['a\rb\nc','a\r\nb\nc','a\rb\r\nc']) assert.equal(endings(s),'mixed')
})
test('A missing version, a stale serial or a selection without its text cannot become the latest edit',()=>{
  const msg={serial:3,revision:7,cursor:0,scroll:0,line:1,column:1,selection:''}
  assert.ok(accepts(msg,7,3))
  assert.ok(accepts({...msg,text:'latest'},7,2))
  assert.ok(!accepts(msg,8,3))
  assert.ok(!accepts(msg,7,2))
  assert.ok(!accepts({...msg,text:'previous'},7,4))
})
test('Changing pane waits for the mounted editor, stale callbacks cannot revive a sensitive route',()=>{
  resetNavigation()
  selectProject('p','files')
  show({kind:'editor',path:'a.txt'},'p','files')
  const before=here()
  let flush=()=>{}
  const remove=guardDeparture(before,next=>{flush=next})
  show({kind:'editor',path:'b.txt'},'p','files',true)
  assert.equal(here(),before)
  flush()
  assert.deepEqual(here().detail,{kind:'editor',path:'b.txt'})
  flush()
  pop(true)
  assert.equal(here().detail,undefined)
  remove()
  show({kind:'editor',path:'secret'},'p','files')
  const stop=guardDeparture(here(),next=>{flush=next})
  selectProject('p','terminal')
  assert.equal(here().detail?.kind,'editor')
  home('projects',true)
  flush()
  assert.deepEqual(here(),{home:'projects'})
  stop()
})
