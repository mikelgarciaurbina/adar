import assert from 'node:assert/strict'
import test from 'node:test'
import { keepPane, halves, paneWidths, panelCount, sheetMargins, sheetPadding, movedDivider, panelLayout, panelSizes, keyboardPadding, noticeFrame } from '../src/theme/geometry'

const flat = {left:0,right:0,top:0,bottom:0}
const safe = {left:12,right:22,top:44,bottom:26}

test('return notices leave the first inbox row clear without moving terminal controls or crossing a hinge',()=>{
  assert.deepEqual(noticeFrame(402,780,1,true),{frame:{left:12,width:378,bottom:12},compact:false})
  assert.equal(noticeFrame(402,780,1.8,true).compact,true)
  assert.deepEqual(noticeFrame(402,780,1,false).frame,{left:12,width:378,top:68})
  assert.ok('top' in noticeFrame(780,340,1,true).frame)
  assert.equal(noticeFrame(1194,834,1,true).frame.width,520)
  for (const before of [0,330,610,920]) {
    const after=920-before
    const {frame}=noticeFrame(960,690,1,true,{axis:'vertical',before,gap:40,after})
    assert.ok(frame.left>=0 && frame.left+frame.width<=960)
    assert.ok(frame.left>=before+40 || frame.left+frame.width<=before)
  }
})

test('the IME covers only the overlapping part of a freeform window or half-open foldable',()=>{
  assert.equal(keyboardPadding(735,735,0,337.5),337.5)
  assert.equal(keyboardPadding(800,800,24,344),368)
  assert.equal(keyboardPadding(800,432,24,344),0)
  assert.equal(keyboardPadding(920,420,22,386),0)
  assert.equal(keyboardPadding(800,455,24,344),23)
  assert.equal(keyboardPadding(800,800,24,0),0)
})

test('Compact, medium and wide windows adapt to available space and text size',()=>{
  assert.equal(panelCount(466,678,1),1)
  assert.equal(panelCount(951,669,1),2)
  assert.equal(panelCount(1194,834,1),3)
  assert.equal(panelCount(1194,834,1.4),2)
  assert.equal(panelCount(1024,399,1),1)
  assert.equal(panelCount(951,669,1.65),1)
  assert.equal(halves(466,678,flat,{axis:'none'}),undefined)
})

test('A zero-width Android crease keeps interactive content off the fold',()=>{
  const crease=halves(924,802,safe,{axis:'vertical',x:458,y:0,width:0,height:802})
  assert.deepEqual(crease,{axis:'vertical',before:426,gap:40,after:424})
  assert.equal(panelCount(890,732,1,crease),2)
  assert.deepEqual(paneWidths(890,1,2,.25,.5,crease),[426,424])
  assert.deepEqual(sheetMargins(crease),{marginLeft:466})
})

test('a sheet respects either outer display edge, even without an active hinge',()=>{
  for (const [left,right] of [[84,0],[0,84],[48,48],[0,0]]) {
    const insets={left,right,top:12,bottom:34}
    assert.deepEqual(sheetPadding(insets,true),{paddingLeft:left,paddingRight:right,paddingTop:12,paddingBottom:0})
    assert.deepEqual(sheetPadding(insets,false),{paddingLeft:left,paddingRight:right,paddingTop:12,paddingBottom:34})
  }
  const crease=halves(924,802,safe,{axis:'vertical',x:458,y:0,width:0,height:802})
  assert.deepEqual(sheetPadding(safe,true,crease),{paddingLeft:24,paddingRight:34,paddingTop:44,paddingBottom:26})
})

test('iPhone Duo reserved regions include margins and replace the saved separator only while active',()=>{
  const book=halves(951,669,flat,{axis:'vertical',x:455.5,y:0,width:40,height:669})
  assert.deepEqual(paneWidths(951,1,2,.34,.36,book),[455.5,455.5])
  assert.deepEqual(paneWidths(951,1,2,.34,.36),[323,627])
  const tabletop=halves(669,951,flat,{axis:'horizontal',y:450,x:0,width:669,height:51})
  assert.deepEqual(tabletop,{axis:'horizontal',before:450,gap:51,after:450})
  assert.deepEqual(sheetMargins(tabletop),{marginTop:501})
  assert.deepEqual(sheetMargins(tabletop,true),{maxHeight:450,marginTop:0})
  assert.equal(panelCount(669,951,1,tabletop),1)
  assert.equal(halves(669,951,flat,{axis:'vertical',x:800,y:0,width:0,height:951}),undefined)
})

test('Dragging both separators cannot hide the center pane',()=>{
  for (const w of [1,599,600,834,1024,1194,1366]) for (const n of [1,2,3]) {
    const widths=paneWidths(w,1,n,.65,.65)
    const area=Math.max(0,w-n+1)
    assert.equal(widths.length,n)
    assert.ok(widths.every(width=>width>=Math.min(area/n,256)-.001))
    assert.ok(Math.abs(widths.reduce((sum,width)=>sum+width,0)-area)<.001)
  }
})

test('Keep the touched pane from three columns to two to one and through a book fold',()=>{
  const all = ['list','terminal','turn'].map(id=>({id}))
  const normal = all.slice(0,2)
  const compact = [all[1]]
  const fallback = () => all
  assert.deepEqual(keepPane(normal,2,'turn',fallback),all.slice(1))
  assert.deepEqual(keepPane(compact,1,'turn',fallback),[all[2]])
  assert.equal(keepPane(normal,2,'list',fallback),normal)
  assert.deepEqual(keepPane(all.slice(1),2,'list',fallback),normal)
  assert.equal(keepPane(compact,1,'lost',fallback),compact)
  assert.deepEqual(keepPane(compact,1,'list',()=>normal),[all[0]])
  assert.equal(keepPane(compact,1,'terminal',()=>{throw Error('unused')}),compact)
})

test('The tablet graph, commit diff and split PTYs keep independent proportions',()=>{
  const sizes=(section:string,detail:string,count=3)=>panelSizes[panelLayout(section,detail,count,false)]
  assert.deepEqual(sizes('graph','commit'),[.215,.29])
  assert.deepEqual(sizes('graph','commit',2),[.55,.36])
  assert.deepEqual(sizes('graph','diff'),[.29,.47])
  assert.deepEqual(sizes('terminal','session',2),[.5,.36])
  assert.deepEqual(sizes('files','editor'),[.22,.27])
  const width=1240
  const base=paneWidths(width,1,3,...sizes('graph','commit'))
  const left=movedDivider(base,1,0,390)
  const moved=paneWidths(width,1,3,...left)
  assert.equal(moved[0],390)
  assert.equal(moved[2],base[2])
  const right=movedDivider(moved,1,1,320)
  const end=paneWidths(width,1,3,...right)
  assert.equal(end[0],390)
  assert.equal(end[1],320)
  const limited=movedDivider(end,1,0,width)
  const last=paneWidths(width,1,3,...limited)
  assert.equal(last[1],256)
  assert.equal(last[2],end[2])
  assert.deepEqual(movedDivider([346,425],1,0,12),[256/771,0])
})
