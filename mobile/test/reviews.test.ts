import assert from 'node:assert/strict'
import test from 'node:test'
import type { Data, MobileTerminal, Project } from '@adar/mobile-protocol'
import { action, responses } from '@adar/mobile-protocol'
import { agentKey, composerKey, rememberText, restrictBuffers, useBuffers } from '../src/stores/buffers'
import { eligibleAgent, finishAgentDraft, forgetEndedHandoffs, forgetReference, launchedAgent, offerMessage, promptText, trackAgentDraft } from '../src/stores/workMessages'
import { currentSource, includedNotes, workPair, type WorkMessage } from '../src/features/reviewModel'
import { finishPublication, here, markReview, pop, put, resetNavigation, restrictNavigation, selectReviewSection, show, trackPublication, useNavigation } from '../src/stores/navigation'
import { hosting } from '@adar/mobile-protocol/test/hosting'
import {
  activityOf, agentMessage, linksForCommit, codeOf, commentIds, keyForPull, matches, mergeReasons, noun, privateKey, published, suggest, viewedState, retargeted, noteTarget, otherVersion, reference, inspected, inspectionBase, reviewedPair, requestFor, type Note, type Attempt
} from '../src/features/reviewModel'

const project={id:'one',branch:'feature/pagos',name:'api'} as Project
const base='1'.repeat(40)
const head='2'.repeat(40)
test('Back from a thread line restores the thread page and reply even after starting at a Files deep link',()=>{
  resetNavigation('reviews')
  const scope='one/pr/84', number=84
  show({kind:'review',scope,number,section:'files'},project.id)
  selectReviewSection(project.id,scope,number,'threads')
  rememberText(scope+'/thread/one','Usamos la misma clave')
  show({kind:'diff',pull:number,target:{kind:'compare',from:base,to:head,path:'src/receipts.ts'},reviewId:scope,line:1},project.id)
  assert.ok(pop())
  assert.deepEqual(here().detail,{kind:'review',scope,number,section:'threads'})
  assert.equal(useBuffers.getState().messages[scope+'/thread/one'],'Usamos la misma clave')
  assert.ok(pop())
  assert.equal(here().detail,undefined)
})
test('the graph links a commit to reviews with that precise head in the current repository',()=>{
  const {repo,pr}=hosting(head,base)
  assert.deepEqual(linksForCommit(repo,head).map(p=>p.number),[pr.number])
  assert.deepEqual(linksForCommit(repo,base),[])
  assert.deepEqual(linksForCommit(repo,head.slice(0,7)),[])
  assert.deepEqual(linksForCommit({...repo,pulls:[{...pr,headSha:''}]},''),[])
})
test('The inbox uses desktop participation, identity, author and request rules',()=>{
  const {repo,pr,review}=hosting(head,base)
  assert.ok(responses.pulls.safeParse(repo).success)
  assert.ok(responses.review.safeParse(review).success)
  assert.equal(activityOf(pr).relation,'requested')
  assert.equal(activityOf({...pr,viewerIsAuthor:true}).relation,'yours')
  assert.equal(activityOf({...pr,state:'merged'}).relation,null)
  pr.reviewRequested=false
  assert.equal(activityOf(pr).relation,null)
  assert.equal(activityOf(pr,undefined,true).relation,'following')
  const seen={head:base,at:pr.createdAt}
  assert.equal(activityOf(pr,seen,true).updated,true)
  const another={...repo,viewer:'unrelated'}
  const scope=keyForPull(project,repo,84)
  assert.notEqual(scope,keyForPull(project,another,84))
  assert.notEqual(scope,keyForPull(project,{...repo,owner:'Other'},84))
  assert.notEqual(privateKey(project),privateKey({...project,branch:'main'}))
})
test('Comment and merge previews are pinned to the provider, account and commit including shortened Bitbucket ids',()=>{
  const {repo,pr,review}=hosting(head,base,'bitbucket-cloud')
  const ref={p:project,repo,pr}
  assert.ok(matches(ref,review))
  pr.headSha=head.slice(0,12)
  assert.ok(matches(ref,review))
  assert.ok(!matches(ref,{...review,headSha:base}))
  assert.ok(!matches(ref,{...review,viewer:'another account'}))
  assert.equal(mergeReasons(ref,null).length,1)
  const checks={blocked:false,conflicts:false,reasons:[]}
  assert.deepEqual(mergeReasons(ref,checks),[])
  assert.ok(mergeReasons(ref,{...checks,blocked:true}).length)
  assert.ok(mergeReasons(ref,{...checks,conflicts:true}).length)
  assert.ok(mergeReasons({...ref,pr:{...pr,state:'draft'}},checks).length)
})
test('GitLab uses its own suggestion range and merge request wording',()=>{
  const {repo}=hosting(head,base,'gitlab')
  assert.equal(noun(repo),'merge request')
  assert.equal(codeOf(repo,12),'!12')
  assert.equal(suggest('gitlab',['1','2','3'],'new'),'```suggestion:-2+0\nnew\n```')
  assert.equal(suggest('github',['1'],'2\n3'),'```suggestion\n2\n3\n```')
})
test('Identify only new comments by this account on the same side, file, line and revision',()=>{
  const {review}=hosting(head,base)
  const t=review.threads[0]
  const note={id:'1',path:t.path,side:t.side,line:1,body:'My comment',commit:head}
  t.comments[0].viewerDidAuthor=true
  t.comments[0].body=note.body
  const other={...note,id:'2'}
  const attempt:Attempt={id:'test',number:84,base:'main',baseSha:base,before:commentIds(review),body:'ok',comments:[note,other],head,event:'comment'}
  assert.equal(published(attempt,review).done.length,0)
  t.comments.push({...t.comments[0],id:101,viewerDidAuthor:false})
  assert.equal(published(attempt,review).done.length,0)
  t.comments.push({...t.comments[0],id:102})
  assert.deepEqual(published(attempt,review),{done:[note],uncertain:[other]})
  t.writtenOn=base
  assert.equal(published(attempt,review).done.length,0)
  assert.match(agentMessage([note],'origin/main'),/src\/receipts\.ts:1 · My comment/)
})

// Until 2026-12-30 the mark kept the comparison it was made in, and another
// one on screen («Solo lo nuevo») was told as a change in the file itself.
test('a viewed file has changed only when its content differs, whatever is being compared',()=>{
  const {pr,review}=hosting(head,base)
  const seen={head,base:pr.baseRef,baseSha:base,at:pr.createdAt}
  const version={head,base:pr.baseRef,remote:true}
  assert.equal(viewedState(undefined,version,'viewed'),'viewed')
  assert.equal(viewedState(version,version,'unviewed'),'unviewed')
  assert.equal(viewedState(version,version,'changed'),'changed')
  assert.equal(viewedState(version,version,'viewed'),'viewed')
  const later={...version,head:'3'.repeat(40)}
  assert.equal(viewedState(version,later,'viewed',true),'changed')
  assert.equal(viewedState(version,later,'viewed',false),'viewed')
  // Not compared yet, or no longer possible: neither viewed nor changed.
  assert.equal(viewedState(version,later,'viewed'),'unviewed')
  const local={...version,remote:false}
  assert.equal(viewedState(local,local),'viewed')
  assert.equal(viewedState(local,{...local,head:later.head},undefined,true),'changed')
  assert.equal(viewedState(local,{...local,head:later.head}),'unviewed')
  assert.equal(viewedState(version,local),'unviewed')
  // Another target branch is another diff. It is to be seen, not a change,
  // and GitHub's own mark is still GitHub's to take away.
  assert.equal(viewedState(local,{...local,base:'release'},undefined,false),'unviewed')
  assert.equal(viewedState(version,{...version,base:'release'},'viewed'),'viewed')
  // The private review has no target branch: its base moves with every merge.
  const own={head,base:undefined,remote:false}
  assert.equal(viewedState(own,{...own}),'viewed')
  assert.ok(!retargeted(seen,pr,review))
  pr.baseRef='release'
  assert.ok(retargeted(seen,pr,review))
  assert.ok(retargeted(seen,{...pr,baseRef:'main'},{...review,baseSha:'5'.repeat(40)}))
})

test('A private draft keeps the exact revision and quote; its local stamp can never become a PR anchor',()=>{
  const note:Note={id:'n',path:'src/receipts.ts',line:9,side:'RIGHT',body:'Check',commit:head,quote:['const a = 1','\x1b[31m'],
    local:{target:{path:'src/receipts.ts',kind:'unstaged'},revision:'WORKTREE',white:false,context:10,version:'v',stamp:'s1'}}
  assert.deepEqual(noteTarget(note),note.local!.target)
  assert.equal(otherVersion(note,head,'s1'),false)
  assert.equal(otherVersion(note,head,'s2'),true)
  const text=agentMessage([note],'main')
  assert.match(text,/New · Working tree · diff v\n> const a = 1/)
  assert.ok(!text.includes('\x1b'))
  const provider:Note={...note,local:undefined,oldPath:'src/old.ts',from:base,side:'LEFT'}
  assert.deepEqual(noteTarget(provider),{path:note.path,kind:'compare',oldPath:'src/old.ts',from:base,to:head})
  assert.match(reference(provider),new RegExp('Old · '+base))
  assert.equal(otherVersion(provider,head),false)
  assert.equal(otherVersion(provider,base),true)
})
test('suggested replacements can delete the selected lines or include Markdown code fences',()=>{
  const inner='```js\nlet x\n```'
  assert.equal(suggest('gitlab',['one','two'],''),'```suggestion:-1+0\n```')
  assert.equal(suggest('github',['old'],inner),'````suggestion\n'+inner+'\n````')
})

test('only a marked comparison in Files can precede a verdict or merge on that same source and destination',()=>{
  const {pr,repo,review}=hosting(head,base)
  const target={pr,repo,p:project}
  const seen={head,base:pr.baseRef,baseSha:base,at:pr.createdAt}
  const read={...seen,comparison:reviewedPair(pr,review)}
  assert.ok(!inspected(seen,pr,review))
  assert.ok(!inspected(undefined,pr,review))
  assert.ok(inspected(read,pr,review))
  const next='3'.repeat(40)
  for(const change of [{baseRef:'release'},{headRef:'other'},{headFork:'fork/api'},{headSha:next}])
    assert.equal(inspected(read,{...pr,...change},review),false)
  assert.ok(!inspected(read,pr,{...review,headSha:next}))
  assert.ok(!inspected(read,pr,{...review,baseSha:next}))
  const request={...requestFor(target,review),kind:'mergePull',method:'merge'}
  assert.ok(action.safeParse(request).success)
  assert.ok(!action.safeParse({...request,headRef:undefined}).success)
})
test('reading a conversation cannot skip unreviewed commits or replace a reviewed pair, including after a retarget',()=>{
  resetNavigation()
  const {pr,repo,review}=hosting(head,base)
  const scope=keyForPull(project,repo,pr.number)
  const mark={head,base:pr.baseRef,baseSha:base,at:pr.createdAt}
  const next='3'.repeat(40)
  const changed={...pr,headSha:next}
  const updated={...review,headSha:next}
  const inspection=()=>useNavigation.getState().inspections[scope]
  markReview(scope,mark)
  assert.equal(inspectionBase(inspection(),changed,updated),null)
  markReview(scope,{...mark,comparison:reviewedPair(pr,review)})
  assert.equal(inspectionBase(inspection(),pr,review),null)
  markReview(scope,{...mark,head:next})
  assert.equal(useNavigation.getState().seen[scope]?.head,next)
  assert.equal(inspectionBase(inspection(),changed,updated),head)
  assert.equal(inspected(inspection(),changed,updated),false)
  for (const edit of [{baseRef:'release'},{headRef:'other'},{headFork:'fork/api'}])
    assert.equal(inspectionBase(inspection(),{...changed,...edit},updated),null)
  assert.equal(inspectionBase(inspection(),changed,{...updated,baseSha:head}),null)
  restrictNavigation({changed:new Set(['one']),files:new Set(['one']),output:new Set(),agents:new Set(),removed:new Set()})
  assert.equal(inspection(),undefined)
})
test('a verdict is specific to its comparison and clears only after that complete review is confirmed',()=>{
  resetNavigation()
  const {pr,repo,review}=hosting(head,base)
  const scope=keyForPull(project,repo,pr.number)
  const verdictKey=scope+'/verdict/'+reviewedPair(pr,review)
  const attempt:Attempt={id:'a',number:84,base:'main',baseSha:base,before:[],body:'',comments:[],head,event:'approve',verdictKey}
  put('filters',verdictKey,'approve')
  const next=scope+'/verdict/'+reviewedPair(pr,{...review,baseSha:'3'.repeat(40)})
  put('filters',next,'request-changes')
  for (const status of ['failed','unknown','done'] as const) {
    put('attempts',scope,attempt)
    finishPublication('one',{id:'a',status,message:''})
    assert.equal(useNavigation.getState().filters[verdictKey],status==='done'?undefined:'approve')
    assert.equal(useNavigation.getState().filters[next],'request-changes')
  }
})
test('on reconnect a confirmed reply or creation clears the original fields without touching a later edit',()=>{
  resetNavigation()
  const key='one/pr/provider/reply'
  const finish=(id:string,status:'done'|'unknown'|'failed',code?:string)=>finishPublication('one',{id,status,code,message:''})
  rememberText(key,'a')
  trackPublication(key,'1',{[key]:'a'})
  finish('1','unknown')
  assert.equal(useBuffers.getState().messages[key],'a')
  assert.equal(useNavigation.getState().publications[key].id,'1')
  finishPublication('another',{id:'1',status:'done',message:''})
  assert.equal(useBuffers.getState().messages[key],'a')
  finish('1','done')
  assert.equal(useBuffers.getState().messages[key],undefined)
  assert.equal(useNavigation.getState().publications[key],undefined)
  for (const [id,status] of [['2','failed'],['3','done']] as const) {
    rememberText(key,'b')
    trackPublication(key,id,{[key]:'b'})
    finish(id,status,status==='done'?'PARTIAL':undefined)
    assert.equal(useBuffers.getState().messages[key],'b')
    assert.equal(useNavigation.getState().publications[key],undefined)
  }
  trackPublication(key,'4',{[key]:'b',[key+'/body']:'a'})
  rememberText(key+'/body','later')
  finish('4','done')
  assert.equal(useBuffers.getState().messages[key],'b')
  assert.equal(useBuffers.getState().messages[key+'/body'],'later')
})
test('settling a review clears only identified notes on partial success even if its screen closed',()=>{
  const scope='one/pr/84'
  function start() {
    resetNavigation()
    const published:Note={id:'a',path:'x',side:'RIGHT',line:1,body:'Please fix this'}
    const pending:Note={...published,id:'b',line:2}
    const changed:Note={...published,id:'c',line:3}
    const attempt:Attempt={id:'job',number:84,base:'main',baseSha:base,before:[],body:'ok',comments:[published,pending,changed],verified:['a'],head,event:'comment'}
    put('attempts',scope,attempt)
    put('notes',scope,[published,pending,{...changed,body:'New comment'}])
    rememberText(scope+'/summary','ok')
  }
  const done={id:'job',status:'done' as const,message:'Saved'}
  start()
  finishPublication('one',{...done,status:'running'})
  assert.equal(useNavigation.getState().attempts[scope]?.id,'job')
  finishPublication('one',{...done,code:'PARTIAL'})
  assert.deepEqual(useNavigation.getState().notes[scope].map(n=>n.id),['b','c'])
  assert.equal(useNavigation.getState().attempts[scope],undefined)
  assert.equal(useBuffers.getState().messages[scope+'/summary'],'ok')
  start()
  finishPublication('one',done)
  assert.deepEqual(useNavigation.getState().notes[scope].map(n=>n.id),['c'])
  assert.equal(useBuffers.getState().messages[scope+'/summary'],undefined)
  start()
  trackPublication(scope+'/reply','reply',{[scope+'/reply']:'reply'})
  restrictNavigation({changed:new Set(['one']),files:new Set(['one']),output:new Set(),agents:new Set(),removed:new Set()})
  finishPublication('one',done)
  const {notes,attempts,publications}=useNavigation.getState()
  assert.deepEqual([notes,attempts,publications],[{},{},{}])
})

const session={project:'one',id:'codex-one',agent:'codex',agentRun:'first',startedAt:10} as MobileTerminal
function privateMessage() {
  restrictBuffers([])
  resetNavigation()
  const scope=privateKey(project)
  const note:Note={id:'a',path:'x',side:'RIGHT',line:1,body:'Pendiente'}
  const message=agentMessage([note],'main')
  const draft='\n'+message
  const notes=[note]
  const work:WorkMessage={scope,notes,head,base,tip:head,previous:undefined,message,draft}
  put('notes',scope,notes)
  put('sources',scope,work)
  rememberText(scope+'/message',draft)
  offerMessage(session,message,work)
  return work
}
test('Terminar pins the working snapshot, branch, left-out files, base and tip independently of the since filter',()=>{
  const range={head,base,tip:head,branch:'feat',baseRef:'main',uncommittedLeftOut:0} as Data['work']
  const version=workPair('p',range)
  assert.equal(version,workPair('p',{...range,since:base}))
  assert.notEqual(version,workPair('q',range))
  for (const change of [{head:base},{base:head},{tip:base},{branch:null},{baseRef:'other'},{uncommittedLeftOut:1001}])
    assert.notEqual(version,workPair('p',{...range,...change}))
})
test('the first snapshot after launching a recipient must match exactly the Mac receipt',()=>{
  const result={id:'open',status:'done' as const,message:'',session:session.id,startedAt:session.startedAt,agentRun:session.agentRun}
  assert.ok(launchedAgent(session,result,'codex'))
  for (const change of [{agentRun:undefined},{agentRun:'next'},{startedAt:11},{id:'s'},{agent:'claude'}])
    assert.ok(!launchedAgent({...session,...change},result,'codex'))
  assert.ok(!launchedAgent(undefined,result,'codex'))
  assert.ok(!launchedAgent(session,{...result,agentRun:undefined},'codex'))
})
test('preview and terminal use the same normalized prompt and enforce the final length',()=>{
  assert.deepEqual(promptText(' uno\tdos\r\n\ntres '),{value:'uno dos · tres',problem:''})
  assert.ok(promptText('x\n'.repeat(5500)).problem)
  assert.ok(promptText('x'.repeat(20001)).problem)
  assert.equal(promptText('x'.repeat(20000)).problem,'')
  assert.ok(promptText('foo\x1b').problem)
  assert.ok(promptText('/exit').problem)
})
test('an edited private message leaves omitted notes pending, replaces its own block, and preserves references around it',()=>{
  const work=privateMessage()
  const key=agentKey(session)+'/reference'
  const [first]=work.notes
  const second={...first,id:'b',side:'LEFT' as const,body:'Valor $&\nsegunda línea'}
  const message=agentMessage([second],'main')
  const notes=[first,second]
  put('notes',work.scope,notes)
  rememberText(key,'a.ts:1\n'+work.message)
  offerMessage(session,'b.ts:2')
  offerMessage(session,message,{...work,notes,message})
  offerMessage(session,'c.ts:3')
  const reference='a.ts:1\n'+message+'\nb.ts:2\nc.ts:3'
  assert.equal(useBuffers.getState().messages[key],reference)
  trackAgentDraft(session,'op',reference)
  finishAgentDraft('one',{id:'op',message:'',status:'done'})
  assert.deepEqual(useNavigation.getState().notes[work.scope].map(n=>n.prepared),[undefined,true])
  assert.equal(includedNotes({notes:[second,{...second,id:'c'}],message}).size,1)
  assert.equal(includedNotes({notes,message:message+' changed'}).size,0)
})
test('a detached worktree retains private notes but a different branch or project has a separate notebook',()=>{
  const detached={...project,branch:null,sha:head}
  assert.equal(privateKey(detached),privateKey({...detached,sha:base}))
  assert.notEqual(privateKey(detached),privateKey({...detached,branch:'@detached'}))
  assert.notEqual(privateKey(detached),privateKey({...detached,id:'another'}))
})
test('an edit is tied to the notes and range behind it, and a new process in the same terminal never inherits a prepared message',()=>{
  const next={...session,agentRun:'second'}
  const peer={...session,id:'codex-two'}
  assert.equal(eligibleAgent([next,peer],'one',agentKey(session)),undefined)
  assert.equal(eligibleAgent([session,peer],'other',agentKey(session)),undefined)
  assert.equal(eligibleAgent([peer,session],'one',agentKey(session)),session)
  const work=privateMessage()
  assert.ok(currentSource(work,{...work,notes:[...work.notes]}))
  for (const change of [{base:head},{head:base},{tip:base},{notes:[]},{notes:[{...work.notes[0],body:'New'}]}])
    assert.ok(!currentSource(work,{...work,...change}))
  forgetEndedHandoffs([next,peer])
  assert.deepEqual(useNavigation.getState().handoffs,{})
  assert.equal(useBuffers.getState().messages[work.scope+'/message'],work.draft)
  assert.equal(useNavigation.getState().work[work.scope],undefined)
})
test('a private review stays pending until the Mac confirms the prepared terminal text, including after a reconnect',()=>{
  const work=privateMessage()
  offerMessage(session,work.message,work)
  const key=agentKey(session)
  assert.equal(useBuffers.getState().messages[key+'/reference'],work.message)
  trackAgentDraft(session,'op',work.message)
  const result={id:'op',message:'',status:'done' as const}
  finishAgentDraft('one',{...result,status:'unknown'})
  assert.equal(useNavigation.getState().notes[work.scope][0].prepared,undefined)
  assert.equal(useBuffers.getState().messages[work.scope+'/message'],work.draft)
  assert.equal(useNavigation.getState().work[work.scope],undefined)
  finishAgentDraft('one',result)
  assert.equal(useNavigation.getState().notes[work.scope][0].prepared,true)
  assert.equal(useNavigation.getState().handoffs[composerKey(session)],undefined)
  assert.equal(useBuffers.getState().messages[key+'/reference'],undefined)
  assert.equal(useBuffers.getState().messages[work.scope+'/message'],undefined)
  assert.deepEqual(useNavigation.getState().work[work.scope],{head,tip:head})
  finishAgentDraft('one',result)
  assert.equal(useNavigation.getState().notes[work.scope].length,1)
})
test('a reference goes in by itself only where the agent was already there, and discarding it keeps the notes in the review',()=>{
  const work=privateMessage()
  const target=composerKey(session)
  const arrival=()=>useNavigation.getState().filters[target]
  offerMessage(session,work.message,work)
  assert.equal(arrival(),'add')
  offerMessage(session,'a.ts:1',undefined,true)
  assert.equal(arrival(),'')
  trackAgentDraft(session,'op',work.message)
  forgetReference(session)
  assert.equal(useBuffers.getState().messages[agentKey(session)+'/reference'],undefined)
  assert.equal(useNavigation.getState().handoffs[target],undefined)
  finishAgentDraft('one',{id:'op',message:'',status:'done'})
  assert.equal(useNavigation.getState().notes[work.scope][0].prepared,undefined)
  assert.equal(useBuffers.getState().messages[work.scope+'/message'],work.draft)
})
test('unrelated, rejected, edited and revoked deliveries cannot discard more recent private text or move the review marker backwards',()=>{
  const work=privateMessage()
  const result={id:'op',message:'',status:'done' as const}
  trackAgentDraft(session,'op',work.message)
  finishAgentDraft('one',{...result,status:'failed'})
  assert.equal(useNavigation.getState().notes[work.scope][0].prepared,undefined)
  trackAgentDraft(session,'op',work.message)
  rememberText(work.scope+'/message','Edited')
  put('work',work.scope,{head:base,tip:base})
  put('notes',work.scope,[{...work.notes[0],body:'New'}])
  finishAgentDraft('one',result)
  assert.equal(useNavigation.getState().notes[work.scope][0].prepared,undefined)
  assert.equal(useBuffers.getState().messages[work.scope+'/message'],'Edited')
  assert.deepEqual(useNavigation.getState().work[work.scope],{head:base,tip:base})
  privateMessage()
  trackAgentDraft(session,'op',work.message)
  restrictNavigation({changed:new Set(['one']),files:new Set(['one']),output:new Set(),agents:new Set(),removed:new Set()})
  restrictBuffers([])
  finishAgentDraft('one',result)
  const {handoffs,sources,agentDrafts,notes,work:markers}=useNavigation.getState()
  assert.deepEqual([handoffs,sources,agentDrafts,notes,markers],[{},{},{},{},{}])
})
