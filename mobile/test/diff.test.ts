import assert from 'node:assert/strict'
import test from 'node:test'
import { atLine, diffLayout, diffRows, readingLine, rowWithCell, selectionRange, rangeSelection, extend, lineSelection, type Diff } from '../src/features/diffModel'

const sample={
  hunks:[{lines:[
    {type:'context',content:'prefix',oldLine:38,newLine:38},
    {type:'del',content:'old',oldLine:39},
    {type:'del',content:'old second',oldLine:40},
    {type:'add',content:'new',newLine:39},
    {type:'add',content:'new second',newLine:40},
    {type:'add',content:'new third',newLine:41},
    {type:'context',content:'last',oldLine:41,newLine:42}
  ]}]
} as Diff

test('a line outside the current diff never jumps to shifted context from the old version',()=>{
  const shifted={hunks:[{lines:[{type:'context',content:'next hunk',oldLine:1407,newLine:1606}]}]} as Diff
  for (const split of [false,true]) {
    const rows=diffRows(shifted,split).rows
    assert.equal(atLine(rows,1407),undefined)
    assert.equal(atLine(rows,1407,'LEFT')?.line.content,'next hunk')
    assert.equal(atLine(rows,1606)?.line.content,'next hunk')
  }
})

test('resizing a diff preserves the selected side of a replacement and a visible line',()=>{
  const split=diffRows(sample,true).rows
  const linear=diffRows(sample,false).rows
  assert.equal(lookUp('0.4',split),3)
  assert.equal(lookUp('0.4',linear),5)
  function lookUp(key:string,rows:typeof split) {return rowWithCell(rows,readingLine(split.slice(2,5),key)!)}
  assert.equal(lookUp('0.2',linear),3)
  assert.equal(lookUp('0.5',linear),6)
  assert.equal(lookUp('0.6',linear),2)
  assert.equal(rowWithCell(split,'0.6'),5)
  assert.equal(rowWithCell(split,'h0'),0)
  assert.equal(readingLine([]),undefined)
  assert.equal(rowWithCell(linear,'missing'),-1)
})

test('select a numbered range on exactly one side, then adjust either end of it',()=>{
  const {changes}=diffRows(sample,false)
  const keys=(...index:number[])=>changes.filter(c=>index.includes(c.index))
  assert.equal(selectionRange(keys(3,4,5)),'39–41')
  assert.equal(selectionRange(keys(3,5)),undefined)
  assert.equal(selectionRange(keys(1,2,3)),undefined)
  assert.equal(selectionRange(keys(2)),'40')
  const pick=rangeSelection(changes,0,'add',' 39 – 41 ')!
  assert.deepEqual(lineSelection(changes,pick),[{hunkIndex:0,lineIndexes:[3,4,5]}])
  assert.deepEqual(lineSelection(changes,rangeSelection(changes,0,'del','39-40')!),[{hunkIndex:0,lineIndexes:[1,2]}])
  const middle=rangeSelection(changes,0,'add','40')!
  const both=extend(changes,extend(changes,middle,1,true),1)
  assert.deepEqual(both,pick)
  assert.deepEqual(lineSelection(changes,extend(changes,extend(changes,both,-1,true),-1)),lineSelection(changes,middle))
  assert.equal(extend(changes,pick,1,true),pick)
  for (const invalid of ['','0-4','39–42','40, 41','39-40-41','41-39','39;40','+39','2e1'])
    assert.equal(rangeSelection(changes,0,'add',invalid),undefined)
  assert.equal(rangeSelection(changes,0,'del','39-41'),undefined)
  assert.equal(rangeSelection(changes,1,'add','39-40'),undefined)
})
test('expansion stops at a context line and cannot add a hidden change in another hunk',()=>{
  const {changes}=diffRows(sample,true)
  const selection=rangeSelection(changes,0,'add','41')!
  const last=changes.at(-1)!
  for (const after of [{...last,key:'0.7',index:7},{...last,key:'1.0',hunk:1,index:0}])
    assert.equal(extend([...changes,after],selection,1),selection)
})

test('line links select the requested side of a replacement, in both layouts',()=>{
  for (const split of [true,false]) {
    const {rows}=diffRows(sample,split)
    assert.equal(atLine(rows,39)?.key,'0.3')
    assert.equal(atLine(rows,39,'LEFT')?.key,'0.1')
    assert.equal(atLine(rows,40,'RIGHT')?.key,'0.4')
    assert.equal(atLine(rows,41,'LEFT')?.key,'0.6')
    assert.equal(atLine(rows,42,'RIGHT')?.key,'0.6')
    assert.equal(atLine(rows,42,'LEFT'),undefined)
    assert.equal(atLine(rows,38,'RIGHT')?.key,'0.0')
  }
})

test('fixed height diffs can locate a row before earlier hunks have been drawn',()=>{
  const {rows}=diffRows({...sample,hunks:Array(400).fill(sample.hunks[0])},false)
  let offset=0
  rows.forEach((row,index)=>{
    const length=row.type==='header'?52:21
    assert.deepEqual(diffLayout(rows,index,21,52),{index,length,offset})
    offset+=length
  })
})
