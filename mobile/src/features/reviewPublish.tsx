import { useState } from 'react'
import { View } from 'react-native'
import { accessHelp } from '../connection/permissions'
import { CheckCircle, Circle, Clock, GitMerge, MessageSquare, RefreshCw, ShieldAlert, TriangleAlert } from '../components/icons'
import type { ReviewEvent } from '@adar/core'
import type { Data } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { choose, confirm } from '../components/dialogs'
import { Banner, Button, Card, Dock, Empty, Hint, IconButton, Label, Row, Scroll, Section, TextBox, Title, fill, inset, row } from '../components/ui'
import { check, invalidate, notify, permitted, read, resolveChecked, run, useLink, useOnline, type Job } from '../connection/session'
import { useText } from '../stores/buffers'
import { here, pop, put, show, useFilter, useHeld, useNavigation } from '../stores/navigation'
import { useTheme } from '../theme'
import { join, short } from './git'
import { Notes, useNotes, type Service } from './reviewFiles'
import {
  account, codeOf, commentIds, destination, eventNames, isOpen, keyForPull, mergeReasons, methodNames, noteTitle, owner, provider,
  inspected, published, requestFor, reviewedPair, source, staleNote, type Attempt, type Method
} from './reviewModel'

function Interrupted({service,scope,attempt,job}:{service:Service;scope:string;attempt:Attempt;job?:Job}) {
  const {ref,review}=service
  const t=useTheme()
  const online=useOnline()
  const [busy,work]=useState(false)
  const {done,uncertain}=published(attempt,review)
  const state=job?.result?.status
  async function refresh() {
    work(true)
    try { if (job) await check(job);invalidate(ref.p.id) } finally { work(false) }
  }
  async function reconcile() {
    if (!job || !online || state!=='unknown') return
    const repo=await read(ref.p.id,{kind:'pulls'})
    const fresh=await read(ref.p.id,{kind:'review',number:ref.pr.number})
    if (!repo || keyForPull(ref.p,repo,ref.pr.number)!==scope || fresh.viewer!==review.viewer) {
      notify('The destination changed. Check the comments on the service.');return
    }
    const now=published(attempt,fresh)
    if (now.done.length!==done.length || now.done.some((c,i)=>c.id!==done[i].id)) { invalidate(ref.p.id);notify('There is new activity. Check the comments.');return }
    const choice=await choose('What did you see on the service?',[
      {label:'The whole review arrived',value:'done',note:'Take the summary and the notes sent out of the pending ones.'},
      {label:now.done.length?'Only the identified comments arrived':'I checked that nothing was published',value:'partial',note:'Keep the rest to look at it, without publishing anything now.'},
      {label:'Keep checking',value:'cancel'}
    ],destination(ref))
    if (choice!=='done' && choice!=='partial') return
    if (useNavigation.getState().attempts[scope]!==attempt) return
    work(true)
    try {
      put('attempts',scope,{...attempt,verified:now.done.map(c=>c.id)})
      await resolveChecked(job,choice==='done'?'done':now.done.length?'partial':'none')
    } finally {work(false)}
  }
  return <>
    <Title title="Publication unconfirmed" subtitle={join(provider(ref.repo),codeOf(ref.repo,ref.pr.number))}
      end={<IconButton icon={RefreshCw} label="Check the result" disabled={!online || busy} onPress={refresh}/>}/>
    <Scroll style={{gap:10}}>
      <Hint style={inset}>{destination(ref)}</Hint>
      {review.headSha!==attempt.head && <Banner title={'Changes arrived. Check the comments on commit '+short(attempt.head)+' on the service.'}/>}
      <Section title={'Identified on the service · '+done.length} />
      {done.map((n,i)=><Row key={i} title={n.body} note={noteTitle(n)} icon={CheckCircle} color={t.good}/>)}
      <Section title="Unconfirmed" />
      <Row title={eventNames[attempt.event]} note={attempt.body || 'No summary'} icon={Clock}/>
      {uncertain.map((n,i)=><Row key={i} title={n.body} note={noteTitle(n)} icon={MessageSquare}/>)}
      <Hint style={inset}>Compare the messages with your account’s activity. A pending reply or an edit made elsewhere can take a while to show. Adar does not send it again.</Hint>
      <Button variant="link" onPress={()=>show({kind:'web',url:ref.pr.url},ref.p.id)}>Open on {provider(ref.repo)}</Button>
    </Scroll>
    <Dock><Button onPress={pop} style={fill}>Leave pending</Button>
      <Button style={fill} variant="main" disabled={!online || busy} onPress={state==='unknown'?reconcile:refresh}>
        {state==='unknown'?'I checked it':'Check'}
      </Button></Dock>
  </>
}

export function SubmitReview({service}:{service:Service}) {
  const {ref,review}=service
  const {p,repo,pr}=ref
  const t=useTheme()
  const online=useOnline()
  const scope=keyForPull(p,repo,pr.number)
  const [body,edit]=useText(scope+'/summary')
  const verdictKey=scope+'/verdict/'+reviewedPair(pr,review)
  const [choice,select]=useFilter(verdictKey,'comment')
  const event:ReviewEvent=choice==='approve'||choice==='request-changes'?choice:'comment'
  const [busy,work]=useState(false)
  const notes=useNotes(scope)
  const attempt=useNavigation(s=>s.attempts[scope])
  const jobs=useLink(s=>s.jobs)
  const job=attempt && jobs.find(j=>j.id===attempt.id)
  const previous=jobs.find(j=>j.project===p.id && j.kind==='review' && (!j.result || ['running','unknown'].includes(j.result.status)))
  const inspection=useNavigation(s=>s.inspections[scope])
  const needsReview=event!=='comment' && !inspected(inspection,pr,review)
  const stale=notes.some(n=>staleNote(n,pr,review))
  const enabled=permitted(p,'publish','files') && !!repo.viewer && isOpen(pr) && !review.pendingOnService
  const ready=enabled && !needsReview && !stale && review.features.events.includes(event) && (!pr.viewerIsAuthor || event==='comment')
    && (!!body.trim() || (event==='comment' && !!notes.length) || event==='approve')
  const sequential=repo.provider==='bitbucket-cloud' || repo.provider==='azure'
  async function submit() {
    if (!ready || busy || previous || !online) return
    const page=here()
    if (!await confirm('Publish review',destination(ref)+'\n'+source(pr)+' → '+pr.baseRef+' · '+short(review.headSha)+
      '\n'+eventNames[event]+' · '+pluralize(notes.length,'pending comment')+'\n'+body+
      (sequential?'\nComments are published one by one.':'')+'\nIt will be visible to anyone with access to this repository.','Publish review')) return
    const current=useNavigation.getState()
    if (page!==here() || (current.notes[scope] && current.notes[scope]!==notes) ||
        (event!=='comment' && !inspected(current.inspections[scope],pr,review))) return
    work(true)
    try {
      const result=await run(p.id,{kind:'review',...requestFor(ref,review),
        action:{kind:'submit',event,commit:review.headSha,body,comments:notes}},undefined,id=>{
          put('attempts',scope,{id,body,comments:notes,event,verdictKey,head:review.headSha,number:pr.number,base:pr.baseRef,
            baseSha:review.baseSha || null,before:commentIds(review)})
        })
      notify(result.message)
      if (here()===page) pop()
    } finally { work(false) }
  }
  if (attempt && !busy && job?.result?.status!=='failed' && job?.result?.status!=='done')
    return <Interrupted service={service} scope={scope} attempt={attempt} job={job}/>
  return <>
    <Title title="Publish review" subtitle={join(codeOf(repo,pr.number),pr.title)}/>
    <Scroll style={{gap:10,paddingTop:12}}>
      {needsReview && <Banner title={'Review '+short(review.headSha)+' and mark the version as reviewed in Files before giving a verdict.'}
        action={<Button small onPress={()=>show({kind:'review',number:pr.number,scope,section:'files'},p.id,undefined,true)}>Back to the diff</Button>}/>}
      <View style={[inset,{gap:10}]}>
        <Hint>Destination <Label size={14}>{owner(repo)+' '+codeOf(repo,pr.number)}</Label></Hint>
        <Hint>Account <Label size={14}>{account(repo)+' · the Mac’s'}</Label></Hint>
        <Hint>Visible to anyone with access to {repo.name}.</Hint>
        <Card>{review.features.events.map(option=>{
          const blocked=option!=='comment' && pr.viewerIsAuthor
          return <Row key={option} radio selected={event===option} title={eventNames[option]} onPress={()=>select(option)} disabled={blocked || busy}
            icon={event===option?CheckCircle:Circle} color={event===option?t.accent:t.text}
            note={blocked?'It is your own pull request.':option==='comment'?'Without approving or requesting changes.':undefined} end={<View/>}/>
        })}</Card>
        <TextBox multiline maxLength={60_000} value={body} onChangeText={edit} editable={!busy} placeholder="Review summary"
          style={{minHeight:108}} accessibilityLabel="Review summary"/>
        {event==='request-changes' && !body.trim() && <Hint>To request changes, explain in the summary what needs fixing.</Hint>}
      </View>
      {stale && <Banner title="There are notes from another version. Go back to the diff and add them to the latest commit before publishing."/>}
      {review.pendingOnService && <Banner title="There is another pending review on the service. Finish it there before publishing."/>}
      {!enabled && !review.pendingOnService && <Banner icon={ShieldAlert} title={!permitted(p,'publish','files')
        ? accessHelp(['publish','files'],p) : !isOpen(pr) ? 'The pull request is no longer open.' : 'Check the connection between the Mac and your service.'}/>}
      {sequential && <Banner title="This service publishes comments one by one, before the verdict."/>}
      <Notes scope={scope} head={review.headSha} locked={busy} service={service}/>
      <Hint style={inset}>Replies in threads are published separately and are not repeated with this review.</Hint>
    </Scroll>
    <Dock><Button style={fill} variant="main" busy={busy} onPress={submit} disabled={!ready || !online || !!previous}>Publish review</Button></Dock>
  </>
}
export function MergeReview({service,checks}:{service:Service;checks?:Data['checks']}) {
  const {ref,review}=service
  const {p,pr,repo}=ref
  const t=useTheme()
  const scope=keyForPull(p,repo,pr.number)
  const online=useOnline()
  const [method,chooseMethod]=useHeld<Method|undefined>('method',repo.mergeMethods[0])
  const [busy,work]=useState(false)
  const [merged,done]=useState(false)
  const unresolved=review.threads.filter(t=>!t.resolved && !t.outdated)
  const reasons=mergeReasons(ref,checks)
  const jobs=useLink(s=>s.jobs)
  const pending=jobs.find(j=>j.project===p.id && j.kind==='mergePull' && (!j.result || ['running','unknown'].includes(j.result.status)))
  const target=pr.baseRef
  const inspection=useNavigation(s=>s.inspections[scope])
  const reviewed=inspected(inspection,pr,review)
  const ok=reviewed && permitted(p,'publish','files') && !reasons.length && method && repo.mergeMethods.includes(method) && !!repo.viewer
  const options=async()=>{
    const pick=await choose('Merge method',repo.mergeMethods.map(m=>({label:methodNames[m],value:m,checked:m===method})),destination(ref))
    if (pick) chooseMethod(pick)
  }
  async function submit() {
    if (!ok || !online || busy || pending || !method) return
    const page=here()
    if (!await confirm('Merge into '+target,destination(ref)+'\n'+source(pr)+' → '+target+' · '+methodNames[method]+'\n'+review.headSha+
      (unresolved.length?'\nOpen threads · '+unresolved.length:'')+(repo.deleteBranchOnMerge?'\nThe service may delete the source branch when merging.':'')+
      '\nThe Mac will check this commit again when it asks for the merge.','Merge into '+target,true)) return
    if (here()!==page || !inspected(useNavigation.getState().inspections[scope],pr,review)) return
    work(true)
    try {
      await run(p.id,{kind:'mergePull',...requestFor(ref,review),method})
      done(true)
    } finally {work(false)}
  }
  return <>
    <Title title={'Merge '+codeOf(repo,pr.number)} subtitle={join(provider(repo),pr.title)}/>
    {merged || pr.state==='merged'?<Empty icon={GitMerge} title={'Merged into '+target} note={join(short(review.headSha),provider(repo))}>
      <Button onPress={()=>show({kind:'refs',section:'worktrees'},p.id)}>Review and clean up worktrees</Button>
      <Button variant="link" onPress={pop}>Back</Button>
    </Empty>:<>
      <Scroll style={{gap:10,paddingTop:12}}>
        <Card style={{marginHorizontal:16}}>
          <Row title="From" note={source(pr)+' · '+owner(repo)}/>
          <Row title="Commit to be merged" note={<Label mono size={13} selectable>{review.headSha}</Label>}/>
          <Row title="Latest commit reviewed here" note={inspection?.head || 'Not checked'}/>
          <Row title="On" note={pr.baseRef+' · '+provider(repo)}/>
          <Row title="Method" note={method?methodNames[method]:'Not available'} onPress={options}/>
          <Row title="Account" note={account(repo)}/>
        </Card>
        {!reviewed && <Banner title="Go back to the diff and mark this version as reviewed in Files before merging."/>}
        {reasons.map(reason=><Banner key={reason} icon={TriangleAlert} title={reason}/>)}
        {!!unresolved.length && <Row icon={MessageSquare} color={t.warn} title={'Open threads · '+unresolved.length} note="View conversation"
          onPress={()=>show({kind:'review',scope,number:pr.number,section:'threads'},p.id,undefined,true)}/>}
        <Hint style={inset}>If another commit arrives, go back to the diff and review the new version before merging.</Hint>
        {repo.deleteBranchOnMerge && <Banner title="The service may delete the source branch automatically."/>}
      </Scroll>
      <Dock>
        <Button style={fill} onPress={()=>show({kind:'review',scope,number:pr.number,section:'files'},p.id,undefined,true)}>Back to the diff</Button>
        <Button style={fill} busy={busy} variant="main" disabled={!ok || !online || !!pending} onPress={submit}>{'Merge into '+target}</Button>
      </Dock>
    </>}
  </>
}
