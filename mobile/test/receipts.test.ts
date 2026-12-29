import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { Project } from '@adar/mobile-protocol'
import { moduleFailures, destinationOf, jobOnPage, publishedLater, matchesPending, pendingJobs, rejected, rejectedLease, savedJob, visibleJobs, pushMessage, syncJob, type Job } from '../src/connection/receipts'
import { Problem } from '../src/connection/transport'

test('Revocation hides operations, preserves minimal unsettled receipts and drops all paths and messages',()=>{
  const id=randomUUID(), project=randomUUID()
  const at=Date.now()
  const folder={id:project,available:true,grants:['status','files','publish']} as Project
  const initial:Job={id,project,kind:'review',at,destination:'secret.txt',percent:30,result:{id,status:'unknown',message:'private'}}
  const finished:Job={...initial,id:randomUUID(),result:{id,status:'done',message:'private'}}
  const pending=pendingJobs([initial,finished])
  assert.deepEqual(pending,[{id,project,kind:'review',at}])
  assert.deepEqual(visibleJobs(pending,[]),[])
  assert.deepEqual(visibleJobs(pending,[{...folder,grants:['status']}]),[])
  assert.deepEqual(visibleJobs(pending,[{...folder,available:false}]),[])
  assert.deepEqual(visibleJobs(savedJob.array().parse(pending),[folder]),pending)
})
test('a rejected lease stays blocked until a fresh comparison or a fetch of that remote',()=>{
  const id=randomUUID(), project=randomUUID()
  const denied:Job={id,project,kind:'push',at:10,push:{remote:'origin',target:'feature',sha:'local',lease:'old'},
    result:{id,status:'failed',code:'HEAD_MOVED',message:'retry after fetch'}}
  const read:Job={id:randomUUID(),project,kind:'fetch',at:20,fetched:'origin',result:{id,status:'done',message:'ok'}}
  const blocked=(jobs:Job[],tip='old')=>rejectedLease(jobs,project,'origin','feature','local',tip)
  assert.equal(blocked([denied,read]),true)
  assert.equal(blocked([denied],'new'),false)
  assert.equal(blocked([{...read,fetched:'backup'},denied]),true)
  assert.equal(blocked([{...read,project:'elsewhere'},denied]),true)
  assert.equal(blocked([read,denied]),false)
  assert.equal(blocked([{...read,fetched:null},denied]),false)
  assert.deepEqual(pendingJobs([{...denied,result:undefined}]),[{id,project,kind:'push',at:10}])
})
test('Only a confirmed pre-execution rejection is safe to repeat after a failed request',()=>{
  const busy=new Problem('BUSY','',429)
  assert.equal(rejected(true,false,busy),true)
  assert.equal(rejected(true,true,busy),false)
  for(const p of [new Problem('FORBIDDEN','',403),new Problem('RECEIPT','',409),new Problem('OFFLINE',''),new Error()]) {
    assert.equal(rejected(false,false,p),true)
    assert.equal(rejected(true,false,p),false)
    assert.equal(rejected(true,true,p),false)
  }
})
test('An unanswered Claude request does not block a different request or session',()=>{
  const a={kind:'agentDecision',session:'one',startedAt:1,request:randomUUID(),reply:{kind:'allow'}} as const
  const project=randomUUID()
  const j:Job={id:randomUUID(),kind:a.kind,project,at:1,destination:destinationOf(a)}
  assert.equal(matchesPending(j,project,a.kind,destinationOf(a)),true)
  assert.equal(matchesPending(j,project,a.kind,destinationOf({...a,request:randomUUID()})),false)
  assert.equal(savedJob.parse(j).hasOwnProperty('destination'),false)
  for(const kind of ['attach','agentDraft','closeTerminal'] as const) {
    const session={kind,session:'one',startedAt:1,agentRun:randomUUID(),busy:true,reminders:0,epoch:1,file:'1.jpg',data:'',text:'Hola'}
    assert.notEqual(destinationOf(session),destinationOf({...session,session:'two'}))
    assert.notEqual(destinationOf(session),destinationOf({...session,startedAt:2}))
    assert.notEqual(destinationOf(session),destinationOf({...session,agentRun:randomUUID()}))
  }
})

test('Publication receipts follow their project, target and page without saving branch names',()=>{
  const project=randomUUID(),id=randomUUID(),sha='a'.repeat(40)
  const push={remote:'origin',target:'feature',sha}
  const job:Job={kind:'push',project,id,push,at:1,lastSnapshot:123,result:{id,status:'unknown',message:'…'}}
  assert.deepEqual(pendingJobs([job]),[{kind:'push',project,id,at:1,lastSnapshot:123}])
  assert.equal(jobOnPage(job,{project,home:'projects',detail:{kind:'sync',mode:'push'}}),true)
  assert.equal(jobOnPage(job,{project,home:'projects',detail:{kind:'sync',mode:'pull'}}),false)
  assert.equal(jobOnPage(job,{project:'other',home:'projects',detail:{kind:'sync',mode:'push'}}),false)
  assert.equal(jobOnPage(job,{home:'projects',detail:{kind:'activityResult'}}),true)
  assert.equal(jobOnPage(job,{home:'projects',detail:{kind:'activityResult',receipt:id}}),true)
  assert.equal(jobOnPage(job,{home:'projects',detail:{kind:'activityResult',receipt:'else'}}),false)
  assert.equal(jobOnPage(job,{home:'projects',detail:{kind:'activity'}}),false)
  const missed:Job={...job,result:{id,sha,status:'failed',message:'No'}}
  const arrived:Job={...job,at:2,result:{id:randomUUID(),sha,status:'done',message:'Sí'}}
  assert.equal(publishedLater(missed,[arrived]),true)
  for(const other of [{project:'other'},{push:{...push,target:'dev'}},{push:{...push,remote:'fork'}},
    {push:undefined},{at:0},{result:{...arrived.result!,sha:'b'.repeat(40)}}]){
    assert.equal(publishedLater(missed,[{...arrived,...other}]),false)
  }
})

test('After init, only the matching init receipt is visible under the original grant',()=>{
  const id=randomUUID(),project=randomUUID()
  const job={id,project,at:0,kind:'init'}
  assert.deepEqual(visibleJobs([job,{...job,kind:'save'}],[],[project]),[job])
  assert.deepEqual(visibleJobs([job],[],[]),[])
  assert.deepEqual(visibleJobs([job],undefined,[project]),[])
  const missing=[{id:project,grants:['status','git','edit'],available:false} as Project]
  assert.deepEqual(visibleJobs([job,{...job,kind:'clone'}],missing,[project]),[job])
  assert.deepEqual(visibleJobs([job],missing,[]),[])
  assert.deepEqual(visibleJobs([job],[{id:project,grants:['status'],available:true} as Project],[project]),[])
})

test('module retries clear only their own failures and persist no paths',()=>{
  const base={id:'1',kind:'submodules',project:'project',at:10}
  const failures=['a/uno','b/dos'].map(path=>({path,message:'No está disponible'}))
  const all:Job={...base,result:{id:'1',status:'failed',message:'Fallaron dos',code:'SUBMODULE',modules:failures}}
  const one:Job={...base,module:failures[1].path,id:'2',result:{id:'2',status:'done',message:'Hecho'}}
  assert.deepEqual([...moduleFailures([one,all]).keys()],['a/uno'])
  assert.deepEqual([...moduleFailures([{...one,module:undefined},all]).keys()],[])
  assert.deepEqual(pendingJobs([{...one,result:undefined}]),[{...base,id:'2'}])
})

test('failed publications follow their destination, while unresolved pushes prevent duplicates after restart',()=>{
  const project=randomUUID(),id=randomUUID()
  const old:Job={id,project,kind:'push',at:10,push:{remote:'origin',target:'a'},result:{status:'failed',id,message:'error'}}
  const other:Job={...old,id:randomUUID(),at:20,push:{remote:'origin',target:'b'}}
  assert.equal(syncJob([other,old],project,'push','origin','a'),old)
  assert.equal(syncJob([old],project,'push','origin','b'),undefined)
  assert.equal(syncJob([old],project,'push','mirror','a'),undefined)
  const unresolved=pendingJobs([{...old,result:undefined}])[0]
  assert.equal(syncJob([other,unresolved],project,'push','origin','b'),unresolved)
  const fetch={...old,kind:'fetch',fetched:'mirror'}
  assert.equal(syncJob([fetch],project,'fetch','origin','a'),undefined)
  assert.equal(syncJob([fetch],project,'fetch','mirror','a'),fetch)
  const message='Push confirmado. Comprueba el seguimiento de la rama en el Mac.'
  assert.equal(pushMessage({id,status:'done',message,code:'UPSTREAM'},'abc'),message)
  assert.match(pushMessage({id,status:'done',message:'ok'},'abc'),/rama remota/)
})
