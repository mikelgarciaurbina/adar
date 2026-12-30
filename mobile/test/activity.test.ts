import assert from 'node:assert/strict'
import test from 'node:test'
import type { MobileTerminal } from '@adar/mobile-protocol'
import { namedSession, onReturn, recentAgent, timely } from '../src/connection/activity'

test('identical agent titles and shells keep distinct names when the inbox order changes',()=>{
  const first:MobileTerminal={name:'Codex',title:'Corregir cobros',agent:'codex',id:'a',project:'tienda',
    startedAt:34,since:40,state:'working',busy:true,resumes:true}
  const second={...first,id:'b',since:43}
  const earlier={...first,id:'c',startedAt:29,since:45}
  const other={...first,project:'reservas',id:'d'}
  const sessions=[earlier,second,other,first]
  assert.equal(namedSession(second,sessions),'3 · Corregir cobros')
  assert.equal(namedSession(first,sessions.reverse()),'2 · Corregir cobros')
  assert.equal(namedSession(earlier,sessions),'1 · Corregir cobros')
  assert.equal(namedSession(other,sessions),'Corregir cobros')
  const shell={...first,title:'untrusted',name:'Terminal',process:'zsh',agent:null,busy:false}
  assert.equal(namedSession(shell,[{...shell,id:'b'},shell]),'1 · zsh')
})

test('an agent is named by its task, without the mark, the folder or the state its terminal title adds',()=>{
  const base:MobileTerminal={name:'Claude Code',title:'✳ Corregir cobros',agent:'claude',id:'a',project:'tienda',process:'claude',
    startedAt:34,since:40,state:'working',busy:true,resumes:true}
  const name=(over:Partial<MobileTerminal>)=>namedSession({...base,...over},[],'tienda')
  for (const mark of ['✳','◐','⠙','✻']) assert.equal(name({title:mark+' Corregir cobros'}),'Corregir cobros')
  assert.equal(name({title:'✳ Claude Code'}),'Claude Code')
  assert.equal(name({title:undefined}),'Claude Code')
  assert.equal(name({name:'Codex',agent:'codex',title:'[ ! ] Action Required | Corregir cobros | tienda'}),'Corregir cobros')
  assert.equal(name({name:'Codex',agent:'codex',title:'tienda'}),'Codex')
  assert.equal(name({name:'Gemini CLI',agent:'gemini',title:'✦  Corregir cobros (tienda)'}),'Corregir cobros')
  // The same task at work and at rest is still the same name twice.
  const other={...base,id:'b',title:'◐ Corregir cobros'}
  assert.equal(namedSession(other,[base,other],'tienda'),'2 · Corregir cobros')
})

test('One return notice uses the Mac clock for verified turns, includes open questions and respects muted and visible sessions',()=>{
  const terminal=(id:string,since:number,state:MobileTerminal['state']='finished',project='one')=>
    ({agent:'codex',id,project,state,since,known:true}) as MobileTerminal
  const visit=501
  const rows=[terminal('1',500,'needs-you'),terminal('2',501),terminal('3',502),terminal('4',503),
    terminal('5',504,'needs-you','muted'),{...terminal('6',505),known:false},terminal('7',506,'working'),
    terminal('8',507),{...terminal('9',508),agent:null}]
  assert.equal(onReturn(rows,undefined,[]),undefined)
  assert.equal(onReturn(rows,visit,['muted'],'8'),'Desde tu última visita · 1 respuesta pendiente · 2 turnos terminados')
  assert.equal(onReturn(rows,visit,['one','muted']),undefined)
  assert.equal(onReturn(rows,600,['muted'],'1'),undefined)
  assert.equal(recentAgent(rows[1],visit),false)
  assert.equal(recentAgent(rows[0],undefined),true)
  assert.equal(recentAgent(rows[6],visit),true)
})

test('return summaries respect each alert type independently of the visible activity list',()=>{
  const question={agent:'claude',id:'1',project:'a',state:'needs-you',since:9,known:true} as MobileTerminal
  const completed={...question,id:'2',state:'finished'} as MobileTerminal
  const alerts={needs:false,finished:true,reviews:true}
  assert.equal(onReturn([question,completed],8,[],undefined,alerts),'Desde tu última visita · 1 turno terminado')
  assert.equal(onReturn([question,completed],8,[],undefined,{...alerts,finished:false}),undefined)
  assert.ok(recentAgent(question,8))
})
test('only dated provider changes after the visit and by the last snapshot are recent',()=>{
  const now=Date.parse('2026-01-02T13:00:00Z')
  const visit=now-10_000
  assert.ok(timely('2026-01-02T13:00:00Z',visit,now))
  for (const iso of ['2026-01-02T12:59:50Z','2026-01-02T13:01:00Z','unknown'])
    assert.equal(timely(iso,visit,now),false)
  assert.equal(timely('2026-01-02T13:00:00Z',undefined,now),false)
})
