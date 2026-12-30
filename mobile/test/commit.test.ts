import test from 'node:test'
import assert from 'node:assert/strict'
import { conflictingRemoteNames, overlapsRemote, remoteCaseClash } from '@adar/core/references'
import { actionStamp,needs,required,type Workspace } from '@adar/mobile-protocol'
import { commitKey, commitReview, commitState, rewriteScope, syncReview, syncState, trackedRemote, fetchLabel, pushReady, stepTitle, mergeModes, mergeSource, moveNote, pullNames, typedName } from '../src/features/commitModel'
import { commitFiles, fileMarks, lineCounts, localFiles, macReasons } from '../src/features/changeModel'
import { discardMessage, selectionFor } from '../src/features/diffModel'
import { intentFor, planMove as plan, settleMove, type History, type Movement } from '../src/features/historyModel'

import { finishCommit, here, pop, resetNavigation, selectProject, show, submitCommit, useNavigation } from '../src/stores/navigation'
import { clearSubmitted,rememberText,useBuffers } from '../src/stores/buffers'

const a='a'.repeat(40),b='b'.repeat(40),c='c'.repeat(40)
test('Merge always pins the commit and sends a ref only to Macs that accept one', () => {
  const ref = 'refs/heads/topic'
  assert.deepEqual(mergeSource(workspace(), a, ref), {from:a})
  assert.deepEqual(mergeSource({mergeRef:true}, a, ref), {from:a,ref})
  assert.deepEqual(mergeSource({mergeRef:true}, a), {from:a})
})

function workspace(branch='topic',sha=a,tracking=b):Workspace {
  const head={branch,sha,detached:false,unborn:false}
  return {
    stamp:'work',history:'refs',stagedStamp:'index',indexStamp:'entries',published:sha===tracking,remoteStamp:branch+sha+tracking,
    refs:{head,branches:[{name:branch,type:'branch',sha,fullName:'refs/heads/'+branch}],
      remotes:[{name:'origin/'+branch,type:'remote',remote:'origin',sha:tracking,fullName:'refs/remotes/origin/'+branch}],tags:[],stashes:[],submodules:[]},
    remotes:[{name:'origin',fetchUrl:'remote',pushUrl:'remote'}],
    status:{branch,upstream:'origin/'+branch,staged:[],unstaged:[],conflicted:[],ahead:1,behind:1},
    identity:{name:'Mobile',email:'mobile@example.com',scope:'local'}, head,keptBranches:[],state:'none'
  }
}

function planMove(w:Workspace,m:Movement) {
  const result=plan(w,m)
  if (!result) return
  return 'reason' in result?{reason:result.reason}:{action:result.action}
}

test('only the confirmed tip of the reviewed branch can be undone and redone, even after reconnect',()=>{
  const action=intentFor(workspace(),{kind:'commit',amend:true,message:'Ajuste'})!
  const sent:History={pending:{id:'original',action}}
  const made={id:'original',status:'done',message:'',branch:'topic',previous:a,sha:c,indexStamp:'entries'} as const
  for (const change of [{previous:b},{previous:undefined},{branch:'other'},{sha:a},{conflicts:['a']}])
    assert.equal(settleMove(sent,{...made,...change}).move,undefined)
  const {move}=settleMove(sent,made)
  assert.ok(move)
  const next=workspace('topic',c)
  assert.deepEqual(planMove(next,move)?.action,{kind:'reset',mode:'soft',sha:a,reversal:{indexStamp:'entries',unpublished:true}})
  assert.equal(planMove(workspace('topic',a),move),undefined)
  assert.equal(planMove(workspace('topic',b),move)?.reason,'moved')
  assert.equal(planMove({...next,published:true},move)?.reason,'published')
  assert.equal(planMove({...next,published:null},move)?.reason,'unknown')
  assert.equal(planMove({...next,indexStamp:'other'},move)?.reason,'changed')
  assert.equal(planMove(workspace('other',c),move),undefined)
  assert.equal(planMove({...next,state:'merge'},move),undefined)
  assert.equal(planMove(workspace('topic',c,c),move)?.reason,'published')
  const undo:History={move,pending:{id:'back',action:'reverse'}}
  assert.equal(settleMove(undo,made),undo)
  const receipt={...made,id:'back',previous:c,sha:a}
  assert.equal(settleMove(undo,{...receipt,status:'unknown'}),undo)
  assert.equal(settleMove(undo,{...receipt,status:'failed'}).move,move)
  const redo=settleMove(undo,receipt)
  assert.equal(settleMove(redo,receipt),redo)
  assert.deepEqual(planMove(workspace(),redo.move!)?.action,{kind:'reset',mode:'soft',sha:c,reversal:{indexStamp:'entries',unpublished:false}})
  assert.equal(planMove({...workspace(),indexStamp:'unstaged'},redo.move!)?.reason,'changed')
})

test('editing an earlier message uses the recreated head and preserves the index',()=>{
  const action=intentFor(workspace(),{kind:'reword',sha:b,message:'Otro título'})!
  const {move}=settleMove({pending:{id:'q',action}},{id:'q',status:'done',message:'',previous:a,sha:b,head:c,branch:'topic',indexStamp:'entries'})
  assert.equal(move?.after,c)
  const w=workspace('topic',c)
  w.status.staged=[{status:'modified',path:'x'}]
  assert.deepEqual(planMove(w,move!)?.action,{kind:'reset',mode:'soft',sha:a,reversal:{indexStamp:'entries',unpublished:true}})
})

test('never undo discarded edits, strip new staging or repeat a hard reset',()=>{
  const w=workspace()
  const mixed=intentFor(w,{kind:'reset',sha:c,mode:'mixed'})!
  const clean=intentFor(w,{kind:'reset',sha:c,mode:'hard'})!
  assert.equal(mixed.mode,'mixed')
  assert.equal(clean.mode,'keep')
  w.status.unstaged=[{status:'modified',path:'new'}]
  assert.equal(intentFor(w,{kind:'reset',sha:c,mode:'hard'}),null)
  w.status.staged=w.status.unstaged
  assert.equal(intentFor(w,{kind:'reset',sha:c,mode:'mixed'}),null)
  const next=workspace('topic',c)
  next.status.staged=w.status.staged
  for (const m of [clean,mixed]) assert.equal(planMove(next,{...m,after:c,done:false})?.reason,'index')
})

test('a checkout switches back by name only while both branch tips are intact and files are clean',()=>{
  const action=intentFor(workspace(),{kind:'checkout',branch:'other',expected:a})!
  const {move}=settleMove({pending:{id:'q',action}},{id:'q',status:'done',message:'',previous:a,sha:a,branch:'other'})
  const next=workspace('other',a)
  assert.equal(planMove(next,move!)?.reason,'branch')
  next.refs.branches.push(workspace().refs.branches[0])
  assert.deepEqual(planMove(next,move!)?.action,{kind:'checkout',branch:'topic',expected:a})
  next.status.unstaged=[{status:'added',path:'another'}]
  assert.equal(planMove(next,move!)?.reason,'dirty')
  next.refs.branches[1].sha=c
  assert.equal(planMove(next,move!)?.reason,'branch')
})

test('force is bound to the reviewed destination even after visiting a comparison',()=>{
  const w=workspace()
  const draft={...syncReview(w,'push'),lease:b}
  assert.equal(syncState(w,draft).force,true)
  for(const next of [workspace('topic',c),workspace('topic',a,c),workspace('main'),{...w,remoteStamp:'new url'}]){
    const current=syncState(next,draft)
    assert.equal(current.force,false)
    assert.equal(current.stale,true)
    assert.equal(current.draft.lease,undefined)
    const accepted=syncState(next,{...current.draft,stamp:next.remoteStamp})
    assert.equal(accepted.force,false)
    assert.equal(accepted.stale,false)
    assert.equal(accepted.destination,'origin/'+next.head.branch)
  }
  assert.equal(syncState(workspace('main'),{...draft,target:'custom'}).destination,'origin/main')
})

test('amend reviews keep original tags and publications in view and go stale after a fetch',()=>{
  const w=workspace(),review=commitReview('p',w,true)
  assert.equal(actionStamp(w,{kind:'commit',message:'Test',amend:true}),w.stamp)
  assert.equal(commitState(review,'p',{...w,stamp:'fetch'},true,false).stale,true)
  const scope=rewriteScope({editable:true,reason:null,isHead:false,branch:'topic',message:'one',rewritten:4,upstream:'origin/topic',
    remoteBranches:['other/name'],tags:['v1'],localBranches:['qa']})
  assert.match(scope.note,/4 commits/)
  assert.match(scope.note,/origin\/topic, other\/name/)
  assert.match(scope.note,/qa, v1/)
  assert.match(scope.note,/lease/)
})

test('normal, detached, amend and merge drafts follow only their own target',()=>{
  const w=workspace(),other=workspace('topic',b)
  const merge:Workspace={...w,state:'merge',step:{version:c,sha:b,subject:'Integrar',skippable:false,edit:false}}
  const review=commitReview('p',w,true)
  assert.equal(commitKey('p',w),commitKey('p',other))
  assert.notEqual(review.key,commitKey('p',other,true))
  assert.equal(commitState(review,'p',other,true,false).moved,true)
  assert.notEqual(commitKey('p',w),commitKey('p',merge))
  assert.notEqual(commitKey('p',merge),commitKey('p',{...merge,step:{...merge.step!,version:'again'}}))
  assert.notEqual(commitKey('p',{...w,head:{...w.head,branch:null}}),commitKey('p',{...other,head:{...other.head,branch:null}}))
  assert.equal(stepTitle(merge),'bbbbbbbb · Integrar')
})

test('an unrelated working file does not disable a staged commit or push, while a changed index does',()=>{
  const w=workspace(),review=commitReview('p',w)
  const current={...w,stamp:'edit'}
  assert.equal(commitState(review,'p',current,false,false).stale,false)
  assert.equal(commitState(review,'p',current,false,true).stale,true)
  assert.equal(commitState(review,'p',{...current,stagedStamp:'index2'},false,false).stale,true)
  const commit={kind:'commit',message:'Topic'} as const
  assert.equal(actionStamp(w,commit),w.stagedStamp)
  assert.equal(actionStamp(w,{...commit,paths:['path']}),w.stamp)
  assert.equal(actionStamp(w,{...commit,all:true}),w.stamp)
  assert.equal(actionStamp(w,{kind:'push',branch:'topic',target:'topic',remote:'origin',upstream:false}),w.remoteStamp)
})

test('a change of diff never converts an old line selection to a whole file operation',()=>{
  const selection={version:'v1',picked:{'0.5':true}}
  assert.deepEqual(selectionFor(selection,'v1'),{lost:false,picked:selection.picked})
  assert.deepEqual(selectionFor(selection,'v2'),{lost:true,picked:{}})
  assert.equal(selectionFor(undefined,'v2').lost,false)
  assert.match(discardMessage('New','untracked'),/borrará el archivo/)
  assert.match(discardMessage('Modified','modified'),/conservará lo preparado/)
  assert.match(discardMessage('Path','modified',2),/2 líneas/)
})

test('permissions cover reviewing, editing and publishing independently',()=>{
  assert.deepEqual(needs({kind:'stage',paths:['file']}),['git'])
  assert.deepEqual(needs({kind:'stage',paths:['file'],reviewed:{source:'unstaged',version:'version',context:3}}),['git','files'])
  assert.deepEqual(required.abort,['git','edit'])
  assert.deepEqual(required.discard,['git','files','edit'])
  assert.deepEqual(required.push,['publish'])
  assert.deepEqual(required.fetch,['git'])
  assert.deepEqual(required.pull,['git'])
  assert.deepEqual(required.commit,['git'])
})

test('a late successful receipt resolves the original form once and never submits a push',()=>{
  const w=workspace(), key=commitKey('p',w)
  resetNavigation()
  selectProject('p','changes')
  const form={kind:'commitForm',draft:commitReview('p',w)} as const
  show(form,'p')
  rememberText(key+'/title','Ajuste')
  submitCommit('p',form,{key,id:'request',before:a,branch:'topic',title:'Ajuste',body:'',push:true})
  const result={id:'request',status:'done',message:'Listo',sha:b} as const
  finishCommit('p',{...result,status:'unknown'})
  assert.equal(here().detail?.kind,'commitForm')
  assert.equal(useBuffers.getState().messages[key+'/title'],'Ajuste')
  finishCommit('p',result)
  assert.deepEqual(here().detail,{kind:'sync',source:b,mode:'push'})
  assert.equal(useBuffers.getState().messages[key+'/title'],undefined)
  pop()
  finishCommit('p',result)
  assert.deepEqual(here().detail,{kind:'committed',sha:b,subject:'Ajuste'})
  assert.equal(useNavigation.getState().committing.p,undefined)
})

test('receipts preserve a different draft and never navigate away from unrelated work',()=>{
  const w=workspace(),key=commitKey('p',w)
  resetNavigation()
  selectProject('p','changes')
  const form={kind:'commitForm',draft:commitReview('p',w)} as const
  show(form,'p')
  submitCommit('p',form,{key,id:'sent',before:a,branch:'topic',title:'First',body:'',push:true})
  selectProject('other','files')
  rememberText(key+'/title','Next')
  finishCommit('p',{id:'sent',status:'done',message:'done',sha:b})
  assert.equal(here().project,'other')
  assert.equal(useBuffers.getState().messages[key+'/title'],'Next')
})

test('a requested stop keeps the draft until the Mac says whether it was saved',()=>{
  const w=workspace(), key=commitKey('p',w)
  resetNavigation()
  selectProject('p','changes')
  const form={kind:'commitForm',draft:commitReview('p',w)} as const
  show(form,'p')
  rememberText(key+'/title','Conservar')
  submitCommit('p',form,{key,id:'request',before:a,branch:'topic',title:'Conservar',body:'',push:true})
  finishCommit('p',{id:'request',status:'running',code:'CANCEL_REQUESTED',message:'Pendiente'})
  assert.equal(useNavigation.getState().committing.p?.id,'request')
  finishCommit('p',{id:'request',status:'failed',code:'CANCELLED',message:'Cancelado'})
  assert.equal(useBuffers.getState().messages[key+'/title'],'Conservar')
  assert.deepEqual(here().detail,{...form,submitted:undefined,failure:{cancelled:true,message:'Cancelado'}})
  assert.equal(useNavigation.getState().committing.p,undefined)
})

test('a late response clears all unchanged fields together and lets an undone amend prefill its title',()=>{
  const key='mobile-form-test'
  const fields={[key+'/title']:'Cambiar',[key+'/body']:''}
  rememberText(key+'/title','Cambiar')
  rememberText(key+'/body','Nota posterior')
  assert.equal(clearSubmitted(fields),false)
  assert.equal(useBuffers.getState().messages[key+'/title'],'Cambiar')
  assert.equal(clearSubmitted({...fields,[key+'/body']:'Nota posterior'}),true)
  assert.equal(useBuffers.getState().messages[key+'/title'],undefined)
  assert.equal(clearSubmitted(fields),false)
  assert.equal(useBuffers.getState().messages[key+'/body'],undefined)
})

test('a remote containing a slash wins over a shorter prefix regardless of the listing order',()=>{
  const w=workspace('main')
  const remotes=['equipo','equipo/qa'].map(name=>({name,fetchUrl:'read',pushUrl:'read'}))
  w.status.upstream='equipo/qa/main'
  w.refs.remotes=[{name:w.status.upstream,remote:'equipo/qa',type:'remote',sha:b,fullName:'refs/remotes/'+w.status.upstream}]
  for (const order of [remotes,[...remotes].reverse()]) {
    w.remotes=order
    assert.equal(trackedRemote(w)?.name,'equipo/qa')
    const draft=syncReview(w,'push')
    assert.deepEqual([draft.remote,draft.target],['equipo/qa','main'])
    const ok=syncState(w,{...draft,lease:b})
    assert.equal(ok.remoteRef?.remote,'equipo/qa')
    assert.equal(ok.force,true)
    const crossed=syncState(w,{...draft,remote:'equipo',target:'qa/main',lease:b})
    assert.equal(crossed.ambiguous,true)
    assert.equal(crossed.remoteRef,undefined)
    assert.equal(crossed.force,false)
    assert.equal(pushReady(crossed,false,false,false,false).ready,false)
    const pull=syncState(w,{...draft,mode:'pull',remote:'equipo',target:'other'})
    assert.equal(pull.remoteRef?.remote,'equipo/qa')
  }
  const gone=syncReview({...w,refs:{...w.refs,remotes:[]}},'push')
  assert.deepEqual([gone.remote,gone.target],['equipo/qa','main'])
  const ambiguous={...w,ambiguousUpstream:true}
  assert.equal(trackedRemote(ambiguous),undefined)
  const draft=syncReview(ambiguous,'push')
  assert.equal(draft.remote,'')
  assert.equal(syncState(ambiguous,draft).ambiguous,true)
  assert.equal(syncState(ambiguous,{...draft,remote:'equipo/qa',target:'main'}).ambiguous,true)
  assert.equal(syncState(ambiguous,{...draft,remote:'equipo/qa',target:'new'}).ambiguous,false)
  assert.equal(syncState(ambiguous,syncReview(w,'push')).stale,true)
})

test('different push and fetch URLs never qualify as up to date, tracking-only or safe for force',()=>{
  for (const remoteTip of [a,b]) {
    const w=workspace('main',a,remoteTip)
    const draft={...syncReview(w,'push'),lease:remoteTip}
    w.remotes[0].sameDestination=false // Redacted URLs can look identical.
    const state=syncState(w,draft)
    assert.equal(state.different,true)
    assert.equal(state.same,false)
    assert.equal(state.force,false)
    assert.deepEqual(pushReady(state,false,remoteTip!==a,true,true),{mayForce:false,ready:true,trackOnly:false})
    w.remotes[0].sameDestination=true
    const ordinary=syncState(w,draft)
    assert.equal(ordinary.same,remoteTip===a)
    assert.equal(pushReady(ordinary,false,remoteTip!==a,true,true).ready,false)
    assert.equal(pushReady(ordinary,false,remoteTip!==a,true,false).ready,remoteTip!==a)
  }
})

test('push separates the two addresses even if privacy hides their difference on screen',()=>{
  const w=workspace()
  const r=w.remotes[0]
  r.sameDestination=false
  r.fetchUrl=r.pushUrl='Destino local del Mac'
  const current=syncReview(w,'push')
  const hidden=syncState(w,current)
  assert.equal(hidden.directions?.read,'Lectura · Destino local del Mac')
  assert.equal(hidden.directions?.write,'Escritura · Destino local del Mac')
  assert.match(hidden.directions!.notice,/Comprueba el destino en el Mac/)
  r.fetchUrl='https://git.example.test/public/project.git'
  r.pushUrl='git@git.example.test:team/project.git'
  const different=syncState(w,current)
  assert.equal(different.directions?.read,'Lectura · '+r.fetchUrl)
  assert.equal(different.directions?.write,'Escritura · '+r.pushUrl)
  assert.match(different.directions!.notice,/referencia local/)
  for (const mode of ['fetch','pull'] as const) assert.equal(syncState(w,{...current,mode}).directions,undefined)
  r.pushUrl=r.fetchUrl
  r.sameDestination=true
  assert.equal(syncState(w,current).directions,undefined)
})

test('fetch labels come from the Mac and keep a fetch of all separate from one selected remote',()=>{
  const w=workspace()
  const origin=w.remotes[0]
  assert.match(fetchLabel(w,origin),/Sin fetch/)
  origin.lastFetch=1000
  assert.match(fetchLabel(w,origin),/origin/)
  assert.match(fetchLabel(w),/Sin fetch/)
  w.lastFetchAll=2000
  assert.match(fetchLabel(w,origin),/todos los remotos/)
  origin.lastFetch=3000
  assert.match(fetchLabel(w,origin),/origin/)
  assert.match(fetchLabel(w),/todos los remotos/)
})

test('conflicting remote spelling blocks only affected selections and fetch-all',()=>{
  const names=['Team/qa','team/dev','origin','Origin','mirror','mirror2']
  assert.deepEqual([...conflictingRemoteNames(names)],names.slice(0,4))
  assert.equal(overlapsRemote('team','Team/qa'),true)
  assert.equal(overlapsRemote('team','team/qa'),true)
  assert.equal(remoteCaseClash('team','team/qa'),false)
  assert.equal(overlapsRemote('Team/mi-rama','Team/otra'),false)
  assert.equal(overlapsRemote('origin','original'),false)
  const w=workspace()
  w.remotes[0].caseConflict=true
  w.remotes.push({...w.remotes[0],name:'Origin'},{...w.remotes[0],name:'spare',caseConflict:false})
  const draft=syncReview(w,'fetch')
  for (const remote of ['origin','Origin','']) assert.equal(syncState(w,{...draft,remote}).caseConflict,true)
  assert.equal(syncState(w,{...draft,remote:'spare'}).caseConflict,false)
  assert.equal(syncState(w,{...draft,mode:'push',lease:b}).force,false)
})

test('what only the Mac can add is shown apart, never counted, and enters a commit only from its index',()=>{
  const w=workspace()
  w.status.staged=[{path:'both',status:'modified'},{path:'ready',status:'added'},{path:'module',status:'modified',macOnly:'submodule'}]
  w.status.unstaged=[{path:'both',status:'modified'},{path:'new',status:'untracked'},{path:'inside/',status:'untracked',macOnly:'repository'}]
  const names=(list:{file:{path:string}}[])=>list.map(e=>e.file.path)
  const one=localFiles(w,false)
  assert.deepEqual([names(one.rest),names(one.ready),one.count],[['both','new'],['ready'],3])
  assert.deepEqual(one.outside.map(e=>[e.file.path,e.prepared]),[['inside/',false],['module',true]])
  assert.deepEqual(names(localFiles(w,true).ready),['both','ready'])
  const paths=(list:{path:string}[])=>list.map(f=>f.path)
  const everything=commitFiles(w,true)
  assert.deepEqual([paths(everything.prepared),paths(everything.added),names(everything.others)],
    [['both','ready'],['both','new'],['module','inside/']])
  const index=commitFiles(w,false)
  assert.deepEqual([paths(index.prepared),index.added,index.count],[['both','ready','module'],[],3])
  assert.deepEqual(paths(commitFiles(w,false,['new']).added),['new'])
  assert.ok(Object.values(macReasons).every(Boolean))
})
test('a new file is marked A, and only the counts that the Mac sent are said',()=>{
  assert.deepEqual(fileMarks.untracked,fileMarks.added)
  assert.equal(lineCounts({}),'')
  assert.equal(lineCounts({additions:1,deletions:0}),'1 línea añadida')
  assert.equal(lineCounts({additions:6,deletions:2}),'6 líneas añadidas, 2 líneas quitadas')
  assert.equal(lineCounts({binary:true}),'binario')
})
test('moving a branch says what it leaves behind, wherever it was asked from',()=>{
  const from={name:'topic',sha:a}
  assert.equal(moveNote(from,{sha:b},1),'aaaaaaaa → bbbbbbbb\nSe perderá 1 commit que solo conserva esta rama.')
  assert.equal(moveNote(from,{name:'main',sha:b},2),'topic → main\naaaaaaaa → bbbbbbbb\nSe perderán 2 commits que solo conserva esta rama.')
  assert.match(moveNote(from,{sha:b},0),/Ningún commit/)
})
test('a typed name loses the spaces a keyboard leaves around it, and no option is told by its Git flag',()=>{
  assert.equal(typedName(' feature/pagos '),'feature/pagos')
  for (const empty of ['  ','',null,undefined]) assert.equal(typedName(empty),undefined)
  const words=[...mergeModes.flatMap(m=>[m.label,m.note]),...Object.values(pullNames)].join(' ')
  assert.doesNotMatch(words,/no-ff|ff-only|normal/)
})
