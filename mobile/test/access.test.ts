import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { Grant, MobileTerminal, Project, Snapshot } from '@adar/mobile-protocol'
import { narrow, reductions, refreshQueue, retainedSnapshot, settle } from '../src/connection/scope'
import { addReference, agentKey, clearPrepared, composerKey, composing, reconcileAgents, rememberText, restrictBuffers, useBuffers } from '../src/stores/buffers'
import { here, put, restrictNavigation, selectProject, show, useNavigation } from '../src/stores/navigation'
import { afterClosing, sessionAgent, replacePane, splitSelection, terminalTarget, launcherPlan } from '../src/features/sessionModel'
import { accessCount, accessHelp } from '../src/connection/permissions'
import { grants, desktopGrantNames, groupGrants } from '@adar/mobile-protocol'

const project=(id:string,grants:Grant[])=>({id,grants,available:true}) as Project
const id=randomUUID(), other=randomUUID()
const a=project(id,['status','files','output','agents','edit','terminal'])
const b=project(other,['status','files'])
const session={project:id,id:randomUUID(),startedAt:78} as MobileTerminal
const key=agentKey(session)
const messages=()=>useBuffers.getState().messages

test('permission hints quote the missing desktop switches and count only applicable grants',()=>{
  assert.equal(accessCount(b),'2 / 8')
  assert.equal(accessCount({...a,groupSession:true}),'4 / 4')
  assert.equal(accessCount({...b,groupSession:true}),'1 / 4')
  assert.equal(new Set(Object.values(desktopGrantNames)).size,grants.length)
  assert.equal(groupGrants.length,4)
  const help=accessHelp(['agents','output','terminal','files'],b)
  assert.match(help,/Settings → Mobile → Access/)
  assert.match(help,/“Direct agents”, “Terminal output” and “Control terminals”/)
  assert.doesNotMatch(help,/Files and diffs/)
  assert.doesNotMatch(accessHelp(['status']),/turn on/)
  assert.match(accessHelp(['terminal'],{...b,groupSession:true}),/this group/)
  assert.doesNotMatch(accessHelp(['terminal'],{...b,available:false}),/turn on/)
})
test('an absent or replaced agent launcher never falls back to a shell',()=>{
  const launchers=[{id:'one',agent:'codex',name:'Codex'},{id:'two',name:'Custom',agent:null}]
  const p={...a,launchers}
  assert.ok(launcherPlan(p,undefined,false).reason)
  assert.ok(launcherPlan(p,'removed',false).reason)
  assert.ok(launcherPlan(p,'',true).reason)
  assert.ok(launcherPlan(p,'two',true).reason)
  assert.equal(launcherPlan(p,'',false).reason,undefined)
  assert.equal(launcherPlan(p,'',false).name,'Terminal')
  assert.equal(launcherPlan(p,'one',true).reason,undefined)
  const agentsOnly={...project(id,['status','agents']),launchers}
  assert.equal(launcherPlan(agentsOnly,'one',false).reason,undefined)
  assert.match(launcherPlan(agentsOnly,'one',true).reason!,/Terminal output/)
  assert.match(launcherPlan(agentsOnly,'two',false).reason!,/Control terminals/)
  assert.match(launcherPlan(agentsOnly,'',false).reason!,/Control terminals/)
  const terminalOnly={...project(id,['status','terminal']),launchers}
  assert.match(launcherPlan(terminalOnly,'two',false).reason!,/Direct agents/)
  assert.equal(launcherPlan(terminalOnly,'',false).reason,undefined)
})

test('The socket can narrow a snapshot before its contents are shown, never add access or grant another project',()=>{
  const rows=narrow([a,b],[{project:id,grants:['status','files','git']},{project:'missing',grants:['status']}])
  assert.deepEqual(rows,[project(id,['status','files'])])
  const loss=reductions([a,b],rows)
  assert.deepEqual(loss.removed,new Set([other]))
  assert.deepEqual(loss.files,new Set([other]))
  assert.deepEqual(loss.output,new Set([id,other]))
  assert.equal(reductions(rows,[b,a]).changed.size,0)
  assert.deepEqual(narrow([a,b],[]),[])
})
test('A folder that is not listed is hidden, never removed, until the list of grants says so',()=>{
  const waiting={...b,available:false}
  assert.deepEqual(settle([a,b],[a]),[a,waiting])
  const delta=reductions([a,b],settle([a,b],[a]))
  assert.deepEqual([...delta.changed],[other])
  assert.deepEqual([...delta.away],[other])
  assert.equal(delta.removed.size+delta.files.size+delta.output.size+delta.agents.size,0)
  // Still waiting: nothing changes again, and being listed is no reduction.
  assert.equal(reductions([a,waiting],settle([a,waiting],[a])).changed.size,0)
  assert.deepEqual(settle([a,waiting],[b,a]),[b,a])
  assert.equal(reductions([a,waiting],[b,a]).changed.size,0)
  assert.deepEqual(settle([a,b],[a],[{project:id,grants:a.grants}]),[a])
  assert.deepEqual(settle([a,b],[a],[{project:other,grants:['status']}]),[a,{...waiting,grants:['status']}])
  assert.deepEqual(settle([a,waiting],[a],undefined,p=>p===other),[a])
  // Listed folders are never taken from the list of grants.
  assert.deepEqual(settle([],[a],[{project:other,grants:['status']}]),[a])
})
test('A stale snapshot hides a removed parent and its location while keeping a shared child readable',()=>{
  const child={...a,parent:b.id,location:'parent/private/child'}
  const data={projects:[b,child],terminals:[session,{...session,project:b.id}],unopened:4} as Snapshot
  const after=[project(id,['status','files','output'])]
  const visible=retainedSnapshot(data,after,reductions(data.projects,after))
  assert.equal(visible.projects.length,1)
  assert.equal(visible.projects[0].parent,undefined)
  assert.equal(visible.projects[0].location,undefined)
  assert.equal(visible.unopened,undefined)
  assert.deepEqual(visible.terminals.map(t=>t.project),[id])
  assert.deepEqual(visible.projects[0].grants,after[0].grants)
  assert.equal(child.parent,b.id)
})
test('Keep selection, notes and resolutions in other projects and on losing write-only grants',()=>{
  selectProject(id,'graph')
  show({kind:'commit',sha:'abcd'},id)
  const page=here()
  for (const p of [a,b]) {
    put('resolutions',p.id+'/resolve/file',{index:1,choices:[],manual:p.id})
    put('notes',p.id+'/private/work',[])
    put('filters','graph.'+p.id+'.by','email')
    put('plans',p.id+'-base',[])
  }
  restrictNavigation(reductions([a,b],[project(id,['status','files','output','agents'])]))
  const s=useNavigation.getState()
  assert.equal(here(),page)
  assert.deepEqual(Object.keys(s.notes),[id+'/private/work'])
  assert.deepEqual(Object.keys(s.plans),[id+'-base'])
  assert.deepEqual(Object.keys(s.filters),['graph.'+id+'.by'])
  assert.equal(s.resolutions[id+'/resolve/file']?.manual,id)
  restrictNavigation(reductions([a],[project(id,['status','agents','output'])]))
  assert.equal(here().project,undefined)
  assert.deepEqual(useNavigation.getState().notes,{})
  assert.deepEqual(useNavigation.getState().resolutions,{})
})
test('A composer reference survives a return to the session, is keyed by incarnation and leaves with the read grant',()=>{
  addReference(session,'a.ts:2')
  rememberText(key+'/reference','edited')
  rememberText(key,'hello')
  rememberText(key+'/attachment','private')
  rememberText(key+'/filename','a.jpg')
  rememberText(key+'/format','JPEG · 20 KB')
  assert.equal(messages()[agentKey({...session,startedAt:80})+'/reference'],undefined)
  restrictBuffers([a])
  assert.equal(messages()[key+'/reference'],'edited')
  restrictBuffers([project(id,['status','agents','output','files'])])
  assert.equal(messages()[key+'/filename'],undefined)
  assert.equal(messages()[key+'/format'],undefined)
  assert.equal(messages()[key+'/attachment'],undefined)
  assert.equal(messages()[key+'/reference'],'edited')
  restrictBuffers([project(id,['status','agents','output'])])
  assert.deepEqual(messages(),{[key]:'hello'})
  restrictBuffers([])
  assert.deepEqual(messages(),{})
})
test('a fresh agent inside the same terminal cannot inherit a pending attachment, reference or an in-flight reply',async()=>{
  restrictBuffers([])
  const first={...session,agent:'codex',agentRun:randomUUID()}
  const other={...first,id:randomUUID(),agentRun:randomUUID()}
  const next={...first,agentRun:randomUUID()}
  const key=agentKey(first)
  assert.notEqual(composerKey(first),composerKey(next))
  rememberText(key,'Draft')
  rememberText(key+'/attachment',randomUUID())
  rememberText(key+'/answer/'+randomUUID(),'Previous answer')
  addReference(first,'foo.ts:10')
  addReference(other,'bar.ts:12')
  rememberText(id+'/pr/note','Review')
  await composing(key,async current=>{
    reconcileAgents([other,first])
    assert.ok(current())
    assert.equal(messages()[key],'Draft')
    reconcileAgents([next,other])
    assert.equal(current(),false)
    assert.deepEqual(messages(),{[agentKey(other)+'/reference']:'bar.ts:12',[id+'/pr/note']:'Review'})
  })
  restrictBuffers([])
})
test('a late acknowledgement never clears newer text and agent uploads cannot overlap',async()=>{
  restrictBuffers([])
  rememberText(key,'A')
  let release!:()=>void
  const delayed=composing(key,async current=>{
    await new Promise<void>(done=>{release=done})
    assert.ok(current())
    assert.equal(clearPrepared(key,'A','',''),false)
  })
  await composing(key,async()=>assert.fail('two attachments in flight'))
  await composing(agentKey({...session,startedAt:2}),async current=>assert.ok(current()))
  rememberText(key,'B')
  release()
  await delayed
  assert.equal(messages()[key],'B')
  await composing(key,async current=>{
    assert.equal(clearPrepared(key,'B','',''),true)
    rememberText(key+'/answer/one','Local')
    restrictBuffers([project(id,['status','agents','output'])])
    assert.deepEqual(messages(),{})
    restrictBuffers([])
    assert.equal(current(),false)
  })
})
test('Pin the process being read, and changing a session in a split only replaces the chosen side',()=>{
  const a={id:'a',startedAt:1}, b={id:'b',startedAt:2}, c={id:'c',startedAt:3}
  assert.deepEqual(terminalTarget(undefined,undefined,a,b),a)
  assert.deepEqual(terminalTarget('a',1,b,c),a)
  const both=splitSelection(a,b)
  assert.deepEqual(replacePane(both,c),splitSelection(c,b))
  assert.deepEqual(replacePane(both,c,true),splitSelection(a,c))
  assert.equal(replacePane(both,a,true),both)
  assert.equal(replacePane(both,b),both)
  assert.deepEqual(afterClosing(both,a),b)
  assert.deepEqual(afterClosing(both,b),a)
  assert.equal(afterClosing(both,{...a,startedAt:77}),undefined)
  assert.equal(afterClosing(splitSelection(a),a),'back')
  assert.equal(afterClosing(both,c),undefined)
})
test('A launch waits for a new snapshot when one is already loading, coalescing redundant events',async()=>{
  let end!:()=>void, reads=0
  const sync=refreshQueue(()=>new Promise<void>(resolve=>{reads++;end=resolve}))
  const loading=sync()
  const after=sync()
  assert.equal(sync(),after)
  assert.notEqual(after,loading)
  assert.equal(reads,1)
  end()
  await loading
  assert.equal(reads,2)
  end()
  await after
})

test('The changes panel follows only an agent process visible beside it',()=>{
  const a={id:'a',startedAt:1,agent:'codex'} as MobileTerminal
  const b={id:'b',startedAt:2,agent:'claude'} as MobileTerminal
  const shell={id:'shell',startedAt:3} as MobileTerminal
  const sessions=[shell,a,b]
  assert.equal(sessionAgent(sessions,a,b.id,b.startedAt),a)
  assert.equal(sessionAgent(sessions,a,b.id,b.startedAt,true),b)
  assert.equal(sessionAgent(sessions,a,shell.id,shell.startedAt,true),a)
  assert.equal(sessionAgent(sessions,shell,b.id,b.startedAt),b)
  assert.equal(sessionAgent(sessions,shell,b.id,b.startedAt+1),undefined)
  assert.equal(sessionAgent(sessions,{...a,startedAt:4}),undefined)
})
