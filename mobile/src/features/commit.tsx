import { useEffect, useLayoutEffect, useState } from 'react'
import { View } from 'react-native'
import { ArrowDown, ArrowUp, CircleCheck, CloudDownload, GitBranch, GitFork, Info, PenLine } from '../components/icons'
import { actionStamp, required, type Action, type Project, type Workspace } from '@adar/mobile-protocol'
import { AccessNote, Banner, Button, Card, Dock, Empty, Hint, Label, Line, Options, Row, Scroll, Section, TextBox, Title, Toggle, fill, inset, row } from '../components/ui'
import { pluralize } from '@adar/core/plural'
import { LongList, type Piece } from '../components/sourceList'
import { choose, confirm, useReviewConfirm } from '../components/dialogs'
import { permitted, useLink, useOnline, useRead } from '../connection/session'
import { rejectedLease, syncJob, unsettled } from '../connection/receipts'
import { useBuffers, useText } from '../stores/buffers'
import { here, pop, rememberReview, selectProject, show, submitCommit, type Detail } from '../stores/navigation'
import { useTheme } from '../theme'
import { commitReview, commitState, rewriteScope, syncReview, syncState, fetchLabel, pullNames, pushReady, type CommitReview, type SyncReview } from './commitModel'
import { commitFiles, selectable } from './changeModel'
import { OutsideRow, askName, currentBranch, diffRows, git, join, locate, short, useWorkspace, Wait } from './git'
import { CommitProgress } from './progress'
import { PushOutcome, Range, confirmPush, useRange } from './publication'
import { provider } from './reviewModel'
import { projectLabel } from './projects'

type Form = Extract<Detail,{kind:'commitForm'}>
export function CommitForm({ p, form }: { p:Project; form:Form }) {
  const q = useWorkspace(p)
  if (!q.data || (!form.draft && q.isFetching)) return <Wait title="New commit" query={q} />
  return <Compose p={p} w={q.data} form={form} />
}
function Compose({p,w,form}:{p:Project;w:Workspace;form:Form}) {
  const amend = !!form.amend
  const merge = w.state === 'merge'
  const draft:CommitReview=form.draft??{...commitReview(p.id,w,amend),all:form.all}
  const {key,signoff=false,all:include=false}=draft
  const mayCommit=permitted(p,...required.commit)
  function save(changes:Partial<CommitReview>) {
    rememberReview(form,{...form,draft:{...draft,...changes}})
  }
  useLayoutEffect(()=>{ if (!form.draft) save({}) },[form])
  const text = useRead(p.id,{ kind:'reword',sha:draft.sha??'',history:w.history },mayCommit && amend && !!draft.sha && w.head.sha===draft.sha)
  const scope=amend && text.data ? rewriteScope({...text.data,rewritten:1}) : undefined
  const initial=amend ? text.data?.message : merge?w.step?.message:undefined
  const [title,setTitle] = useText(key + '/title')
  const [body,setBody] = useText(key + '/body')
  const [busy, setBusy] = useState(false)
  const online = useOnline()
  const t = useTheme()
  const paths = form.paths
  const { staged,unstaged,conflicted } = w.status
  const partial = staged.some(f => selectable(f) && unstaged.some(other => other.path === f.path))
  const all = !amend && w.state === 'none' && !paths && include
  const {moved,stale}=commitState(draft,p.id,w,amend,all || !!paths)
  const blocked = (w.state!=='none' && !merge) || (amend && (merge || !draft.sha)) || (partial && (all || !!paths)) || (!!paths && w.state !== 'none') || !!conflicted.length
  const {prepared,added,others,count} = commitFiles(w,all,paths)
  const identity = !!(w.identity.name && w.identity.email)
  const submitting=useLink(s=>s.jobs.find(j=>j.kind==='commit' && j.project===p.id &&
    (!j.result || j.result.status==='running' || j.result.status==='unknown')))
  const permittedCommit = !submitting && mayCommit && online && !stale && !!title.trim() && (count > 0 || amend || merge) && identity && !blocked &&
    (!amend || !!scope && !text.isError && !text.isFetching && text.data?.branch===w.head.branch)
  const request:Action={kind:'commit', message:title.trim() + (body.trim() ? '\n\n' + body.trim() : ''), amend, signoff, all,paths}
  const confirmCommit=useReviewConfirm(form,actionStamp(w,request),permittedCommit && !busy)
  useEffect(() => {
    if (!initial || !mayCommit || moved) return
    const saved = useBuffers.getState().messages
    if (saved[key + '/title'] !== undefined || saved[key + '/body'] !== undefined) return
    const [subject,...description] = initial.split('\n')
    setTitle(subject)
    setBody(description.join('\n').trim())
  },[initial,key,mayCommit,moved])
  async function commit(push:boolean) {
    if (!permittedCommit || busy) return
    const action = merge?'Continue the merge':amend ? 'Amend the last commit' : all ? 'Stage all and commit' : 'Commit'
    if ((merge || amend || all || paths || push) && !await confirmCommit(action, projectLabel(p) + '\n' + title +
      '\n' + pluralize(count,'file') + (scope ? '\n'+short(w.head.sha)+' · '+scope.note : '') +
      (push ? '\nYou can check where it pushes to afterwards.' : ''),action,amend,merge?<View style={inset}>
        {prepared.map(f=><Label key={f.path} mono size={14}>{f.path}</Label>)}
        <Hint style={{paddingVertical:8}}>Everything staged will be included and the merge will be completed on the Mac.</Hint>
      </View>:undefined)) return
    if (here().project!==p.id || here().detail!==form) return
    setBusy(true)
    let sent:string|undefined
    try {
      await git(p,w,request,{
        quiet:true,started:id=>{
          sent=id
          submitCommit(p.id,form,{id,key,title,body,push,before:w.head.sha,branch:w.head.branch})
        }
      })
    } catch (e) {
      // The submitted form and its receipt render the error inline.
      if (!sent || here().project!==p.id || here().detail?.kind!=='commitForm') throw e
    } finally { setBusy(false) }
  }
  if (submitting && mayCommit) return <CommitProgress p={p} job={submitting} title={submitting.id===form.submitted?title:undefined}/>
  // Each group opens its own diffs, one after another.
  const out=(side:boolean)=>others.filter(o=>o.prepared===side && selectable(o.file)).map(o=>o.file)
  const rows:Piece[]=[
    ...diffRows({p,files:prepared,target:f=>({kind:'staged',path:f.path})},'staged'),
    ...diffRows({p,files:added,target:f=>({kind:'unstaged',path:f.path})},'unstaged'),
    ...(others.length?[{key:'out',view:()=><Section title={'Left out · ' + others.length} />}]:[]),
    ...diffRows({p,files:out(true),target:f=>({kind:'staged',path:f.path})},'out/staged'),
    ...diffRows({p,files:out(false),target:f=>({kind:'unstaged',path:f.path})},'out/unstaged'),
    ...others.filter(o=>!selectable(o.file)).map(o=>({key:'mac/'+o.prepared+'/'+o.file.path,view:()=><OutsideRow {...o} />}))
  ]
  return <>
    <Title title={amend ? 'Amend commit' : merge ? 'Complete merge' : 'New commit'} subtitle={projectLabel(p)} />
    {!mayCommit && <AccessNote grant="git"/>}
    {form.failure && <Banner title={form.failure.cancelled?'Commit cancelled on the Mac. Your draft is still here.':form.failure.message}
      color={form.failure.cancelled?t.mid:t.bad} action={<Button small onPress={()=>rememberReview(form,{...form,failure:undefined})}>Close</Button>}/> }
    {!submitting && stale && <Banner title={moved ? 'The branch or the operation changed. Your draft is still here with the earlier version.' :
      'The project changed on the Mac. Review the files and the destination again.'}
      action={<Button small onPress={() => moved ? pop() : save(commitReview(p.id,w,amend))}>{moved?'Back':'Reviewed'}</Button>} />}
    {amend && !moved && text.isError && <Banner title="Could not read the original message." onPress={()=>text.refetch()}/>}
    <LongList id={key} top={14} rows={rows} header={<>
      <View style={[inset,{gap:11}]}>
        <TextBox editable={mayCommit && !moved} accessibilityLabel="Commit summary" placeholder="Commit summary" value={title} onChangeText={setTitle} />
        <TextBox editable={mayCommit && !moved} accessibilityLabel="Description" multiline placeholder="Description, if needed" value={body} onChangeText={setBody} style={{minHeight:78,maxHeight:210}} />
        {!amend && !merge && !paths && unstaged.some(selectable) &&
          <Options value={all?'all':'staged'} values={[['staged','Staged only'],['all','Include all']]} onChange={v => save({all:v==='all'})} />}
        {amend && <Hint color={t.warn}>This replaces {short(draft.sha)}. Its changes are kept together with what you add here.</Hint>}
        {!!scope?.published && <Banner title={scope.published}/>}
        {!!scope?.kept && <Hint>{scope.kept}</Hint>}
        {blocked && <Card><Row icon={Info} color={t.warn} title="Check Changes before continuing" note="Resolve conflicts or partly staged files. A merge must include the whole index."
          onPress={() => selectProject(p.id,'changes')} /></Card>}
      </View>
      <Section title={'In this commit · ' + count} />
      {!count && <Hint style={inset}>{amend ? 'Only the message will change.' : 'No files selected.'}</Hint>}
    </>} footer={<>
      {!!partial && <Hint style={inset}>Lines that are not staged will be left out of the commit.</Hint>}
      <Line />
      <Row icon={PenLine} title={identity ? w.identity.name : 'The local Git identity is missing'} note={w.identity.email || 'Set it up before committing'}
        onPress={() => show({kind:'repoSettings'},p.id)} />
      {mayCommit && !moved && <Toggle title="Sign off with Signed-off-by" note="Adds your name and email at the end of the message" value={signoff} change={v => save({signoff:v})} />}
      <Row title="Saved on the Mac" note={w.head.branch ?? 'Detached HEAD'} icon={GitBranch} />
      <Row title="When pushing" note={w.status.upstream ?? 'Choose destination'} icon={ArrowUp} />
    </>}/>
    <Dock style={{flexWrap:'wrap'}}>
      {permitted(p,'publish') && !!w.head.branch && <Button style={fill} onPress={() => commit(true)} disabled={!permittedCommit || busy}>Commit and push</Button>}
      <Button style={fill} variant="main" busy={busy} disabled={!permittedCommit} onPress={() => commit(false)}>{amend?'Amend':merge?'Continue the merge':all?'Commit all':'Commit'}</Button>
    </Dock>
  </>
}

export function Committed({ p,sha,subject }: {p:Project;sha:string;subject:string}) {
  const jobs = useLink(s => s.jobs)
  const commit = jobs.find(j => j.project === p.id && j.kind === 'commit' && j.result?.sha === sha)
  const push = commit && jobs.find(j => j.project === p.id && j.kind === 'push' && j.at >= commit.at &&
    (j.result?.sha??j.push?.sha)===sha)
  const unknown = push?.result?.status === 'unknown'
  const inFlight=push && (!push.result || push.result.status==='running')
  const published = push?.result?.status === 'done' && push.result.sha === sha
  const repo=useRead(p.id,{kind:'pulls'},!!published)
  const target=repo.data?.remote===push?.push?.remote?repo.data:null
  return <>
    <Title title="Commit result" subtitle={projectLabel(p)} />
    <Empty icon={CircleCheck} title={published ? 'Commit pushed' : inFlight?'Saved on the Mac · Push in progress': unknown ? 'Saved on the Mac · Push unconfirmed' : 'Saved on the Mac'}
      note={short(sha) + ' · ' + subject}>
      <Button icon={GitFork} onPress={() => locate(p,sha)}>View in the graph</Button>
      {published && target && <Button variant="main" onPress={()=>show({kind:'sync',mode:'push',submitted:push!.id},p.id)}>View push</Button>}
      {!published && !!p.branch && permitted(p,'publish') && <Button variant="main" onPress={() => show({kind:'sync',mode:'push',source:sha,submitted:unknown||inFlight?push?.id:undefined},p.id)}>
        {unknown ? 'Check result' : inFlight?'View progress':'Review push'}
      </Button>}
    </Empty>
  </>
}

type SyncDetail = Extract<Detail,{kind:'sync'}>
export function Synchronize({p,detail}:{p:Project;detail:SyncDetail}) {
  const q = useWorkspace(p)
  if (!q.data || (!detail.draft && q.isFetching)) return <Wait title="Sync" query={q} />
  return <SyncForm p={p} w={q.data} detail={detail} />
}
function SyncForm({p,w,detail}:{p:Project;w:Workspace;detail:SyncDetail}) {
  const t = useTheme()
  const ref = currentBranch(w)
  const upstream = w.status.upstream
  const state=syncState(w,detail.draft??syncReview(w,detail.mode))
  const {draft,stale,destination,remoteRef,force,selected,ambiguous,different,directions,same}=state
  const {mode,remote,target,track,pull,branch,prune}=draft
  function save(changes:Partial<SyncReview>) {
    rememberReview(detail,{...detail,draft:{...draft,...changes}})
  }
  useLayoutEffect(()=>{ if (detail.draft!==draft && !detail.submitted) save({}) },[detail,draft])
  const [busy,work] = useState(false)
  const online = useOnline()
  const jobs = useLink(s => s.jobs)
  const previous = syncJob(jobs,p.id,mode,remote,target)
  const pending = previous && unsettled(previous)
  const submitted=mode==='push' && (detail.submitted ? jobs.find(j=>j.id===detail.submitted && j.project===p.id && j.kind==='push') :
    pending && previous)
  const missing=required[mode].find(g=>!permitted(p,g))
  const who = useRead(p.id,{kind:'pulls'},mode === 'push' && !!selected && !different && !missing)
  const repo=!different && who.data?.remote===remote?who.data:null
  const differentBase = target !== branch && (target===repo?.defaultBranch || /^(?:main|master|develop|trunk|release|production|prod)$/i.test(target))
  const showRanges=mode!=='fetch' && !!ref && !!selected && !ambiguous && !submitted
  const incoming=useRange(p.id,ref?.sha,remoteRef?.sha,showRanges)
  const outgoing=useRange(p.id,remoteRef?.sha,ref?.sha,showRanges)
  const affects=!!incoming.count
  const checkRemote=mode==='push' && rejectedLease(jobs,p.id,remote,target,ref?.sha,remoteRef?.sha)
  const {mayForce,ready,trackOnly}=pushReady(state,checkRemote,affects,!!ref?.rewritten,incoming.more)
  const compared=!!outgoing.commits && !outgoing.page.isError && (!remoteRef || !!incoming.commits && !incoming.page.isError)
  const changed = detail.source && detail.source !== w.head.sha && mode === 'push'
  const allowed = !missing && !stale && !ambiguous && (mode === 'fetch' ? !!w.remotes.length : !!ref && w.state === 'none' && (mode === 'push' ?
    !!target && !!selected && !changed && compared && ready : !!selected && !!remoteRef && !ref.rewritten && compared && !(pull==='ff-only' && affects && !!outgoing.count)))
  const label = mode === 'push' ? (force ? 'Force push with lease' : same && trackOnly?'Set upstream': 'Push') : mode === 'fetch' ? 'Fetch' : 'Pull'
  const account=repo?.viewer ? 'Reviews on '+provider(repo)+' · '+repo.viewer : 'The Mac’s Git credentials'
  const note=join(directions?undefined:selected?.pushUrl,account)
  const request:Action=mode === 'push' ? {
    kind:'push', remote,branch,target,upstream:trackOnly,lease:force ? draft.lease : undefined
  } : mode === 'pull' ? {kind:'pull',mode:pull} : {kind:'fetch',remote:remote || undefined,prune}
  const confirmSync=useReviewConfirm(detail,actionStamp(w,request),allowed && online && !pending && !busy && !submitted)
  if (submitted && !missing) return <PushOutcome p={p} job={submitted} repo={submitted.push?.remote===remote?repo:null} review={()=>
    rememberReview(detail,{...detail,submitted:undefined,draft:{...draft,lease:undefined}})}/>
  async function submit() {
    if (busy || !allowed || !online || pending) return
    const description = mode === 'pull' ? destination + ' · ' + short(remoteRef?.sha) + ' → ' + branch + '\n' + pullNames[pull] + '\nIf there are new commits, you can review them before continuing. ' +
        (pull === 'rebase' ? 'Local commits will be rewritten.' : 'The working tree may change.') :
        (remote || 'All remotes') + (prune ? '\nStale tracking references will be removed.' : '')
    const accepted=mode==='push' ? await confirmPush(confirmSync,{p,branch,sha:ref!.sha,remoteSha:remoteRef?.sha,remote,target,
      directions,account:note,warn:differentBase,force,incoming,outgoing,track:trackOnly}) :
      await confirmSync(label+' in '+p.name,projectLabel(p)+'\n'+description,label,mode==='pull' && pull==='rebase')
    if (!accepted || here().project!==p.id || here().detail!==detail) return
    let sent:string|undefined
    work(true)
    try {
      const result = await git(p,w,request,mode==='push'?{
        quiet:true,started:id=>{
          sent=id
          rememberReview(detail,{...detail,submitted:id})
        }
      }:undefined)
      if (mode==='pull' && !result.conflicts?.length && here().project === p.id && here().detail===detail) pop()
    } catch(e) {
      const current=here().detail
      if (!sent || current?.kind!=='sync' || current.submitted!==sent) throw e
    } finally { work(false) }
  }
  async function chooseRemote() {
    const name = await choose('Remote', [
      ...(mode === 'fetch' ? [{value:'',label:'All remotes'}] : []),
      ...w.remotes.map(r => ({ value:r.name,label:r.name,note:mode === 'push'?r.pushUrl:r.fetchUrl,checked:r.name === remote }))
    ])
    if (name !== null) save({remote:name,lease:undefined})
  }
  return <>
    <Title title="Sync" subtitle={projectLabel(p)} />
    <Scroll style={{paddingTop:12}}>
      <View style={inset}><Options value={mode} values={[['fetch','Fetch'],['pull','Pull'],['push','Push']]} onChange={mode => save({mode,lease:undefined,...(mode==='push' && !remote ? syncReview(w,mode) : {})})} /></View>
      {missing && <AccessNote grant={missing}/>}
      {detail.source && mode==='push' && <Row icon={CircleCheck} title="Saved on the Mac" note={short(detail.source)}
        onPress={()=>locate(p,detail.source!)} />}
      {stale && !changed && <Banner title="The branches or remotes changed on the Mac. Review the source, the destination and the commits again."
        action={<Button small onPress={()=>save({stamp:w.remoteStamp,lease:undefined})}>Reviewed</Button>}/>}
      {pending && <Banner title={previous.result?.status === 'unknown' ? 'Unconfirmed' : 'In progress on the Mac'} onPress={() => show({kind:'activityResult'})}><Hint>View result</Hint></Banner>}
      {previous?.result?.status === 'failed' && !['PUSH_NOT_SENT','PUSH_MISSING'].includes(previous.result.code??'') &&
        !(previous.result.code==='HEAD_MOVED' && previous.push?.lease) && <Banner title={previous.result.message} />}
      {!w.remotes.length ? <Row title="Add a remote" note="This project has no remotes yet." onPress={() => show({kind:'refs',section:'remotes'},p.id)} /> :
        <>
          {mode !== 'fetch' && <Row icon={GitBranch} title={branch || 'Detached HEAD'} note={short(ref?.sha)} />}
          {mode !== 'pull' && <Row icon={CloudDownload} title={remote || (mode==='push'?'Choose a remote':'All remotes')} note={mode === 'push' && remote?note:selected?.fetchUrl} onPress={chooseRemote} />}
          {ambiguous && <Banner title={state.caseConflict?'Two remotes differ only in upper and lower case. Check their names on the Mac.':
            'The upstream or the destination matches another branch or remote. Check it on the Mac before syncing.'}/>}
          {mode === 'fetch' && <Hint style={inset}>{fetchLabel(w,selected)}</Hint>}
          {mode === 'fetch' && <Toggle title="Prune stale references" note="Removes from here the branches that are gone from the remote"
            value={prune} change={v => save({prune:v})} />}
          {mode === 'pull' && <>
            <Row icon={ArrowDown} title={upstream || 'No upstream'} note={!remoteRef ? 'Set the remote branch or fetch' : 'Bring into ' + branch} onPress={() => show({kind:'refs'},p.id)} />
            {ref?.rewritten && <Banner title="The local history was rewritten. Review the differences before pushing." />}
            {affects && !!outgoing.count && !ref?.rewritten && <Banner title="The branches have diverged. Review both lists and choose merge or rebase."/>}
            <View style={inset}><Options value={pull} values={[['ff-only','Fast-forward'],['merge','Merge'],['rebase','Rebase']]} onChange={pull=>save({pull})} />
              <Hint style={{paddingTop:8}}>{pullNames[pull]}</Hint></View>
          </>}
          {mode === 'push' && <>
            {!!changed && <Banner title="The branch no longer points to the commit you made. Review the difference before pushing.">
              {!!w.head.sha && <Button small onPress={()=>show({kind:'compare',from:detail.source!,to:w.head.sha!},p.id)}>Compare</Button>}
            </Banner>}
            {!!changed && !!w.head.sha && !!w.head.branch && <Button variant="link" onPress={async()=>{
              if (!await confirm('Review the new destination','You will go from '+short(detail.source)+' to '+w.head.branch+' · '+short(w.head.sha)+
                '. The commits of this branch will be included. You can choose what to push afterwards.','Review branch')) return
              rememberReview(detail,{...detail,source:w.head.sha!,draft:syncReview(w,'push')})
            }}>Review push of {w.head.branch}</Button>}
            {directions && <Banner title="Git pushes to a different address" details={<>
              <Hint>{directions.read}</Hint>
              <Hint>{directions.write}</Hint>
              <Hint>{directions.notice}</Hint>
            </>}/>}
            <Row icon={ArrowUp} title={destination || target || 'Choose branch'} disabled={!remote} note={!remote ? 'Choose the remote first' : ambiguous ? 'Check the destination' : remoteRef ? short(remoteRef.sha) : 'New branch, or no recent data'} onPress={async () => {
              const name = await askName('Push destination','Branch name on ' + remote,target,{mono:true})
              if (name) save({target:name,lease:undefined})
            }} />
            {differentBase && <Banner title="The destination branch has a different name and looks like a main branch." />}
            {!!destination && !ambiguous && upstream !== destination && <Toggle title="Set as upstream" note={upstream ? 'Replaces ' + upstream : 'Used for the next pull and push'}
              value={track} change={v => save({track:v})} />}
            {same && !trackOnly && <Banner title="The destination and the local branch point to the same commit." color={t.good} icon={CircleCheck}/>}
            {checkRemote?<Banner title="The remote branch changed. Fetch and compare again before pushing."
              action={permitted(p,'git')?<Button small onPress={()=>save({mode:'fetch',lease:undefined})}>Review fetch</Button>:undefined}/>:
              !different && !ambiguous && affects && !mayForce && <Banner title="The remote has commits your branch never had. Compare the changes and review Pull."/>}
            {mayForce && remoteRef && !stale && !missing && <Toggle title="Force push with lease" note="Review the commits that will leave the remote branch"
              value={force} change={v => save({lease:v?remoteRef.sha:undefined})} />}
          </>}
          {showRanges && !!ref && <>
            {!!remoteRef && remoteRef.sha !== ref.sha && <Button variant="link" onPress={() => show({kind:'compare',from:remoteRef.sha,to:ref.sha},p.id)}>Compare versions</Button>}
            {force && incoming.more && <Banner title="Before force pushing, load and review every remote commit affected."/>}
            {!!remoteRef && <Range key={ref.sha+'..'+remoteRef.sha} p={p} list={incoming} title={different?'In the local reference':mode === 'push' && force ? 'Remote commits affected' : 'On the remote'} />}
            <Range key={(remoteRef?.sha??'')+'..'+ref.sha} p={p} list={outgoing} title="On the Mac"/>
            <Hint style={inset}>{fetchLabel(w,selected)}. Use Fetch to update the references.</Hint>
          </>}
        </>}
    </Scroll>
    <Dock><Button style={fill} disabled={!allowed || !online || !!pending} busy={busy} variant={mode === 'push' && force ? 'danger' : 'main'} onPress={submit}>{label}</Button></Dock>
  </>
}
