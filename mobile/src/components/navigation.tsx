import type { ReactNode } from 'react'
import { View, type ViewStyle } from 'react-native'
import {
  ArrowDown, ArrowUp, Bot, ChevronDown, ChevronRight, FileCode2, FileDiff, Folder, GitFork,
  Inbox, Laptop, Maximize, Minimize, PanelLeft, Plus, Search, SquareTerminal, X
} from './icons'
import type { Project, Snapshot } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { Bar, Banner, Button, Count, Dot, Hint, IconButton, Label, Scroll, Tap, backIcon, center, fill, row, type Icon } from './ui'
import { closeDialog } from './dialogs'
import { jobName, jobOnPage, visibleJobs } from '../connection/receipts'
import { openNotice, reconnect, terminals, useLink, useOnline } from '../connection/session'
import { home, pop, selectProject, show, useNavigation, type Home, type Page, type Section } from '../stores/navigation'
import { prefer, usePreferences } from '../stores/preferences'
import { hue, pillBackground, touch, useSize, useTheme } from '../theme'
import { barScale, capped, noticeFrame } from '../theme/geometry'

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
function SyncButton({ project: p, small }: { project: Project; small?: boolean }) {
  const online = useOnline()
  const push = p.ahead > 0
  if (!p.available || p.plain || p.operation!=='none' || !!p.conflicts || !p.branch || (!push && !p.behind)) return null
  const n = push ? p.ahead : p.behind
  const name = push ? 'Push' : 'Pull'
  // With little room the arrow stands for the word, never for the button.
  return <Button small disabled={!online} cap={barScale} icon={push ? ArrowUp : ArrowDown} label={name + ', ' + pluralize(n,'commit')}
    style={small && { paddingHorizontal: 8, gap: 4 }} onPress={() => show({ kind: 'sync', mode: push ? 'push' : 'pull' }, p.id)}>
    {small ? n : name + ' ' + n}
  </Button>
}
export function Header({ data, project: p }: { data: Snapshot; project?: Project }) {
  const t = useTheme()
  const online = useOnline()
  const { w, scale, book, controls } = useSize()
  const small = ((book?.before ?? w)-controls) / capped(scale) < 350
  const connection = () => show({ kind: 'connection' })
  if (!p) return <Bar panel style={{ minHeight: 55, gap: 3, paddingLeft: controls+16, paddingRight: 6 }}>
    <Tap style={[row, fill, { gap: 7, minHeight: touch }]} onPress={connection}>
      <ComputerIcon />
      <View style={[fill, { gap: 1 }]}>
        <View style={[row, { gap: 4 }]}>
          <Label strong cap={barScale} size={16} lines={1} style={{ flexShrink: 1 }}>{data.mac}</Label>
          <ChevronDown size={14} color={t.dim} />
        </View>
        <Hint cap={barScale} lines={1}>{(online ? 'En línea' : 'Sin conexión') + (data.power.onBattery ? ' · con batería' : ' · con corriente')}</Hint>
      </View>
    </Tap>
    <SearchButton />
  </Bar>
  const pick = () => show({ kind: 'projectPicker' })
  const name = <View style={[row, { gap: 4 }]}>
    <Label strong cap={barScale} size={16} lines={1} style={{ flexShrink: 1 }}>{p.name}</Label>
    {!!(p.location || p.group) && <Hint cap={barScale} size={12} lines={1} ellipsizeMode="middle" style={{ maxWidth: '44%' }}>
      {p.location || p.group}
    </Hint>}
    <ChevronDown size={14} color={t.dim} />
  </View>
  const place = <View style={[row, { marginLeft: -3, gap: 3 }]}>
    <Dot color={hue(t,p.color)} /><Hint cap={barScale} mono size={12} lines={1} style={fill}>{branch(p)}</Hint>
  </View>
  const who = [p.name, p.location || p.group].filter(Boolean).join(', ')
  // The project and its branch are two buttons, one under the other, which
  // share the height of the bar. One inside the other hides from VoiceOver.
  const half: ViewStyle = { minHeight: 28, justifyContent: 'center', borderRadius: 7 }
  return <Bar panel style={{ minHeight: 56, paddingVertical: 0, gap: 3, paddingLeft: controls, paddingRight: 6 }}>
    <IconButton icon={backIcon} width={32} size={22} label="Volver a la lista" onPress={() => home(useNavigation.getState().pages.at(-1)!.home)} />
    {!small && <Tap label={'Conexión con el Mac, ' + (online ? 'en línea' : 'sin conexión')} onPress={connection}
      style={[center, { width: 32, height: touch, borderRadius: 10 }]}><ComputerIcon /></Tap>}
    <View style={fill}>
      <Tap label={who + (p.plain ? ', ' + branch(p) : '') + '. Elegir proyecto'} onPress={pick} longPressLabel="Conexión con el Mac"
        onLongPress={connection} style={p.plain ? [half, { minHeight: 56, gap: 1 }] : [half, { paddingTop: 4 }]}>
        {name}
        {p.plain && place}
      </Tap>
      {!p.plain && <Tap label={branch(p) + '. Ramas y referencias'} onPress={() => show({ kind: 'refs' })} style={[half, { paddingBottom: 4 }]}>{place}</Tap>}
    </View>
    <SyncButton project={p} small={small} />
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
  return <View style={[row, { gap: 1, padding: large ? 3 : 0 }, rail && {flexDirection:'column',alignItems:'stretch',gap:4}, large && p && { borderRadius: 12, backgroundColor: t.bg, borderColor: t.edge, borderWidth: 1 }]}>
    {options.map(([id, title, Glyph]) => {
      const active = p ? page.section === id : page.home === id && !page.section
      const count = badges[id] ?? 0
      return <Tap key={id} onPress={() => p ? selectProject(p.id, id as Section) : home(id as Home)}
        selected={active} label={title + (count ? ', ' + count + (count === 1 ? ' pendiente' : ' pendientes') : '')}
        style={[center, { borderRadius: 12, minHeight: large ? touch : 50, gap: 2, paddingVertical: 5 },
          large ? { paddingHorizontal: 10, flexDirection: 'row', gap: 6, minWidth: touch } : rail ? { minHeight:62, paddingHorizontal:2 } : fill]}>
        <View>
          <Glyph color={active ? t.text : t.dim} strokeWidth={1.8} size={large ? 19 : 21} />
          {!!count && <View style={{ position:'absolute', left: 18, top: -4 }}><Count n={count} /></View>}
        </View>
        {(!large || names) && <Label size={large ? 14 : rail ? 11 : 12} cap={rail ? 1.1 : barScale} medium lines={1} adjustsFontSizeToFit minimumFontScale={.8} color={active ? t.text : t.dim}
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
// Also at the top of a sheet, where nothing can be sent without the Mac.
export function Offline() {
  const status = useLink(s => s.status)
  if (status === 'online') return null
  return <Banner title={status === 'lost' ? 'Sin conexión · última lectura' : 'Reconectando · solo lectura'} onPress={() => show({ kind: 'connection' })}
    action={status === 'lost' && <Button small onPress={reconnect}>Reconectar</Button>}/>
}
// "covered" is the page under a sheet: the notice is then drawn over both.
export function Connectivity({ children, covered }: { children: ReactNode; covered?: boolean }) {
  const allJobs = useLink(s => s.jobs), projects = useLink(s => s.data?.projects), initGrants = useLink(s => s.initGrants)
  const { book } = useSize()
  const page=useNavigation(s=>s.pages[s.pages.length-1])
  const list = (!page.project && !page.detail) || page.detail?.kind === 'activity'
  const jobs = visibleJobs(allJobs, projects, initGrants).filter(j=>!jobOnPage(j,page))
  const t = useTheme()
  const unknown = jobs.filter(j => j.result?.status === 'unknown')
  const working = jobs.find(j => !j.result || j.result.status === 'running')
  const connected = useOnline()
  return <View style={fill}>
    <View style={book && {width:book.before}}>
    <Offline />
    {!!unknown.length && <Banner title={'Sin confirmar · ' + unknown.map(jobName).join(', ')}
      onPress={() => show({ kind: 'activityResult', receipt:unknown.length===1?unknown[0].id:undefined })}>
      <Hint>Comprobar</Hint>
    </Banner>}
    {connected && working && <Banner title={'En curso · ' + jobName(working) + (working.percent == null ? '' : ' ' + working.percent + '%')} color={t.info}
      onPress={() => show({ kind: 'activityResult', receipt:working.id })}><Hint>Ver operación</Hint></Banner>}
    </View>
    {children}
    {!covered && <Feedback list={list} />}
  </View>
}
export function Feedback({ list = false }: { list?: boolean }) {
  const feedback = useLink(s => s.feedback)
  const data = useLink(s => s.data)
  const {w,h,scale,fold} = useSize()
  const t = useTheme()
  if (!feedback) return null
  const origin = feedback.project && data?.projects.find(p => p.id === feedback.project)
  const location = origin && [origin.group, origin.name, origin.location].filter(Boolean).join(' / ')
  const destination = feedback.summary || feedback.session || feedback.pull || feedback.project
  const {frame,compact} = noticeFrame(w,h,scale,list,fold)
  return <View key={[feedback.at,feedback.project,feedback.session,feedback.pull].join('/')}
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
  </View>
}
