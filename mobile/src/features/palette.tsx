import { useEffect, useState } from 'react'
import { pluralize } from '@adar/core/plural'
import { View } from 'react-native'
import {
  Activity, ArrowDown, ArrowUp, Bell, Bot, CloudDownload, Columns2, FileCode, FileDiff, FolderOpen, GitBranch,
  GitCommitHorizontal, GitFork, GitPullRequest, History, Laptop, Maximize, Plus, Search, Settings, SquareTerminal, Tags
} from '../components/icons'
import type { Project, Snapshot } from '@adar/mobile-protocol'
import { Bar, Button, Dot, Empty, Find, Hint, Row, Scroll, Section, Title, inset, type Icon } from '../components/ui'
import { branch, toggleFocus } from '../components/navigation'
import { permitted, sessionName, useRead } from '../connection/session'
import { here, home, navigate, pop, put, selectProject, show, useHeld, type Detail, type Section as Tab, type StatusPage } from '../stores/navigation'
import { agentIcon, agents, goAgent } from './agents'
import { pickProject, projectLabel } from './projects'
import { documentPage } from './files'
import { openTerminal } from './terminal'
import { allRefs, join, openCommit, short } from './git'
import { matchActions, matchingFiles } from './paletteModel'
import { LOCALE } from '../components/dates'

interface Command { label:string; note?:string; icon:Icon; run:() => unknown }
export function Palette({ data,p }: { data:Snapshot; p?:Project }) {
  // A palette search is scoped to the visible project. A query from the
  // home screen never fans out to repositories or their hosting services.
  const [query,set]=useHeld('palette','')
  const text=query.trim()
  const [needle,search]=useState('')
  useEffect(()=>{
    const timer=setTimeout(()=>search(text),280)
    return ()=>clearTimeout(timer)
  },[text])
  const ready=!!p && p.available && !p.groupSession
  const git=ready && !p.plain
  const reading=ready && permitted(p,'files')
  const w=useRead(p?.id??'',{kind:'workspace'},git)
  const files=useRead(p?.id??'',{kind:'files'},reading && text.length>1)
  const canSearch=git && text.length>=2 && text.length<=512
  const active=canSearch && needle===text
  const log=useRead(p?.id??'',{kind:'log',limit:10,skip:0,search:{mode:'all',text:needle}},active)
  const searching=canSearch && (!active || log.isFetching)
  async function scope() {
    const page=here()
    const target=await pickProject('Search the project',data.projects)
    if (target && here()===page && p?.id!==target.id)
      navigate({home:page.home,project:target.id,detail:{kind:'palette'}},true)
  }
  const commands: Command[] = []
  function add(label:string,icon:Icon,detail:Detail|StatusPage,note?:string) {
    commands.push({ label,icon,note,run:() => show(detail,p?.id) })
  }
  function section(p:Project,name:string,icon:Icon,tab:Tab) {
    commands.push({ label:name,icon,note:p.name,run:() => selectProject(p.id,tab) })
  }
  if (p?.available) {
    if (git) {
      add('Commit',GitCommitHorizontal,{kind:'commitForm'},pluralize(p.changes,'change') + ' · ' + branch(p))
      add('Push ' + branch(p),ArrowUp,{kind:'sync',mode:'push'},p.upstream ?? 'Choose destination')
      add('Pull',ArrowDown,{kind:'sync',mode:'pull'},p.upstream ?? '')
      add('Fetch',CloudDownload,{kind:'sync',mode:'fetch'})
      add('Branches and references',GitBranch,{kind:'refs'})
      add('Worktrees',Columns2,{kind:'refs',section:'worktrees'})
      add('Tags',Tags,{kind:'refs',section:'tags'})
      add('Stashes',FolderOpen,{kind:'refs',section:'stashes'})
      add('Remotes',CloudDownload,{kind:'refs',section:'remotes'})
      add('Recover commits and reflog',History,{kind:'rescue'})
      add('Review the work',FileDiff,{kind:'work'})
      add('Create pull request',GitPullRequest,{kind:'newPull'})
      section(p,'Graph',GitFork,'graph')
      section(p,'Changes',FileDiff,'changes')
    }
    section(p,'Terminals',SquareTerminal,'terminal')
    if (!p.groupSession) section(p,'Files',FileCode,'files')
    add('New terminal',Plus,{kind:'launcher',shell:true})
    add('Launch an agent',Bot,{kind:'launcher'})
    if (!p.groupSession) add('Project settings',Settings,{kind:'repoSettings'})
    add('Organize group',Columns2,{kind:'organize'})
    commands.push({ label:'Focus mode',icon:Maximize,run:toggleFocus })
  }
  add('New project',FolderOpen,{kind:'newProject'})
  add('Connection and permissions',Laptop,{kind:'connection'},data.mac)
  add('Activity',Bell,{kind:'activity'})
  add('Operations and results',Activity,{kind:'activityResult'})
  add('Device settings',Settings,{kind:'settings'})
  commands.push({ label:'Reviews',icon:GitPullRequest,run:() => home('reviews') })
  const byId=new Map(data.projects.map(p=>[p.id,p]))
  function session(s:Snapshot['terminals'][number]):Command {
    const project=byId.get(s.project)
    return {label:sessionName(s),note:join(project && projectLabel(project),s.agent?s.name:'Terminal',
      new Date(s.startedAt).toLocaleTimeString(LOCALE,{hour:'2-digit',minute:'2-digit'})),
      icon:s.agent?agentIcon(s.agent):SquareTerminal,run:()=>s.agent?goAgent(s):openTerminal(s)}
  }
  const pending=agents(data).filter(t=>t.state==='needs-you').map(session)
  const terminals=data.terminals.filter(t=>!(t.agent && t.state==='needs-you')).map(session)
  const projects=data.projects.map(project=>({
    label:project.name,note:projectLabel(project),icon:FolderOpen,run:()=>selectProject(project.id)
  }))
  const entries:Command[]=[]
  if (p && git && w.data) {
    for (const ref of allRefs(w.data)) entries.push({
      label:ref.name, note:join(ref.isHead && 'Current branch',short(ref.sha),p.name),icon:GitBranch,
      run:()=>openCommit(p,ref.sha)
    })
  }
  const paths=p && reading && files.data ? matchingFiles(files.data.files,text).map(path=>({
    label:path,icon:FileCode,note:projectLabel(p),run:()=>documentPage(p,path)
  })):[]
  const commits:Command[]=p && active && log.data ? log.data.commits.map(c=>({
    label:c.subject||'(no message)',note:join(short(c.sha),c.authorName,p.name),icon:GitCommitHorizontal,
    run:()=>openCommit(p,c.sha)
  })):[]
  if (p && active && log.data?.hasMore) commits.push({
    label:'View all in the graph',icon:GitFork,note:text,run(){
      const key='graph.'+p.id
      put('filters',key,text)
      put('filters',key+'.by','all')
      put('filters',key+'.scope','')
      put('filters',key+'.ref','')
      put('filters','locate.'+p.id,'')
      selectProject(p.id,'graph')
    }
  })
  const groups:[string,Command[]][]=[
    ['Waiting for you',matchActions(pending,text)],['Actions',matchActions(commands,text,false)],
    ['Files and branches',[...paths,...matchActions(entries,text).slice(0,20)]],
    ['Commits',commits],['Terminals',matchActions(terminals,text)],['Projects',matchActions(projects,text)]
  ]
  function execute(item:Command) {
    if (here().detail?.kind!=='palette' || !pop()) return
    return item.run()
  }
  const first=groups.find(([,items])=>items.length)?.[1][0]
  return <>
    <Title title="Search and run" subtitle={p?projectLabel(p):data.mac}
      end={<Button small variant="link" label="Choose the project to search" onPress={scope}>{p?'Change':'Project'}</Button>}/>
    <Bar><Find autoFocus placeholder="Project, session, file, branch or commit" value={query} set={set} onSubmit={()=>first && execute(first)}/></Bar>
    {!p && !!text && <Button variant="link" small onPress={scope}>Choose a project to search its files, branches and commits</Button>}
    {!!searching && <Hint style={inset}>Searching the history…</Hint>}
    {active && log.isError && <Button small variant="link" onPress={()=>log.refetch()}>Could not search the history. Retry</Button>}
    {!first && !searching && !files.isFetching ? <Empty icon={Search} title="No matches" note={query}/> :
      <Scroll>{groups.map(([group,items])=>!!items.length && <View key={group}>
        <Section title={group}/>
        {items.map((item,i)=><Row key={i} title={item.label} icon={item.icon} note={item.note}
          onPress={()=>execute(item)} end={group==='Waiting for you'?<Dot halo/>:undefined}/>)}
      </View>)}</Scroll>}
  </>
}
