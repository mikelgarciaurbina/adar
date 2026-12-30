import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BackHandler, Keyboard, ScrollView, View } from 'react-native'
import { ArrowLeft, Minimize } from '../components/icons'
import type { Project, Snapshot } from '@adar/mobile-protocol'
import { Bar, Button, Empty, Hint, IconButton, Label, Title, fill } from '../components/ui'
import { stashKey } from '@adar/git-graph/display'
import { Covered, useKeyboard } from '../components/keyboard'
import { PageSheet, sheetPane } from '../components/sheet'
import { LowerNavigation } from '../components/foldActions'
import { Panels, type Pane } from '../components/panels'
import { Bottom, Connectivity, Header, Top, toggleFocus } from '../components/navigation'
import { DialogHost, closeDialog } from '../components/dialogs'
import { localShortcut, useWindowState, type Shortcut } from '../stores/window'
import { notify, terminals, unopened, useLink } from '../connection/session'
import { activateAgent, displayedPage, home, pageUnder, pinAgent, pop, selectProject, show, useNavigation, type Page, type GraphChoice } from '../stores/navigation'
import { usePreferences } from '../stores/preferences'
import { displayProjects, groupList, useGroups } from '../stores/groups'
import { keepPane, measured, panelLayout } from '../theme/geometry'
import { hue, useSize, useTheme } from '../theme'
import { Agents, AgentInfo, Launcher, agents, goAgent } from './agents'
import { Terminal, Sessions } from './terminal'
import { sessionAgent, terminalTarget } from './sessionModel'
import { NewProject, Organize, Projects } from './projects'
import { ActivityView, Connection, RepoSettings, Settings } from './connection'
import { Palette } from './palette'
import { DiffView } from './diff'
import { Editor, FileAccess } from './editor'
import { FileHistory, FileBlame } from './fileHistory'
import { PageView } from './web'
import { PullDetail } from './pullDetail'
import { NewPull } from './newPull'
import { WorkReview } from './workReview'
import { Reviews, useInbox, type InboxData } from './inbox'
import { Files } from './files'
import { FileImage } from './images'
import { Rescue } from './rescue'
import { Rebase, Reword } from './rebase'
import { Conflict } from './conflict'
import { OperationBand } from './operations'
import { CommitDetail, Compare } from './commitDetail'
import { References } from './refs'
import { Graph } from './graph'
import { Changes } from './changes'
import { Unopened } from './unopened'
import { CommitForm, Committed, Synchronize } from './commit'

type Detail = NonNullable<Page['detail']>
type Screen = {
  data:Snapshot; inbox:InboxData; p?:Project; page:Page
  activity:boolean; toggleActivity?:()=>void
  lastSession?:{id:string;startedAt:number}; second?:boolean;active?:string;graph?:GraphChoice
}
function Missing() {
  return <Empty title="This view is no longer available">
    <Button onPress={() => home('projects')}>Back to projects</Button>
  </Empty>
}
function globalDetail(data: Snapshot, d: Detail, inbox:InboxData, p?: Project) {
  switch (d.kind) {
    case 'connection': return <Connection data={data} />
    case 'settings': return <Settings data={data} />
    case 'activity': case 'activityResult': return <ActivityView data={data} inbox={inbox} results={d.kind === 'activityResult'} receipt={d.kind==='activityResult'?d.receipt:undefined} />
    case 'palette': return <Palette data={data} p={p} />
    case 'projectPicker': return <Projects data={data} picker />
    case 'organize': return p && <Organize data={data} p={p}/>
    case 'newProject': return <NewProject data={data} initial={p} form={d} />
  }
}
function projectDetail(data: Snapshot, d: Detail, p: Project) {
  switch (d.kind) {
    case 'newPull': return <NewPull p={p}/>
    case 'review': case 'submitReview': case 'mergeReview': return <PullDetail p={p} d={d}/>
    case 'work': return <WorkReview p={p} session={d.session} finish={d.finish}/>
    case 'web': return <PageView key={p.id+'/'+(d.origin?.session??'')+'/'+d.url} p={p} url={d.url} origin={d.origin}/>
    case 'history': return <FileHistory key={d.path} p={p} path={d.path}/>
    case 'blame': return <FileAccess p={p} key={d.path+'@'+(d.rev??'')} path={d.path}><FileBlame p={p} path={d.path} rev={d.rev}/></FileAccess>
    case 'editor': return <FileAccess p={p} key={d.draft ?? d.path} path={d.path} draft={d.draft}><Editor p={p} d={d} /></FileAccess>
    case 'image': return <FileAccess p={p} key={d.path} path={d.path}><FileImage p={p} path={d.path} /></FileAccess>
    case 'rescue': return <Rescue p={p} />
    case 'rebase': return <Rebase p={p} base={d.base} interactive={d.interactive} />
    case 'reword': return <Reword p={p} sha={d.sha} />
    case 'conflict': return <Conflict p={p} path={d.path} />
    case 'refs': return <References p={p} section={d.section} from={d.from} branch={d.branch} />
    case 'commit': return <CommitDetail key={d.sha} p={p} sha={d.sha} stash={d.stash} />
    case 'compare': return <Compare key={d.from+(d.to ?? '')} p={p} from={d.from} to={d.to} />
    case 'diff': return <DiffView p={p} d={d} />
    case 'sync': return <Synchronize p={p} detail={d} />
    case 'commitForm': return <CommitForm p={p} form={d} />
    case 'committed': return <Committed p={p} sha={d.sha} subject={d.subject} />
    case 'repoSettings': return <RepoSettings p={p} />
    case 'launcher': return <Launcher p={p} shell={d.shell} prompt={d.prompt} work={d.work} />
    case 'session': return <Terminal p={p} data={data} id={d.session} startedAt={d.startedAt} split={!!d.other} />
    case 'turn': {
      const s=data.terminals.find(t=>t.id===d.session && t.project===p.id && t.startedAt===d.startedAt && (!d.agentRun || t.agentRun===d.agentRun) && t.agent)
      return s ? <AgentInfo key={s.id} s={s} p={p} close={pop}/> : <><Title title="Changes during this turn"/><Missing/></>
    }
    case 'agent': return <Terminal p={p} data={data} id={d.session} startedAt={d.startedAt} agentRun={d.agentRun} agent />
    default: return <Missing />
  }
}
function sheetContent(data:Snapshot,{detail:d}:Page,inbox:InboxData,p?:Project) {
  return d && (globalDetail(data,d,inbox,p) || (p ? projectDetail(data,d,p) : <Missing/>))
}
function projectContent({ data,p,page }: Screen) {
  if (!p) return <Missing />
  switch (page.section) {
    case 'files': return <Files p={p} />
    case 'graph': return <Graph p={p} />
    case 'changes': return <Changes p={p} />
    case 'terminal': return <Terminal data={data} p={p} />
    default: return <Missing />
  }
}
function globalContent({ data,page,inbox }: Screen) {
  switch (page.home) {
    case 'agents': return <Agents data={data} selected={page.detail?.kind === 'agent' ? page.detail.session : undefined} />
    case 'projects': return <Projects data={data} />
    case 'reviews': return <Reviews inbox={inbox}/>
    default: return <Missing />
  }
}
function pane(id: string, content: ReactNode): Pane { return { id,content } }
function layout(screen: Screen, count: number, sidebar: boolean, book = false): Pane[] {
  const content = surfaces(screen,count,sidebar)
  if (!book || count<2 || content.length!==1) return content
  const {p,page,data} = screen
  const d = page.detail
  const list = p && page.section==='terminal' && (!d || d.kind==='session') ?
    pane(p.id+'-sessions',<Sessions p={p} data={data} selected={d?.kind==='session'?d.session:undefined}/>) :
    content[0].id==='projects'||content[0].id==='projectPicker' ?
      pane('agents', <Agents data={data}/>) : pane('projects', <Projects data={data}/>)
  return [list,...content]
}
function surfaces(screen: Screen, count: number, sidebar: boolean): Pane[] {
  const { p,data,page } = screen
  const d = page.detail
  const single = (id: string,content: ReactNode) => [pane(id,content)]
  const global = d && globalDetail(data,d,screen.inbox,p)
  if (global) return single(d.kind,<View style={{flex:1,width:'100%',maxWidth:780,alignSelf:'center'}}>{global}</View>)
  if (!page.project) return single(page.home,globalContent(screen))
  if (!p?.available) return single('missing',unopened(page.project)?<Unopened />:<Missing />)
  const base = (content?: ReactNode) => pane(p.id + '-' + page.section,content ?? projectContent(screen))
  if (d?.kind === 'agent') {
    const s = data.terminals.find(t => t.id === d.session && t.project === p.id && t.agent && (!d.startedAt || d.startedAt===t.startedAt) && (!d.agentRun || d.agentRun===t.agentRun))
    const result = single('agent-' + d.session,
      <Terminal p={p} data={data} id={d.session} startedAt={d.startedAt} agentRun={d.agentRun} agent activity={screen.toggleActivity} />)
    if (count>1) {
      const turn = s && pane('turn', <AgentInfo key={s.id} s={s} p={p} close={count===2 ? screen.toggleActivity : undefined} />)
      const list = pane('agents', <Agents data={data} selected={s?.id} />)
      if (count===2) result.unshift(screen.activity && turn ? turn : list)
      else {
        if (sidebar || !s) result.unshift(list)
        if (turn) result.push(turn)
      }
    }
    return result
  }
  if (d?.kind==='review' && count>1) {
    return [pane('reviews',<Reviews inbox={screen.inbox} selected={d.scope}/>),pane(p.id+'-review',projectDetail(data,d,p))]
  }
  if (d?.kind==='diff' && d.pull && count>1) {
    const panes=[pane(p.id+'-review',<PullDetail p={p} d={{kind:'review',number:d.pull,scope:d.reviewId}} selected={d.target.path}/>),
      pane(p.id+'-diff',projectDetail(data,d,p))]
    if (count===3 && sidebar) panes.unshift(pane('reviews',<Reviews inbox={screen.inbox} selected={d.reviewId}/>))
    return panes
  }
  if (d?.kind==='diff' && d.privateReview && count>1) {
    return [pane(p.id+'-work',<WorkReview p={p} selected={d.target.path}/>),pane(p.id+'-diff',projectDetail(data,d,p))]
  }
  if (d?.kind==='session' || !d && page.section==='terminal') {
    const first=base(d?projectDetail(data,d,p):undefined)
    if (count===1) return [first]
    const sessions=data.terminals.filter(t=>t.project===p.id)
    const target=terminalTarget(d?.session,d?.startedAt,screen.lastSession,sessions[0])
    if (!target) return [first]
    const second=d?.other && d.other!==target.id ?
      pane('second',<Terminal data={data} p={p} id={d.other} startedAt={d.otherAt} second/>) : undefined
    const agent=sessionAgent(sessions,target,d?.other,d?.otherAt,screen.second)
    const turn=agent && pane('turn',<AgentInfo key={agent.id+agent.startedAt} s={agent} p={p}/>)
    if (second) {
      if (count===3 && sidebar && turn) return [first,second,turn]
      if (count===2 && turn && screen.active==='turn') return [agent.id===target.id?first:second,turn]
      return [first,second]
    }
    const list=pane(p.id+'-sessions',<Sessions p={p} data={data} selected={target.id}/>)
    if (count===3) return [...(sidebar?[list]:[]),first,...(turn?[turn]:[])]
    return turn && screen.active==='turn' ? [first,turn] : [list,first]
  }
  if (d && 'origin' in d && d.origin && count>=2) {
    const {session,startedAt,agent}=d.origin
    return [pane(agent?'agent-'+session:p.id+'-terminal',
      <Terminal p={p} data={data} id={session} startedAt={startedAt} agent={agent}/>),
      pane(p.id+'-'+d.kind,projectDetail(data,d,p))]
  }
  if (page.section==='files' && d && (d.kind==='editor' || d.kind==='image' || d.kind==='history' || d.kind==='blame') && count>=2) {
    const panes=[base(<Files p={p} selected={d.kind==='editor'?d.draft??d.path:d.path}/>),pane(p.id+'-'+d.kind,projectDetail(data,d,p))]
    if (count===3 && !p.plain && sidebar) panes.push(pane(p.id+'-changes',<Changes p={p}/>))
    return panes
  }
  if (page.section==='graph' && d?.kind==='diff' && count>=2 &&
      (d.target.kind==='commit' || d.target.kind==='stash')) {
    const {sha,path} = d.target
    const stash = d.target.kind==='stash' ? d.target.index : undefined
    const panes = [
      pane(p.id+'-commit', <CommitDetail key={sha} p={p} sha={sha} stash={stash} selected={path} />),
      pane(p.id+'-diff', projectDetail(data,d,p))
    ]
    if (count===3 && sidebar) panes.unshift(base(<Graph p={p} selected={stash==null?sha:stashKey(sha)} />))
    return panes
  }
  if (page.section==='graph' && (!d || d.kind==='commit') && count>=2) {
    const node=d??screen.graph
    const sha=node?.sha ?? p.sha
    const stash=node?.stash
    const selected=sha && stash!=null?stashKey(sha):sha??undefined
    const panes = [base(<Graph p={p} selected={selected} implicit={!d} />)]
    if (sidebar && count===3) panes.unshift(pane(p.id+'-refs', <References p={p} embedded />))
    if (sha) panes.push(pane(p.id+'-commit', <CommitDetail key={sha} p={p} sha={sha} stash={stash} embedded={!d} />))
    return panes
  }
  if (d?.kind === 'diff' && count >= 2 && page.section === 'changes' && !d.privateReview && !d.pull) {
    return [base(<Changes p={p} selected={d.target} />),pane(p.id + '-diff', projectDetail(data,d,p))]
  }
  if (d) return single(p.id + '-' + d.kind,projectDetail(data,d,p))
  return [base()]
}

export function WorkspaceApp({ data: raw }: { data: Snapshot }) {
  const t = useTheme()
  const keyboard = useKeyboard()
  const { insets, panels, compact, book, table, fold, w, h, scale, controls } = useSize()
  const [frame, measure] = useState({ window:'',height:h,full:h })
  const groups = useGroups()
  const data = useMemo(() => ({ ...raw, projects: displayProjects(groups,raw.projects) }),[raw,groups])
  const pages = useNavigation(s => s.pages)
  const route = pages[pages.length-1]
  const serial = useNavigation(s => s.serial)
  const focused = useNavigation(s => s.focused)
  const sidebar = usePreferences(s => s.sidebar)
  const adaptive = usePreferences(s => s.autoSplit)
  const count = adaptive && !focused ? panels : 1
  // On a phone some pages are a sheet over the one that opened them. That one
  // is drawn as it was, by the same tree, so it neither reloads nor scrolls.
  const drawable = (page:Page) => !page.project || !!data.projects.find(p=>p.id===page.project)?.available
  const under = compact && !fold && drawable(route) ? pageUnder(pages,drawable) : undefined
  const page=under ?? displayedPage(route,count)
  const typing = keyboard && !under
  const tiny = typing && !controls && (h < 520*scale || frame.height - insets.top < 360*scale)
  const p = data.projects.find(p => p.id === page.project)
  const d = page.detail
  const root = !d || d.kind === 'session'
  const project = page.section ? p : undefined
  const shown = useMemo(() => {
    const visible=data.projects.filter(p => !groups.closed.includes(p.id))
    const order=new Map(groupList(groups,visible).map((g,i)=>[g.id,i]))
    return {...data,projects:visible.sort((a,b)=>(order.get(a.groupId)??0)-(order.get(b.groupId)??0))}
  },[groups,data])
  const inbox = useInbox(shown)
  const pullCount = inbox.count
  const rail = useWindowState(s=>s.rail)
  const lower = useWindowState(s=>s.lower)
  const tabletop = !!table && !typing && table.after>=215 && table.before>=240
  const spread = !!lower && tabletop
  useEffect(()=>{ useWindowState.setState({reviews:pullCount}) },[pullCount])

  useEffect(() => {
    terminals.release()
    Keyboard.dismiss()
    closeDialog()
  },[serial])
  useEffect(() => () => terminals.release(),[])
  useEffect(()=>{
    if (count<2 || page.project || page.detail || page.home!=='agents' || page.picked) return
    const t=agents(data)[0]
    if (t) pinAgent(page,t)
  },[count,page,data])
  const [turnPage, setTurn] = useState<Page>()
  const picked = useRef<(id: string) => void>(()=>{})
  const [choice,choose] = useState<{ serial:number; id:string; keyboard:boolean;second?:boolean }>()
  const wanted = choice?.serial===serial ? choice : undefined
  const lastSession=useNavigation(s=>p && s.lastSession[p.id])
  const graph=useNavigation(s=>p && s.graph[p.id])
  const screen: Screen = { data,page,p,inbox,graph,activity:turnPage===page,active:wanted?.id,lastSession,second:wanted?.second,
    toggleActivity: count===2 ? () => {
      choose(undefined)
      setTurn(turnPage===page ? undefined : page)
    } : undefined }
  const normal = layout(screen,count,sidebar,!!book)
  const content = keepPane(normal,count,wanted?.id,()=>layout(screen,3,count<3 || sidebar,true))
  const alternate = content!==normal && count===1
  function restore() {
    terminals.release()
    Keyboard.dismiss()
    choose(undefined)
    return true
  }
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress',()=>alternate && !under ? restore() : pop())
    return () => listener.remove()
  },[alternate,under])

  const active = content.find(c=>c.id===wanted?.id) ?? content.find(c=>c.id.startsWith('agent-')) ??
    (d?.kind==='session' || !d ? content.find(c=>c.id===p?.id+'-'+page.section) : undefined) ??
    (d?.kind==='editor' ? content.find(c=>c.id===p?.id+'-editor') : undefined) ?? content[content.length-1]
  function nativeFocus(id:string) {
    if (useWindowState.getState().modal || wanted?.id===id) return
    if (page!==route && id!=='agents') activateAgent(route)
    if (id!==active.id) terminals.release()
    choose({id,serial,keyboard:true,second:id==='turn'?wanted?.second:id==='second'})
  }
  function switchPane(id:string, keyboard=false) {
    if (page!==route && id!=='agents') activateAgent(route)
    if (id!==active.id) { terminals.release();Keyboard.dismiss() }
    if (!wanted || wanted.id!==id || keyboard!==wanted.keyboard) choose({id,serial,keyboard,second:id==='turn'?wanted?.second:id==='second'})
    if (keyboard) picked.current(id)
  }
  const handle = useRef<(command:Shortcut)=>void>(()=>{})
  handle.current = command => {
    if (under && (command==='next' || command==='split' || command==='focus')) return
    switch (command) {
      case 'next': switchPane(content[(content.indexOf(active)+1)%content.length].id,true);break
      case 'palette': if (route.detail?.kind!=='palette') show({kind:'palette'});break
      case 'focus': if (page!==route && active.id!=='agents') activateAgent(route);toggleFocus();break
      case 'agents': home('agents');break
      case 'waiting': {
        const waiting = agents(data).filter(t=>t.state==='needs-you')
        const index = d?.kind==='agent' ? waiting.findIndex(t=>t.id===d.session) : -1
        if (waiting.length) goAgent(waiting[(index+1)%waiting.length])
        else notify('No agent is waiting for an answer.')
        break
      }
      case 'terminal': case 'files': case 'graph': {
        if (!p) { home('projects');break }
        if (!p.available || command==='files' && p.groupSession || command==='graph' && p.plain) {
          notify('This view is not available in this folder.')
          break
        }
        selectProject(p.id,command)
        break
      }
      case 'find':
        if (!localShortcut(command,under ? sheetPane : active.id) &&
          (under || !content.some(c=>c!==active && localShortcut(command,c.id))) && route.detail?.kind!=='palette') show({kind:'palette'})
        break
      case 'split':
        if (!localShortcut(command,active.id)) notify('To split, open two sessions of the same project in a wide window.')
        break
    }
  }
  useLayoutEffect(()=>{
    const shortcut = (key:Shortcut) => handle.current(key)
    useWindowState.setState({shortcut})
    return () => { if (useWindowState.getState().shortcut===shortcut) useWindowState.setState({shortcut:undefined}) }
  },[])
  const tabs = <Bottom data={shown} project={project} page={page} pullCount={pullCount}/>
  const header = <Header data={data} project={project}/>
  const top = <Top data={shown} page={page} project={project} pullCount={pullCount}/>
  const bar = <Bar panel style={{ minHeight:42,paddingVertical:0,paddingLeft:controls || 12 }}>
    <Label style={fill} medium size={14} lines={1}>{[data.mac,p?.name,p?.branch].filter(Boolean).join(' · ')}</Label>
    <IconButton icon={Minimize} label="Show bars" onPress={toggleFocus} />
  </Bar>
  const oneSide = book && { width: Math.max(book.before,book.after),alignSelf:book.after>book.before?'flex-end' as const:'flex-start' as const }
  return <View onLayout={e=>{ const {height}=e.nativeEvent.layout;measure(f=>measured(f,w+'x'+h,height)) }}
    style={[fill,{ paddingTop: insets.top, paddingBottom:typing ? 0 : insets.bottom,
    backgroundColor: !focused && compact && root ? t.panel : t.bg }]}>
    <Covered.Provider value={!!under}>
    <View pointerEvents={under ? 'none' : 'auto'} accessibilityElementsHidden={!!under} importantForAccessibility={under ? 'no-hide-descendants' : 'auto'}
      style={[table && !spread ? { height:table.before,maxHeight:'100%' } : fill,{ backgroundColor:t.bg,
        // Always the same property: iOS kept a height that was taken away with
        // the sheet, and the next keyboard opened over what was being typed.
        minHeight:under ? frame.full-insets.top-insets.bottom : 0 }]}>
      {!focused && !table && !tiny && (rail ? (!compact || root) && <View style={book ? {width:book.before} : undefined}>{header}</View> :
        compact ? (root || controls>0) && <View style={oneSide}>{root ? header :
          <Header data={data}/>}</View> : top)}
      {focused && !tiny && <View style={oneSide}>{bar}</View>}
      {alternate && <View style={oneSide}>
        <Button variant="link" small icon={ArrowLeft} onPress={restore}>Back to the main panel</Button>
      </View>}
      <Connectivity covered={!!under}>
        {p?.available && !p.plain && (p.operation!=='none' || !!p.conflicts || d?.kind==='conflict') &&
          <View style={oneSide}><OperationBand p={p} inFile={d?.kind==='conflict'} /></View>}
        <LowerNavigation.Provider value={tabletop ? (focused ? <View/> : tabs) : null}>
          <Panels panes={content} layout={panelLayout(page.section,d?.kind,content.length,screen.activity)}
            selected={wanted ? active.id : ''} touched={switchPane} nativeFocus={nativeFocus}
            keyboard={!!wanted?.keyboard} focus={picked} accent={hue(t,p?.color)}/>
        </LowerNavigation.Provider>
      </Connectivity>
      {!typing && !focused && compact && root && !table && !rail && <View style={oneSide}>{tabs}</View>}
    </View>
    </Covered.Provider>
    {table && !spread && !typing && <ScrollView style={{marginTop:table.gap,backgroundColor:t.panel}} contentContainerStyle={{gap:8}}>
      {header}
      {tabs}
      <View style={{padding:14,flexDirection:'row',gap:10,flexWrap:'wrap'}}>
        <Button onPress={()=>handle.current('palette')}>Search and run</Button>
        <Button onPress={()=>handle.current('waiting')}>Next agent</Button>
        <Button onPress={()=>handle.current('find')}>Find in the view</Button>
        <Button onPress={alternate ? restore : pop} icon={ArrowLeft}>Back</Button>
      </View>
    </ScrollView>}
    {under && <PageSheet page={route} available={frame.height}>
      {sheetContent(data,route,inbox,data.projects.find(p=>p.id===route.project))}
    </PageSheet>}
    <DialogHost />
  </View>
}
