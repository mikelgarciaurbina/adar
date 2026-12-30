import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AccessibilityInfo, AppState, Platform, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import Animated, { FadeIn } from 'react-native-reanimated'
import {
  ArrowDown, ArrowDownToLine, ArrowUp, Bot, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ClipboardPaste, Clock, Columns2, Command, Copy, Ellipsis,
  CornerDownLeft, FileDiff, GitPullRequest, Image, Keyboard as KeyboardIcon, KeyboardOff, Link, Lock, Minus, Plus, Search, Settings,
  SquareTerminal, Trash2, WrapText, X
} from '../components/icons'
import { isPicturePath } from '@adar/core'
import { pluralize } from '@adar/core/plural'
import type { MobileTerminal, Project, Snapshot } from '@adar/mobile-protocol'
import { Banner, Bar, Button, Denied, Dock, Dot, Empty, Find, Hint, IconButton, Label, Row, Scroll, Section,
  Tag, Tap, Title, age, center, fill, inset, perform, row, useLarge } from '../components/ui'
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
import { agentKey } from '../stores/buffers'
import { usePreferences, prefer } from '../stores/preferences'
import { touch, useTheme } from '../theme'
import { projectLabel, shortProject } from './projectModel'
import { MAX_INPUT } from '@adar/mobile-protocol'
import { arrows, barKeys, closesMenu, combine, formatPaste, inMenu, InputGate, needsPasteReview, padKeys, pasteSummary, pathLocation, shortcuts, spokenKey, typedKey,
  wheelKeys, type Modifier } from './terminalKeys'
import { settled } from './requestModel'
import { AgentMark, agents, agentStatus, goAgent } from './agents'
import { AgentPrompt } from './agentRequest'
import { PromptStrip, usePrompt } from './agentPrompt'
import { Stats } from './git'
import { readClipboard } from './pastePrompt'
import { requestKey, turnSize } from './turnModel'
import { afterClosing, replacePane, splitSelection, terminalTarget } from './sessionModel'
import { bookmarkKey, reading, splitAt, terminalFit, type Reading } from './terminalPosition'
import terminalHTML from '../generated/terminal'
import { LOCALE } from '../components/dates'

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
      else notify('The session you wanted to split ended on the Mac.')
    } else openTerminal(s,undefined,second?'second':'first')
  }
  return <>
    <Title title={split ? 'Open beside' : 'Terminals'} subtitle={projectLabel(p)} back={cancel ?? false}
      end={<IconButton icon={Plus} label="New terminal" onPress={() => show({ kind: 'launcher', shell: true },p.id)} />} />
    {!list.length ? <Empty icon={SquareTerminal} title="No open terminals" note={'Start a session in ' + p.name + ' on the Mac.'}>
      <Button icon={Plus} onPress={() => show({ kind:'launcher', shell:true },p.id)}>New terminal</Button>
      <Button icon={Bot} variant="link" onPress={() => show({ kind:'launcher' },p.id)}>Launch an agent</Button>
    </Empty> : <Scroll>
      {list.map(s => <Row key={s.id} selected={selected === s.id} disabled={split ? selected===s.id : other===s.id}
        title={<View style={row}><SessionState session={s} /><Label medium lines={1} style={fill}>{sessionName(s)}</Label><Hint>{age(s.since)}</Hint></View>}
        note={[s.reopened ? 'Reopened' : null, s.agent || s.process || s.name, s.agent && agentStatus(s),
          s.controller && !terminals.lease(s.id) ? 'In use from ' + s.controller : !s.agent && (s.busy ? 'In progress' : 'Open'),
          new Date(s.startedAt).toLocaleTimeString(LOCALE,{ hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(' · ')}
        onPress={() => select(s)} />)}
    </Scroll>}
  </>
}
async function close(s: MobileTerminal,p: Project) {
  const page=here()
  const n = s.reminders?.length ?? 0
  if (!await confirm('Close terminal on the Mac', [projectLabel(p), sessionName(s),s.process,
    s.busy ? 'A process is running.' : '', n ? n === 1 ? '1 reminder will be lost.' : n+' reminders will be lost.' : '',
    'Closing ends the session for every device. To leave without stopping it, go back.'].filter(Boolean).join('\n'), 'Close on the Mac', true)) return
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
type Key = readonly [title: string, code: string]
function Keycap({ of:[title, code], held, ready, press, strip }: {
  of: Key; held: boolean; ready: boolean; press: (key: string) => void; strip?: boolean
}) {
  const t = useTheme()
  // Keep the entire cell tappable, including the space between keycaps.
  return <Tap label={spokenKey(title)} selected={held} disabled={!ready} onPress={() => press(code)}
    style={[{ minWidth:touch, minHeight:touch, padding:strip ? 2 : 3, borderRadius:12 }, !strip && fill]}>
    <View style={[center,{ flexGrow:1, backgroundColor:held ? t.fill : t.hover,
      borderColor:held ? t.accent : t.edge, borderWidth:1, borderRadius:strip ? 8 : 10, paddingHorizontal:strip ? 5 : 3 }]}>
      {strip && code==='paste' ? <ClipboardPaste size={18} color={t.mid} strokeWidth={1.75} /> :
        <Label cap={strip ? 2 : 1.4} lines={1} adjustsFontSizeToFit size={strip ? 15 : 14} medium color={held ? t.ink : t.text}>{strip && title==='Ctrl+C' ? '^C' : title}</Label>}
    </View>
  </Tap>
}
const directions = [ChevronUp,ChevronLeft,ChevronRight,ChevronDown]
const places = [{ top:0, left:touch },{ top:touch, left:0 },{ top:touch, left:2*touch },{ top:2*touch, left:touch }]
function Arrows({ ready, press }: { ready: boolean; press: (key: string) => void }) {
  const t = useTheme()
  const side = 3*touch, middle = 30
  return <View style={{ width:side, height:side, borderRadius:side/2, backgroundColor:t.hover, borderWidth:1, borderColor:t.edge }}>
    <View pointerEvents="none" style={{ position:'absolute', left:(side-middle)/2-1, top:(side-middle)/2-1, width:middle, height:middle,
      borderRadius:middle/2, backgroundColor:t.panel, borderWidth:1, borderColor:t.edge }} />
    {arrows.map(([title, code], i) => <IconButton key={code} icon={directions[i]} size={22} color={t.text} label={spokenKey(title)}
      disabled={!ready} onPress={() => press(code)} style={[{ position:'absolute', borderRadius:touch/2, margin:-1 }, places[i]]} />)}
  </View>
}
// One bar whatever happens, so that nothing has to be turned on to write: the
// keyboard and, under the thumb, what sends. The keys a phone does not have
// unfold over it when they are asked for, or while an agent waits for them.
function TerminalKeys({ agent, menu, asks, ready, open, low, modifier, press, keyboard, hide, attach, busy, fit }: {
  agent: boolean; menu: boolean; asks: boolean; ready: boolean; open: boolean; low: boolean; modifier?: Modifier
  press: (key: string) => void; keyboard: () => void; hide: () => void
  attach?: () => unknown; busy: boolean; fit?: { on: boolean; toggle: () => void }
}) {
  const t = useTheme()
  const large = useLarge()
  const { width,scale } = usePanel()
  // The menu can come up under a finger that was going to Send.
  const shown = useRef(-Infinity)
  useLayoutEffect(()=>{ shown.current = menu ? performance.now() : -Infinity },[menu])
  const enter = () => { if (settled(shown.current,performance.now())) press('\r') }
  const [wanted, want] = useState<boolean>()
  useEffect(()=>want(undefined),[asks])
  const keys = wanted ?? asks
  const cap = (key: Key, strip?: boolean) => <Keycap key={key[1]} of={key} strip={strip} held={modifier===key[1]} ready={ready} press={press} />
  return <View style={{ backgroundColor: t.panel, borderTopColor: t.edge, borderTopWidth: 1 }}>
    {keys && (low || width/scale >= 600 ? <Scroll horizontal keepKeyboard style={{ alignItems:'center', gap:2, paddingTop:4, paddingHorizontal:6 }}>
      {barKeys(agent).map(key => cap(key,true))}
    </Scroll> : <Animated.View entering={FadeIn.duration(140)} style={[row,{ gap:14, paddingTop:12, paddingBottom:6, paddingLeft:9, paddingRight:14 }]}>
      <View style={fill}>{padKeys.map((line,i) => <View key={i} style={[row,{ gap:0 }]}>{line.map(key => cap(key))}</View>)}</View>
      <Arrows ready={ready} press={press} />
    </Animated.View>)}
    <View style={[row, { gap: 4, paddingVertical:4, paddingHorizontal:6 }]}>
      {open ? <IconButton icon={KeyboardOff} label="Hide the keyboard" onPress={hide} /> :
        large || width < 370 ? <IconButton icon={KeyboardIcon} label={agent ? 'Write' : 'Type'} disabled={!ready} onPress={keyboard} /> :
          <Button icon={KeyboardIcon} disabled={!ready} onPress={keyboard} cap={1.4} style={{ paddingHorizontal:11 }}>{agent ? 'Write' : 'Type'}</Button>}
      {attach && <IconButton icon={Image} label="Attach a picture from this device" disabled={!ready || busy} onPress={attach} />}
      {fit && <IconButton icon={WrapText} selected={fit.on} onPress={fit.toggle}
        label={fit.on ? 'Back to the usual text size' : 'Fit to width, on this device only'} />}
      <IconButton icon={Command} label={modifier ? 'Keys, '+(modifier==='ctrl' ? 'Ctrl' : 'Alt')+' is held' : 'Keys'} expanded={keys} onPress={() => want(!keys)}
        color={modifier ? t.accent : keys ? t.text : undefined} style={keys && { backgroundColor:t.selected }} />
      <View style={fill} />
      {agent && !menu ? <Button variant="main" icon={ArrowUp} disabled={!ready} onPress={() => press('\r')} cap={1.4} style={{ paddingHorizontal:13 }}>Send</Button> :
        <Button icon={CornerDownLeft} disabled={!ready} onPress={enter} cap={1.4} style={{ paddingHorizontal:11 }}>Enter</Button>}
    </View>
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
    <Title title="The earlier session ended" subtitle={p.name}/>
    <Empty icon={SquareTerminal} title="Adar reopened the terminal"
      note="It is a new process. No keystrokes or answers from the earlier session were sent.">
      <Button onPress={()=>s.agent ? goAgent(s) : openTerminal(s)}>View the new session</Button>
    </Empty>
  </>
  if (s?.agent && agentRun && agentRun!==s.agentRun && s.project===p.id) return <>
    <Title title="The earlier agent ended" subtitle={p.name}/>
    <Empty icon={Bot} title="There is another agent in this terminal" note="Review the new session before answering.">
      <Button onPress={()=>goAgent(s)}>View the new session</Button>
    </Empty>
  </>
  if (s && s.project===p.id && agent && !s.agent) return <>
    <Title title="The agent ended" subtitle={projectLabel(p)} />
    <Empty icon={SquareTerminal} title="Its terminal is still open on the Mac"
      note="You can go back to what it did and go on in its shell.">
      {permitted(p,'output') && <Button onPress={()=>openTerminal(s)}>View terminal</Button>}
      <Button variant="link" onPress={()=>pick('list')}>View other sessions</Button>
    </Empty>
  </>
  if (!s || s.project !== p.id) return <>
    <Title title="Session ended" subtitle={p.name} />
    <Empty icon={SquareTerminal} title="This terminal is no longer available" note="Choose another session or open a new one.">
      <Button onPress={() => pick('list')} disabled={!list.length}>View another session</Button>
      <Button onPress={() => show({ kind: 'launcher',shell: true },p.id)}>New terminal</Button>
    </Empty>
  </>
  if (!permitted(p,'output')) return <>
    <Title title={sessionName(s)} subtitle={projectLabel(p)} back={agent ? pop : () => pick('list')} />
    <Denied grant="output" />
    {s.agent && <Dock><Button style={fill} icon={Clock} onPress={()=>show({kind:'turn',session:s.id,startedAt:s.startedAt,agentRun:s.agentRun},p.id)}>View the turn’s activity</Button></Dock>}
  </>
  return <Surface key={s.id + s.startedAt} s={s} p={p} agent={agent}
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
  if (!size) return <IconButton icon={Clock} label="Activity and reminders" onPress={info}/>
  const {files,additions,deletions}=size
  const count=pluralize(files,'file')
  const Glyph=s.reminders?.length?Clock:FileDiff
  return <Tap onPress={info} style={[row,{gap:6,minHeight:touch,paddingHorizontal:8,borderRadius:10}]}
    label={['Changes during this turn',count,additions && '+'+additions,deletions && '−'+deletions,
      s.reminders?.length && 'With reminders'].filter(Boolean).join(', ')}>
    <Glyph size={16} color={t.dim} strokeWidth={1.75}/>
    {additions===undefined ? <Hint>{narrow?files:count}</Hint> : <Stats file={{additions,deletions}}/>}
  </Tap>
}

function Surface({ s, p, agent, second, sessions, info, split, divided }: {
  s: MobileTerminal; p: Project; agent?: boolean; second?: boolean
  sessions: () => void; info: () => void; split?: () => void; divided?: boolean
}) {
  const t = useTheme()
  const { narrow,scale,width } = usePanel()
  const keyboard = useKeyboard()
  const [short,setShort] = useState(false)
  const squeezed = short && keyboard
  const [tall,setTall] = useState(true)
  const online = useOnline()
  const [ready, setReady] = useState<LocalPort|null>(null)
  const [live, setLive] = useState(false)
  const [control, setControl] = useState(false)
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
  useShortcut('find',search === undefined ? () => { release();setSearch('') } : undefined)
  useShortcut('split',split ? () => { release();split() } : undefined)
  useEffect(()=>{
    terminalKeys(s.id,control && search===undefined)
    return () => terminalKeys(s.id,false)
  },[s.id,control,search])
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
  const writing = useRef(false)
  const shown = useRef(false)
  useEffect(()=>{ shown.current = true; return ()=>{ shown.current = false } },[])
  const [keyboardReady, setKeyboardReady] = useState(false)
  const native = useContext(WindowRef)
  function showKeyboard() {
    if (Platform.OS==='android' && native?.current && !keyboard && inputAllowed()) {
      void native.current.showTerminalKeyboard?.().catch(() => undefined)
    }
  }
  // Honour Back until the user explicitly taps the terminal or Write. A
  // hardware keyboard can keep focus with the IME hidden.
  useEffect(()=>{
    if (control && keyboardReady) showKeyboard()
  },[control,keyboardReady])
  const gate = useRef(new InputGate())
  const typing = useRef(false)
  typing.current = search===undefined
  const [screenReader, setScreenReader] = useState(false)
  const announce = useRef(false)
  announce.current = screenReader
  const target = projectLabel(p) + '\n' + sessionName(s) + ' · ' + new Date(s.startedAt).toLocaleTimeString(LOCALE)
  const canWrite = permitted(p,'terminal')
  const usable = online && live
  const { attach,strip,busy } = usePrompt(s,p,usable && !!ready,hold,write)
  const [left,leave] = useFilter(mark+'/menu')
  const menu = !!s.agent && inMenu(s,!!left)
  useEffect(()=>{ if (left && !menu) leave('') },[left,menu])
  // Text or an arrow leaves the menu up, though the Mac takes it for answered.
  // It withdraws the card's request too, and whoever typed needs no notice.
  function typedIn(code: string) {
    if (useNavigation.getState().filters[requestKey(s)]) put('filters',requestKey(s),'')
    const next = menu && !closesMenu(code) ? 'open' : ''
    if (next!==left) leave(next)
  }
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
    send('init',{ size: displayFont, family, alt, cursor, screenReader, wheel: canWrite, ticket: ticket(),
      theme: {
        foreground: t.text, background: t.bg, cursor: t.accent, cursorAccent: t.bg, selectionBackground: t.accent + '59',
        red: t.bad, green: t.accent, blue: t.info, yellow: t.warn, cyan: t.good, magenta: t.hues[3],
        brightRed: t.bad, brightGreen: t.accent, brightBlue: t.info, brightYellow: t.warn
      } })
  },[displayFont,family,alt,cursor,t,ready,screenReader,canWrite])
  useEffect(()=>{
    if (!typing.current) setKeyboardReady(false)
    if (ready && active.current) send('control',{ticket:ticket()})
  },[ready,search])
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
          setError('The output went faster than the view. Load the recent part again.')
          return
        }
        if (announce.current && Date.now()-lastAnnouncement >= 10_000 && AppState.currentState==='active' && !covered()) {
          lastAnnouncement=Date.now()
          AccessibilityInfo.announceForAccessibility('New output in '+sessionName(s)+' ('+shortProject(p)+').')
        }
        const [first,point,more]=splitAt(data,end,restore.current)
        if (point) restore.current=undefined
        send('write',{ data:first, end:point?.offset ?? end, point, generation:generation.current })
        if (more) send('write',{ data:more, end, generation:generation.current })
      },
      control(value,who,taken) {
        const interrupts = active.current && taken && writing.current
        const previous = active.current
        active.current = value
        setControl(value)
        send('control',{ ticket: ticket() })
        if (!value) {
          yielded.current = gesture.current
          writing.current = false
          setKeyboardReady(false)
          setModifier()
          // Only the WebView that lost control blurs its own input. Another
          // pane may already have a different editor focused.
          if (previous) closeControlDialog(s.id)
          if (interrupts) notify('Someone is typing ' + (who ? 'from ' + who : 'on the Mac') + '. Tap the terminal to go on.')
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
  async function explain() {
    await inform('You can only read this terminal', <View style={[inset,{gap:10}]}>
      <Label medium>{target}</Label>
      <Label>{accessHelp(['terminal'],p)}</Label>
      <Hint>With this permission you can run commands with the Mac’s account, even outside the shared folder.</Hint>
    </View>, 'Back to the terminal')
  }
  // Everything that types starts here. The Mac listens to one keyboard at a
  // time and it is asked for this one now, without a step for the user. What
  // is typed on the Mac takes it back, and the next tap here asks again.
  async function hold() {
    if (!canWrite) { await explain(); return }
    if (!online || !live) { notify('Wait until the terminal is up to date.'); return }
    if (search!==undefined) { find('');setSearch(undefined);typing.current=true }
    const epoch = await terminals.acquire(s.id)
    if (epoch && inputAllowed()) return epoch
    if (shown.current && AppState.currentState==='active' && !covered()) notify('The terminal did not answer. Nothing was typed.')
  }
  async function write() {
    if (!await hold()) return
    port.current?.focus()
    send('focus')
    if (keyboardReady) showKeyboard()
  }
  async function press(key: string) {
    if (await hold()) send('shortcut',{ data:key,ticket:ticket() })
  }
  const gesture = useRef<number>(undefined)
  const yielded = useRef<number>(undefined)
  // What scrolls the program asks for the keyboard as any key does. It says
  // nothing when it is not given: nobody was writing.
  async function turn(keys: string) {
    if (await terminals.acquire(s.id) && shown.current && AppState.currentState==='active' && !covered()) terminals.type(s.id,keys)
  }
  function inputAllowed() {
    return active.current && AppState.currentState==='active' && !covered() && typing.current
  }
  function interrupted() {
    release()
    notify('Some of what you typed may be missing. Check it before you go on.')
  }
  function input(value: string) {
    if (!inputAllowed()) { interrupted(); return }
    const code = combine(value, sticky.current)
    setModifier()
    if (terminals.type(s.id,code)) typedIn(code)
    else interrupted()
  }
  async function paste(value?: string) {
    const lease = value===undefined ? await hold() : terminals.lease(s.id)
    if (!lease) return
    const pending = gate.current.beginPaste(lease)
    if (!pending) { interrupted(); return }
    const current = () => pending.current() && terminals.lease(s.id) === lease && AppState.currentState === 'active'
    setModifier()
    try {
      const text = value ?? await readClipboard(Clipboard.getStringAsync,appStates,()=>terminals.release())
      if (!text || !current()) return
      const mode = bracketed.current
      const valueToPaste = formatPaste(text,mode)
      if (new TextEncoder().encode(valueToPaste).length > MAX_INPUT) { release(); notify('The text is over 64 KB.'); return }
      const summary = pasteSummary(text)
      if (summary.controls) { release(); notify('The text contains hidden control characters. Remove them before pasting.'); return }
      // An agent takes a paste as text: nothing leaves until Send. A shell can
      // run every line of it.
      const plain = !!s.agent && mode
      const warning = summary.multiline ? 'Line breaks can run commands.' : 'It will be typed in the active terminal.'
      if (!plain && !await confirm('Review before pasting', target + '\n' + warning + (summary.trailing ? ' It ends with a line break.' : ''),
        'Paste',summary.multiline,<Label mono selectable size={13} style={inset}>{summary.preview}</Label>,s.id)) return
      if (!current()) return
      if (bracketed.current === mode && terminals.type(s.id,valueToPaste)) typedIn(valueToPaste)
      else interrupted()
    } catch { if (current()) { release(); notify('Could not paste. Check the terminal before continuing.') } }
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
        <Label size={15} color={t.mid}>This page is only available on the Mac. Adar does not publish the port or redirect traffic.</Label>
        {privateUrl && <><Label size={15}>The terminal shows another HTTPS link on the same Mac’s private IP and the same port.</Label>
          <Label mono selectable size={13}>{privateUrl}</Label></>}
      </View>
      if (!privateUrl) { await inform('This page is on the Mac',content,'Back to the terminal'); return }
      if (await confirm('Private link of the Mac',target,'Review link',false,content)) show({kind:'web',url:privateUrl,origin},p.id)
      return
    }
    const position = pathLocation(value)
    if (!position) { notify('Open that path directly on the Mac.'); return }
    if (!await confirm('Open file', projectLabel(p)+'\n'+value,'Open file')) return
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
          writing.current='focused' in value && value.focused===true
          setKeyboardReady(writing.current)
        }
        break
      case 'input': case 'paste': case 'shortcut': case 'refused': {
        const text=gate.current.read(value,terminals.lease(s.id))
        if (text === undefined) {
          // A delayed edit from before losing the keyboard could leave a
          // partial command. Never let a fresh Return complete it.
          if (gate.current.fromEarlierTurn(value)) interrupted()
          return
        }
        if (!text || type==='refused' || !inputAllowed()) { interrupted(); return }
        if (type==='shortcut') {
          if (text==='composing') notify('Finish choosing the text on the keyboard before using this shortcut.')
          else if (text==='paste') perform(paste)
          else if (text==='ctrl' || text==='alt') setModifier(sticky.current===text ? undefined : text)
          else if (shortcuts.some(([,code])=>code===text)) input(text)
        } else if (type==='paste' || needsPasteReview(text)) perform(() => paste(text))
        else input(typedKey(text,!!s.agent))
        break
      }
      case 'tap':
        // With the keyboard up already, a tap is only a tap: do not leave what
        // they are reading.
        if (keyboardReady) showKeyboard()
        else if (canWrite && usable) perform(write)
        break
      case 'wheel': {
        const keys = canWrite && usable && wheelKeys(value,!!s.agent)
        // A flick goes on by itself. It does not ask again for a keyboard that
        // the Mac took back meanwhile.
        if (keys) {
          gesture.current = (value as {gesture?:number}).gesture
          if (gesture.current!==yielded.current) perform(()=>turn(keys))
        }
        break
      }
      case 'selecting':
        if (value) release()
        setSelecting(value===true)
        break
      case 'selection':
        if (copyDeadline.current<Date.now() || AppState.currentState!=='active') return
        copyDeadline.current=0
        if (!value) notify('Select the text before copying it.')
        else if (typeof value === 'string') perform(async () => { await Clipboard.setStringAsync(value); notify('Text copied') })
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
      case 'found': if (!value) notify('The text was not found.'); break
      case 'links':
        if (Array.isArray(value)) perform(async () => {
          const links=value.filter((v):v is string=>typeof v==='string' && v.length<=2048).slice(0,40)
          if (!links.length) { notify('There are no paths or links in this part of the terminal.'); return }
          const dest=await choose('Paths and links',links.map(text=>({label:text,value:text})),target)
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
    const epoch=await hold()
    if (!epoch || !grid) return
    const {cols,temporary}=grid
    const next=temporary ? null : layout.shared
    if (next!=null && next>=cols) return
    if (next!=null && !await confirm('Change the width on the Mac',target+'\nFrom '+cols+' to '+next+
      ' columns. The programs in this terminal will adjust for everyone until you leave this terminal. You can fit the text only here from the menu.',
      'Change on the Mac',false,undefined,s.id)) return
    if (AppState.currentState!=='active' || !terminals.width(s.id,epoch,cols,next))
      notify('The terminal changed on the Mac. Check its current size.')
    else fit('')
  }
  async function options() {
    const action = await choose('Session in ' + p.name, [
      { label: 'Find in the output', value:'search', icon: Search },
      { label: 'Visible paths and links', value:'links', icon:Link },
      { label: 'Select text', value:'select', icon: Copy },
      { label: 'Copy selection', value:'copy', icon: Copy },
      { label: 'Paste from the clipboard', value:'paste', icon: ClipboardPaste, disabled: !canWrite },
      { label: 'Previous command', value:'previous', icon: ArrowUp },
      { label: 'Next command', value:'next', icon: ArrowDown },
      { label: 'Clear only this view', value:'clear' },
      { label: fitted?'Back to the usual text size':'Fit to width',value:'fit',icon:WrapText,checked:!!fitted,
        note:'On this device only'+(grid?' · '+grid.cols+' columns on the Mac':'') },
      ...(grid && permitted(p,'terminal') && (grid.temporary || layout.shared<grid.cols) ? [{
        label:grid.temporary?'Restore the Mac’s width':'Reduce columns on the Mac',value:'width',
        note:grid.temporary?'End the shared adjustment':'From '+grid.cols+' to '+layout.shared+' until you leave this terminal'
      }] : []),
      { label: 'Larger text', value:'larger', icon:Plus, disabled:font >= 24 },
      { label: 'Smaller text', value:'smaller', icon:Minus, disabled:font <= 8 },
      { label: focused ? 'Show bars' : 'Focus mode', value:'focus' },
      ...(split ? [{ label: divided ? 'Close the second panel' : 'Split terminal', value:'split', icon: Columns2 }] : []),
      { label: 'New terminal', value:'new', icon: Plus },
      { label: 'View the project’s sessions', value:'list', icon: SquareTerminal },
      ...(s.agent ? [
        { label: 'Activity and reminders', value:'info', icon: Clock },
        { label: 'Review the work', value:'work', icon: GitPullRequest }
      ] : []),
      { label: 'Preferences', value:'settings', icon:Settings },
      { label: 'Close terminal on the Mac', value:'close', danger:true, icon: Trash2 }
    ],target)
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
      case 'info': info(); break
      case 'new': show({ kind:'launcher', shell:true },p.id); break
      case 'settings': show({ kind:'settings' }); break
      case 'close': await close(s,p); break
    }
  }
  return <View onLayout={e=>{ setShort(e.nativeEvent.layout.height<310*scale);setTall(e.nativeEvent.layout.height>=460*scale) }} style={[fill, control && divided && {
    outlineColor:t.accent, outlineWidth:1, outlineOffset:-1
  }]}>
    <Bar style={[{ gap:4, paddingLeft:agent ? 4 : 12, paddingRight:4 },squeezed && {minHeight:touch,paddingVertical:0}]}>
      {agent && <IconButton icon={X} label="Back to the list" onPress={pop} />}
      <Tap onPress={sessions} style={[row,fill,{ gap:6,minHeight:touch }]}
        label={[sessionName(s),shortProject(p),s.agent && agentStatus(s),(grid?.temporary || fitted) && grid && grid.cols+' columns','Switch session'].filter(Boolean).join(', ')}>
        <SessionState session={s} />
        {s.agent ? <AgentMark name={s.agent} size={19} /> : <SquareTerminal size={18} color={t.dim} />}
        <View style={fill}>
          <Label size={15} medium lines={1}>{sessionName(s)}</Label>
          {(agent || focused || divided || second || grid?.temporary || fitted) ? <Hint size={12} lines={1}>
            {grid?.temporary ? 'Shared width · '+grid.cols+' columns' :
              fitted ? 'Fitted here · '+(grid?.cols??'…')+' columns' : p.name + ' · ' + (p.branch ?? s.process ?? 'Mac')}
          </Hint>:null}
        </View>
        <ChevronDown size={16} color={t.dim} />
      </Tap>
      {s.agent && <TurnButton s={s} p={p} info={info}/>}
      {focused && <FocusButton />}
      <IconButton label="Terminal options" icon={Ellipsis} onPress={options} />
    </Bar>
    {search !== undefined && <Bar>
      <Find value={search} set={setSearch} autoFocus placeholder="Find in the output" onSubmit={() => find(search)} />
      <IconButton icon={ArrowUp} label="Previous" onPress={() => find(search,true)} />
      <IconButton icon={ArrowDown} label="Next" onPress={() => find(search)} />
      <IconButton icon={X} label="Stop searching" onPress={() => { find(''); setSearch(undefined) }} />
    </Bar>}
    {s.reopened && !acknowledged && !squeezed && <Banner
      title={s.reopened==='resume' ? 'Terminal reopened. Check in the output whether the agent went back to its conversation.'
        : 'New shell after Adar restarted. The earlier process ended.'}
      color={t.info} onPress={()=>acknowledge('seen')}><X size={15} color={t.info}/></Banner>}
    {error ? <Banner title={error}><Button small onPress={() => { setError(''); retry(n => n+1); setReady(port.current) }}>Retry</Button></Banner> :
      gap && <Banner title="Earlier output is missing. This is the part that was recovered." onPress={() => setGap(false)}><X size={15} color={t.warn} /></Banner>}
    <View style={fill}>
      <LocalView html={terminalHTML} port={port} label={'Terminal of ' + target} loading="Opening the terminal…"
        onMessage={incoming} onReady={setReady} onReset={() => {
          setReady(null); setLive(false); setSelecting(false); copyDeadline.current=0; release()
        }} />
      {away && !squeezed && <Button icon={ArrowDownToLine} small style={{ position:'absolute', right:12, bottom:8 }} onPress={() => send('bottom')}>{unread?'New output · Go to the end':'Go to the end'}</Button>}
    </View>
    <FoldActions extra={<TerminalContext session={s} project={p} sessions={sessions} info={info}/>}>
    {selecting ? <Bar panel>
      <Hint style={fill}>Tap the start and the end of the text</Hint>
      <Button small onPress={copySelection}>Copy</Button>
      <IconButton label="Cancel selection" icon={X} onPress={()=>send('deselect')}/>
    </Bar> : <>
    {s.agent==='claude' && online && <AgentPrompt s={s} p={p} short={short} typing={keyboard}
      inspect={()=>show({kind:'turn',session:s.id,startedAt:s.startedAt,agentRun:s.agentRun},p.id)}/>}
    {strip && !squeezed && <PromptStrip strip={strip} ready={usable}/>}
    {canWrite ? !(short && online && s.request) && <TerminalKeys agent={!!s.agent} menu={menu} asks={menu && !s.request} ready={usable} low={keyboard || !tall}
      open={keyboard && keyboardReady} modifier={modifier} press={key=>perform(()=>press(key))} keyboard={()=>perform(write)} hide={()=>send('blur')}
      attach={attach} busy={busy} fit={grid && layout.local<font ? {on:!!fitted,toggle:()=>fit(fitted?'':'fit')} : undefined} /> :
      <Dock style={{ gap:7 }}>
        <Lock color={t.dim} size={18} />
        <Label size={13} medium style={fill}>You can only read this terminal</Label>
        <Button small onPress={explain}>How to write here</Button>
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
    {s.agent && <Row icon={Clock} title="Changes and activity of the turn" onPress={info}/>}
    <Row icon={SquareTerminal} title="Switch session" onPress={sessions}/>
    {!!waiting.length && <Section title="Other agents waiting for you"/>}
    {waiting.map(t=>{
      const owner=data?.projects.find(p=>p.id===t.project)
      return owner && <Row key={t.id} title={sessionName(t)} note={projectLabel(owner)} onPress={()=>goAgent(t)}/>
    })}
  </>
}
