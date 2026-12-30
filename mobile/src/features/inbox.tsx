import { useShortcut } from '../stores/window'
import { shortProject } from './projectModel'
import { useEffect, useRef } from 'react'
import { View } from 'react-native'
import { useQueries } from '@tanstack/react-query'
import { CheckCircle2, GitMerge, GitPullRequest, Inbox, Plus, RefreshCw, Search, X } from '../components/icons'
import type { Data, Project, Snapshot } from '@adar/mobile-protocol'
import { activity, readOptions, useLink, useOnline } from '../connection/session'
import { message } from '../connection/transport'
import { Bar, Busy, Dot, Empty, Find, Hint, IconButton, Label, Options, Row, Scroll, Section, Tag, Tap, fill, inset, row } from '../components/ui'
import { show, useFilter, useNavigation } from '../stores/navigation'
import { useTheme } from '../theme'
import { join } from './git'
import { pickProject } from './projects'
import { activityOf, codeOf, isOpen, keyForPull, provider, statusNames, type Filter, type ReviewTarget } from './reviewModel'

export type Entry=ReviewTarget & {key:string;news:ReturnType<typeof activityOf>}
export type InboxData=ReturnType<typeof useInbox>
const sections=[
  ['requested','Waiting for my review'],['yours','Mine'],['following','Following'],['other','Other open ones'],['closed','Closed']
] as const

export function useInbox(data:Snapshot) {
  const online=useOnline()
  const epoch=useLink(s=>s.epoch)
  const seen=useNavigation(s=>s.seen)
  const following=useNavigation(s=>s.following)
  const opened=useLink(s=>s.openedAt)
  const previous=useRef(new Map<string,{edition:string;opened:number}>())
  const projects=data.projects.filter(p=>p.available && !p.plain)
  const results=useQueries({queries:projects.map(p=>({
    ...readOptions(p.id,{kind:'pulls'}),staleTime:45_000,refetchInterval:online?90_000:false as const
  }))})
  const entries:Entry[]=[]
  const failures:{project:Project;error:unknown}[]=[]
  const connected:Project[]=[]
  const unique=new Set<string>()
  results.forEach((result,i)=>{
    const p=projects[i]
    if (result.isError) failures.push({project:p,error:result.error})
    const repo=result.data as Data['pulls']|undefined
    if (!repo) return
    connected.push(p)
    for (const pr of repo.pulls) {
      // Worktrees of the same repository share one inbox row. Keep its
      // project in the key so the action always uses that exact grant.
      const key=keyForPull(p,repo,pr.number)
      const common=key.slice(p.id.length)
      if (unique.has(common)) continue
      unique.add(common)
      entries.push({p,repo,pr,key,news:activityOf(pr,seen[key],following[key])})
    }
  })
  entries.sort((a,b)=>Number(b.news.updated)-Number(a.news.updated) || b.pr.updatedAt.localeCompare(a.pr.updatedAt))
  useEffect(()=>{previous.current.clear()},[epoch])
  useEffect(()=>{
    if (!online || !opened) return
    // Cached data may predate this connection. The first provider refresh
    // belongs to the quiet return summary, not a series of live popups.
    const current=new Set(projects.filter((_,i)=>!results[i].isError && results[i].dataUpdatedAt>=opened).map(p=>p.id))
    for (const {p,pr,key,news,repo} of entries) {
      if (!current.has(p.id)) continue
      const edition=[pr.headSha,pr.updatedAt,pr.checks,pr.reviewRequested,pr.review,pr.state].join('/')
      const old=previous.current.get(key)
      previous.current.set(key,{edition,opened})
      if (old && old.edition!==edition && news.relation && (news.updated || pr.reviewRequested || pr.viewerIsAuthor || news.relation==='following')) {
        const action=news.label || (pr.reviewRequested?'Waiting for your review':pr.checks==='failed'?'Checks are failing':'New activity')
        activity(join(action,shortProject(p),codeOf(repo,pr.number)),{project:p.id,pull:pr.number,scope:key},old.opened!==opened)
      }
    }
  },[opened,online,entries,projects,results])
  const count=entries.filter(e=>isOpen(e.pr) && (e.pr.reviewRequested || e.news.updated)).length
  return {entries,failures,connected,count,pending:results.some(q=>q.isPending),refreshing:results.some(q=>q.isFetching),
    refresh:()=>Promise.all(results.map(q=>q.refetch()))}
}
export function openPull(e:ReviewTarget,replace=false) {
  const scope=keyForPull(e.p,e.repo,e.pr.number)
  show({kind:'review',number:e.pr.number,scope},e.p.id,undefined,replace)
}
export function PullRow({entry,selected}:{entry:Entry;selected?:string}) {
  const {p,repo,pr,news}=entry
  const t=useTheme()
  const merged=pr.state==='merged'
  const Glyph=merged?GitMerge:GitPullRequest
  const ink=isOpen(pr) && pr.state!=='draft'?t.good:merged?t.lanes[3]:t.dim
  return <Tap onPress={()=>openPull(entry,!!selected)} selected={selected===entry.key} style={[row,inset,{paddingVertical:12}]}
    label={join(pr.title,codeOf(repo,pr.number),shortProject(p),provider(repo),news.label)}>
    <View><Glyph size={20} color={ink} />
      {news.updated && <View style={{position:'absolute',right:-4,top:-4}}><Dot color={t.info}/></View>}
    </View>
    <View style={[fill,{gap:3}]}>
      <Label lines={2} medium>{pr.title}</Label>
      <Hint lines={2}>{join(codeOf(repo,pr.number),shortProject(p),pr.viewerIsAuthor?'into '+pr.baseRef:'by '+(pr.authorName||pr.author))}</Hint>
      <View style={[row,{gap:5,flexWrap:'wrap',marginTop:3}]}>
        {!!news.label && <Tag color={t.info}>{news.label}</Tag>}
        {pr.state!=='open' && <Tag>{statusNames[pr.state]}</Tag>}
        {repo.provider!=='github' && <Tag>{provider(repo)}</Tag>}
        {repo.provider==='gitlab' && <Tag>Merge request</Tag>}
        {isOpen(pr) && (pr.mergeBlocked||pr.mergeable==='conflicts') && <Tag color={t.bad}>Merge blocked</Tag>}
        {pr.checks!=='none' && <Tag color={pr.checks==='passed'?t.good:pr.checks==='failed'?t.bad:t.warn}>
          {pr.checks==='passed'?'Passed':pr.checks==='failed'?'Failed':'In progress'}</Tag>}
        {!!pr.openTasks && <Tag>{pr.openTasks+(pr.openTasks===1?' task':' tasks')}</Tag>}
      </View>
    </View>
  </Tap>
}
export function Reviews({inbox,selected}:{inbox:InboxData;selected?:string}) {
  const online=useOnline()
  const [filter,change]=useFilter('inbox/filter','all')
  const [text,search]=useFilter('inbox/search')
  const [open,toggle]=useFilter('inbox/find')
  useShortcut('find',open?undefined:()=>toggle('yes'))
  const {entries,failures,pending,connected}=inbox
  const needle=text.trim().toLowerCase()
  const shown=needle ? entries.filter(({p,pr,repo})=>
    [p.name,p.group,pr.title,pr.headRef,pr.author,codeOf(repo,pr.number),provider(repo)].join(' ').toLowerCase().includes(needle)):entries
  const count=(relation:Filter)=>entries.filter(e=>e.news.relation===relation).length
  async function create() {
    const p=connected.length===1 ? connected[0] : await pickProject('Create in…',connected)
    if (p) show({kind:'newPull'},p.id)
  }
  const visible=sections.map(([key,title])=>({
    key,title,items:shown.filter(e=>key===(isOpen(e.pr)?e.news.relation ?? 'other':'closed') && (filter==='all'||filter===key))
  })).filter(group=>group.items.length)
  return <>
    <Bar style={{gap:0,paddingHorizontal:5}}>
      {open?<Find value={text} set={search} placeholder="Title, branch, author…" autoFocus/>:
        <Label style={[fill,{marginLeft:12}]} strong size={18}>Reviews</Label>}
      <IconButton icon={open?X:Search} label={open?'Close search':'Find a pull request'} onPress={()=>{search('');toggle(open?'':'yes')}}/>
      <IconButton icon={RefreshCw} label="Refresh inbox" onPress={inbox.refresh} disabled={!online || inbox.refreshing}/>
      {!!connected.length && <IconButton icon={Plus} label="New pull request" onPress={create} disabled={!online}/>}
    </Bar>
    <View style={{padding:7}}>
      <Options value={filter} values={[['requested','Waiting',count('requested')],['following','Following'],
        ['yours','Mine',count('yours')],['all','All']]} onChange={change}/>
    </View>
    <Scroll id={'inbox/'+filter+'/'+needle}>
      {visible.map(({key,title,items})=><View key={key}>
        <Section title={title}/>
        {items.map(entry=><PullRow key={entry.key} entry={entry} selected={selected}/>)}
      </View>)}
      {!visible.length && (pending && online ?<Busy label="Asking the projects on the Mac…"/>:
        !connected.length?<Empty icon={Inbox} title="No service available" note="Turn on pull requests for the service on the Mac and share the project with this device."/>:
        <Empty icon={CheckCircle2} title={needle?'No matches':'No pull requests in this view'} note={needle?'Try the branch or the number of the pull request.':'Updates from the Mac show here.'}/>)}
      {failures.map(({project,error})=><Row key={project.id} title={project.name} note={message(error)} icon={RefreshCw}
        onPress={inbox.refresh} disabled={!online}/>)}
    </Scroll>
  </>
}
