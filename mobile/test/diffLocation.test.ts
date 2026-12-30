import test from 'node:test'
import assert from 'node:assert/strict'
import type { Target } from '@adar/mobile-protocol'
import { diffRows, selectionFor, sides, type Diff, type Line } from '../src/features/diffModel'
import { askedFor, keepPlace, nearLine, editorLocation, liveEntries, modeChange, noteStillHere, relocate, resizeSelection, visiblePlace } from '../src/features/diffLocation'

const c=(oldLine:number|null,newLine:number|null,content:string):Line=>({oldLine,newLine,content,
  type:oldLine==null?'add':newLine==null?'del':'context'})
const from={path:'pay.ts',version:'from',status:'modified',hunks:[
  {header:'@@ -4,1 +4,1 @@',oldStart:4,newStart:4,oldLines:1,newLines:1,lines:[c(4,null,'before'),c(null,4,'after')]},
  {header:'@@ -7,0 +8,1 @@',oldStart:7,newStart:8,oldLines:0,newLines:1,lines:[c(null,8,'extra')]}
]} as Diff
const to={...from,version:'to',hunks:[{header:'@@ -3,5 +3,6 @@',oldStart:3,newStart:3,oldLines:5,newLines:6,lines:[
  c(3,3,'intro'),...from.hunks[0].lines,c(5,5,'5'),c(6,6,'6'),c(7,7,'7'),...from.hunks[1].lines
]}]}
const local:Target={kind:'unstaged',path:'pay.ts'}

test('a different context never applies indices from a previous diff layout',()=>{
  const saved={version:from.version,context:3,picked:{'0.1':true}}
  assert.deepEqual(selectionFor(saved,from.version,10),{lost:true,picked:{}})
  assert.deepEqual(selectionFor(saved,from.version,3),{lost:false,picked:saved.picked})
  assert.deepEqual(selectionFor({...saved,context:10},from.version,3),{lost:true,picked:{}})
})

test('larger context merges hunks without including nearby edits or accepting any changed content',()=>{
  const selected={version:'from',picked:{'0.1':true,'1.0':true}}
  const shifted=resizeSelection(from,to,selected,true)
  assert.deepEqual(shifted,{version:'to',picked:{'0.2':true,'0.6':true}})
  assert.deepEqual(resizeSelection(to,from,shifted!,true),selected)
  assert.equal(visiblePlace(from.hunks[1].lines[0],diffRows(to,true).rows),'0.6')
  assert.equal(visiblePlace(c(null,8,'different'),diffRows(to,true).rows),undefined)
  assert.equal(resizeSelection(from,to,selected,false),undefined)
  assert.equal(resizeSelection(from,{...to,newMode:'100755'},selected,true),undefined)
  for(const edit of [{crlf:true},{content:'changed'},{noNewline:true}]) {
    const changed=structuredClone(to)
    Object.assign(changed.hunks[0].lines[1],edit)
    assert.equal(resizeSelection(from,changed,selected,true),undefined)
  }
  assert.equal(selectionFor(selected,to.version).lost,true)
  assert.ok(modeChange({...to,oldMode:'100644',newMode:'100755'}).includes('100755'))
})
test('locate only a matching quote on the right version and side',()=>{
  const note={line:4,side:'RIGHT' as const,quote:['after']}
  assert.equal(noteStillHere(to,note),true)
  assert.equal(noteStillHere(to,{...note,version:'from'}),false)
  assert.equal(noteStillHere(to,{...note,side:'LEFT'}),false)
  assert.equal(noteStillHere(to,{...note,side:'LEFT',quote:['before']}),true)
  assert.equal(noteStillHere(to,{...note,startLine:3,quote:['intro','after']}),true)
  assert.equal(noteStillHere(to,{...note,startLine:3,quote:['unrelated','after']}),false)
  assert.equal(noteStillHere(to,{...note,line:10}),false)
  assert.equal(noteStillHere(from,{...note,line:8,startLine:4}),false)
})
test('old and deleted lines never take the cursor to unrelated worktree code',()=>{
  const deleted=diffRows(to,false).changes[0]
  assert.deepEqual(editorLocation(to,local,deleted),{line:4,content:'after',current:true})
  const moved=editorLocation(to,{kind:'commit',path:local.path,sha:'a'.repeat(40)},deleted)!
  assert.equal(relocate('intro\r\nafter\r\n',moved),2)
  assert.equal(relocate('intro\nafter\nafter',moved),undefined)
  assert.equal(relocate('intro\nnew\ncode\nafter',moved),4)
  assert.equal(relocate('intro\nnew\ncode\nbefore',moved),undefined)
  assert.equal(relocate('intro\nafter\ncode\nafter',{...moved,current:true}),4)
  assert.equal(editorLocation({...to,status:'deleted'},local,deleted),undefined)
  assert.deepEqual(sides({kind:'stash',path:'file',index:0,sha:'stash'},'head','parent','untracked'),{left:null,right:'untracked'})
})
test('navigation skips files staged elsewhere but retains the current side and fixed revisions',()=>{
  const second:Target={kind:'unstaged',path:'next'}
  const other:Target={kind:'staged',path:'next'}
  const fixed:Target={kind:'commit',sha:'test',path:'next'}
  const before=[local,second,other]
  const status={staged:[{path:'next',status:'modified' as const}],unstaged:[]}
  assert.deepEqual(liveEntries(before,local,status),[local,other])
  assert.deepEqual(liveEntries([fixed],fixed,status),[fixed])
})

test('Reading can return to the nearest surviving row even when a selection must be dropped',()=>{
  for (const split of [false,true]) {
    const rows=diffRows(to,split).rows
    assert.equal(nearLine({oldLine:null,newLine:8},rows),'0.6')
    assert.equal(nearLine({oldLine:null,newLine:6},rows),'0.4')
    assert.equal(nearLine({oldLine:4,newLine:null},rows),'0.1')
    assert.equal(nearLine({oldLine:null,newLine:4},rows),'0.2')
    assert.equal(nearLine({oldLine:10,newLine:null},rows),'0.5')
    assert.equal(nearLine({oldLine:null,newLine:null},rows),undefined)
  }
})

test('A diff opened at a line keeps it with more context, and finds the one that was hidden',()=>{
  for (const split of [false,true]) {
    const rows=diffRows(to,split).rows
    const top=from.hunks[1].lines[0]
    // The marked line stays marked and the reader stays where it was.
    const kept=keepPlace({from,top,line:askedFor(from.hunks[0].lines[0])},to,rows)
    assert.deepEqual([kept.marked?.line.content,kept.top,kept.asked,kept.changed],['before','0.6',undefined,false])
    // A thread on line 6 had nothing to show with less context. Go to it now.
    const found=keepPlace({from,top,line:{line:6,side:'RIGHT'},hidden:true},to,rows)
    assert.deepEqual([found.marked?.line.content,found.top],['6',found.marked?.key])
    // Still out of sight: the next wider context looks for it again.
    const missing=keepPlace({from,top,line:{line:40},hidden:true},to,rows)
    assert.deepEqual([missing.marked,missing.top,missing.asked],[undefined,'0.6',{line:40}])
  }
  // Another version meanwhile: a number alone never marks a line.
  const other=structuredClone(to)
  other.hunks[0].lines[1].content='changed'
  const moved=keepPlace({from,top:from.hunks[0].lines[0],line:{line:4}},other,diffRows(other,false).rows)
  assert.deepEqual([moved.marked,moved.top,moved.asked,moved.changed],[undefined,undefined,undefined,true])
})
