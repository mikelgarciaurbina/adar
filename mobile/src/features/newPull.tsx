import { useState } from 'react'
import { View } from 'react-native'
import { accessHelp } from '../connection/permissions'
import { ArrowRight, ArrowUp, ChevronDown, GitBranch, GitPullRequest } from '../components/icons'
import type { Project, Workspace } from '@adar/mobile-protocol'
import { choose, confirm } from '../components/dialogs'
import { Banner, Button, Card, Dock, Empty, Hint, Row, Scroll, Tag, Tap, TextBox, Title, Toggle, fill, inset, row } from '../components/ui'
import { permitted, useLink, useOnline, useRead } from '../connection/session'
import { matchesPending } from '../connection/receipts'
import { useText } from '../stores/buffers'
import { here, show, trackPublication, useFilter } from '../stores/navigation'
import { touch, useTheme } from '../theme'
import { Wait, commitCount, currentBranch, finder, git, join, short, useWorkspace } from './git'
import { account, codeOf, isOpen, keyForPull, noun, owner, provider, where, type Repository } from './reviewModel'
import { shortProject } from './projectModel'

export function NoProvider({p}:{p:Project}) {
  return <>
    <Title title="Reviews" subtitle={shortProject(p)}/>
    <Empty title="No service available" icon={GitPullRequest}
      note="In Adar on the Mac, check the remote and connect the GitHub, GitLab, Bitbucket or Azure DevOps account. The credentials stay there.">
      <Button icon={GitBranch} onPress={()=>show({kind:'refs',section:'remotes'},p.id)}>Review remotes</Button>
    </Empty>
  </>
}
export function NewPull({p}:{p:Project}) {
  const repo=useRead(p.id,{kind:'pulls'})
  const w=useWorkspace(p)
  if (repo.data===undefined || !w.data) return <Wait title="New pull request" query={w.data?repo:w}/>
  if (!repo.data) return <NoProvider p={p}/>
  return <Form key={keyForPull(p,repo.data,0)+w.data.head.branch} p={p} repo={repo.data} w={w.data}/>
}
function Form({p,repo,w}:{p:Project;repo:Repository;w:Workspace}) {
  const t=useTheme()
  const online=useOnline()
  const source=currentBranch(w)
  const head=source?.name
  const sha=source?.sha
  const remote=repo.remote
  const prefix=remote+'/'
  const candidates=w.refs.remotes.filter(r=>!r.isSymbolic && r.name.startsWith(prefix))
  const names=candidates.map(r=>r.name.slice(prefix.length)).filter(r=>r!==head)
  const key=keyForPull(p,repo,0)+'/'+head
  const [base,setBase]=useFilter(key+'/base',names.includes(repo.defaultBranch)?repo.defaultBranch:names[0])
  const destination=candidates.find(r=>r.name===prefix+base)
  const onService=candidates.find(r=>r.name===prefix+head)
  const published=!!source && onService?.sha===sha
  const duplicate=repo.pulls.find(pr=>isOpen(pr) && !pr.headFork && pr.baseRef===base && pr.headRef===head)
  const [mode,toggle]=useFilter(key+'/draft','ready')
  const draft=mode==='draft'
  const [busy,sending]=useState(false)
  const pending=useLink(s=>s.jobs.find(j=>matchesPending(j,p.id,'createPull')))
  const [custom,edit]=useText(key+'/title')
  const [body,description]=useText(key+'/body')
  const commits=useRead(p.id,{kind:'log',skip:0,limit:100,range:{from:destination?.sha ?? '',to:sha ?? ''}},!!destination && !!sha)
  const changes=commits.data?.commits
  const title=custom?custom.slice(1):changes?.[0]?.subject??''
  const same=!!changes && !changes.length
  const action='Create '+noun(repo)
  const can=permitted(p,'publish') && !!repo.viewer
  async function pick() {
    const next=await choose('Destination branch',names.map(value=>({value,label:value,checked:value===base})),owner(repo),finder(names,'Find a branch'))
    if (next) setBase(next)
  }
  async function submit() {
    if (!sha || !head || !destination || !published || duplicate || pending || !can || !online || busy || !title.trim() ||
        !changes?.length || commits.isError) return
    const before=here()
    const target=shortProject(p)+' · '+provider(repo)+'\n'+owner(repo)+'\n'+head+' ('+short(sha)+') → '+base+' ('+short(destination.sha)+')\nAccount on the Mac · '+account(repo)
    if (!await confirm(action,target+'\n\n'+title.trim()+'\n'+body+'\n\n'+(draft?'Draft. ':'')+
      'It will be visible to anyone with access to the repository.',action)) return
    if (before!==here()) return
    sending(true)
    try {
      const result=await git(p,w,{kind:'createPull',...where(repo),base,baseSha:destination.sha,head,expected:sha,title:title.trim(),body,draft},
        {started:id=>trackPublication(key,id,{[key+'/title']:custom,[key+'/body']:body})})
      if (result.number && before===here()) show({kind:'review',number:result.number,scope:keyForPull(p,repo,result.number)},p.id,undefined,true)
    } finally {sending(false)}
  }
  return <>
    <Title title={'New '+noun(repo)} subtitle={join(shortProject(p),provider(repo),repo.host)}/>
    {!source?<Empty title="You need a local branch" note="Create or select a branch before publishing.">
      <Button onPress={()=>show({kind:'refs'},p.id)}>Choose branch</Button></Empty>:<>
      <Scroll style={{paddingVertical:12,gap:12}}>
        {pending && <Banner title={pending.result?.status==='unknown'?'Creation unconfirmed. Check the result before publishing.':'Creating the pull request on the Mac.'}
          action={<Button small onPress={()=>show({kind:'activityResult',receipt:pending.id})}>View result</Button>}/>}
        <View style={[row,inset,{flexWrap:'wrap'}]}>
          <Tag color={t.accent} mono>{head}</Tag><ArrowRight size={17} color={t.dim}/>
          <Tap style={[row,{minHeight:touch}]} label={'Destination branch · '+(base||'No base')} onPress={pick} disabled={!names.length || busy}>
            <Tag color={t.good} mono>{base||'No base'}</Tag><ChevronDown size={16} color={t.dim}/>
          </Tap>
        </View>
        {!destination && <Banner title="The destination branch is missing. Fetch to update the references." onPress={()=>show({kind:'sync',mode:'fetch'},p.id)}/>}
        {!published?<Banner title={'Push '+head+' first to '+remote+'.'}>
          <Button small icon={ArrowUp} onPress={()=>show({kind:'sync',mode:'push',source:sha},p.id)}>Review push</Button></Banner>:
          <Hint style={inset}>{join(changes && commitCount(changes.length,commits.data?.hasMore),'The branch is already on '+remote)}</Hint>}
        {same && <Banner title="The branch has no new commits compared with the destination."/>}
        {commits.isError && <Banner title="Could not read the comparison."
          action={<Button small onPress={()=>commits.refetch()}>Retry</Button>}/>}
        {duplicate && <Row title={codeOf(repo,duplicate.number)+' already exists'} note={duplicate.title}
          onPress={()=>show({kind:'review',number:duplicate.number,scope:keyForPull(p,repo,duplicate.number)},p.id)}/>}
        <View style={[inset,{gap:10}]}>
          <TextBox placeholder="Title" value={title} onChangeText={value=>edit('\n'+value)} maxLength={200} accessibilityLabel="Title" editable={!busy}/>
          <TextBox multiline placeholder="Description" accessibilityLabel="Description of the pull request" value={body} onChangeText={description} maxLength={60_000} style={{minHeight:140}} editable={!busy}/>
          <Card><Toggle title="Create as draft" value={draft} change={on=>{if (!busy) toggle(on?'draft':'ready')}}/>
            <Row title="Published as" note={account(repo)+' · '+owner(repo)}/></Card>
        </View>
        {!!destination && <Row title="Compare with the base" note={short(destination.sha)+' → '+short(source.sha)}
          onPress={()=>show({kind:'compare',from:destination.sha,to:source.sha},p.id)}/>}
        {!can && <Banner title={!permitted(p,'publish') ? accessHelp(['publish'],p) : 'Check the connection between the Mac and your service.'}/>}
      </Scroll>
      <Dock><Button style={fill} variant="main" busy={busy} onPress={submit}
        disabled={!online || !can || !title.trim() || !destination || !!duplicate || same || !published || !changes || commits.isError || !!pending}>{action}</Button></Dock>
    </>}
  </>
}
