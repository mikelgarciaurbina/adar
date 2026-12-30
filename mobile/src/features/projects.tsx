import { useRef, useState } from 'react'
import { View } from 'react-native'
import { pluralize } from '@adar/core/plural'
import { accessHelp } from '../connection/permissions'
import { randomUUID } from 'expo-crypto'
import {
  ArrowDown, ArrowUp, Bot, Building, Check, ChevronDown, ChevronRight, CircleCheck, CircleEllipsis, CircleHelp, Clock, CloudDownload, Code, Ellipsis, TriangleAlert,
  FileCode2, Folder, FolderGit2, FolderOpen, GitBranch, GitFork, GitPullRequest, History, Notebook, Palette, Plus, Search, Settings, ShoppingCart,
  SquareTerminal, Star, X, BookOpen, Camera, ChartLine, Cloud, Coffee, Database, Flag, Flame, Gamepad2, Globe,
  Heart, Laptop, Leaf, Package, Rocket, Server, Shield, Smartphone, Swords, Zap
} from '../components/icons'
import type { Project, Snapshot } from '@adar/mobile-protocol'
import { Banner, Bar, Button, Card, Dock, Dot, Empty, Find, Hint, IconButton, Label, Line, Options, Row, Scroll, Section,
  Tag, Tap, TextBox, Title, age, center, fill, inset, row, useLarge, type Icon } from '../components/ui'
import { ask, choose, confirm, type Choice } from '../components/dialogs'
import { usePanel } from '../components/panels'
import { currentSession, notify, permitted, read, run, sessionName, sync, useLink, useOnline } from '../connection/session'
import { fetchGroup, retryable, retryProjects, useFetches } from '../connection/groupFetch'
import { jobName, jobOnPage, unsettled, visibleJobs } from '../connection/receipts'
import { StopButton } from './progress'
import { splitSelection } from './sessionModel'
import { groupNote, locationsFor, matchesProject, projectAction, projectLabel, projectNote, projectRowLabel, restyle, shortProject, type Adding } from './projectModel'
import { message, Problem } from '../connection/transport'
import { here, home, put, rememberReview, selectProject, show, useFilter, useNavigation, type Detail } from '../stores/navigation'
import { arrange, assignGroup, changeGroup, closeLocal, followMac, groupList, orderGroups, resetGroup, useGroups, type Group } from '../stores/groups'
import { hue, touch, useTheme } from '../theme'

export { projectLabel }
// As in the list: a notebook has no repository and the fork is a worktree.
const projectIcon = (p: Project): Icon => p.groupSession ? SquareTerminal : p.plain ? Notebook : p.worktreeOf === undefined ? Folder : FolderGit2
export function projectChoice(p: Project): Choice {
  return { value: p.id, label: p.name, note: [p.group, projectNote(p)].filter(Boolean).join(' · '), disabled: !p.available, icon: projectIcon(p) }
}
export async function pickProject(title: string, projects: Project[], note?: string) {
  if (!projects.length) { notify('Choose a folder and its permissions in Settings → Mobile on the Mac.'); return }
  const id = await choose(title, projects.map(projectChoice), note)
  return projects.find(p => p.id === id)
}
const icons: Record<string, Icon> = {
  folder: Folder, store: ShoppingCart, office: Building, star: Star, code: Code, notes: Notebook,
  flag:Flag,globe:Globe,swords:Swords,bot:Bot,terminal:SquareTerminal,rocket:Rocket,server:Server,database:Database,smartphone:Smartphone,
  'shopping-cart':ShoppingCart,'book-open':BookOpen,'chart-line':ChartLine,palette:Palette,coffee:Coffee,camera:Camera,
  'gamepad-2':Gamepad2,leaf:Leaf,zap:Zap,flame:Flame,heart:Heart,shield:Shield,cloud:Cloud,package:Package
}
const colorNames: Record<string,string> = {
  fern:'Fern',moss:'Moss',sea:'Sea',heather:'Heather',ember:'Ember',sun:'Sun',bone:'Bone',mist:'Mist'
}
const iconNames: Record<string,string> = { folder: 'Folder', store: 'Store', office: 'Office', star: 'Star', code: 'Code', notes: 'Notes' }

async function leaveProject(p: Project) {
  const device = useGroups.getState().device, page=here()
  const processes = useLink.getState().data?.terminals.filter(s => s.project === p.id) ?? []
  if (!await confirm('Close on this device', projectLabel(p) + '\nIt will move to Recent. The project, the edits and the sessions stay open on the Mac.' +
    processes.map(s => '\n· ' + sessionName(s) + (s.busy ? ' in progress' : '') + (s.reminders?.length ? ' · ' + pluralize(s.reminders.length,'reminder') : '')).join(''), 'Close on this device')) return
  if (await closeLocal(device,p.id) && here()===page && page.project===p.id) home('projects')
}
export async function desktopTab(p:Project):Promise<void> {
  const device=useGroups.getState().device, page=here(), live=currentSession(device)
  const preview=await read(p.id,{kind:'tab'})
  if (!live() || here()!==page) return
  const target=projectLabel(p)
  const mode=!preview.window?'window':preview.open?'close':'open'
  const close=mode==='close'
  const title=mode==='window'?'Show the Mac’s window':close?'Close tab on the Mac':'Open tab on the Mac'
  const affected=[target,
    ...preview.sessions.map(s=>[s.name,s.process,s.busy?'In progress':'',s.reminders?pluralize(s.reminders,'reminder'):''].filter(Boolean).join(' · ')),
    preview.edited?'Unsaved on the Mac · '+(preview.names.join(', ') || pluralize(preview.edited,'document')):'',
    preview.commitDraft?'There is an unfinished commit message.':''
  ].filter(Boolean).join('\n')
  if (preview.busy || close && (preview.edited || preview.commitDraft)) {
    await choose(preview.busy?'Adar is busy':'The tab is still open',[
      {label:'Back',value:'back'}
    ],affected+'\n'+(preview.busy?'Finish the operation or close the dialog in Adar on the Mac.':'Save the changes on the Mac before closing this tab.'))
    return
  }
  if (!permitted(p,'git','terminal') || close && !permitted(p,'output')) {
    await choose('Permissions on the Mac',[{label:'View permissions',value:'permissions'}],
      target+'\n'+accessHelp(close?['git','terminal','output']:['git','terminal'],p)).then(value=>{
        if (value) show({kind:'repoSettings'},p.id)
      })
    return
  }
  const note=mode==='window'?'Adar is still running. Its window will show on the Mac. You can manage the tab afterwards.':
    close?'The tab will close'+(preview.sessions.length?' and the sessions and their reminders will end on every device':'')+
      '. The folder stays shared and you can open the tab again.':
    'The tab will open on the Mac. Depending on its settings a new shell may start. Processes that ended do not come back.'
  if (!await confirm(title,affected+'\n\n'+note,title,close) || !live() || here()!==page) return
  const result=await run(p.id,{kind:'desktopTab',mode,stamp:preview.stamp}).catch(async error=>{
    if (!(error instanceof Problem && error.code==='STALE')) throw error
    if (await confirm('The tab changed','Check the processes and edits again before continuing.','View updated state')) await desktopTab(p)
    return null
  })
  if (!result || !live()) return
  if (close) {
    if (await closeLocal(device,p.id) && here()===page && page.project===p.id) home('projects')
  } else if (mode==='open') await closeLocal(device,p.id,false)
  if (!live()) return
  notify(result.message)
  await sync()
}
export async function projectMenu(p: Project) {
  const choice = await choose(projectLabel(p), [
    { label: 'Terminals', icon: SquareTerminal, value: 'terminal' },
    { label: 'Launch an agent', icon: Bot, value: 'launcher' },
    ...(p.groupSession ? [] : p.plain ? [{ label: 'Initialize repository', icon: GitBranch, value: 'init' }] : [
      { label: 'Graph', icon: GitFork, value: 'graph' }, { label: 'Branches and references', icon: GitBranch, value: 'refs' },
      { label: 'Review the work', icon: GitPullRequest, value: 'work' }, { label: 'Fetch', icon: CloudDownload, value: 'fetch' }
    ]),
    ...(!p.groupSession ? [{ label: 'Files', icon: FileCode2, value: 'files' }] : []),
    { label: 'Organize on this device', icon: Palette, value: 'organize' },
    { label: 'Project settings', icon: Settings, value: 'settings' },
    { label: 'Close on this device', icon: X, value: 'close' },
    ...(!p.groupSession ? [{label:p.open?'Close tab on the Mac…':'Open tab on the Mac…',icon:Laptop,value:'desktop'}]:[])
  ])
  switch (choice) {
    case 'terminal': case 'files': case 'graph': selectProject(p.id, choice); break
    case 'organize': case 'refs': case 'work': case 'launcher': show({ kind: choice },p.id); break
    case 'settings': show({ kind: 'repoSettings' },p.id); break
    case 'fetch': show({ kind: 'sync', mode: 'fetch' },p.id); break
    case 'init': show({ kind: 'newProject' },p.id); break
    case 'close': await leaveProject(p); break
    case 'desktop': await desktopTab(p); break
  }
}
function sessionsNote(data:Snapshot,p:Project) {
  const count=data.terminals.filter(s=>s.project===p.id).length
  return pluralize(count,'session')+' on the Mac'
}
function ProjectRow({ p, data, recent }: { p: Project; data: Snapshot; recent?: boolean }) {
  const t = useTheme()
  const color = hue(t,p.color)
  const { narrow } = usePanel()
  const large = useLarge()
  const selected = useNavigation(s => s.pages.at(-1)?.project === p.id)
  const Glyph = recent ? History : projectIcon(p)
  const pending = data.terminals.some(a => a.project === p.id && a.state === 'needs-you')
  const note = p.available ? (p.groupSession ? sessionsNote(data,p) : projectNote(p)) : 'Folder not available'
  const active = p.active && !recent && <Tag>In front on the Mac</Tag>
  const status = !recent && <View style={large ? [row,{ flexWrap: 'wrap' }] : { alignItems: 'flex-end' }}>
    <View style={[row,{ gap: 4 }]}>
      {!!p.ahead && <Hint color={color}>{'↑' + p.ahead}</Hint>}
      {!!p.behind && <Hint color={color}>{'↓' + p.behind}</Hint>}
      {pending && <Dot halo color={color} />}
    </View>
    {!!p.changes && <Hint color={p.conflicts ? t.bad : t.dim}>{p.conflicts ? pluralize(p.conflicts,'conflict') : pluralize(p.changes,'change')}</Hint>}
  </View>
  async function open() {
    if (!p.available) { notify('Check on the Mac that the folder exists and is still shared.'); return }
    const page=here()
    if (recent && !await closeLocal(data.deviceId,p.id,false)) return
    if (here()===page) selectProject(p.id)
  }
  return <View style={[row, { paddingLeft: 16, minHeight: 56, gap: 0, backgroundColor: selected ? t.selected : undefined }]}>
    <Tap onPress={open} label={projectRowLabel(p,note,pending,!!recent)} selected={selected}
      longPressLabel="Project options" onLongPress={() => projectMenu(p)} style={[row, fill, { gap: 12, paddingVertical: 8, minHeight: 54 }]}>
      <View style={[center, { borderRadius: 9, height: 36, width: 36, backgroundColor: recent ? t.hover : color + '21' }]}>
        <Glyph size={19} color={recent ? t.mid : color} strokeWidth={1.7} />
      </View>
      <View style={[fill, { gap: 2 }]}>
        <View style={[row, { gap: 6 }]}>
          <Label medium lines={large ? 2 : 1} style={{ flexShrink: 1 }}>{p.name}</Label>
          {!large && active}
        </View>
        <Hint lines={narrow ? 2 : 1} mono size={12}>{note}</Hint>
        {large && active && <View style={row}>{active}</View>}
        {large && status}
      </View>
      {!large && status}
    </Tap>
    {recent && pending && <Dot halo color={color} />}
    {recent && <Button variant="link" onPress={open} label={'Open '+shortProject(p)}>Open</Button>}
    <IconButton icon={Ellipsis} label={'Options for ' + shortProject(p)} onPress={() => projectMenu(p)} />
  </View>
}
function unopenedText(n:number) {
  return n===1 ? '1 shared folder is not open on the Mac' : n+' shared folders are not open on the Mac'
}
export function Projects({ data, picker = false }: { data: Snapshot; picker?: boolean }) {
  const t = useTheme()
  const state = useGroups()
  const [query, set] = useFilter(picker ? 'picker' : 'projects')
  const originals = useLink(s=>s.data?.projects)
  const visible = query.trim() ? data.projects.filter(p => matchesProject(p,originals?.find(other=>p.id===other.id),query)) : data.projects
  const groups = groupList(state,visible)
  const recent = state.closed.map(id => visible.find(p => p.id === id)).filter((p): p is Project => !!p)
  return <>
    {picker && <Title title="Switch project" subtitle={data.mac} end={<IconButton icon={Settings} label="Connection and settings" onPress={() => show({ kind: 'connection' })} />} />}
    <Bar style={{ paddingVertical: 9, paddingHorizontal: 16, gap: 8, borderBottomWidth: 0 }}>
      <Find value={query} set={set} placeholder="Project, group, path or branch" />
      <IconButton icon={Plus} label="Add project" onPress={() => show({ kind: 'newProject' })} style={{ backgroundColor: t.hover, borderColor: t.edge, borderWidth: 1 }} />
    </Bar>
    {!!data.unopened && !!data.projects.length && <Banner title={unopenedText(data.unopened)} onPress={sync} />}
    {!data.projects.length && data.unopened ? <Empty icon={FolderOpen} title={unopenedText(data.unopened)}
      note="Open them again in Adar on the Mac. If one has moved, check it in Settings → Mobile.">
      <Button onPress={sync}>Check again</Button>
    </Empty> : !data.projects.length ? <Empty icon={FolderOpen} title="No projects yet" note="Choose the folders you want to share in Settings → Mobile on the Mac.">
      <Button onPress={sync}>Check again</Button>
    </Empty> : !visible.length ? <Empty icon={Search} title="No projects match" note={query}><Button onPress={() => set('')}>Clear search</Button></Empty> :
      <Scroll id="projects">
        {groups.map(g => {
          const members = visible.filter(p => p.groupId === g.id && !state.closed.includes(p.id))
          if (!members.length) return null
          const folded = state.folded.includes(g.id) && !query
          const Glyph = icons[g.icon] ?? Folder
          const Arrow = folded ? ChevronRight : ChevronDown
          const color = hue(t,g.color)
          const held = groupNote(g,groups,data.projects)
          return <View key={g.id}>
            <View style={[row, { paddingLeft: 16, marginTop: 16, gap: 0 }]}>
              <Tap expanded={query ? undefined : !folded} label={[g.name,held,query && 'clear filter'].filter(Boolean).join(', ')}
                style={[row, fill, { minHeight: touch }]} onPress={() => {
                if (query) return set('')
                return arrange(data.deviceId, current => ({folded:folded ? current.folded.filter(id=>id!==g.id) : [...new Set([...current.folded,g.id])]}))
              }}>
                {!!g.id && <View style={[center, { backgroundColor: color + '22', height: 26, width: 26, borderRadius: 7 }]}>
                  <Glyph color={color} size={16} />
                </View>}
                <View style={fill}>
                  <Label size={13} medium lines={2}>{g.name}</Label>
                  {!!held && <Hint size={12} lines={1}>{held}</Hint>}
                </View>
                <Arrow size={18} color={t.mid} />
              </Tap>
              <IconButton icon={CircleEllipsis} label={'Organize ' + g.name} size={17} onPress={() => show({ kind: 'organize' },members[0].id)} />
            </View>
            {!folded && members.map(p => <ProjectRow key={p.id} data={data} p={p} />)}
          </View>
        })}
        {!!recent.length && <Section title="Recent" />}
        {recent.map(p => <ProjectRow key={p.id} p={p} data={data} recent />)}
      </Scroll>}
  </>
}

function GroupActivity({data,g,members}:{data:Snapshot;g:Group;members:Project[]}) {
  const t=useTheme()
  const online=useOnline()
  const summary=useFetches(s=>s.batches.get(g.id))
  const list=members.filter(project=>!project.plain)
  const ids=list.map(p=>p.id)
  const rows=summary?.rows.filter(r=>ids.includes(r.project)) ?? []
  const eligible=list.filter(p=>permitted(p,'git')).map(p=>p.id)
  const retry=summary?retryProjects(summary,eligible):[]
  const uncertain=rows.some(r=>r.status==='unknown')
  const disabled=summary?.busy || !online
  const space=members.find(p=>p.groupSession)
  const sessions=space ? data.terminals.filter(s=>s.project===space.id) : []
  async function fetch(again=false,only?:string) {
    const live=currentSession(data.deviceId)
    if (!live() || disabled) return
    const reviewed=again && summary ? retryProjects(summary,eligible,only) : ids
    const planned=list.filter(p=>reviewed.includes(p.id))
    const labels=planned.filter(p=>eligible.includes(p.id)).map(projectLabel)
    const excluded=planned.filter(p=>!eligible.includes(p.id)).map(p=>projectLabel(p)+' · '+(p.available?'No Git permission':'Folder not available'))
    if (!labels.length || !await confirm(again?'Retry fetch':'Fetch for '+g.name,labels.join('\n')+
      (excluded.length?'\n\nLeft out\n'+excluded.join('\n'):'')+
      '\n\nThe references will be updated on the Mac, without bringing changes into your branch.','Fetch references')) return
    if (!live()) { notify('The connection changed. Review the projects before trying again.'); return }
    // A second view may have started or finished this group in the meantime.
    const current=useFetches.getState().batches.get(g.id)
    if (current?.id!==summary?.id || current?.busy) {
      notify('The group’s fetch changed. Review its results before continuing.')
      return
    }
    await fetchGroup(data.deviceId,g.id,reviewed,again)
  }
  return <>
    {!!list.length && <>
      <Section title={rows.length?'Fetch all · '+rows.filter(r=>r.status==='done').length+' of '+rows.length+' done':'References on the Mac'}/>
      {rows.map(r=>{
        const project=list.find(p=>p.id===r.project)!
        const duplicate=list.some(p=>p!==project && p.name===project.name)
        const done=r.status==='done'
        const failed=retryable(r)
        const unknown=r.status==='unknown'
        const retry=failed && permitted(project,'git')
        return <Row key={r.project} title={duplicate?projectLabel(project):project.name}
          icon={done?CircleCheck:failed?TriangleAlert:unknown?CircleHelp:Clock} note={r.note}
          color={done?t.good:failed||unknown?t.warn:t.mid}
          end={retry?<Button small disabled={disabled} onPress={()=>fetch(true,r.project)}>Retry</Button>:
            unknown && permitted(project,'git')?<Button small onPress={()=>show({kind:'activityResult'})}>Check</Button>:undefined}/>
      })}
      <View style={[row,inset,{flexWrap:'wrap',paddingVertical:6}]}>
        <Button icon={CloudDownload} busy={summary?.busy} disabled={disabled || uncertain || !eligible.length} onPress={()=>fetch()}>
          {rows.length?'Fetch all again':'Fetch all · '+eligible.length}
        </Button>
        {retry.length>1 && <Button disabled={disabled} onPress={()=>fetch(true)}>Retry pending</Button>}
      </View>
      {!rows.length && list.length>eligible.length && <Hint style={inset}>{list.length-eligible.length} without Git access or without an available folder</Hint>}
    </>}
    {space && <>
      <Section title="Group terminals"/>
      {sessions.map(s=><Row key={s.id} title={sessionName(s)} note={[s.process,age(s.since)].filter(Boolean).join(' · ')}
        icon={SquareTerminal} onPress={()=>{
          put('lastSession',s.project,{id:s.id,startedAt:s.startedAt})
          show(splitSelection(s),s.project,'terminal')
        }}/>)}
      {!sessions.length && <Hint style={inset}>There are no open sessions in the group.</Hint>}
      {permitted(space,'terminal')?<View style={[inset,{paddingVertical:8}]}>
        <Button icon={Plus} disabled={!online} onPress={()=>show({kind:'launcher',shell:true},space.id)}>New terminal</Button>
      </View>:<Hint style={inset}>Ask for access to the group’s terminals in Settings → Mobile on the Mac.</Hint>}
    </>}
  </>
}

export function Organize({ data, p }: { data: Snapshot; p: Project }) {
  const state=useGroups()
  const device=data.deviceId
  const items=groupList(state,data.projects,true)
  const [picked,pick]=useState(p.groupId)
  const g=items.find(group=>group.id===picked) ?? items[0]
  const members=data.projects.filter(project=>project.groupId===g.id)
  const index=items.indexOf(g)
  const t=useTheme()
  const ids=items.map(x=>x.id)
  const parents=data.projects.filter(folder=>data.projects.some(child=>child.parent===folder.id && !child.plain))
  async function create() {
    const name=await ask('New group','Group name')
    if (!name?.trim()) return
    const id=randomUUID()
    if (await changeGroup(device,{id,name:name.trim(),color:'fern',icon:'folder',local:true},ids)) pick(id)
  }
  async function appearance() {
    const field=await choose(g.name,[
      {label:'Name',value:'name',note:g.name},
      {label:'Icon',value:'icon',note:iconNames[g.icon],icon:icons[g.icon] ?? Folder},
      {label:'Colour',value:'color',note:colorNames[g.color]}
    ]) as 'name'|'icon'|'color'|null
    if (!field) return
    const value=field==='name' ? (await ask('Rename group','Name',g.name))?.trim() :
      field==='icon' ? await choose('Icon',Object.entries(iconNames).map(([value,label])=>({icon:icons[value],value,label,checked:value===g.icon}))) :
      await choose('Colour',Object.entries(colorNames).map(([value,label])=>({value,label,checked:value===g.color})))
    if (value) await changeGroup(device,restyle(g,field,value),ids)
  }
  function move(direction:number) {
    const order=ids.slice()
    order.splice(index,1)
    order.splice(index+direction,0,g.id)
    return arrange(device,current=>({order:orderGroups(order,current.order)}))
  }
  async function assign() {
    const candidates=data.projects.filter(project=>!project.groupSession && project.groupId!==g.id)
    const member=await pickProject(g.id?'Move to '+g.name:'Take out of its group',candidates)
    if (member) await assignGroup(device,g,[member.id],ids)
  }
  async function groupFolder() {
    const folder=await pickProject('Group a folder’s repositories',parents,'Only repositories the Mac already shares are included.')
    if (!folder) return
    const children=data.projects.filter(child=>child.parent===folder.id && !child.plain)
    const name=await ask('Group '+pluralize(children.length,'repository','repositories'),'Group name',folder.name,
      {note:children.map(child=>child.location).join('\n')+'\nOn this device only.'})
    if (!name?.trim()) return
    const id=randomUUID()
    const group={id,name:name.trim(),color:folder.color,icon:'folder',local:true}
    if (await assignGroup(device,group,children.map(p=>p.id),ids)) pick(id)
  }
  async function remove() {
    const button=g.local?'Delete group':'Reset group'
    const note=g.name+'\nIts custom organization and look will be removed. Each project goes back to its group on the Mac. The sessions stay open.'
    if (!await confirm(button+' on this device',note,button,true)) return
    if (await resetGroup(device,g.id)) pick('')
  }
  async function alias(project:Project) {
    if (Object.hasOwn(state.assigned,project.id)) {
      const mode=await choose(shortProject(project),[
        {label:'Change alias',value:'alias'},
        {label:'Use the Mac’s group',value:'reset'}
      ],'On this device only.')
      if (!mode) return
      if (mode==='reset') { await followMac(device,project.id); return }
    }
    const name=await ask('Alias on this device','Leave empty to use the Mac’s name',project.name,{allowEmpty:true})
    if (name!==null) await arrange(device,current=>({aliases:{...current.aliases,[project.id]:name.trim()}}))
  }
  return <>
    <Title title={g.name} subtitle="Organize on this device" end={<IconButton icon={Plus} label="Create group" onPress={create}/>}/>
    <Scroll id={'organize/'+p.id}>
      <Section title="Groups" end={<View style={row}>
        <IconButton icon={Palette} label="Edit group" disabled={!g.id} onPress={appearance}/>
        <IconButton icon={ArrowUp} label="Move up" disabled={!index} onPress={()=>move(-1)}/>
        <IconButton icon={ArrowDown} label="Move down" disabled={index===items.length-1} onPress={()=>move(1)}/>
      </View>}/>
      <Scroll horizontal style={[row,inset,{paddingVertical:4}]}>
        {items.map(item=>{
          const held=groupNote(item,items,data.projects)
          return <Tap key={item.id} radio label={[item.name,held].filter(Boolean).join(', ')} selected={item.id===g.id} onPress={()=>pick(item.id)}
          style={[row,{borderRadius:10,borderWidth:1,borderColor:item.id===g.id?t.edge:t.line,gap:5,paddingHorizontal:12,minHeight:touch}]}>
          {item.id===g.id && <Check size={16} color={t.accent}/>}
          <Label medium color={hue(t,item.color)}>{item.name}</Label>
          {!!held && <Hint size={12}>{held}</Hint>}
        </Tap>})}
      </Scroll>
      <GroupActivity data={data} g={g} members={members}/>
      <Section title="Projects and aliases"/>
      {members.map(project=><View key={project.id} style={[row,{gap:0,paddingRight:6}]}>
        <Row style={fill} title={project.name} icon={projectIcon(project)} end={false} note={projectNote(project)} onPress={()=>alias(project)}/>
        <IconButton icon={SquareTerminal} label={'Terminals in '+shortProject(project)} onPress={()=>selectProject(project.id,'terminal')}/>
      </View>)}
      {data.projects.some(project=>!project.groupSession && project.groupId!==g.id) &&
        <Row title={g.id?'Add project to the group':'Take project out of its group'} icon={Plus} onPress={assign}/>}
      {!!parents.length && <Row title="Group a folder’s repositories" icon={FolderOpen} onPress={groupFolder}/>}
      {!!g.id && (state.groups.some(item=>item.id===g.id) || Object.values(state.assigned).includes(g.id)) &&
        <Row icon={X} title={g.local?'Delete group from this device':'Reset the Mac’s group'} onPress={remove}/>}
      <Hint style={[inset,{marginTop:16}]}>The groups, aliases and order of this view are yours alone. Git operations and terminals run on the Mac.</Hint>
    </Scroll>
  </>
}

type Form=Extract<Detail,{kind:'newProject'}>
export function NewProject({ data, initial, form }: { data: Snapshot; initial?: Project; form:Form }) {
  const t=useTheme()
  const init=initial?.plain && !initial.groupSession
  const [kind,setKind]=useState<Adding>(init?'init':'open')
  const locations=locationsFor(data.projects,kind)
  const [id,setId]=useState<string|undefined>(init?initial.id:locations[0]?.id)
  const folder=locations.find(item=>item.id===id)
  const [url,setUrl]=useState('')
  const [name,setName]=useState('')
  const [base,setBase]=useState('main')
  const [branchName,setBranchName]=useState('')
  const [selectedGroup,setGroup]=useState<string>()
  const groups=groupList(useGroups(),data.projects)
  const choice=kind==='init' && !form.submitted ? undefined : groups.find(g=>g.id===(form.submitted?form.group:selectedGroup))
  const [busy,setBusy]=useState(false)
  const lock=useRef(false)
  const title=kind==='open'?'Open':kind==='init'?'Initialize repository':'Clone'
  const jobs=useLink(s=>s.jobs), initGrants=useLink(s=>s.initGrants), online=useOnline()
  const job=visibleJobs(jobs,data.projects,initGrants).find(j=>j.id===form.submitted)
  const working=job && unsettled(job)
  const pending=jobs.find(j=>j.project===folder?.id && j.kind===kind && unsettled(j))
  const {value,error}=projectAction(kind,name,url,kind==='init'?base:branchName)
  const device=data.deviceId
  async function location() {
    const picked=await pickProject('Choose location',locations)
    if (picked) setId(picked.id)
  }
  async function group() {
    const value=await choose('Group on this device',[
      {label:'Keep the Mac’s',value:'',checked:!selectedGroup},
      ...groups.filter(g=>g.id).map(g=>({label:g.name,note:groupNote(g,groups,data.projects) || undefined,value:g.id,icon:icons[g.icon],checked:g.id===selectedGroup}))
    ],'Once it is shared from the Mac, you can add the repository to this group on this device.')
    if (value!==null) setGroup(value||undefined)
  }
  async function open(p:Project,add?:Group) {
    const page=here()
    if (add && !await assignGroup(device,add,[p.id],groups.map(g=>g.id))) return
    if (await closeLocal(device,p.id,false) && page===here()) selectProject(p.id)
  }
  async function submit() {
    if (!folder || lock.current || !value || pending || here().detail!==form) return
    const live=currentSession(device)
    if (!live()) return
    lock.current=true
    const to=shortProject(folder)+(value.kind==='init'?'':' / '+value.folder)
    const details=[to,
      value.kind==='clone'?value.url:'',
      value.kind==='open'?'':'Initial branch · '+(value.branch||'The remote’s default'),
      choice?'Group on this device · '+choice.name:'',
      value.kind==='init'?'The folder and its sessions will not show on this device until you share the new repository.':'',
      'Check the repository’s trust and permissions on the Mac before opening it on this device.'
    ].filter(Boolean).join('\n')
    let receipt:string|undefined
    try {
      if (!await confirm(title+' on '+data.mac,details,title) || here().detail!==form) return
      if (!live()) { notify('The connection changed. Check the destination before continuing.'); return }
      setBusy(true)
      const result=await run(folder.id,value,undefined,id=>{
        receipt=id
        rememberReview(form,{...form,submitted:id,group:choice?.id})
      })
      // Never pop a different page if the user left during a slow clone.
      const current=useLink.getState()
      if (current.identity?.id!==device) return
      const completed=visibleJobs(current.jobs,current.data?.projects,current.initGrants).find(j=>j.id===receipt)
      if (completed && !jobOnPage(completed,here())) notify(result.message)
      await sync()
    } catch (e) {
      const current=here().detail
      if (useLink.getState().identity?.id===device &&
        (!receipt || current?.kind!=='newProject' || current.submitted!==receipt)) notify(message(e))
    } finally { lock.current=false;setBusy(false) }
  }
  if (job && (working || job.result?.status==='done')) {
    const origin=data.projects.find(p=>p.id===job.project)
    const percent=job.percent==null?undefined:Math.min(100,Math.max(0,Math.round(job.percent)))
    const unknown=job.result?.status==='unknown'
    const note=job.kind==='clone'?'Cloning on the Mac…':job.kind==='open'?'Opening on the Mac…':'Initializing on the Mac…'
    const label=unknown?'Unconfirmed':working?job.stopping?'Stopping…':note:'Done on the Mac'
    const candidates=data.projects.filter(p=>!p.plain && p.available && p.id===job.result?.createdProject)
    return <>
      <Title title={jobName(job)} subtitle={data.mac}/>
      <Scroll style={[inset,{paddingTop:20,gap:16}]}>
        <Card style={{padding:16,gap:14}}>
          <View style={row}>
            {!working && <CircleCheck size={23} color={t.good}/>}
            <Label medium size={18} style={fill} accessibilityLiveRegion="polite">{label}</Label>
            {working && !unknown && percent!=null && <Hint mono>{percent}%</Hint>}
          </View>
          {origin && <Hint mono>{shortProject(origin)+(job.kind!=='init' && name.trim()?' / '+name.trim():'')}</Hint>}
          {working && !unknown && percent!=null && <View accessibilityRole="progressbar"
            accessibilityValue={{min:0,max:100,now:percent}} style={{height:5,borderRadius:4,backgroundColor:t.hover}}>
            <View style={{width:(percent+'%') as `${number}%`,backgroundColor:t.accent,height:5,borderRadius:4}}/>
          </View>}
          <Label size={15}>{working && !unknown?'You can leave this view and check the result in Operations.':job.result?.message}</Label>
          {choice && <Hint>{'Group on this device · '+choice.name}</Hint>}
        </Card>
        {job.kind==='clone' && working && !unknown && origin && <StopButton p={origin} job={job} target={name.trim()?shortProject(origin)+' / '+name.trim():undefined}/>}
        {working && <Button onPress={()=>show({kind:'activityResult'})}>{unknown?'Check result':'View operations'}</Button>}
        {!working && <>
          <Hint>In Adar for Mac, open Settings → Mobile and share the repository with this device. Choose the folder to open it here.</Hint>
          <Button disabled={!online} onPress={sync}>Check shared folders</Button>
          {!!candidates.length && <Section title={choice?'Add to '+choice.name+' and open':'Open a shared repository'}/>}
          {candidates.map(p=><Row key={p.id} title={p.name} note={projectLabel(p)} icon={FolderGit2} onPress={()=>open(p,choice)}/>)}
        </>}
      </Scroll>
      <Dock><Button style={fill} variant="main" onPress={()=>home('projects')}>Back to projects</Button></Dock>
    </>
  }
  return <>
    <Title title="Add project" subtitle={data.mac}/>
    <Scroll style={[inset,{paddingTop:16,gap:12}]}>
      <Options value={kind} values={[['open','Open'],['clone','Clone'],['init','Initialize']]} onChange={value=>{
        if (!busy && kind!==value) {
          if (form.submitted) rememberReview(form,{kind:'newProject'})
          setKind(value)
        }
      }}/>
      {job?.result?.status==='failed' && <Banner title={job.result.message} color={t.warn}/>}
      {kind==='clone' && <>
        <Label medium>Remote</Label>
        <TextBox accessibilityLabel="Repository URL" keyboardType="url" autoComplete="off" maxLength={2000}
          value={url} onChangeText={setUrl} placeholder="https://… or git@…" mono/>
        <Hint>Uses the connection set up on the Mac. Do not include passwords or tokens.</Hint>
      </>}
      <Label medium>Location allowed on the Mac</Label>
      {locations.length?<Card><Row icon={Folder} title={folder?.name ?? 'Choose location'}
        note={folder?[folder.group,folder.location].filter(Boolean).join(' · '):'Choose a folder with the permissions it needs.'}
        onPress={location}/></Card>:
        <Hint>On the Mac, open a folder without Git, share it in Settings → Mobile and allow Git. To initialize or clone you also need to edit files.</Hint>}
      {kind!=='init' && <>
        <Label medium>Subfolder</Label>
        <TextBox accessibilityLabel="Subfolder name" mono value={name} onChangeText={setName} placeholder="Name without slashes"/>
      </>}
      {kind!=='open' && <>
        <Label medium>{kind==='init'?'Initial branch':'Initial branch · optional'}</Label>
        <TextBox accessibilityLabel="Initial branch" mono value={kind==='init'?base:branchName}
          onChangeText={kind==='init'?setBase:setBranchName} placeholder={kind==='clone'?'The remote’s default':'main'}/>
      </>}
      {kind!=='init' && groups.some(g=>g.id) && <Row title="Group on this device" note={choice?.name ?? 'Keep the Mac’s'} onPress={group}/>}
      {!!error && <Hint color={t.warn}>{error}</Hint>}
      {pending && <Banner title="There is a pending operation. Check its result." onPress={()=>show({kind:'activityResult'})}/>}
      {kind==='open' && <>
        <Section title="Repositories already shared"/>
        {data.projects.filter(p=>!p.plain).map(p=><Row key={p.id} title={p.name} note={projectLabel(p)}
          disabled={!p.available} icon={FolderOpen} onPress={()=>open(p)}/>)}
      </>}
    </Scroll>
    <Dock><Button style={fill} variant="main" busy={busy} onPress={submit} disabled={!online || !folder || !value || !!pending}>{title}</Button></Dock>
  </>
}
