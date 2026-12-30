import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { VERSION, type Action, type Data, type Project, type Result, type Snapshot, type Workspace } from '@adar/mobile-protocol'
import { blocked, paused, secrets, wire } from './fakeExpo'
import { projectLabel, shortProject } from '../src/features/projectModel'

// node:test starts every file in a separate process. Only these native
// packages are replaced and only while loading the client modules.
const fake=pathToFileURL(require.resolve('./fakeExpo')).href
const hooks=registerHooks({
  resolve(name,context,next) {
    return ['expo','expo-secure-store','expo-crypto'].includes(name)
      ? {url:fake,shortCircuit:true} : next(name,context)
  }
})
Object.assign(globalThis,{__DEV__:false})
const s:typeof import('../src/connection/session')=require('../src/connection/session')
const n:typeof import('../src/stores/navigation')=require('../src/stores/navigation')
const buffers:typeof import('../src/stores/buffers')=require('../src/stores/buffers')
const {Problem}:typeof import('../src/connection/transport')=require('../src/connection/transport')
const clean:typeof import('../src/connection/cleanup')=require('../src/connection/cleanup')
const fetches:typeof import('../src/connection/groupFetch')=require('../src/connection/groupFetch')
const groups:typeof import('../src/stores/groups')=require('../src/stores/groups')
const preferences:typeof import('../src/stores/preferences')=require('../src/stores/preferences')
const vault:typeof import('../src/connection/vault')=require('../src/connection/vault')
const saving:typeof import('../src/features/saving')=require('../src/features/saving')
hooks.deregister()

const mac={id:'mobile',device:'Tablet',mac:'Mac',url:'https://100.64.0.1:43871'}
const credential={url:mac.url,pin:'a'.repeat(64),token:'b'.repeat(64)}
const folder=(id:string):Project=>({
  id,name:id,group:'',groupId:'',color:'',grants:['status','files','edit','git'],
  plain:false,active:true,available:true,branch:'main',sha:null,operation:'',
  ahead:0,behind:0,staged:0,changes:0,conflicts:0,upstream:null,launchers:[]
})
const a='a'.repeat(32),b='b'.repeat(32)
const state=s.useLink.getState
const navigation=n.useNavigation.getState
const messages=()=>buffers.useBuffers.getState().messages
const answer=(value:unknown,status=200)=>({status,body:JSON.stringify(value)})
async function setup(t:test.TestContext) {
  t.mock.timers.enable({apis:['setTimeout','setInterval']})
  blocked.clear()
  paused.clear()
  secrets.clear()
  await vault.remember(mac,credential)
  preferences.usePreferences.setState({lock:false})
  const snapshot:Snapshot={v:VERSION,mac:mac.mac,deviceId:mac.id,device:mac.device,at:1,terminals:[],
    projects:[folder(a),folder(b)],power:{awake:true,acOnly:true,onBattery:false,preventingSleep:false}}
  const calls:string[]=[]
  const results:string[]=[]
  const control={fail:''}
  wire.request=async (route,body)=>{
    calls.push(route)
    if (route==='snapshot') {
      if (control.fail==='PIN' || control.fail==='CERTIFICATE' || control.fail==='OFFLINE') throw {code:control.fail}
      if (control.fail==='NATIVE_VERSION') throw {code:'VERSION'}
      if (control.fail==='VERSION') return answer({...snapshot,v:50})
      return answer(snapshot)
    }
    const {id}=JSON.parse(body)
    if (route==='act') return answer({id,status:'running',message:'Started'})
    if (route==='result') {
      const status=results.shift()??'done'
      if (status==='transport') throw Error('offline')
      return answer({id,status,message:'Checked'})
    }
    return answer({code:'INVALID',message:'Unexpected'},400)
  }
  // The Mac sends every grant of the device, also of folders it has not opened.
  async function ready(access=snapshot.projects.map(p=>({project:p.id,grants:p.grants}))) {
    await setImmediate()
    assert.ok(wire.connected)
    wire.reply({type:'ready',v:VERSION,access})
    await setImmediate()
    assert.equal(state().status,'online')
  }
  t.after(async()=>{
    blocked.clear()
    await s.disconnect()
    s.foreground()
    await setImmediate()
    assert.equal(wire.listeners.size,0)
  })
  return {snapshot,calls,results,control,ready}
}

test('the real link loads both authorized folders before mounting the workspace',async t=>{
  const {ready}=await setup(t)
  await s.initialize(mac)
  assert.equal(state().status,'connecting')
  assert.equal(state().data,undefined)
  await ready()
  assert.equal(state().data?.projects.length,2)
})

for (const issue of ['VERSION','NATIVE_VERSION','PIN','CERTIFICATE']) test('resuming after '+issue+' requires device authentication',async t=>{
  const {ready,control,calls}=await setup(t)
  await s.initialize(mac)
  await ready()
  control.fail=issue
  await s.sync()
  assert.equal(state().status,issue==='PIN'||issue==='CERTIFICATE'?'unverified':'incompatible')
  assert.equal(state().data,undefined)
  s.background(true)
  assert.equal(state().status,'locked')
  const count=calls.length
  control.fail=''
  s.foreground()
  await s.reconnect()
  assert.equal(calls.length,count)
  assert.equal(state().status,'locked')
  s.foreground(true)
  await ready()
})

test('a newer Mac can add fields and events, but not another protocol version or a damaged event',async t=>{
  const {snapshot,ready,control}=await setup(t)
  Object.assign(snapshot,{battery:{level:80}})
  Object.assign(snapshot.projects[0],{tags:['new']})
  await s.initialize(mac)
  await setImmediate()
  wire.reply({type:'weather',v:2})
  assert.equal(state().status,'connecting')
  await ready()
  wire.reply({type:'weather',forecast:{today:'rain'}})
  wire.reply({type:'progress',id:'one',percent:4,phase:'new'})
  assert.equal(state().status,'online')
  assert.equal(state().data?.projects.length,2)
  for (const broken of [{type:'progress'},{type:4},{},null,[]]) {
    wire.reply(broken)
    assert.equal(state().status,'incompatible',JSON.stringify(broken))
    void s.reconnect()
    await ready()
  }
  void s.reconnect()
  await setImmediate()
  wire.reply({type:'ready',v:VERSION+1,access:[]})
  assert.equal(state().status,'incompatible')
  control.fail='VERSION'
  await s.reconnect()
  assert.equal(state().status,'incompatible')
})

test('an expired certificate says so and where to renew it, never that it is another Mac',async t=>{
  const {ready,control}=await setup(t)
  await s.initialize(mac)
  await ready()
  control.fail='PIN'
  await s.sync()
  assert.match(state().reason!,/huella/)
  control.fail='CERTIFICATE'
  await s.reconnect()
  assert.equal(state().status,'unverified')
  assert.match(state().reason!,/caducado.*Settings → Mobile.*Reset identity/)
  assert.doesNotMatch(state().reason!,/huella/)
  control.fail=''
  void s.reconnect()
  await ready()
  wire.close(4013)
  assert.equal(state().status,'unverified')
  assert.match(state().reason!,/caducado/)
})
test('coming back to the app starts the waits between attempts again',async t=>{
  const {ready,control,calls}=await setup(t)
  await s.initialize(mac)
  await ready()
  control.fail='OFFLINE'
  const tries=()=>calls.filter(route=>route==='snapshot').length
  const wait=async(ms:number)=>{ const before=tries();t.mock.timers.tick(ms);await setImmediate();return tries()-before }
  await s.sync()
  assert.equal(state().status,'lost')
  for (const ms of [1000,2000,5000,10_000]) assert.equal(await wait(ms),1)
  assert.equal(await wait(10_000),0)
  s.background(false)
  s.foreground()
  await setImmediate()
  assert.equal(state().status,'lost')
  assert.equal(await wait(1000),1)
})

function draftBoth() {
  for (const id of [a,b]) {
    const key=id+'/pr/42'
    buffers.rememberText(key,'draft')
    n.addNote(key,{id:randomUUID(),path:'test',line:1,body:'note',side:'RIGHT',quote:['private']})
    n.put('plans',id,[])
  }
}
function checkDrafts(id:string,keep:boolean) {
  const key=id+'/pr/42'
  assert.equal(messages()[key],keep?'draft':undefined)
  assert.equal(navigation().notes[key]?.[0].body,keep?'note':undefined)
}
for (const reason of ['missing permission event','repeated pin mismatch','malformed frame']) {
  test(reason+' hides the workspace and only a fresh grant can restore a local draft',async t=>{
    const {snapshot,ready,control}=await setup(t)
    await s.initialize(mac)
    await ready()
    draftBoth()
    n.selectProject(a,'files')
    snapshot.projects[0].grants=['status']
    if (reason==='missing permission event') wire.close(4001)
    else {
      if (reason==='repeated pin mismatch') {
        control.fail='PIN'
        await s.sync()
        await s.reconnect()
        control.fail=''
      } else wire.reply({type:'refresh',topic:'unknown'})
      assert.equal(state().data,undefined)
      void s.reconnect()
    }
    assert.equal(state().data,undefined)
    checkDrafts(a,true)
    checkDrafts(b,true)
    await ready()
    checkDrafts(a,false)
    checkDrafts(b,true)
    assert.deepEqual(navigation().plans[b],[])
    wire.close(4003)
    checkDrafts(b,false)
    assert.equal(state().status,'revoked')
    assert.deepEqual(navigation().plans,{})
  })
}

for (const closeFirst of [true,false]) test('read-only keeps the terminal open, then drops it on loss of output ('+
  (closeFirst?'socket closed first':'permission frame first')+')',async t=>{
  const {snapshot,ready}=await setup(t)
  snapshot.projects[0].grants.push('output','terminal','agents')
  snapshot.projects[0].launchers=[{id:'one',name:'Private launcher'}]
  snapshot.terminals=[{id:'pty',project:a,startedAt:22,agent:null,busy:false,name:'Shell',known:true,
    since:22,state:null,resumes:false,controller:'Tablet',title:'Reading'}]
  await s.initialize(mac)
  await ready()
  n.selectProject(a,'terminal')
  const key='compose/'+a+'/pty'
  n.show({kind:'session',session:'pty',startedAt:22},a,'terminal')
  const route=n.here()
  n.put('lastSession',a,{id:'pty',startedAt:22})
  n.put('agentDrafts',key,{id:'fake',key:'agent/'+a+'/pty',text:'private',reference:'',attachment:''})
  n.show({kind:'launcher',prompt:'private'},a)
  const change=async(grants:Project['grants'])=>{
    const previous=state().contentEpoch
    snapshot.projects[0].grants=grants
    snapshot.projects[0].launchers=[]
    if (closeFirst) wire.close(4001)
    else wire.reply({type:'permission',access:snapshot.projects.map(p=>({project:p.id,grants:p.grants}))})
    if (!closeFirst && grants.includes('output')) {
      assert.deepEqual(s.projectOf(a)?.grants,grants)
      assert.deepEqual(s.projectOf(a)?.launchers,[])
      assert.equal(state().data?.terminals[0]?.controller,undefined)
      assert.equal(state().data?.terminals[0]?.title,'Reading')
      assert.equal(state().contentEpoch,previous)
    } else {
      assert.ok(!state().data?.projects.some(p=>p.id===a))
      assert.ok(!state().data?.terminals.some(t=>t.project===a))
      assert.notEqual(state().contentEpoch,previous)
    }
    await ready()
  }
  await change(['status','files','output'])
  assert.equal(n.here(),route)
  assert.equal(navigation().lastSession[a]?.id,'pty')
  assert.equal(navigation().agentDrafts[key],undefined)
  assert.equal(s.permitted(s.projectOf(a),'terminal'),false)
  await change(['status','files'])
  assert.ok(!navigation().pages.some(p=>p.project===a))
  assert.equal(navigation().lastSession[a],undefined)
})

test('A missed permission frame removes unsaved files before mounting and reports the loss only when visible',async t=>{
  const {snapshot,ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  buffers.receiveFile(a,'secret',undefined,{version:'1',text:'mac',bom:false,size:3})
  const key=buffers.bufferKey(a,'secret')
  buffers.updateBuffer(key,{text:'private'})
  snapshot.projects[0].grants=['status']
  wire.close(4001)
  assert.equal(state().lastVisit,snapshot.at)
  await setImmediate()
  assert.equal(state().data,undefined)
  assert.equal(buffers.useBuffers.getState().all[key],undefined)
  t.mock.timers.tick(5001)
  await ready()
  assert.equal(state().feedback?.title,'Se retiró un documento sin guardar al perder el acceso.')
  t.mock.timers.tick(5001)
  await s.reconnect()
  await ready()
  assert.equal(state().feedback,undefined)
})

// Adar has just started again on the Mac. The grants are the same ones, but
// until its tab is opened the snapshot does not list folder a.
function workIn(id:string) {
  buffers.receiveFile(id,'notes.md',undefined,{version:'1',text:'mac',bom:false,size:3})
  buffers.updateBuffer(buffers.bufferKey(id,'notes.md'),{text:'an hour of work'})
  buffers.rememberText(id+'/commit/title','Title')
  const key=id+'/pr/42'
  buffers.rememberText(key,'draft')
  n.addNote(key,{id:randomUUID(),path:'test',line:1,body:'note',side:'RIGHT',quote:['private']})
  n.put('plans',id,[])
}
function checkWork(id:string,keep:boolean) {
  assert.equal(buffers.useBuffers.getState().all[buffers.bufferKey(id,'notes.md')]?.text,keep?'an hour of work':undefined)
  assert.equal(messages()[id+'/commit/title'],keep?'Title':undefined)
  checkDrafts(id,keep)
  assert.deepEqual(navigation().plans[id],keep?[]:undefined)
}
async function restartedMac(t:test.TestContext) {
  const fixture=await setup(t)
  const {snapshot,ready}=fixture
  await s.initialize(mac)
  await ready()
  workIn(a)
  workIn(b)
  n.selectProject(a,'files')
  n.show({kind:'editor',path:'notes.md'},a)
  const access=snapshot.projects.map(p=>({project:p.id,grants:p.grants}))
  const all=snapshot.projects
  snapshot.projects=[folder(b)]
  snapshot.unopened=1
  wire.close(1006)
  t.mock.timers.tick(1001)
  await setImmediate()
  return {...fixture,access,all}
}
const stable = 'c'.repeat(40)
for (const timing of ['handshake','refresh','permission']) {
  test('a verified folder id change keeps authorized work at '+timing,async t=>{
    const {snapshot,ready}=await setup(t)
    await s.initialize(mac)
    await ready()
    workIn(a)
    workIn(b)
    n.selectProject(a,'files')
    n.show({kind:'editor',path:'notes.md'},a)
    await groups.arrange(mac.id,()=>({aliases:{[a]:'Local'}}))
    snapshot.migrations=[{from:a,to:stable}]
    snapshot.projects=[folder(stable),folder(b)]
    if (timing==='handshake') {
      await s.reconnect()
      await ready()
    } else if (timing==='permission') {
      wire.reply({type:'permission',migrations:snapshot.migrations,access:snapshot.projects.map(p=>({project:p.id,grants:p.grants}))})
      await ready()
    } else await s.sync()
    checkWork(a,false)
    checkWork(stable,true)
    checkWork(b,true)
    assert.equal(n.here().project,stable)
    assert.equal(n.here().detail?.kind,'editor')
    assert.equal(groups.useGroups.getState().aliases[stable],'Local')
    const file=buffers.useBuffers.getState().all[buffers.bufferKey(stable,'notes.md')]
    assert.equal(file.project,stable)
    assert.equal(file.key,buffers.bufferKey(stable,'notes.md'))
    // An id mapping cannot restore the lost file grant.
    snapshot.projects[0].grants=['status']
    await s.sync()
    assert.equal(buffers.useBuffers.getState().all[file.key],undefined)
    checkDrafts(stable,false)
    checkWork(b,true)
  })
}

test('migration and a simultaneous read revocation cannot retain the old file',async t=>{
  const {snapshot,ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  workIn(a)
  snapshot.migrations=[{from:a,to:stable}]
  snapshot.projects=[{...folder(stable),grants:['status']}]
  await s.reconnect()
  await ready()
  assert.deepEqual(buffers.useBuffers.getState().all,{})
  checkDrafts(a,false)
  checkDrafts(stable,false)
})

for (const late of [false,true]) test('a persisted receipt follows a verified id, even on a late open: '+late,async t=>{
  const {snapshot,ready,calls,results}=await setup(t)
  const id=randomUUID()
  await vault.keep('receipts.'+mac.id,[{id,project:a,kind:'newDraft',at:10}])
  results.push('running','done')
  if (late) snapshot.projects=[folder(b)]
  else {
    snapshot.migrations=[{from:a,to:stable}]
    snapshot.projects=[folder(stable)]
  }
  await s.initialize(mac)
  if (late) {
    await ready([a,b].map(project=>({project,grants:folder(project).grants})))
    assert.equal(calls.includes('result'),false)
    snapshot.migrations=[{from:a,to:stable}]
    snapshot.projects=[folder(stable),folder(b)]
    await s.sync()
    await setImmediate()
  } else await ready()
  assert.equal(state().jobs[0].project,stable)
  assert.equal(state().jobs[0].result?.status,'running')
  assert.equal(JSON.parse(secrets.get('adar.receipts.'+mac.id)!)[0].project,stable)
  await assert.rejects(s.run(stable,{kind:'newDraft'}),{code:'BUSY'})
  t.mock.timers.tick(1000)
  await setImmediate()
  assert.equal(state().jobs[0].result?.status,'done')
  assert.equal(calls.includes('act'),false)
  assert.deepEqual(JSON.parse(secrets.get('adar.receipts.'+mac.id)!),[])
})

test('a folder the Mac has not opened yet is hidden with its unsaved work, which comes back when it is listed',async t=>{
  const {snapshot,ready,access,all,calls}=await restartedMac(t)
  const page=n.here()
  // Hidden from the first verified snapshot, before the grants arrive.
  assert.equal(s.projectOf(a),undefined)
  checkWork(a,true)
  await ready(access)
  checkWork(a,true)
  checkWork(b,true)
  assert.equal(state().feedback,undefined)
  assert.equal(n.here(),page)
  assert.equal(s.unopened(a),true)
  assert.equal(s.unopened(b),false)
  // Nothing of it can be read or changed meanwhile.
  const count=calls.length
  await assert.rejects(s.read(a,{kind:'text',path:'notes.md'}))
  await assert.rejects(s.run(a,{kind:'newDraft'}))
  assert.equal(calls.length,count)
  assert.equal(s.permitted(s.projectOf(a),'files'),false)
  // Neither another snapshot nor another lost connection discards it.
  await s.sync()
  void s.reconnect()
  await ready(access)
  checkWork(a,true)
  snapshot.projects=all
  delete snapshot.unopened
  await s.sync()
  assert.equal(s.unopened(a),false)
  assert.equal(s.permitted(s.projectOf(a),'files','edit'),true)
  assert.equal(n.here(),page)
  checkWork(a,true)
  // A tab closed on the Mac while the phone is connected is the same case.
  snapshot.projects=[folder(b)]
  await s.sync()
  assert.equal(s.unopened(a),true)
  checkWork(a,true)
  wire.close(4003)
  checkWork(a,false)
  checkWork(b,false)
  assert.equal(s.unopened(a),false)
})
for (const moment of ['on connecting','in an event','behind a close without its event']) {
  test('a permission lost '+moment+' removes a folder the Mac has not opened',async t=>{
    const {ready,access}=await restartedMac(t)
    const rest=access.filter(row=>row.project!==a)
    if (moment!=='on connecting') {
      await ready(access)
      checkWork(a,true)
      if (moment==='in an event') {
        wire.reply({type:'permission',access:rest})
        // At once, not when the connection is back.
        checkWork(a,false)
      } else {
        wire.close(4001)
        assert.equal(state().data,undefined)
        checkWork(a,true)
      }
    }
    await ready(rest)
    checkWork(a,false)
    checkWork(b,true)
    assert.equal(navigation().pages.some(p=>p.project===a),false)
    assert.equal(s.unopened(a),false)
    assert.equal(state().feedback?.title,'Se retiró un documento sin guardar al perder el acceso.')
  })
}
test('a folder not opened yet keeps only what its remaining grants allow',async t=>{
  const {ready,access}=await restartedMac(t)
  await ready(access.map(row=>row.project===a?{...row,grants:['status','git'] as const}:row).map(row=>({...row,grants:[...row.grants]})))
  assert.equal(buffers.useBuffers.getState().all[buffers.bufferKey(a,'notes.md')],undefined)
  assert.equal(messages()[a+'/commit/title'],'Title')
  assert.equal(messages()[a+'/pr/42'],undefined)
  assert.equal(navigation().notes[a+'/pr/42'],undefined)
  assert.equal(navigation().pages.some(p=>p.project===a),false)
  checkWork(b,true)
})
test('a draft for an agent does not outlive its session while the folder is not opened',async t=>{
  const {snapshot,ready}=await setup(t)
  snapshot.projects[0].grants.push('output','agents')
  snapshot.terminals=[{id:'pty',project:a,startedAt:22,agent:'claude',agentRun:randomUUID(),busy:true,name:'Claude Code',known:true,
    since:22,state:'working',resumes:false,title:''}]
  await s.initialize(mac)
  await ready()
  const key=buffers.agentKey(snapshot.terminals[0])
  buffers.rememberText(key,'for that run')
  const access=snapshot.projects.map(p=>({project:p.id,grants:p.grants}))
  n.home('agents')
  n.pinAgent(n.here(),snapshot.terminals[0])
  assert.ok(n.here().preview)
  snapshot.projects=[folder(b)]
  snapshot.terminals=[]
  void s.reconnect()
  await ready(access)
  assert.equal(messages()[key],undefined)
  // The list of agents is not covered by one of a folder that is not open.
  assert.equal(n.here().home,'agents')
  assert.equal(n.here().preview,undefined)
})
test('removing a worktree from the phone does not keep its folder waiting for the Mac',async t=>{
  const {snapshot,ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  workIn(a)
  const job={project:b,at:1,kind:'removeWorktree',id:randomUUID(),removed:a}
  s.useLink.setState({jobs:[{...job,result:{id:job.id,status:'failed',message:'No'}}]})
  snapshot.projects=[folder(b)]
  await s.sync()
  checkWork(a,true)
  s.useLink.setState({jobs:[{...job,result:{id:job.id,status:'done',message:'Hecho'}}]})
  await s.sync()
  checkWork(a,false)
  assert.equal(s.unopened(a),false)
})

test('returning to the foreground cannot take over a connection opened in another window',async t=>{
  const {ready,calls}=await setup(t)
  await s.initialize(mac)
  await ready()
  wire.close(4009)
  for(const lock of [true,false]) {
    s.background(lock)
    s.foreground()
    if (lock) s.foreground(true)
    await setImmediate()
    assert.equal(state().status,'lost')
    assert.match(state().reason??'',/otra instancia/)
    assert.equal(calls.length,1)
  }
  await s.reconnect()
  await ready()
  assert.equal(calls.length,2)
})

test('temporary vault failure can be retried without forgetting the credential or bypassing the lock',async t=>{
  const {ready,calls}=await setup(t)
  preferences.usePreferences.setState({lock:true})
  const key='adar.receipts.'+mac.id
  blocked.add(key)
  await s.initialize(mac)
  assert.equal(state().status,'lost')
  assert.equal(state().identity?.id,mac.id)
  blocked.delete(key)
  await s.reconnect()
  assert.equal(state().status,'locked')
  assert.equal(calls.length,0)
  s.foreground(true)
  await ready()
})

for (const retry of ['reconnect','transport']) test('a '+retry+' during a pending receipt resumes checks without resending the operation',async t=>{
  const {ready,results,calls}=await setup(t)
  const id=randomUUID()
  await vault.keep('receipts.'+mac.id,[{id,project:a,kind:'commit',at:10}])
  results.push('running',...(retry==='transport'?['transport']:[]),'done')
  await s.initialize(mac)
  await ready()
  assert.equal(state().jobs[0]?.result?.status,'running')
  if (retry==='reconnect') {
    wire.close(1006)
    await s.reconnect()
    await ready()
  }
  for(const n of [260,450,810,1200,2600]) {
    t.mock.timers.tick(n)
    await setImmediate()
    if (state().jobs[0]?.result?.status==='done') break
  }
  assert.equal(state().jobs[0]?.result?.status,'done')
  assert.equal(calls.filter(route=>route==='result').length,retry==='transport'?3:2)
  assert.equal(calls.includes('act'),false)
  assert.deepEqual(JSON.parse(secrets.get('adar.receipts.'+mac.id)!),[])
})

for (const outcome of ['done','unknown','offline'] as const) test('an action that loses only its own request is checked by its id ('+outcome+')',async t=>{
  const {ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  const routes:string[]=[]
  let drop=()=>{}
  const other=wire.request
  wire.request=(route,body)=>{
    if (route==='snapshot') return other(route,body)
    routes.push(route)
    if (route==='act') return new Promise((_,reject)=>{drop=()=>reject({code:'CANCELLED'})})
    if (outcome==='offline') return Promise.reject({code:'OFFLINE'})
    return Promise.resolve(answer({id:JSON.parse(body).id,status:outcome,message:'Checked'}))
  }
  const operation=s.run(a,{kind:'newDraft'}).then(r=>r.status,e=>e instanceof Problem?e.code:String(e))
  await setImmediate()
  t.mock.timers.tick(20_000)
  assert.equal(state().status,'online')
  drop()
  assert.equal(await operation,outcome==='done'?'done':'UNKNOWN')
  assert.deepEqual(routes,['act','result'])
  assert.equal(state().jobs[0].result?.status,outcome==='done'?'done':'unknown')
  // Only when the Mac cannot be asked either has the connection been lost.
  assert.equal(state().status,outcome==='offline'?'lost':'online')
  if (outcome==='unknown') await assert.rejects(s.run(a,{kind:'newDraft'}),(e:unknown)=>e instanceof Problem && e.code==='BUSY')
  assert.equal(routes.filter(r=>r==='act').length,1)
})
test('a file deleted on the Mac is saved again at its own path, only while nothing is there',async t=>{
  const {ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  const path='src/a.ts',key=buffers.bufferKey(a,path)
  buffers.receiveFile(a,path,undefined,{version:'v1',text:'mac',bom:false,size:3})
  buffers.updateBuffer(key,{text:'mine'})
  const buffer=()=>buffers.useBuffers.getState().all[key]
  const code=(promise:Promise<unknown>)=>promise.then(()=>'',e=>e instanceof Problem?e.code:String(e))
  let there:string|undefined, folder=true
  const saved:Action[]=[]
  const other=wire.request
  wire.request=async(route,body)=>{
    if (route==='read') return there===undefined ? answer({code:'NOT_FOUND',message:'Ya no está disponible en el Mac.'},404) :
      answer({version:there,text:'back',bom:false,size:4})
    if (route!=='act') return other(route,body)
    const {id,action}=JSON.parse(body)
    saved.push(action)
    return answer(folder?{id,status:'done',version:'v9',message:'Guardado en el Mac.'}:{id,status:'failed',code:'NOT_FOUND',message:'Ya no está disponible en el Mac.'})
  }
  // The usual save never creates a file that somebody deleted.
  assert.equal(await code(saving.saveBuffer(buffer())),'NOT_FOUND')
  there='v2'
  assert.equal(await code(saving.saveBuffer(buffer(),true)),'CONFLICT')
  assert.equal(saved.length,0)
  there=undefined
  folder=false
  await assert.rejects(saving.saveBuffer(buffer(),true),/carpeta/)
  assert.equal(buffer().submitted,undefined)
  assert.equal(buffer().text,'mine')
  folder=true
  assert.equal(await saving.saveBuffer(buffer(),true),true)
  assert.deepEqual(saved.at(-1),{kind:'save',path,version:null,text:'mine'})
  assert.equal(buffer().version,'v9')
  assert.equal(buffer().original,'mine')
})
test('forget attempts to delete the credential even when the profile index cannot be read',async t=>{
  const {ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  blocked.add('adar.profiles')
  await assert.rejects(s.disconnect(true))
  assert.equal(state().data,undefined)
  assert.equal(state().identity,undefined)
  assert.equal(secrets.has('adar.secret.'+mac.id),false)
})

test('queued saves cannot restore local metadata or the old credential after Forget',async t=>{
  const {ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  const pending=vault.keep('receipts.'+mac.id,[{id:randomUUID(),project:a,kind:'commit',at:10}])
  await s.disconnect(true)
  await pending
  assert.deepEqual(await vault.profiles(),{last:null,list:[]})
  assert.deepEqual([...secrets.keys()],['adar.profiles'])
})

test('a failed credential deletion keeps the matching operation guards available for retry',async t=>{
  await setup(t)
  await vault.keep('receipts.'+mac.id,[{id:randomUUID(),project:a,kind:'commit',at:10}])
  blocked.add('adar.secret.'+mac.id)
  await assert.rejects(vault.forget(mac.id))
  assert.ok(secrets.has('adar.receipts.'+mac.id))
  blocked.clear()
  await vault.forget(mac.id)
  assert.deepEqual(await vault.profiles(),{last:null,list:[]})
})

test('a later pairing at the same address does not silently forget pending work or overwrite another identity',async t=>{
  await setup(t)
  const pending=[{id:randomUUID(),project:a,kind:'push',at:10}]
  await vault.keep('receipts.'+mac.id,pending)
  await vault.remember({...mac,id:'second'},{...credential,token:'c'.repeat(64)})
  assert.deepEqual((await vault.profiles()).list.map(v=>v.id),['second',mac.id])
  assert.deepEqual(JSON.parse(secrets.get('adar.receipts.'+mac.id)!),pending)
  await assert.rejects(vault.remember(mac,{...credential,token:'d'.repeat(64)}))
  assert.deepEqual(await vault.secret(mac.id),credential)
  await vault.last(mac.id)
  assert.equal((await vault.profiles()).last,mac.id)
})

const lockOf=()=>preferences.usePreferences.getState().lock
test('a display preference that cannot be read falls back alone and never closes the app',async t=>{
  await setup(t)
  await preferences.initializePreferences()
  const defaults=preferences.usePreferences.getState()
  await preferences.prefer({theme:'dark',scale:1.2,muted:[a]})
  const stored=JSON.parse(secrets.get('adar.preferences')!)
  for (const damage of [{theme:'sepia'},{font:999},{cursor:4},{alerts:{needs:'yes'}},{panelSizes:{gone:[0,1]}},{later:true}]) {
    secrets.set('adar.preferences',JSON.stringify({...stored,...damage}))
    await preferences.initializePreferences()
    const expected={...stored,...Object.fromEntries(Object.keys(damage).filter(key=>key!=='later')
      .map(key=>[key,defaults[key as keyof typeof defaults]]))}
    assert.deepEqual(preferences.usePreferences.getState(),expected)
  }
  assert.equal(lockOf(),false)
  // Storage that does not answer is another matter: it can be tried again.
  blocked.add('adar.preferences')
  await assert.rejects(preferences.initializePreferences())
  blocked.clear()
  await preferences.initializePreferences()
  assert.equal(preferences.usePreferences.getState().scale,1.2)
})
test('a local lock that cannot be read asks for authentication, and only its own value opens the app',async t=>{
  await setup(t)
  const start=async(display:string|undefined,lock:string|undefined)=>{
    secrets.delete('adar.preferences')
    secrets.delete('adar.localLock')
    if (display!==undefined) secrets.set('adar.preferences',display)
    if (lock!==undefined) secrets.set('adar.localLock',lock)
    await preferences.initializePreferences()
    return lockOf()
  }
  assert.equal(await start(undefined,undefined),false)
  // Before the lock had a value of its own it was one more preference.
  assert.equal(await start('{"lock":true}',undefined),true)
  assert.equal(await start('{"lock":false,"theme":"sepia"}',undefined),false)
  assert.equal(await start('{"lock":true}','false'),false)
  for (const damaged of ['{','{}','null','{"lock":"no"}']) {
    assert.equal(await start(damaged,undefined),true,damaged)
    assert.equal(await start(damaged,'false'),false,damaged)
    assert.equal(await start('{"lock":false}',damaged),true,damaged)
  }
  blocked.add('adar.localLock')
  await assert.rejects(preferences.initializePreferences())
})
test('damaged preferences and receipts do not silently disable the lock or the duplicate guard',async t=>{
  const {calls}=await setup(t)
  secrets.set('adar.preferences','{}')
  await preferences.initializePreferences()
  assert.equal(lockOf(),true)
  secrets.set('adar.receipts.'+mac.id,'{')
  await s.initialize(mac)
  assert.equal(state().status,'lost')
  assert.equal(calls.length,0)
})

test('a native preflight rejection stays local and leaves no unknown operation',async t=>{
  const {ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  const request=wire.request
  wire.request=async (route,body)=>{
    if (route==='act') throw {code:'INVALID'}
    return request(route,body)
  }
  await assert.rejects(s.run(a,{kind:'newDraft'}),{code:'INVALID'})
  assert.equal(state().jobs[0]?.result?.status,'failed')
  assert.equal(state().status,'online')
})

test('the mobile client never sends an operation without a durable receipt',async t=>{
  const {ready,calls}=await setup(t)
  await s.initialize(mac)
  await ready()
  blocked.add('adar.receipts.'+mac.id)
  await assert.rejects(s.run(a,{kind:'newDraft'}))
  assert.equal(calls.includes('act'),false)
  assert.equal(state().jobs[0]?.result?.status,'failed')
})

test('only a durable authentication preference changes the lock, even with concurrent layout saves',async t=>{
  await setup(t)
  blocked.add('adar.localLock')
  await assert.rejects(preferences.setLocalLock(true))
  assert.equal(preferences.usePreferences.getState().lock,false)
  blocked.clear()
  await Promise.all([preferences.setLocalLock(true),preferences.prefer({scale:1.1})])
  await preferences.initializePreferences()
  assert.equal(preferences.usePreferences.getState().lock,true)
  blocked.add('adar.localLock')
  await assert.rejects(preferences.setLocalLock(false))
  assert.equal(preferences.usePreferences.getState().lock,true)
})

test('a PIN result arriving before the system resumes the app unlocks this foreground once',async t=>{
  const {ready,calls}=await setup(t)
  await s.initialize(mac)
  await ready()
  s.background(true)
  s.foreground(true)
  assert.equal(state().status,'locked')
  assert.equal(calls.length,1)
  s.foreground()
  await ready()
  s.foreground()
  assert.equal(calls.length,2)
  s.background(true)
  s.foreground()
  assert.equal(state().status,'locked')
})
for (const reason of ['second background','expired proof']) test(reason+' invalidates early authentication',async t=>{
  const {ready,calls}=await setup(t)
  await s.initialize(mac)
  await ready()
  s.background(true)
  let clock=performance.now()
  t.mock.method(performance,'now',()=>clock)
  s.foreground(true)
  if (reason==='second background') s.background(true)
  else clock+=2001
  s.foreground()
  assert.equal(state().status,'locked')
  assert.equal(calls.length,1)
})
test('the project can disappear while a new action is waiting for secure storage',async t=>{
  const {ready,calls,snapshot}=await setup(t)
  await s.initialize(mac)
  await ready()
  let release!:()=>void
  const pause=new Promise<void>(r=>{release=r})
  paused.set('adar.receipts.'+mac.id,pause)
  const operation=s.run(a,{kind:'newDraft'})
  await setImmediate()
  snapshot.projects=[folder(b)]
  await s.sync()
  release()
  await assert.rejects(operation)
  assert.equal(calls.includes('act'),false)
  assert.equal(state().status,'online')
  await setImmediate()
  assert.deepEqual(JSON.parse(secrets.get('adar.receipts.'+mac.id)!),[])
})

test('Group writes wait for a valid profile, merge the latest values and stay on the original Mac',async t=>{
  await setup(t)
  const {arrange,initializeGroups,useGroups,closeLocal}=groups
  const load=initializeGroups(mac.id)
  assert.equal(await arrange(mac.id,()=>({closed:[b]})),false)
  await load
  const first=arrange(mac.id,()=>({aliases:{[a]:'Cobros'}}))
  const second=closeLocal(mac.id,a)
  await Promise.all([first,second])
  assert.deepEqual(useGroups.getState().closed,[a])
  assert.deepEqual(useGroups.getState().aliases,{[a]:'Cobros'})
  await initializeGroups('another')
  assert.equal(await closeLocal(mac.id,b),false)
  assert.equal(await arrange(mac.id,()=>({aliases:{[b]:'B'}})),false)
  assert.equal(secrets.has('adar.groups.another'),false)
  assert.deepEqual(useGroups.getState().aliases,{})
  await initializeGroups(mac.id)
  assert.deepEqual(useGroups.getState().aliases,{[a]:'Cobros'})
  blocked.add('adar.groups.mobile')
  await Promise.all([assert.rejects(closeLocal(mac.id,b)),assert.rejects(closeLocal(mac.id,a,false))])
  assert.deepEqual(useGroups.getState().closed,[a])
  await assert.rejects(initializeGroups(mac.id))
  assert.equal(await closeLocal(mac.id,b),false)
  blocked.clear()
  const original=secrets.get('adar.groups.mobile')!
  // Damaged groups lose what cannot be read, never the way to the Mac.
  secrets.set('adar.groups.mobile',JSON.stringify({...JSON.parse(original),aliases:7}))
  await initializeGroups(mac.id)
  assert.deepEqual(useGroups.getState().closed,[a])
  assert.deepEqual(useGroups.getState().aliases,{})
  secrets.set('adar.groups.mobile','{')
  await initializeGroups(mac.id)
  assert.equal(useGroups.getState().device,mac.id)
  assert.deepEqual(useGroups.getState().closed,[])
  assert.equal(secrets.get('adar.groups.mobile'),'{')
  secrets.set('adar.groups.mobile',original)
  await initializeGroups(mac.id)
  assert.deepEqual(useGroups.getState().closed,[a])
})

test('Unassigning one repository never renames or recolors all ungrouped projects and preserves unseen group order',async t=>{
  await setup(t)
  const {assignGroup,changeGroup,initializeGroups,useGroups,displayProject,groupList}=groups
  await initializeGroups(mac.id)
  const team={id:'g',name:'Equipo',color:'moss',icon:'store'}
  const hidden='invisible'
  await changeGroup(mac.id,team,['g',hidden])
  await assignGroup(mac.id,team,[a],['g'])
  await changeGroup(mac.id,{...team,name:'Nueva'},['g'])
  await assignGroup(mac.id,team,[b],['g'])
  const project={...folder(a),color:'sea'}
  assert.equal(displayProject(useGroups.getState(),project).group,'Nueva')
  const none=groupList(useGroups.getState(),[],true).find(g=>!g.id)!
  await assignGroup(mac.id,none,[a],['g',''])
  await initializeGroups(mac.id)
  const values=useGroups.getState()
  assert.equal(values.groups.some(g=>!g.id),false)
  assert.deepEqual(values.order,['g','',hidden])
  const p=displayProject(values,{...project,groupId:'g',group:'Equipo'})
  assert.equal(p.group,'')
  assert.equal(p.color,'sea')
  assert.equal(displayProject(values,folder(b)).group,'Nueva')
  assert.equal(displayProject(values,{...folder(b),groupSession:true,groupId:'m'}).groupId,'m')
})

test('A pending init is checked once when the folder becomes a repository and is absent from the snapshot',async t=>{
  const {snapshot,calls}=await setup(t)
  const id=randomUUID()
  await vault.keep('receipts.'+mac.id,[{id,project:a,at:1,kind:'init'}])
  snapshot.projects=[folder(b)]
  void s.initialize(mac)
  await setImmediate()
  const old={project:a,grants:['status','git','edit']}
  wire.reply({type:'ready',v:VERSION,access:[old,{project:b,grants:['status','files','git','edit']}]})
  await setImmediate()
  assert.equal(state().jobs[0].result?.status,'done')
  assert.equal(calls.filter(v=>v==='result').length,1)
  assert.equal(calls.includes('act'),false)
  assert.deepEqual(state().data?.projects.map(p=>p.id),[b])
  assert.deepEqual(state().initGrants,[a,b])
  assert.deepEqual(JSON.parse(secrets.get('adar.receipts.mobile')!),[])
})

test('Group fetch retains successful rows and retries only reviewed failures or skipped projects',async t=>{
  const {snapshot,ready}=await setup(t)
  const c='manual',d='withoutRemote'
  snapshot.projects.push(folder(c),folder(d))
  await s.initialize(mac)
  await ready()
  const {fetchGroup,retryProjects,useFetches}=fetches
  const get=()=>useFetches.getState().batches.get('team')!
  const calls:string[]=[]
  let slow=false
  const drive={
    async inspect(p:string) { return p===d?null:p+'-stamp' },
    async fetch(p:string,stamp:string,started:(id:string)=>void) {
      assert.equal(stamp,p+'-stamp')
      started('job-'+p)
      calls.push(p)
      if (p===b && !slow) throw Error()
      if (p===c && !slow) {
        s.background(false)
        throw Error()
      }
      return {message:'Listo'}
    }
  }
  const projects=[a,b,c,d]
  await Promise.all([fetchGroup(mac.id,'team',projects,false,drive),fetchGroup(mac.id,'team',projects,false,drive)])
  assert.deepEqual(calls,[a,b,c])
  assert.deepEqual(get().rows.map(r=>r.status),['done','failed','unknown','skipped'])
  assert.deepEqual(retryProjects(get(),projects),[b,d])
  assert.deepEqual(retryProjects(get(),projects,b),[b])
  assert.deepEqual(retryProjects(get(),projects,a),[])
  s.foreground()
  await ready()
  assert.deepEqual(calls,[a,b,c])
  const id='job-'+c
  s.useLink.setState({jobs:[{id,project:c,kind:'fetch',at:10,result:{id,status:'done',message:'Checked'}}]})
  assert.deepEqual(get().rows.map(r=>r.status),['done','failed','done','skipped'])
  slow=true
  await fetchGroup(mac.id,'team',projects,true,drive)
  assert.deepEqual(calls,[a,b,c,b])
  assert.deepEqual(get().rows.map(r=>r.status),['done','done','done','empty'])
  await fetchGroup(mac.id,'second',[a],false,drive)
  assert.equal(get().rows.length,4)
  assert.equal(useFetches.getState().batches.get('second')?.rows.length,1)
  await s.disconnect()
  assert.equal(useFetches.getState().batches.size,0)
})

test('No request from a group continues after the Mac or connection changes during preflight',async t=>{
  const {ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  const calls:string[]=[]
  const run=fetches.fetchGroup(mac.id,'group',[a,b],false,{
    async inspect(project) {
      calls.push(project)
      s.background(false)
      s.foreground()
      await ready()
      return 'stamp'
    },
    async fetch() {calls.push('unexpected'); return {message:'Wrong Mac'}}
  })
  await run
  const get=()=>fetches.useFetches.getState().batches.get('group')!
  assert.deepEqual(calls,[a])
  assert.deepEqual(get().rows.map(r=>r.status),['skipped','skipped'])
  await fetches.fetchGroup(mac.id,'group',[a,b],true,{
    async inspect(project) {
      calls.push(project)
      await s.disconnect()
      return 'stamp'
    },
    async fetch() {calls.push('unexpected'); return {message:'Wrong Mac'}}
  })
  assert.deepEqual(calls,[a,a])
  assert.equal(get(),undefined)
})

test('A group fetch continues past a settled failure even with the generic UNKNOWN code and counts exclusions',async t=>{
  const {ready,snapshot}=await setup(t)
  const c='withoutGit',d='last',e='readFails'
  snapshot.projects.push({...folder(c),grants:['status']},folder(e),folder(d))
  await s.initialize(mac)
  await ready()
  const get=()=>fetches.useFetches.getState().batches.get('team')!
  const started:string[]=[]
  await fetches.fetchGroup(mac.id,'team',[a,b,c,e,d],false,{
    async inspect(p) {
      if (p===e) throw new Problem('UNKNOWN','No se pudo consultar.',400)
      return 'ok'
    },
    async fetch(p,_stamp,begin) {
      const id=randomUUID()
      begin(id)
      started.push(p)
      const error=new Problem('UNKNOWN','Git no pudo traer las referencias.',409)
      s.useLink.setState(state=>({jobs:[{project:p,at:1,kind:'fetch',id,result:{id,
        status:p===b?'failed':'done',code:p===b?'UNKNOWN':undefined,message:p===b?error.message:'Listo'}},...state.jobs]}))
      if (p===b) throw error
      return {message:'Listo'}
    }
  })
  assert.deepEqual(started,[a,b,d])
  assert.deepEqual(get().rows.map(r=>r.status),['done','failed','skipped','failed','done'])
  assert.match(get().rows[2].note,/acceso a Git/)
  snapshot.projects=snapshot.projects.filter(p=>p.id!==c)
  await s.sync()
  assert.deepEqual(get().rows.map(r=>r.project),[a,b,e,d])
})

test('duplicate names after mobile regrouping still identify their original Mac projects',()=>{
  const first={...folder(a),name:'api',groupId:'one',group:'Tienda'}
  const second={...folder(b),name:'api',groupId:'two',group:'Reservas'}
  const sameGroup={...groups.useGroups.getInitialState(),assigned:{[a]:'',[b]:''}}
  const [shop,travel]=groups.displayProjects(sameGroup,[first,second])
  assert.equal(projectLabel(shop),'api · Grupo Tienda (Mac) / main')
  assert.equal(projectLabel(travel),'api · Grupo Reservas (Mac) / main')
  assert.equal(first.location,undefined)
  assert.equal(second.location,undefined)
  assert.equal(first.group,'Tienda')
  assert.equal(groups.displayProjects(sameGroup,[first])[0].location,undefined)
  const alias={...sameGroup,aliases:{[a]:'Cobros',[b]:'Cobros'}}
  const [lhs,rhs]=groups.displayProjects(alias,[first,second])
  assert.notEqual(shortProject(lhs),shortProject(rhs))
})

test('identical allowed paths use only the shortest distinct project ID hint and keep their original parent',()=>{
  const first={...folder(a),name:'api',parent:'one',location:'ventas/api'}
  const second={...first,id:'aaaaaab'+'b'.repeat(25),parent:'two'}
  const state=groups.useGroups.getInitialState()
  const list=groups.displayProjects(state,[second,first])
  assert.deepEqual(list.map(r=>[r.parent,r.location]),[['two','ventas/api · aaaaaab'],['one','ventas/api · aaaaaaa']])
  assert.equal(shortProject(groups.displayProject(state,{...folder(a),name:'api',location:'· aaaaaa'})),'api · aaaaaa')
})

test('Assignments follow live Mac styles until customized, local groups are removable, and no change is sent to the Mac',async t=>{
  const {calls}=await setup(t)
  const {initializeGroups,assignGroup,displayProjects,useGroups,changeGroup,resetGroup,followMac}=groups
  await initializeGroups(mac.id)
  const group={id:'shop',name:'Tienda',color:'fern',icon:'folder'}
  const source={...folder(a),groupId:'shop',group:'Tienda nueva',color:'sea',groupIcon:'cloud'}
  const next=()=>displayProjects(useGroups.getState(),[source,folder(b)])[1]
  await assignGroup(mac.id,group,[b],['shop'])
  assert.equal(next().group,'Tienda nueva')
  assert.equal(next().groupIcon,'cloud')
  assert.equal(next().color,'sea')
  assert.equal(secrets.get('adar.groups.mobile')?.includes('Tienda'),false)
  await changeGroup(mac.id,group,['shop'])
  assert.equal(next().group,group.name)
  await followMac(mac.id,b)
  assert.equal(next().groupId,'')
  await assignGroup(mac.id,{...group,id:'local',local:true},[b],['shop'])
  assert.equal(next().groupId,'local')
  await resetGroup(mac.id,'local')
  assert.equal(next().groupId,'')
  assert.equal(useGroups.getState().groups.length,1)
  assert.deepEqual(calls,[])
})

test('Changing the active profile with a pending save never applies the former Mac’s group settings',async t=>{
  await setup(t)
  await groups.initializeGroups(mac.id)
  let resume!:()=>void
  paused.set('adar.groups.mobile',new Promise<void>(resolve=>{resume=resolve}))
  const pending=groups.closeLocal(mac.id,a)
  const other=groups.initializeGroups('second')
  assert.equal(groups.useGroups.getState().device,'')
  assert.equal(await groups.closeLocal(mac.id,b),false)
  resume()
  assert.equal(await pending,false)
  await other
  assert.deepEqual(groups.useGroups.getState().closed,[])
  assert.equal(groups.useGroups.getState().device,'second')
  assert.equal(secrets.has('adar.groups.second'),false)
  await groups.initializeGroups(mac.id)
  assert.deepEqual(groups.useGroups.getState().closed,[a])
})

test('Init leaves the signed-in user on the receipt without retaining the old folder or a draft',async t=>{
  const {ready,snapshot}=await setup(t)
  snapshot.projects[0].plain=true
  await s.initialize(mac)
  await ready()
  const id=randomUUID()
  n.home('projects')
  n.selectProject(a,'files')
  n.show({kind:'newProject',submitted:id,group:'discard'},a)
  buffers.rememberText('commit/'+a,'private')
  s.useLink.setState({jobs:[{project:a,at:1,kind:'init',id,result:{id,status:'done',message:'Checked',createdProject:b}}]})
  snapshot.projects=[folder(b)]
  await s.sync()
  assert.deepEqual(n.here(),{home:'projects',detail:{kind:'newProject',submitted:id}})
  assert.equal(navigation().pages.some(p=>p.project===a),false)
  assert.deepEqual(messages(),{})
  assert.equal(state().jobs[0].result?.status,'done')
  assert.equal(n.pop(),true)
  assert.deepEqual(n.here(),{home:'projects'})
})

function cleanupSetup() {
  const sha='1'.repeat(40)
  const ref=(name:string)=>({name,fullName:'refs/heads/'+name,sha,type:'branch' as const})
  const w={
    refs:{branches:[ref('main'),ref('fix'),ref('pre')],remotes:[]},
    remotes:[{name:'origin',pushUrl:'Destino local del Mac',endpoint:'1'.repeat(64),sameDestination:true}],
    remoteStamp:'remote',stamp:'stamp',keptBranches:[]
  } as unknown as Workspace
  const info:Data['cleanup']={base:'main',baseRefs:['refs/heads/main'],remoteName:'origin',protected:[],
    local:['pre','fix','main'].map(name=>({name,sha,isHead:name==='main',subject:'',merged:true,date:1,upstream:null,upstreamGone:false,unique:0})),
    remote:['fix','pre'].map(name=>({name,sha,merged:true,date:1,unique:0,subject:''}))}
  const review=clean.reviewCleanup(w,info,null)
  const first={key:'local:fix',scope:'local' as const,name:'fix',label:'fix',sha,loses:0}
  const second={...first,scope:'remote' as const,key:'remote:fix',label:'origin/fix'}
  const selected=[first,second]
  const calls:Action[]=[]
  const get=()=>clean.useCleanups.getState().byProject.get(a)!
  const driver={
    workspace:async()=>w,inspect:async()=>info,pulls:async()=>null,
    async submit(project:string,action:Action,stamp:string,started:(id:string)=>void):Promise<Result> {
      assert.equal(project,a)
      assert.equal(stamp,action.kind==='branch'?'stamp':'remote')
      const id=randomUUID()
      started(id)
      calls.push(action)
      if (action.kind==='deleteRemoteBranch' && calls.length===2) return {id,status:'failed',code:'INVALID_ARGUMENT',message:'No se puede publicar.'}
      if (action.kind==='deleteBranch') w.refs.branches=w.refs.branches.filter(r=>r.name!==action.branch)
      return {id,status:'done',message:'Hecho'}
    }
  }
  return {w,info,review,first,second,selected,calls,get,driver}
}
test('A partial cleanup survives navigation, retries only a rejected remote and restores a local branch at the same commit',async t=>{
  const {snapshot,ready}=await setup(t)
  snapshot.projects[0].grants.push('publish')
  await s.initialize(mac)
  await ready()
  const {review,selected,calls,get,driver,first}=cleanupSetup()
  await clean.executeCleanup(a,{review,selected},driver)
  n.selectProject(b)
  n.home('projects')
  assert.deepEqual(get().rows.map(r=>r.state),['deleted','failed'])
  await clean.executeCleanup(a,{retry:'local:fix'},driver)
  assert.equal(calls.length,2)
  await clean.executeCleanup(a,{retry:'remote:fix'},driver)
  assert.deepEqual(get().rows.map(r=>r.state),['deleted','deleted'])
  await clean.executeCleanup(a,{restore:'local:fix'},driver)
  assert.deepEqual(calls.map(c=>c.kind),['deleteBranch','deleteRemoteBranch','deleteRemoteBranch','branch'])
  assert.deepEqual(calls[3],{kind:'branch',from:first.sha,name:'fix',checkout:false})
  assert.deepEqual(get().rows.map(r=>r.state),['restored','deleted'])
  snapshot.projects[0].grants=['status']
  await s.sync()
  assert.deepEqual(get().rows.map(r=>r.state),['restored','deleted'])
  snapshot.projects.splice(0,1)
  await s.sync()
  assert.equal(get(),undefined)
})
test('Mobile cleanup refuses changed bases, newly protected branches, changed hidden destinations and still-tracked remotes',()=>{
  const {w,info,review,first,second}=cleanupSetup()
  const valid=()=>clean.cleanupCandidate(review,first,w,info,null)
  const validRemote=()=>clean.cleanupCandidate(review,second,w,info,null)
  assert.equal(valid().name,'fix')
  info.protected=['fix']
  assert.throws(valid)
  info.protected=null
  assert.throws(valid)
  info.protected=[]
  const was=w.refs.branches[0].sha
  w.refs.branches[0].sha='2'.repeat(40)
  assert.throws(valid)
  w.refs.branches[0].sha=was
  const row=validRemote()
  w.remotes[0].sameDestination=false
  assert.throws(validRemote)
  w.remotes[0].sameDestination=true
  const pre={...row,key:'remote:pre',name:'pre',environment:true}
  assert.deepEqual(clean.pairedRemotes([row,pre],new Set(['local:fix','local:pre']),w).map(r=>r.name),['fix'])
  w.refs.branches[1].upstream='origin/fix'
  assert.throws(validRemote)
  w.refs.branches[1].upstream=undefined
  w.remotes[0].endpoint='3'.repeat(64)
  assert.throws(validRemote)
  assert.throws(valid)
})
test('A disconnect between cleanup steps reconciles the submitted receipt without submitting the rest',async t=>{
  const {snapshot,ready}=await setup(t)
  snapshot.projects[0].grants.push('publish')
  await s.initialize(mac)
  await ready()
  const {review,selected,calls,get,driver}=cleanupSetup()
  const id=randomUUID()
  await clean.executeCleanup(a,{review,selected},{...driver,async submit(_,action,_stamp,started) {
    started(id)
    calls.push(action)
    s.background(false)
    throw new Problem('OFFLINE','Sin conexión')
  }})
  assert.deepEqual(get().rows.map(r=>r.state),['unknown','skipped'])
  s.foreground()
  await ready()
  s.useLink.setState({jobs:[{id,project:a,kind:'deleteBranch',at:10,result:{id,status:'done',message:'Comprobado'}}]})
  assert.deepEqual(get().rows.map(r=>r.state),['deleted','skipped'])
  assert.equal(calls.length,1)
  await s.disconnect()
  assert.equal(get(),undefined)
})

test('A receipt that is missing on the phone never becomes a retry, even during restore',async t=>{
  const {ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  const {review,first,get,driver}=cleanupSetup()
  const submit=async (_project:string,_action:Action,_stamp:string,started:(id:string)=>void):Promise<Result>=>{
    started(randomUUID())
    throw new Problem('NETWORK','Enlace interrumpido')
  }
  await clean.executeCleanup(a,{review,selected:[first]},{...driver,submit})
  assert.equal(get().rows[0].state,'unknown')
  assert.equal(clean.retryRemoval(get().rows[0]),false)
  const id=get().rows[0].receipt!
  s.useLink.setState({jobs:[{id,project:a,kind:'deleteBranch',at:10,result:{id,status:'done',message:'Comprobado'}}]})
  get().rows.forEach(row=>assert.equal(row.state,'deleted'))
  const restore={...driver,submit,workspace:async()=>({...await driver.workspace(),refs:{...(await driver.workspace()).refs,branches:[]}})}
  await clean.executeCleanup(a,{restore:first.key},restore)
  assert.equal(get().rows[0].state,'unknown')
  assert.equal(get().rows[0].restoring,true)
  assert.equal(clean.canRestore(get().rows[0]),false)
})
test('A lost publish grant does not lose a local restore and cannot authorize a remote retry',async t=>{
  const {snapshot,ready}=await setup(t)
  snapshot.projects[0].grants.push('publish')
  await s.initialize(mac)
  await ready()
  const {review,selected,calls,get,driver,first,second}=cleanupSetup()
  await clean.executeCleanup(a,{review,selected},driver)
  snapshot.projects[0].grants=['status','git']
  await s.sync()
  await clean.executeCleanup(a,{retry:second.key},driver)
  assert.equal(calls.length,2)
  await clean.executeCleanup(a,{restore:first.key},driver)
  assert.equal(get().rows[0].state,'restored')
  assert.equal(calls[2].kind,'branch')
})
test('A changed branch is skipped individually. A network failure stops the batch until explicit confirmation',async t=>{
  const {ready}=await setup(t)
  await s.initialize(mac)
  await ready()
  const {review,info,first,calls,get,driver}=cleanupSetup()
  const pre={...first,key:'local:pre',name:'pre',label:'pre'}
  const selected=[first,pre]
  const valid=info.local[1].sha
  info.local[1].sha='e'.repeat(40)
  await clean.executeCleanup(a,{review,selected},driver)
  assert.deepEqual(get().rows.map(r=>r.state),['failed','deleted'])
  assert.equal(clean.retryRemoval(get().rows[0]),false)
  assert.equal(calls.length,1)
  clean.clearCleanup(a)
  info.local[1].sha=valid
  await clean.executeCleanup(a,{review,selected},{...driver,async pulls(){throw new Problem('NETWORK','No se pudo consultar')}})
  assert.deepEqual(get().rows.map(r=>r.state),['failed','skipped'])
  await clean.executeCleanup(a,{resume:[first.key,pre.key]},driver)
  assert.equal(calls.length,1)
  await clean.executeCleanup(a,{resume:[pre.key]},driver)
  assert.deepEqual(get().rows.map(r=>r.state),['failed','deleted'])
  assert.equal(calls.length,2)
})
