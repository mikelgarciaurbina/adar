import assert from 'node:assert/strict'
import test from 'node:test'
import type { MobileTerminal,Turn } from '@adar/mobile-protocol'
import { observedFiles,promptLimit,retiredRequest,state,turnSize } from '../src/features/turnModel'

test('a withdrawn hook proves no decision, and submitting or typing in the terminal removes the notice',()=>{
  const data={at:1_000_000}
  const limit=promptLimit(1_045_000,{data,sampledAt:5000})
  assert.equal(limit-25_000,25_000)
  assert.equal(promptLimit(1_045_000,{}),0)
  // Nobody may have answered here: it says nothing about an answer.
  assert.match(retiredRequest(45000,20000)!,/no longer open/)
  assert.doesNotMatch(retiredRequest(45000,20000)!,/answer/)
  assert.match(retiredRequest(45000,45000)!,/expired/)
  assert.equal(retiredRequest(0,40000),undefined)
  assert.equal(retiredRequest(45000,180000),undefined)
})
import { activateAgent, displayedPage, here, home, pinAgent, pop, resetNavigation, restrictNavigation, useNavigation } from '../src/stores/navigation'

test('An unknown process is not an idle agent and a second signal cannot replace a chosen terminal',()=>{
  const a={id:'a',project:'api',startedAt:1,state:null,known:false,busy:true} as MobileTerminal
  const b={...a,id:'b',startedAt:2}
  assert.equal(state(a),'unknown')
  assert.equal(state({...a,known:true}),'idle')
  resetNavigation('agents')
  const page=here()
  const serial=useNavigation.getState().serial
  pinAgent(page,a)
  pinAgent(page,b)
  pinAgent(here(),b)
  assert.equal(useNavigation.getState().serial,serial)
  assert.equal(displayedPage(here(),1).detail,undefined)
  assert.deepEqual(displayedPage(here(),2).detail,{kind:'agent',session:'a',startedAt:1})
  assert.equal(displayedPage(here(),1).detail,undefined)
  activateAgent(here())
  assert.equal(useNavigation.getState().serial,serial)
  assert.deepEqual(displayedPage(here(),1).detail,{kind:'agent',session:'a',startedAt:1})
  assert.equal(pop(),true)
  pinAgent(here(),b)
  assert.equal(here().detail,undefined)
  assert.equal(displayedPage(here(),3).detail,undefined)
  home('agents')
  pinAgent(here(),a)
  const previous=here()
  restrictNavigation({changed:new Set(['api']),removed:new Set(),files:new Set(),output:new Set(['api']),agents:new Set(['api'])})
  activateAgent(previous)
  assert.equal(displayedPage(here(),3).detail,undefined)
  home('projects')
  pinAgent(here(),a)
  assert.equal(here().project,undefined)
})
test('Only observed files that are still dirty are selectable and staged partial edits require the Changes screen',()=>{
  const turn={paths:['a','b','completed'],branch:'main'} as Turn
  const w:NonNullable<Parameters<typeof observedFiles>[1]>={head:{branch:'main'},state:'none',status:{
    staged:[{path:'a',status:'added'},{path:'unrelated',status:'modified'}],
    unstaged:[{path:'b',status:'modified'}],conflicted:[]
  }}
  assert.deepEqual(observedFiles(undefined,w).entries,[])
  const observed=observedFiles(turn,w)
  assert.equal(observed.interrupted,false)
  assert.equal(observed.others,1)
  assert.deepEqual(observed.entries,[{path:'a',kind:'staged'},{path:'b',kind:'unstaged'}])
  assert.equal(observedFiles({...turn,branch:'other'},w).interrupted,true)
  assert.equal(observedFiles({...turn,moved:true},w).interrupted,true)
  assert.equal(observedFiles(turn,{...w,state:'merge'}).interrupted,true)
  w.status.unstaged.push({path:'unrelated',status:'modified'})
  assert.equal(observedFiles(turn,w).interrupted,true)
  w.status.unstaged.push({path:'a',status:'modified'})
  assert.equal(observedFiles(turn,w).rows[0].partial,true)
})
test('The header adds up the lines of this turn alone, and says files when a count is missing',()=>{
  const turn={paths:['a','b','logo.png','completed'],branch:'main'} as Turn
  const count=(path:string,additions?:number,deletions?:number)=>({path,status:'modified' as const,additions,deletions})
  const status:NonNullable<Parameters<typeof turnSize>[1]>={conflicted:[],staged:[count('a',30,1),count('other',99,99)],
    unstaged:[count('a',2,2),count('b',1,0),{path:'logo.png',status:'modified',binary:true}]}
  assert.deepEqual(turnSize(turn,status),{files:3,additions:33,deletions:3})
  assert.deepEqual(turnSize(turn,{...status,unstaged:[count('b')]}),{files:2})
  assert.deepEqual(turnSize(turn,{...status,conflicted:[{path:'b',kind:'both-modified'}]}),{files:3})
  assert.deepEqual(turnSize(turn,{staged:[],conflicted:[],unstaged:[{path:'logo.png',status:'modified',binary:true}]}),{files:1})
  assert.equal(turnSize({...turn,paths:['completed']},status),undefined)
  assert.equal(turnSize(turn,undefined),undefined)
  assert.equal(turnSize(undefined,status),undefined)
})
