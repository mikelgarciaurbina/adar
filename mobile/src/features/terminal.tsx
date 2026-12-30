import { useContext, useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, AppState, Platform, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import {
  ArrowDown, ArrowDownToLine, ArrowUp, Bot, ChevronDown, ClipboardPaste, Clock, Columns2, Copy, Ellipsis,
  Eye, FileDiff, GitPullRequest, Keyboard as KeyboardIcon, Link, Lock, MessageSquare, Minus, Plus, Search, Settings,
  SquareTerminal, Trash2, WrapText, X
} from '../components/icons'
import { isPicturePath } from '@adar/core'
import { pluralize } from '@adar/core/plural'
import type { MobileTerminal, Project, Snapshot } from '@adar/mobile-protocol'
import { Banner, Bar, Button, Denied, Dock, Dot, Empty, Find, Hint, IconButton, Label, Row, Scroll, Section,
  Tag, Tap, Title, age, center, fill, inset, perform, row } from '../components/ui'
import { LocalView, type LocalPort } from '../components/localView'
import { FocusButton, toggleFocus } from '../components/navigation'
import { choose, closeControlDialog, confirm, inform } from '../components/dialogs'
import { accessHelp } from '../connection/permissions'
import { pageAddress, privatePage } from './webModel'
import { terminalKeys, useShortcut, useWindowState } from '../stores/window'
import { FoldActions } from '../components/foldActions'
import { useKeyboard } from '../components/keyboard'
import { WindowRef } from '../components/windowView'
import { usePanel } from '../components/panels'
import { notify, permitted, run, sessionName, sync, terminals, useLink, useOnline, useRead, useSession } from '../connection/session'
import { here, isSheet, pop, put, selectProject, show, useFilter, useNavigation } from '../stores/navigation'
import { agentKey, composerKey } from '../stores/buffers'
import { usePreferences, prefer } from '../stores/preferences'
import { touch, useTheme } from '../theme'
import { projectLabel, shortProject } from './projectModel'
import { MAX_INPUT } from '@adar/mobile-protocol'
import { formatPaste, combine, InputGate, needsPasteReview, pasteSummary, pathLocation, shortcuts, type Modifier } from './terminalKeys'
import { AgentComposer, AgentMark, agents, agentStatus, goAgent } from './agents'
import { AgentPrompt } from './agentRequest'
import { Stats } from './git'
import { readClipboard } from './pastePrompt'
import { turnSize } from './turnModel'
import { afterClosing, replacePane, splitSelection, terminalTarget } from './sessionModel'
import { bookmarkKey, reading, splitAt, terminalFit, type Reading } from './terminalPosition'
import terminalHTML from '../generated/terminal'

export function SessionState({ session }: { session: MobileTerminal }) {
  const t = useTheme()
  const color = session.state ? t.accent : t.dim
  return <Dot color={color} halo={session.state === 'needs-you'} working={session.state === 'working'}
    unknown={!!session.agent && !session.state && !session.known} hollow={!session.state && !session.busy} />
}
export function openTerminal(s: MobileTerminal, secondary?:MobileTerminal, pane?:'first'|'second') {
  if (here().project !== s.project || here().section !== 'terminal') selectProject(s.project,'terminal')
  const current=here().detail
  const next=pane && current?.kind==='session' ? replacePane(current,s,pane==='second') : splitSelection(s,secondary)
  put('lastSession',s.project,{id:next.session,startedAt:next.startedAt})
  show(next,s.project,'terminal',current?.kind==='session')
}
export function Sessions({ data, p, selected, split, second, cancel }: {
  data: Snapshot; p: Project; selected?: string; split?: boolean; second?:boolean; cancel?: () => void
}) {
  const list = data.terminals.filter(s => s.project === p.id)
  const current=useNavigation(s=>s.pages.at(-1)?.detail)
  const other=current?.kind==='session' && current.other ? second ? current.session : current.other : undefined
  function select(s: MobileTerminal) {
    cancel?.()
    if (split) {
      const first=list.find(t=>t.id===selected)
      if (first) openTerminal(first,s)
      else notify('La sesión que querías dividir terminó en el Mac.')
    } else openTerminal(s,undefined,second?'second':'first')
  }
  return <>
    <Title title={split ? 'Abrir al lado' : 'Terminales'} subtitle={projectLabel(p)} back={cancel ?? false}
      end={<IconButton icon={Plus} label="Nueva terminal" onPress={() => show({ kind: 'launcher', shell: true },p.id)} />} />
    {!list.length ? <Empty icon={SquareTerminal} title="Sin terminales abiertas" note={'Inicia una sesión en ' + p.name + ' en el Mac.'}>
      <Button icon={Plus} onPress={() => show({ kind:'launcher', shell:true },p.id)}>Nueva terminal</Button>
      <Button icon={Bot} variant="link" onPress={() => show({ kind:'launcher' },p.id)}>Lanzar un agente</Button>
    </Empty> : <Scroll>
      {list.map(s => <Row key={s.id} selected={selected === s.id} disabled={split ? selected===s.id : other===s.id}
        title={<View style={row}><SessionState session={s} /><Label medium lines={1} style={fill}>{sessionName(s)}</Label><Hint>{age(s.since)}</Hint></View>}
        note={[s.reopened ? 'Reabierta' : null, s.agent || s.process || s.name, s.agent && agentStatus(s),
          s.controller ? 'Controla ' + s.controller : !s.agent && (s.busy ? 'En curso' : 'Abierta'),
          new Date(s.startedAt).toLocaleTimeString('es',{ hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ')}
        onPress={() => select(s)} />)}
    </Scroll>}
  </>
}
async function close(s: MobileTerminal,p: Project) {
  const page=here()
  const n = s.reminders?.length ?? 0
  if (!await confirm('Cerrar terminal en el Mac', [projectLabel(p), sessionName(s),s.process,
    s.busy ? 'Hay un proceso en curso.' : '', n ? n === 1 ? 'Se perderá 1 recordatorio.' : 'Se perderán ' + n + ' recordatorios.' : '',
    'Cerrar terminará la sesión para todos los dispositivos. Para salir sin detenerla, vuelve atrás.'].filter(Boolean).join('\n'), 'Cerrar en el Mac', true)) return
  const result = await run(p.id,{ kind: 'closeTerminal', session: s.id, startedAt: s.startedAt,
    agentRun:s.agentRun,busy:s.busy,reminders:n })
  const last=useNavigation.getState().lastSession[p.id]
  if (last?.id===s.id && last.startedAt===s.startedAt) put('lastSession',p.id,undefined)
  if (here()===page && (page.detail?.kind === 'session' || page.detail?.kind === 'agent')) {
    const remaining=afterClosing(page.detail,s)
    if (remaining==='back') pop()
    else if (remaining) {
      put('lastSession',p.id,remaining)
      show(splitSelection(remaining),p.id,'terminal',true)
    }
  }
  notify(result.message)
  await sync()
}
function TerminalKeys({ modifier, input, dismiss }: {
  modifier?: Modifier; input: (s: string) => void; dismiss: () => void
}) {
  const t = useTheme()
  function key([title, code]: typeof shortcuts[number]) {
    const active = modifier === code
    // Keep the entire cell tappable, including the space between keycaps.
    return <Tap key={code} label={title} selected={active} onPress={() => input(code)}
      style={{ minWidth:touch, minHeight:touch, padding:2, borderRadius:9 }}>
      <View style={[center,{flexGrow:1, backgroundColor:active ? t.fill : t.hover,
        borderColor:active ? t.accent : t.edge, borderWidth:1, borderRadius:8, paddingHorizontal:5 }]}>
        <Label size={15} medium color={active ? t.ink : t.text}>{title==='Ctrl+C' ? '^C' : title}</Label>
      </View>
    </Tap>
  }
  return <View style={[row, { backgroundColor: t.panel, borderTopColor: t.line, borderTopWidth: 1, gap: 2, paddingVertical:2 }]}>
    <Scroll horizontal keepKeyboard style={{ alignItems: 'center', paddingHorizontal: 4 }}>
      {shortcuts.filter(([,code])=>code!=='\r').map(key)}
      <IconButton icon={ClipboardPaste} label="Pegar" onPress={()=>input('paste')} />
    </Scroll>
    {key(['Intro','\r'])}
    <IconButton icon={KeyboardIcon} label="Ocultar teclado y dejar de controlar" onPress={dismiss} />
  </View>
}
export function Terminal({ data, p, id, agent, second, split, startedAt, agentRun, activity }: {
  activity?:()=>void; data: Snapshot; p: Project; id?: string; startedAt?:number; agentRun?:string; agent?: boolean; second?: boolean; split?: boolean
}) {
  const t = useTheme()
  const last = useNavigation(s => s.lastSession[p.id])
  const list = data.terminals.filter(s => s.project === p.id)
  const target = terminalTarget(id,startedAt,last,list[0])
  const active = target?.id
  const s = useSession(active)
  const first=list[0]
  useEffect(()=>{
    if (!id && !last && first) put('lastSession',p.id,{id:first.id,startedAt:first.startedAt})
  },[p.id,id,last,first])
  const [picker, pick] = useState<'list'|'split'>()
  const { compact } = usePanel()
  if (!active || picker) return <Sessions data={data} p={p} selected={active} second={second} split={picker === 'split'} cancel={picker ? () => pick(undefined) : undefined} />
  if (s && s.project===p.id && target?.startedAt!==undefined && s.startedAt!==target.startedAt) return <>
    <Title title="La sesión anterior terminó" subtitle={p.name}/>
    <Empty icon={SquareTerminal} title="Adar ha reabierto la terminal"
      note="Es un proceso nuevo. No se han enviado pulsaciones ni respuestas de la sesión anterior.">
      <Button onPress={()=>s.agent ? goAgent(s) : openTerminal(s)}>Ver la nueva sesión</Button>
    </Empty>
  </>
  if (s?.agent && agentRun && agentRun!==s.agentRun && s.project===p.id) return <>
    <Title title="El agente anterior terminó" subtitle={p.name}/>
    <Empty icon={Bot} title="Hay otro agente en esta terminal" note="Revisa la nueva sesión antes de responder.">
      <Button onPress={()=>goAgent(s)}>Ver la nueva sesión</Button>
    </Empty>
  </>
  if (s && s.project===p.id && agent && !s.agent) return <>
    <Title title="El agente terminó" subtitle={projectLabel(p)} />
    <Empty icon={SquareTerminal} title="Su terminal sigue abierta en el Mac"
      note="Puedes volver a leer la salida. Necesitarás tomar el control para escribir en la terminal.">
      {permitted(p,'output') && <Button onPress={()=>openTerminal(s)}>Ver terminal en lectura</Button>}
      <Button variant="link" onPress={()=>pick('list')}>Ver otras sesiones</Button>
    </Empty>
  </>
  if (!s || s.project !== p.id) return <>
    <Title title="Sesión terminada" subtitle={p.name} />
    <Empty icon={SquareTerminal} title="Esta terminal ya no está disponible" note="Elige otra sesión o abre una nueva.">
      <Button onPress={() => pick('list')} disabled={!list.length}>Ver otra sesión</Button>
      <Button onPress={() => show({ kind: 'launcher',shell: true },p.id)}>Nueva terminal</Button>
    </Empty>
  </>
  if (!permitted(p,'output')) return <>
    <Title title={sessionName(s)} subtitle={projectLabel(p)} back={agent ? pop : () => pick('list')} />
    <Denied grant="output" />
    {s.agent && <Dock><Button style={fill} icon={Clock} onPress={()=>show({kind:'turn',session:s.id,startedAt:s.startedAt,agentRun:s.agentRun},p.id)}>Ver actividad del turno</Button></Dock>}
  </>
  return <Surface key={s.id + s.startedAt} s={s} p={p} agent={agent} device={data.device}
    second={second} sessions={() => pick('list')} info={activity ?? (() => show({kind:'turn',session:s.id,startedAt:s.startedAt,agentRun:s.agentRun},p.id))}
    split={compact || second || list.length < 2 ? undefined : () => split ? openTerminal(s) : pick('split')} divided={split} />
}

let lastAnnouncement = 0
// Under a dialog, or a sheet drawn over the terminal.
const covered = () => useWindowState.getState().modal || isSheet(here())
const appStates = {
  current:()=>AppState.currentState,
  listen(change:(state:string)=>void) {
    const listener=AppState.addEventListener('change',change)
    return ()=>listener.remove()
  }
}

// The lines this turn has written, in the place of the clock. The page it
// opens also has the reminders, so the clock stays on it while there are any.
function TurnButton({s,p,info}:{s:MobileTerminal;p:Project;info:()=>void}) {
  const t=useTheme()
  const { narrow }=usePanel()
  const {data}=useRead(p.id,{kind:'workspace'},!p.plain && !!s.turn?.paths.length)
  const size=turnSize(s.turn,data?.status)
  if (!size) return <IconButton icon={Clock} label="Actividad y recordatorios" onPress={info}/>
  const {files,additions,deletions}=size
  const count=pluralize(files,'archivo')
  const Glyph=s.reminders?.length?Clock:FileDiff
  return <Tap onPress={info} style={[row,{gap:6,minHeight:touch,paddingHorizontal:8,borderRadius:10}]}
    label={['Cambios durante este turno',count,additions && '+'+additions,deletions && '−'+deletions,
      s.reminders?.length && 'Con recordatorios'].filter(Boolean).join(', ')}>
    <Glyph size={16} color={t.dim} strokeWidth={1.75}/>
    {additions===undefined ? <Hint>{narrow?files:count}</Hint> : <Stats file={{additions,deletions}}/>}
  </Tap>
}

function Surface({ s, p, agent, second, sessions, info, split, divided, device }: {
  s: MobileTerminal; p: Project; agent?: boolean; second?: boolean; device: string
  sessions: () => void; info: () => void; split?: () => void; divided?: boolean
}) {
  const t = useTheme()
  const { narrow,scale,width } = usePanel()
  const keyboard = useKeyboard()
  const [short,setShort] = useState(false)
  const squeezed = short && keyboard
  const online = useOnline()
  const [ready, setReady] = useState<LocalPort|null>(null)
  const [live, setLive] = useState(false)
  const [control, setControl] = useState(false)
  const [by, setBy] = useState(s.controller ?? '')
  const [away, setAway] = useState(false)
  const [unread, setUnread] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const copyDeadline = useRef(0)
  function copySelection() {
    copyDeadline.current=Date.now()+2500
    send('copy')
  }
  const mark = bookmarkKey(p.id,s.id,s.startedAt)
  const [fitted,fit]=useFilter(mark+'/fit')
  const [grid,size]=useState<{cols:number;rows:number;temporary?:boolean}>()
  const restore = useRef<Reading | undefined>(undefined)
  const [gap, setGap] = useState(false)
  const [acknowledged,acknowledge] = useFilter('reopened/'+p.id+'/'+s.id+'/'+s.startedAt)
  const [error,setError] = useState('')
  const [modifier, modify] = useState<Modifier>()
  const [search, setSearch] = useState<string>()
  const [editor,setEditor] = useFilter(composerKey(s))
  const compose = editor==='open' && !!s.agent && !!s.agentRun
  function setCompose(value:boolean) {
    if (value && search!==undefined) { find('');setSearch(undefined) }
    setEditor(value ? 'open' : '')
  }
  useEffect(()=>{ if (!s.agent && editor==='open') setEditor('') },[s.agent,editor])
  useShortcut('find',search === undefined ? () => { release();setSearch('') } : undefined)
  useShortcut('split',split ? () => { release();split() } : undefined)
  useEffect(()=>{
    terminalKeys(s.id,control && !compose && search===undefined)
    return () => terminalKeys(s.id,false)
  },[s.id,control,compose,search])
  const font = usePreferences(s => s.font)
  const layout=terminalFit(width,grid?.cols??80,font)
  const displayFont=fitted ? layout.local : font
  const cursor = usePreferences(s => s.cursor)
  const family = usePreferences(s=>s.family)
  const alt = usePreferences(s=>s.alt)
  const focused = useNavigation(s => s.focused)
  const port = useRef<LocalPort | null>(null)
  const pending = useRef(0)
  const generation = useRef(0)
  const bracketed = useRef(false)
  const [attempt, retry] = useState(0)
  const sticky = useRef<Modifier | undefined>(undefined)
  function setModifier(value?: Modifier) { sticky.current = value; modify(value) }
  const active = useRef(false)
  const [keyboardReady, setKeyboardReady] = useState(false)
  const native = useContext(WindowRef)
  function showKeyboard() {
    if (Platform.OS==='android' && native?.current && !keyboard && inputAllowed()) {
      void native.current.showTerminalKeyboard?.().catch(() => undefined)
    }
  }
  // Honour Back until the user explicitly taps the dock or starts a
  // new turn. A hardware keyboard can keep focus with the IME hidden.
  useEffect(()=>{
    if (control && keyboardReady) showKeyboard()
  },[control,keyboardReady])
  const gate = useRef(new InputGate())
  const typing = useRef(false)
  typing.current = !compose && search===undefined
  const [screenReader, setScreenReader] = useState(false)
  const announce = useRef(false)
  announce.current = screenReader
  const target = projectLabel(p) + '\n' + sessionName(s) + ' · ' + new Date(s.startedAt).toLocaleTimeString('es')
  const controlLabel = narrow ? 'Tomar control' : 'Tomar el control'
  const canWrite = permitted(p,'terminal')
  function send(type: string, props: Record<string,unknown> = {}) {
    port.current?.send({ type, ...props })
  }
  function ticket() {
    return gate.current.update(active.current && typing.current ? terminals.lease(s.id) : undefined)
  }
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setScreenReader)
    const listener = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader)
    return () => listener.remove()
  },[])
  useEffect(() => {
    if (!ready) return
    send('init',{ size: displayFont, family, alt, cursor, screenReader, ticket: ticket(),
      theme: {
        foreground: t.text, background: t.bg, cursor: t.accent, cursorAccent: t.bg, selectionBackground: t.accent + '59',
        red: t.bad, green: t.accent, blue: t.info, yellow: t.warn, cyan: t.good, magenta: t.hues[3],
        brightRed: t.bad, brightGreen: t.accent, brightBlue: t.info, brightYellow: t.warn
      } })
  },[displayFont,family,alt,cursor,t,ready,screenReader])
  useEffect(()=>{
    if (!typing.current) setKeyboardReady(false)
    if (ready && active.current) {
      send('control',{ticket:ticket()})
      if (inputAllowed()) {
        port.current?.focus()
        send('focus')
      }
    }
  },[ready,compose,search])
  useEffect(() => {
    if (!ready) return
    pending.current = 0
    setLive(false)
    return terminals.watch(p.id,s.id, {
      reset(cols,rows,gap,from,temporary,initial) {
        size({cols,rows,temporary})
        setError('')
        setGap(gap)
        generation.current++
        bracketed.current = false
        setLive(true)
        pending.current = 0
        const saved=useNavigation.getState().readings[mark]
        restore.current=saved && saved.offset>from ? saved : undefined
        if (saved && !restore.current) { setGap(true); put('readings',mark,undefined) }
        send('reset',{generation:generation.current, from, initial})
        send('resize',{ cols,rows,temporary })
      },
      resize(cols,rows,temporary) { size({cols,rows,temporary}); setLive(true); send('resize',{ cols,rows,temporary }) },
      data(data,end) {
        pending.current += data.length
        if (pending.current > 1_500_000) {
          setReady(null)
          setError('La salida ha avanzado más rápido que la vista. Vuelve a cargar el tramo reciente.')
          return
        }
        if (announce.current && Date.now()-lastAnnouncement >= 10_000 && AppState.currentState==='active' && !covered()) {
          lastAnnouncement=Date.now()
          AccessibilityInfo.announceForAccessibility('Hay salida nueva en '+sessionName(s)+' de '+shortProject(p)+'.')
        }
        const [first,point,more]=splitAt(data,end,restore.current)
        if (point) restore.current=undefined
        send('write',{ data:first, end:point?.offset ?? end, point, generation:generation.current })
        if (more) send('write',{ data:more, end, generation:generation.current })
      },
      control(value,who) {
        const previous = active.current
        active.current = value
        setControl(value)
        setBy(who)
        send('control',{ ticket: ticket() })
        if (!value) {
          setKeyboardReady(false)
          setModifier()
          // Only the WebView that lost control blurs its own input. Another
          // pane may already have a different composer or editor focused.
          if (previous) {
            closeControlDialog(s.id)
            notify(who ? 'Ahora controla ' + who : 'Control devuelto al Mac')
          }
        } else if (!previous && typing.current && AppState.currentState==='active' && !covered()) {
          port.current?.focus()
          send('focus')
        }
      },
      error(reason, action) {
        if (action === 'take' || action === 'width' || action === 'input') { notify(reason); return }
        setError(reason)
        setLive(false)
      }
    },s.startedAt)
  },[ready,p.id,s.id,s.startedAt,attempt,mark])
  function release() { terminals.release(s.id) }
  async function take() {
    if (!permitted(p,'terminal')) {
      await inform('La terminal está en lectura', <View style={[inset,{gap:10}]}>
        <Label medium>{target}</Label>
        <Label>{accessHelp(['terminal'],p)}</Label>
        <Hint>Con este permiso puedes ejecutar órdenes con la cuenta del Mac, incluso fuera de la carpeta compartida.</Hint>
      </View>, 'Volver a la terminal')
      return
    }
    const version = terminals.version(s.id)
    if (by && !await confirm('Tomar control', 'El teclado lo tiene ' + by + '. Pasará a ' + device + '.\n' + target, 'Tomar control')) return
    if (AppState.currentState!=='active') return
    if (search!==undefined) { find('');setSearch(undefined) }
    if (!terminals.take(s.id,version)) notify('Espera a que la sesión esté en directo.')
  }
  function inputAllowed() {
    return active.current && AppState.currentState==='active' && !covered() && typing.current
  }
  function interrupted() {
    release()
    notify('Entrada interrumpida. Revisa lo escrito antes de volver a tomar el control.')
  }
  function input(value: string) {
    if (!inputAllowed()) { interrupted(); return }
    const code = combine(value, sticky.current)
    setModifier()
    if (!terminals.type(s.id,code)) interrupted()
  }
  async function paste(value?: string) {
    const lease = terminals.lease(s.id)
    if (!lease) { notify('Toma control para pegar.'); return }
    const pending = gate.current.beginPaste(lease)
    if (!pending) { interrupted(); return }
    const current = () => pending.current() && terminals.lease(s.id) === lease && AppState.currentState === 'active'
    setModifier()
    try {
      const text = value ?? await readClipboard(Clipboard.getStringAsync,appStates,()=>terminals.release())
      if (!text || !current()) return
      const mode = bracketed.current
      const valueToPaste = formatPaste(text,mode)
      if (new TextEncoder().encode(valueToPaste).length > MAX_INPUT) { release(); notify('El texto supera los 64 KB.'); return }
      const summary = pasteSummary(text)
      if (summary.controls) { release(); notify('El texto contiene controles ocultos. Retíralos antes de pegar.'); return }
      const warning = summary.multiline ? 'Los saltos de línea pueden ejecutar órdenes.' : 'Se escribirá en la terminal activa.'
      if (!await confirm('Revisar antes de pegar', target + '\n' + warning + (summary.trailing ? ' Termina con un salto de línea.' : ''),
        'Pegar',summary.multiline,<Label mono selectable size={13} style={inset}>{summary.preview}</Label>,s.id)) return
      if (!current()) return
      if (bracketed.current !== mode || !terminals.type(s.id,valueToPaste)) interrupted()
    } catch { if (current()) { release(); notify('No se pudo pegar. Revisa la terminal antes de continuar.') } }
    finally { pending.finish() }
  }
  function find(text: string, back = false) { send('find',{ data: text,back }) }
  async function link(value: string,printed:string[] = []) {
    const origin={session:s.id,startedAt:s.startedAt,agent:!!agent}
    if (/^https?:\/\//i.test(value)) {
      release()
      const adar=useLink.getState().identity?.url
      if (pageAddress(value,adar).kind!=='local') return show({ kind:'web',url:value,origin },p.id)
      const privateUrl=privatePage(value,printed,adar)
      const content=<View style={[inset,{gap:12}]}>
        <Label mono size={14} selectable style={{padding:12,borderRadius:10,backgroundColor:t.input}}>{value}</Label>
        <Label size={15} color={t.mid}>Esta página solo está disponible en el Mac. Adar no publica el puerto ni redirige el tráfico.</Label>
        {privateUrl && <><Label size={15}>La terminal muestra otro enlace HTTPS en la IP privada del mismo Mac y el mismo puerto.</Label>
          <Label mono selectable size={13}>{privateUrl}</Label></>}
      </View>
      if (!privateUrl) { await inform('Esta página está en el Mac',content,'Volver a la terminal'); return }
      if (await confirm('Enlace privado del Mac',target,'Revisar enlace',false,content)) show({kind:'web',url:privateUrl,origin},p.id)
      return
    }
    const position = pathLocation(value)
    if (!position) { notify('Abre esa ruta directamente en el Mac.'); return }
    if (!await confirm('Abrir archivo', projectLabel(p)+'\n'+value,'Abrir archivo')) return
    release()
    if (isPicturePath(position.path)) show({ kind:'image',path:position.path,origin },p.id)
    else show({ kind:'editor', ...position,origin },p.id)
  }
  function incoming(type: string, value: unknown) {
    switch (type) {
      case 'drawn':
        if (value && typeof value === 'object' && 'generation' in value && value.generation === generation.current
          && 'length' in value && typeof value.length === 'number' && 'bracketed' in value) {
          pending.current = Math.max(0,pending.current - value.length)
          bracketed.current = value.bracketed === true
        }
        break
      case 'keyboard':
        if (value && typeof value==='object' && 'ticket' in value && gate.current.matches(value.ticket,terminals.lease(s.id))) {
          setKeyboardReady('focused' in value && value.focused===true)
        }
        break
      case 'input': case 'paste': case 'shortcut': case 'refused': {
        const text=gate.current.read(value,terminals.lease(s.id))
        if (text === undefined) {
          // A delayed edit from before opening the composer could leave
          // a partial command. Never let a fresh Return complete it.
          if (gate.current.fromEarlierTurn(value)) interrupted()
          return
        }
        if (!text || type==='refused' || !inputAllowed()) { interrupted(); return }
        if (type==='shortcut') {
          if (text==='composing') notify('Termina de elegir el texto en el teclado antes de usar este atajo.')
          else if (text==='paste') perform(paste)
          else if (text==='ctrl' || text==='alt') setModifier(sticky.current===text ? undefined : text)
          else if (shortcuts.some(([,code])=>code===text)) input(text)
        } else if (type==='paste' || needsPasteReview(text)) perform(() => paste(text))
        else input(text)
        break
      }
      case 'selecting':
        if (value) release()
        setSelecting(value===true)
        break
      case 'selection':
        if (copyDeadline.current<Date.now() || AppState.currentState!=='active') return
        copyDeadline.current=0
        if (!value) notify('Selecciona el texto antes de copiarlo.')
        else if (typeof value === 'string') perform(async () => { await Clipboard.setStringAsync(value); notify('Texto copiado') })
        break
      case 'position':
        if (value && typeof value==='object' && 'generation' in value && value.generation===generation.current && 'point' in value) {
          const point=reading(value.point)
          if (point || value.point===null) useNavigation.getState().readings[mark]=point
        }
        break
      case 'history-lost': setGap(true); break
      case 'away':
        setAway(value!==false)
        setUnread(value==='new')
        break
      case 'found': if (!value) notify('No se encontró el texto.'); break
      case 'links':
        if (Array.isArray(value)) perform(async () => {
          const links=value.filter((v):v is string=>typeof v==='string' && v.length<=2048).slice(0,40)
          if (!links.length) { notify('No hay rutas ni enlaces en esta zona de la terminal.'); return }
          const dest=await choose('Rutas y enlaces',links.map(text=>({label:text,value:text})),target)
          if (dest) await link(dest,links)
        })
        break
      case 'link': {
        if (value && typeof value==='object' && 'uri' in value && typeof value.uri==='string' && value.uri.length<=2048) {
          const uri=value.uri
          const visible='printed' in value && Array.isArray(value.printed) ?
            value.printed.slice(0,40).filter((v):v is string=>typeof v==='string' && v.length<=2048):[]
          perform(()=>link(uri,visible))
        }
        break
      }
    }
  }
  async function sharedWidth() {
    const epoch=terminals.lease(s.id)
    if (!epoch || !grid) { notify('Toma el control de esta terminal para cambiar su ancho.');return }
    const {cols,temporary}=grid
    const next=temporary ? null : layout.shared
    if (next!=null && next>=cols) return
    if (next!=null && !await confirm('Cambiar ancho en el Mac',target+'\nDe '+cols+' a '+next+
      ' columnas. Los programas de esta terminal se ajustarán para todos hasta que sueltes el control. Puedes ajustar el texto solo aquí desde el menú.',
      'Cambiar en el Mac',false,undefined,s.id)) return
    if (AppState.currentState!=='active' || !terminals.width(s.id,epoch,cols,next))
      notify('El control cambió. Comprueba el tamaño actual de la terminal.')
    else fit('')
  }
  async function options() {
    const action = await choose('Sesión de ' + p.name, [
      { label: 'Buscar en la salida', value:'search', icon: Search },
      { label: 'Rutas y enlaces visibles', value:'links', icon:Link },
      { label: 'Seleccionar texto', value:'select', icon: Copy },
      { label: 'Copiar selección', value:'copy', icon: Copy },
      { label: 'Pegar del portapapeles', value:'paste', icon: ClipboardPaste, disabled: !control || compose || search!==undefined },
      { label: 'Comando anterior', value:'previous', icon: ArrowUp },
      { label: 'Comando siguiente', value:'next', icon: ArrowDown },
      { label: 'Limpiar solo esta vista', value:'clear' },
      { label: fitted?'Volver al tamaño de texto habitual':'Ajustar al ancho',value:'fit',icon:WrapText,checked:!!fitted,
        note:'Solo en este dispositivo'+(grid?' · '+grid.cols+' columnas en el Mac':'') },
      ...(grid && permitted(p,'terminal') && (grid.temporary || layout.shared<grid.cols) ? [{
        label:grid.temporary?'Restaurar ancho del Mac':'Reducir columnas del Mac',value:'width',disabled:!control,
        note:!control?'Requiere tomar control':grid.temporary?'Terminar el ajuste compartido':'De '+grid.cols+' a '+layout.shared+' hasta soltar el control'
      }] : []),
      { label: 'Texto más grande', value:'larger', icon:Plus, disabled:font >= 24 },
      { label: 'Texto más pequeño', value:'smaller', icon:Minus, disabled:font <= 8 },
      { label: focused ? 'Mostrar barras' : 'Modo concentración', value:'focus' },
      ...(split ? [{ label: divided ? 'Cerrar panel secundario' : 'Dividir terminal', value:'split', icon: Columns2 }] : []),
      { label: 'Nueva terminal', value:'new', icon: Plus },
      { label: 'Ver sesiones del proyecto', value:'list', icon: SquareTerminal },
      ...(s.agent ? [
        { label: 'Redactar para el agente', value:'draft', icon: MessageSquare },
        { label: 'Actividad y recordatorios', value:'info', icon: Clock },
        { label: 'Revisar el trabajo', value:'work', icon: GitPullRequest }
      ] : []),
      { label: 'Preferencias', value:'settings', icon:Settings },
      { label: 'Cerrar terminal en el Mac', value:'close', danger:true, icon: Trash2 }
    ],target,undefined,control ? s.id : undefined)
    switch (action) {
      case 'list': sessions(); break
      case 'links': release(); send('links'); break
      case 'select': release(); send('select'); break
      case 'copy': copySelection(); break
      case 'paste': await paste(); break
      case 'search': release(); setSearch(''); break
      case 'clear': send('clear'); break
      case 'previous': case 'next': send('jump',{ back: action === 'previous' }); break
      case 'fit': fit(fitted?'':'fit');break
      case 'width': await sharedWidth();break
      case 'smaller': case 'larger': fit(''); await prefer({ font: font + (action === 'larger' ? 1 : -1) }); break
      case 'focus': toggleFocus(); break
      case 'split': split?.(); break
      case 'work': show({ kind:'work',session:s.agent?agentKey(s):undefined },p.id); break
      case 'draft': setCompose(true); break
      case 'info': info(); break
      case 'new': show({ kind:'launcher', shell:true },p.id); break
      case 'settings': show({ kind:'settings' }); break
      case 'close': await close(s,p); break
    }
  }
  return <View onLayout={e=>setShort(e.nativeEvent.layout.height<310*scale)} style={[fill, control && (divided || squeezed) && {
    outlineColor:t.accent, outlineWidth:1, outlineOffset:-1
  }]}>
    <Bar style={[{ gap:4, paddingLeft:agent ? 4 : 12, paddingRight:4 },squeezed && {minHeight:touch,paddingVertical:0}]}>
      {agent && <IconButton icon={X} label="Volver a la lista" onPress={pop} />}
      <Tap onPress={sessions} style={[row,fill,{ gap:6,minHeight:touch }]}
        label={[sessionName(s),shortProject(p),s.agent && agentStatus(s),control && 'Tienes el control',
          (grid?.temporary || fitted) && grid && grid.cols+' columnas','Cambiar de sesión'].filter(Boolean).join(', ')}>
        <SessionState session={s} />
        {s.agent ? <AgentMark name={s.agent} size={19} /> : <SquareTerminal size={18} color={t.dim} />}
        <View style={fill}>
          <Label size={15} medium lines={1}>{sessionName(s)}</Label>
          {(agent || focused || divided || second || control || grid?.temporary || fitted) ? <Hint size={12} lines={1}>
            {grid?.temporary ? 'Ancho compartido · '+grid.cols+' columnas' :
              fitted ? 'Ajuste local · '+(grid?.cols??'…')+' columnas' : p.name + ' · ' + (p.branch ?? s.process ?? 'Mac')}
          </Hint>:null}
        </View>
        <ChevronDown size={16} color={t.dim} />
      </Tap>
      {s.agent && <TurnButton s={s} p={p} info={info}/>}
      {focused && <FocusButton />}
      <IconButton label="Opciones de terminal" icon={Ellipsis} onPress={options} />
    </Bar>
    {search !== undefined && <Bar>
      <Find value={search} set={setSearch} autoFocus placeholder="Buscar en la salida" onSubmit={() => find(search)} />
      <IconButton icon={ArrowUp} label="Anterior" onPress={() => find(search,true)} />
      <IconButton icon={ArrowDown} label="Siguiente" onPress={() => find(search)} />
      <IconButton icon={X} label="Dejar de buscar" onPress={() => { find(''); setSearch(undefined) }} />
    </Bar>}
    {s.reopened && !acknowledged && !squeezed && <Banner
      title={s.reopened==='resume' ? 'Terminal reabierta. Comprueba en la salida si el agente recuperó la conversación.'
        : 'Nueva shell tras reiniciar Adar. El proceso anterior terminó.'}
      color={t.info} onPress={()=>acknowledge('seen')}><X size={15} color={t.info}/></Banner>}
    {error ? <Banner title={error}><Button small onPress={() => { setError(''); retry(n => n+1); setReady(port.current) }}>Reintentar</Button></Banner> :
      gap && <Banner title="Falta salida anterior. Mostramos el tramo recuperado." onPress={() => setGap(false)}><X size={15} color={t.warn} /></Banner>}
    <View style={fill}>
      <LocalView html={terminalHTML} port={port} label={'Terminal de ' + target} loading="Abriendo la terminal…"
        onMessage={incoming} onReady={setReady} onReset={() => {
          setReady(null); setLive(false); setSelecting(false); copyDeadline.current=0; release()
        }} />
      {away && !squeezed && <Button icon={ArrowDownToLine} small style={{ position:'absolute', right:12, bottom:8 }} onPress={() => send('bottom')}>{unread?'Nueva salida · Ir al final':'Ir al final'}</Button>}
    </View>
    <FoldActions extra={<TerminalContext session={s} project={p} sessions={sessions} info={info}/>}>
    {selecting ? <Bar panel>
      <Hint style={fill}>Toca el inicio y el final del texto</Hint>
      <Button small onPress={copySelection}>Copiar</Button>
      <IconButton label="Cancelar selección" icon={X} onPress={()=>send('deselect')}/>
    </Bar> : <>
    {s.agent==='claude' && online && <AgentPrompt s={s} p={p} short={short} typing={keyboard}
      inspect={()=>show({kind:'turn',session:s.id,startedAt:s.startedAt,agentRun:s.agentRun},p.id)}/>}
    {!!agent && !s.request && !control && !compose && (s.state === 'needs-you' ?
      <Banner title="El agente espera. Revisa la petición en su terminal o continúa en el Mac." color={t.accent} /> :
      !s.known && <Banner title="Esta sesión no informa de su estado. Revisa la terminal antes de responder." color={t.mid} />)}
    {compose && s.agent ?
      <AgentComposer key={s.agentRun} squeezed={squeezed} s={s} p={p} control={control} take={take} close={() => setCompose(false)} /> :
      control ? <>
        <Dock style={[{ paddingVertical:2, paddingHorizontal:12, gap:4, borderTopColor:t.accent, borderTopWidth:2 },squeezed && {display:'none'}]}>
          <Tap style={[fill,row,{ minHeight:touch,gap:8 }]} onPress={() => {
            port.current?.focus()
            send('focus')
            if (keyboardReady) showKeyboard()
          }}>
            <KeyboardIcon size={18} color={t.accent} />
            <View style={fill}>
              <Label size={13} medium lines={1}>{(keyboardReady ? 'Escribes en ' : 'Toca para escribir en ') + sessionName(s)}</Label>
              <Hint size={12} lines={1}>{(modifier ? (modifier==='ctrl' ? 'Ctrl' : 'Alt') + ' activo · ' : '') + shortProject(p)}</Hint>
            </View>
          </Tap>
          {!!grid && layout.local<font && <IconButton icon={WrapText} selected={!!fitted} onPress={()=>fit(fitted?'':'fit')}
            label={fitted?'Volver al tamaño de texto habitual':'Ajustar al ancho, solo en este dispositivo'}/>}
          {s.agent && <IconButton icon={MessageSquare} label="Redactar para el agente" onPress={() => setCompose(true)} />}
          <Button small onPress={release}>Soltar</Button>
        </Dock>
        <TerminalKeys modifier={modifier} input={data=>send('shortcut',{ data,ticket:ticket() })} dismiss={release} />
      </> : !(short && online && s.request) && <Dock style={{ gap:7 }}>
        <Eye color={t.dim} size={19} />
        <View style={fill}>
          <Label size={13} medium>{!online ? 'Sin conexión' : live ? 'Estás leyendo' : 'Recuperando…'}</Label>
          <Hint size={12} lines={2}>{'El teclado lo tiene ' + (by || 'el Mac')}</Hint>
        </View>
        {s.agent && <IconButton label="Redactar para el agente" icon={MessageSquare} onPress={() => setCompose(true)} />}
        <Button small disabled={!online || !live} icon={!canWrite ? Lock : undefined} onPress={take}
          label={canWrite ? undefined : controlLabel + ', falta permiso. Ver cómo activarlo en el Mac.'}>{controlLabel}</Button>
      </Dock>}
    </>}
    </FoldActions>
  </View>
}

function TerminalContext({session:s,project:p,sessions,info}:{session:MobileTerminal; project:Project; sessions:()=>void; info:()=>void}) {
  const data = useLink(s=>s.data)
  const waiting = data ? agents(data).filter(t=>t.id!==s.id && t.state==='needs-you') : []
  return <>
    <Section title={projectLabel(p)} />
    {s.agent && <Row icon={Clock} title="Cambios y actividad del turno" onPress={info}/>}
    <Row icon={SquareTerminal} title="Cambiar de sesión" onPress={sessions}/>
    {!!waiting.length && <Section title="Otros agentes que te esperan"/>}
    {waiting.map(t=>{
      const owner=data?.projects.find(p=>p.id===t.project)
      return owner && <Row key={t.id} title={sessionName(t)} note={projectLabel(owner)} onPress={()=>goAgent(t)}/>
    })}
  </>
}
