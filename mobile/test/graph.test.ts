import { pop, resetNavigation, selectProject, show, useNavigation } from '../src/stores/navigation'
import test from 'node:test'
import assert from 'node:assert/strict'
import { computeGraph, extendGraph } from '@adar/git-graph'
import type { Data, Workspace } from '@adar/mobile-protocol'
import { hue, night, paper } from '../src/theme/palette'
import { authorBadge, graphDescription, graphModel, historyPages, laneColours, tipColours,referenceDescription,referenceText } from '../src/features/graphModel'

const sha = (n:number)=>n.toString(16).padStart(40,'0')
function list(size:number):Data['log']['commits'] {
  return Array.from({length:size},(_,i)=>({
    sha:sha(i),parents:i===size-1?[]:[sha(i+1),...(i%29===0 && i+30<size?[sha(i+30)]:[])],
    authorName:'Autor',authorEmail:'author@example.com',authorDate:size-i,committerName:'Test',
    committerEmail:'author@example.com',committerDate:size-i,shortSha:sha(i).slice(0,8),body:'',subject:'Cambio '+i
  }))
}
const head = {sha:sha(60),detached:false,branch:'main',unborn:false}
const workspace:Workspace = {
  head, history:'a'.repeat(64), stamp:'b'.repeat(64),stagedStamp:'c'.repeat(64),indexStamp:'e'.repeat(64),published:false,remoteStamp:'d'.repeat(64),state:'none',keptBranches:[],remotes:[],
  identity:{name:'Marta',email:'author@example.com',scope:'local'},
  refs:{head,branches:[{name:'main',fullName:'refs/heads/main',isHead:true,sha:head.sha,type:'branch'}],remotes:[],tags:[],
    stashes:[{ref:'stash@{0}',index:0,sha:sha(1000),baseSha:sha(55),message:'Stash',date:3456}],submodules:[]},
  status:{branch:'main',upstream:null,staged:[],unstaged:[{status:'modified',path:'x'}],conflicted:[],ahead:0,behind:0}
}

test('draining 100,000 commits in pages keeps desktop lanes including a merge across boundaries',()=>{
  const data = list(100_000)
  const expected = computeGraph(data)
  let current = extendGraph(data.slice(0,180))
  for (let i=180;i<data.length;i+=480) current = extendGraph(data.slice(i,i+480),undefined,current)
  assert.equal(current.rows.length,data.length)
  assert.equal(current.maxLanes,expected.maxLanes)
  assert.deepEqual(current.rows,expected.rows)
})

test('inserting the WIP connector and a stash does not drop the visible commit anchor',()=>{
  const rows=list(120)
  const first=graphModel(rows.slice(0,50),workspace,1,false,false)
  const next=graphModel(rows,workspace,1,false,false,first.page)
  const y=first.offset(sha(30))!+12
  const anchor=first.anchor(y)!
  assert.deepEqual(anchor,{key:sha(30),inset:12})
  assert.equal(next.offset(anchor.key)!+anchor.inset,y)
  assert.deepEqual(next.rows,graphModel(rows,workspace,1,false,false).rows)
  assert.equal(next.rows[0].kind,'wip')
  assert.equal(next.rows[56].kind,'stash')
  assert.equal(next.rows[62].key,head.sha)
  const large=graphModel(rows,workspace,1.5,false,false)
  assert.deepEqual(large.anchor(large.offset(anchor.key)!+anchor.inset),anchor)
})

test('keeps already painted blocks, ignores overlapping rows and draws no false edges in search results',()=>{
  const data=list(300)
  const rows=historyPages([{commits:data.slice(0,100),hasMore:true},{commits:data.slice(95),hasMore:false}])
  assert.equal(rows.length,300)
  const first=graphModel(rows.slice(0,100),workspace,1,false,false)
  const next=graphModel(rows,workspace,1,false,false,first.page)
  assert.equal(first.blocks[8],next.blocks[8])
  const search=graphModel(rows.slice(30,100),workspace,1,true,true)
  assert.equal(search.rows.length,70)
  assert.ok(search.rows.every(r=>!r.edges.length))
})

test('A narrow row wraps the current branch and identifies both sides of a merge without the drawing',()=>{
  const branch = 'feature/reembolsos'
  assert.equal(referenceText(branch,12),'feature/\nreembolsos')
  assert.equal(referenceText(branch,26),branch)
  const w={...workspace,refs:{...workspace.refs,branches:workspace.refs.branches.map(r=>({...r,name:branch}))}}
  const rows=list(120)
  const wide=graphModel(rows,w,1,false,false,undefined,{width:800,limit:4,zoom:false})
  const small=graphModel(rows,w,1,false,false,wide.page,{width:210,limit:4,zoom:false})
  assert.ok(small.offset(sha(61))!>wide.offset(sha(61))!)
  const merge=small.rows[small.index.get(sha(0))!]
  const label=graphDescription(merge,small.rows,small.index,'Integrar')
  assert.equal(label,'Integrar · Merge with 2 parents · Cambio 1 · Cambio 30')
})

test('A linear reading identifies the node, parent and names even at the boundary of a page',()=>{
  const rows=list(120)
  const m=graphModel(rows,workspace,1,false,false)
  const describe=(i:number)=>graphDescription(m.rows[m.index.get(sha(i))!],m.rows,m.index,'Resumen')
  assert.equal(describe(1),'Commit · Resumen · Parent Cambio 2')
  assert.equal(describe(119),'Initial commit · Resumen')
  const missing=graphDescription(m.rows[m.index.get(sha(1))!],[],new Map(),'Resumen')
  assert.equal(missing,'Commit · Resumen · Parent '+sha(2).slice(0,8))
  const stash=m.rows.find(r=>r.kind==='stash')!
  assert.equal(graphDescription(stash,m.rows,m.index,'Guardar'),'Stash · Guardar · Base Cambio 55')
  const refs=workspace.refs.branches
  assert.equal(referenceDescription([...refs,{...refs[0],isHead:false,type:'tag',name:'v2'}]),'Current branch main, Tag v2')
})

test('Opening a distant commit reveals it without displacing an already visible selection',()=>{
  const model=graphModel(list(300),workspace,1,false,false)
  const y=model.offset(sha(230))!
  const next=model.reveal(sha(230),60,600)!
  assert.ok(next<=y && next+600>=y+48)
  assert.equal(model.reveal(sha(230),y-121,600),undefined)
  assert.equal(model.reveal(sha(230),60,0),undefined)
  assert.equal(model.reveal(sha(301),0,600),undefined)
  assert.equal(model.reveal(sha(0),4500,600),0)
  assert.equal(authorBadge('   Álvaro Peña').letters,'ÁP')
  assert.equal(authorBadge('森 太郎').letters,'森太')
  assert.equal(authorBadge(' ').letters,'')
})

test('Back from a comparison reselects the second parent, then the original merge on every layout',()=>{
  const selected=()=>useNavigation.getState().graph.repo
  resetNavigation()
  selectProject('repo','graph')
  show({kind:'commit',sha:sha(1)})
  show({kind:'commit',sha:sha(3)})
  show({kind:'compare',from:sha(3),to:head.sha})
  assert.equal(pop(),true)
  assert.equal(selected()?.sha,sha(3))
  assert.equal(pop(),true)
  assert.equal(selected()?.sha,sha(1))
  assert.equal(pop(),true)
  assert.equal(selected()?.sha,sha(1))
  show({kind:'commit',sha:sha(1000),stash:0})
  show({kind:'diff',target:{kind:'stash',sha:sha(1000),index:0,path:'demo.txt'}})
  assert.deepEqual(selected(),{sha:sha(1000),stash:0})
  show({kind:'commit',sha:sha(55)})
  pop()
  assert.deepEqual(selected(),{sha:sha(1000),stash:0})
  selectProject('another','graph')
  assert.equal(useNavigation.getState().graph.another,undefined)
  assert.deepEqual(selected(),{sha:sha(1000),stash:0})
})

test('the current branch takes the project colour and swaps it with the lane that already had it',()=>{
  for (const t of [night,paper]) {
    // sea is the third lane: HEAD, on the first, takes it and gives fern back.
    const {lanes,inks}=laneColours(t,'sea',0)
    assert.deepEqual([lanes[0],inks[0]],[t.lanes[2],hue(t,'sea')])
    assert.deepEqual([lanes[2],inks[2]],[t.lanes[0],t.hues[0]])
    assert.deepEqual(lanes.slice(3),t.lanes.slice(3))
    // Beyond the sixth lane the palette starts again.
    assert.deepEqual(laneColours(t,'fern',7).lanes,[t.lanes[1],t.lanes[0],...t.lanes.slice(2)])
    assert.deepEqual(laneColours(t,'moss',1).lanes,t.lanes)
    assert.deepEqual(laneColours(t,'sea').lanes,t.lanes)
    // Neither of these is a lane's colour: only the current branch changes.
    for (const code of ['mist','#E8559A','#8a8a8a']) {
      const own=laneColours(t,code,2)
      assert.equal(own.inks[2],hue(t,code))
      assert.notEqual(own.lanes[2],t.lanes[2])
      assert.deepEqual(own.lanes.filter((_,i)=>i!==2),t.lanes.filter((_,i)=>i!==2))
    }
    // A custom colour with a lane's hue would leave two branches alike.
    const alike=laneColours(t,'#58a6ff',0)
    assert.deepEqual([alike.lanes[2],alike.inks[2]],[t.lanes[0],t.hues[0]])
    assert.equal(new Set(alike.lanes).size,6)
  }
})

test('a branch in the list has the lane of its tip, and none while its commit is not loaded',()=>{
  const [a,b,c,d]=list(4)
  const rows=[a,{...b,parents:[d.sha]},{...c,parents:[d.sha]},d].map((x,i)=>i?x:{...x,parents:[c.sha]})
  const ref=(name:string,at:string)=>({name,fullName:'refs/heads/'+name,sha:at,type:'branch' as const,isHead:at===a.sha})
  const w:Workspace={...workspace,head:{...head,sha:a.sha},refs:{...workspace.refs,branches:[ref('main',a.sha),ref('fix',b.sha),ref('old',sha(900))]}}
  const colours=tipColours(rows,w)
  const model=graphModel(rows,w,1,false,false)
  for (const r of ['main','fix']) {
    const at=w.refs.branches.find(b=>b.name===r)!.sha
    assert.equal(colours.get(at),model.rows[model.index.get(at)!].color)
  }
  assert.notEqual(colours.get(a.sha),colours.get(b.sha))
  assert.equal(colours.get(sha(900)),undefined)
})
