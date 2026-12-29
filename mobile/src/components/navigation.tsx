import type { ReactNode } from 'react'
import { View } from 'react-native'
import {
  ArrowDown, ArrowUp, Bot, ChevronDown, ChevronLeft, ChevronRight, FileCode2, FileDiff, Folder, GitFork,
  Inbox, Laptop, Maximize, Minimize, PanelLeft, Plus, Search, SquareTerminal, X
} from 'lucide-react-native'
import type { Project, Snapshot } from '@adar/mobile-protocol'
import { Bar, Banner, Button, Dot, Hint, IconButton, Label, Scroll, Tap, center, fill, row, type Icon } from './ui'
import { closeDialog } from './dialogs'
import { jobName, jobOnPage, visibleJobs } from '../connection/receipts'
import { openNotice, reconnect, terminals, useLink, useOnline } from '../connection/session'
import { home, pop, selectProject, show, useNavigation, type Home, type Page, type Section } from '../stores/navigation'
import { prefer, usePreferences } from '../stores/preferences'
import { hue, pillBackground, touch, useSize, useTheme } from '../theme'
import { noticeFrame } from '../theme/geometry'

import { branch, shortProject } from '../features/projectModel'

export const sections: [Section, string, Icon][] = [
  ['terminal','Terminal',SquareTerminal], ['graph','Grafo',GitFork],
  ['changes','Cambios',FileDiff], ['files','Archivos',FileCode2]
]
const homes: [Home, string, Icon][] = [['agents','Agentes',Bot], ['projects','Proyectos',Folder], ['reviews','Revisiones',Inbox]]
export { branch }
export function toggleFocus() {
  useNavigation.setState(s => ({ focused: !s.focused }))
}
export function FocusButton() {
  const focused = useNavigation(s => s.focused)
  return <IconButton icon={focused ? Minimize : Maximize} label={focused ? 'Mostrar barras' : 'Concentración'} onPress={toggleFocus} />
}
function ComputerIcon() {
  const t = useTheme()
  const online = useOnline()
  return <View style={{ width: 25 }}>
    <Laptop color={t.mid} size={22} strokeWidth={1.6} />
    <View style={{ position: 'absolute', right: 0, top: -3, width: 11, height: 11, borderRadius: 6, backgroundColor: online ? t.good : t.warn, borderWidth: 1, borderColor: t.panel }} />
  </View>
}
function SearchButton() {
  return <IconButton icon={Search} label="Buscar y ejecutar acciones" onPress={() => show({ kind: 'palette' })} />
}
function SyncButton({ project: p }: { project: Project }) {
  const online = useOnline()
  const push = p.ahead > 0
  if (!p.available || p.plain || p.operation!=='none' || !!p.conflicts || !p.branch || (!push && !p.behind)) return null
  return <Button small disabled={!online} icon={push ? ArrowUp : ArrowDown} onPress={() => show({ kind: 'sync', mode: push ? 'push' : 'pull' }, p.id)}>
    {push ? 'Push ' + p.ahead : 'Pull ' + p.behind}
  </Button>
}
export function Header({ data, project: p }: { data: Snapshot; project?: Project }) {
  const t = useTheme()
  const online = useOnline()
  const { w, scale, book, controls } = useSize()
  const small = ((book?.before ?? w)-controls) / scale < 350
  return <Bar panel style={{ minHeight: 55, gap: 3, paddingLeft: controls+(p ? 0 : 16), paddingRight: 6 }}>
    {p && <IconButton icon={ChevronLeft} width={32} size={19} label="Volver a la lista" onPress={() => home(useNavigation.getState().pages.at(-1)!.home)} />}
    <Tap style={[row, fill, { gap: 7, minHeight: touch }]}
      onPress={() => show({ kind: p ? 'projectPicker' : 'connection' })} longPressLabel="Conexión con el Mac"
      onLongPress={p ? () => show({ kind: 'connection' }) : undefined}>
      {(!p || !small) && <ComputerIcon />}
      <View style={[fill, { gap: 1 }]}>
        <View style={[row, { gap: 4 }]}>
          <Label strong size={16} lines={1} style={{ flexShrink: 1 }}>{p?.name ?? data.mac}</Label>
          {!!p && !!(p.location || p.group) && <Hint size={12} lines={1} ellipsizeMode="middle" style={{ maxWidth: '44%' }}>
            {p.location || p.group}
          </Hint>}
          <ChevronDown size={14} color={t.dim} />
        </View>
        {p ? <Tap label={p.plain?'Elegir proyecto':'Ramas y referencias'} onPress={()=>show({kind:p.plain?'projectPicker':'refs'})} style={[row, { marginLeft: -3, gap: 3, minHeight:21 }]}>
          <Dot color={hue(t,p.color)} /><Hint mono size={12} lines={1} style={fill}>{branch(p)}</Hint>
        </Tap> : <Hint lines={1}>{(online ? 'En línea' : 'Sin conexión') + (data.power.onBattery ? ' · con batería' : ' · con corriente')}</Hint>}
      </View>
    </Tap>
    {p && !small && <SyncButton project={p} />}
    <SearchButton />
  </Bar>
}

export function Tabs({ data, page, project: p, pullCount = 0, large = false, rail = false }: {
  data: Snapshot; page: Page; project?: Project; pullCount?: number; large?: boolean; rail?: boolean
}) {
  const t = useTheme()
  const { w, scale } = useSize()
  const names = large && (w / scale > 860 || !!p && w / scale > 760)
  const pending = data.terminals.filter(a => a.agent && a.state === 'needs-you').length
  const badges: Partial<Record<Home | Section,number>> = { agents: pending, reviews: pullCount }
  const options = p ? sections.filter(([section]) => !p.plain || (!p.groupSession && section === 'files') || section === 'terminal') : homes
  return <View style={[row, { gap: 1, padding: large ? 3 : 0 }, rail && {flexDirection:'column',alignItems:'stretch',paddingHorizontal:6}, large && p && { borderRadius: 12, backgroundColor: t.bg, borderColor: t.edge, borderWidth: 1 }]}>
    {options.map(([id, title, Glyph]) => {
      const active = p ? page.section === id : page.home === id && !page.section
      const count = badges[id] ?? 0
      return <Tap key={id} onPress={() => p ? selectProject(p.id, id as Section) : home(id as Home)}
        selected={active} label={title + (count ? ', ' + count + (count === 1 ? ' pendiente' : ' pendientes') : '')}
        style={[center, { borderRadius: 12, minHeight: large ? touch : 50, gap: 2, paddingVertical: 5 },
          large ? { paddingHorizontal: 10, flexDirection: 'row', gap: 6, minWidth: touch } : rail ? { minHeight:62 } : fill]}>
        <View>
          <Glyph color={active ? t.text : t.dim} strokeWidth={1.8} size={large ? 19 : 21} />
          {!!count && <View style={[center, { position:'absolute', left: 18, top: -4, backgroundColor: t.fill, borderRadius: 11, paddingHorizontal: 5, minWidth: 18, height: 18 }]}>
            <Label color={t.ink} size={11} strong>{count > 99 ? '99+' : count}</Label>
          </View>}
        </View>
        {(!large || names) && <Label size={large ? 14 : 12} medium lines={1} adjustsFontSizeToFit color={active ? t.text : t.dim}
          style={{ marginLeft: large && count ? 12 : 0 }}>{title}</Label>}
      </Tap>
    })}
  </View>
}
export const Bottom = (props: Parameters<typeof Tabs>[0]) => {
  const t = useTheme()
  return <View style={{ paddingHorizontal: 8, paddingTop: 6, paddingBottom: 4, backgroundColor: t.panel, borderTopColor: t.edge, borderTopWidth: 1 }}>
    <Tabs {...props} />
  </View>
}
export function Top({ data, page, project: p, pullCount }: Parameters<typeof Tabs>[0]) {
  const t = useTheme()
  const { wide,book,controls } = useSize()
  const sidebar = usePreferences(s => s.sidebar)
  const selected = page.section && p
  if (book) return <View style={{flexDirection:'row',backgroundColor:t.panel}}>
    <View style={{width:book.before,justifyContent:'center'}}><Header data={data} project={p}/></View>
    <View style={{width:book.gap,backgroundColor:t.bg}}/>
    <View style={{width:book.after,justifyContent:'center'}}>
      <Bottom page={page} data={data} project={p} pullCount={pullCount}/>
    </View>
  </View>
  return <>
    <Bar style={{ gap: 6, paddingLeft:controls || 12, paddingRight: 4 }}>
      <Tap label={data.mac + ', ver conexión'} style={[row, { minHeight: touch, gap: 5, maxWidth: '21%' }]} onPress={() => show({ kind: 'connection' })}>
        <ComputerIcon /><Label lines={1} style={{ flexShrink: 1 }} size={14} medium>{data.mac}</Label>
      </Tap>
      <Tabs large data={data} page={page} pullCount={pullCount} />
      <View style={fill}>
        <Scroll horizontal style={{ gap: 6, alignItems:'center' }}>
          {data.projects.map((project, i) => <View key={project.id} style={[row, { gap: 5 }]}>
            {!!project.group && data.projects[i-1]?.groupId !== project.groupId &&
              <Tap label={'Organizar grupo '+project.group} hitSlop={(touch-36)/2} onPress={() => show({ kind: 'organize' },project.id)} style={[center, { paddingHorizontal: 9, backgroundColor: pillBackground(t,hue(t,project.color)), borderRadius: 7, minHeight: 36 }]}>
                <Label color={hue(t,project.color)} size={14} medium>{project.group}</Label>
              </Tap>}
            <Tap onPress={() => selectProject(project.id)} selected={selected?.id === project.id}
              label={project.groupSession ? 'Terminales de '+(project.group||project.name) : shortProject(project)}
              style={[row, { gap: 4, paddingHorizontal: 10, minWidth:touch, justifyContent:'center', minHeight: touch, borderRadius: 8, borderBottomWidth: 2, borderBottomColor: hue(t,project.color) }]}>
              {data.terminals.some(a => a.project === project.id && a.state === 'needs-you') && <Dot halo />}
              {project.groupSession?<SquareTerminal color={hue(t,project.color)} size={18}/>:<Label size={14} medium>
                {project.location ? [project.name,project.location].join(' · ') : project.name}
              </Label>}
            </Tap>
          </View>)}
        </Scroll>
      </View>
      <IconButton icon={Plus} label="Añadir proyecto" onPress={() => show({ kind: 'newProject' })} />
      <SearchButton />
    </Bar>
    {!!selected && <Bar panel style={{ gap: 6 }}>
      {wide && <IconButton icon={PanelLeft} label={sidebar ? 'Ocultar panel lateral' : 'Mostrar panel lateral'} onPress={() => prefer({ sidebar: !sidebar })} />}
      <Tap style={[fill, row, { minHeight: touch, gap: 5 }]} onPress={() => show({ kind: p.plain ? 'projectPicker' : 'refs' })}>
        <Dot color={hue(t,p.color)} halo />
        <Label style={{ flexShrink: 1 }} medium lines={1}>{branch(p)}</Label>
        <ChevronDown size={16} color={t.dim} />
      </Tap>
      <SyncButton project={p} />
      <Tabs large page={page} data={data} project={p} />
    </Bar>}
  </>
}
export function Connectivity({ children }: { children: ReactNode }) {
  const { jobs: allJobs, status, feedback, data, initGrants } = useLink()
  const origin = feedback?.project && data?.projects.find(p => p.id === feedback.project)
  const location = origin && [origin.group, origin.name, origin.location].filter(Boolean).join(' / ')
  const destination = feedback?.summary || feedback?.session || feedback?.pull || feedback?.project
  const {book,w,h,scale,fold} = useSize()
  const page=useNavigation(s=>s.pages[s.pages.length-1])
  const list = (!page.project && !page.detail) || page.detail?.kind === 'activity'
  const {frame,compact} = noticeFrame(w,h,scale,list,fold)
  const jobs = visibleJobs(allJobs, data?.projects, initGrants).filter(j=>!jobOnPage(j,page))
  const t = useTheme()
  const unknown = jobs.filter(j => j.result?.status === 'unknown')
  const working = jobs.find(j => !j.result || j.result.status === 'running')
  const connected = status === 'online'
  return <View style={fill}>
    <View style={book && {width:book.before}}>
    {!connected && <Banner title={status === 'lost' ? 'Sin conexión · última lectura' : 'Reconectando · solo lectura'} onPress={() => show({ kind: 'connection' })}
      action={status === 'lost' && <Button small onPress={reconnect}>Reconectar</Button>}/>}
    {!!unknown.length && <Banner title={'Sin confirmar · ' + unknown.map(jobName).join(', ')}
      onPress={() => show({ kind: 'activityResult', receipt:unknown.length===1?unknown[0].id:undefined })}>
      <Hint>Comprobar</Hint>
    </Banner>}
    {connected && working && <Banner title={'En curso · ' + jobName(working) + (working.percent == null ? '' : ' ' + working.percent + '%')} color={t.info}
      onPress={() => show({ kind: 'activityResult', receipt:working.id })}><Hint>Ver operación</Hint></Banner>}
    </View>
    {children}
    {feedback && <View key={[feedback.at,feedback.project,feedback.session,feedback.pull].join('/')}
      accessibilityLiveRegion="polite" style={{ position: 'absolute', ...frame, backgroundColor: t.selected, borderRadius: 14, borderWidth: 1, borderColor: t.edge }}>
      <View style={[row, { paddingLeft: 14, paddingVertical: 4, gap: 4 }]}>
        <Tap style={[fill, row, { minHeight: touch }]}
          label={[feedback.title,location,destination ? 'Abrir' : 'Cerrar aviso'].filter(Boolean).join(', ')}
          onPress={() => { if (useLink.getState().feedback === feedback) openNotice(feedback) }}>
          <View style={[fill,{ gap: 2 }]}>
            <Label medium lines={4} size={15}>{feedback.title}</Label>
            {!!location && <Hint lines={2}>{location}</Hint>}
          </View>
          {!!destination && (compact ? <ChevronRight color={t.accent} size={18} /> :
            <Label medium color={t.accent} size={14}>Abrir</Label>)}
        </Tap>
        <IconButton label="Cerrar aviso" icon={X} onPress={() => useLink.setState({ feedback: undefined })} />
      </View>
    </View>}
  </View>
}
