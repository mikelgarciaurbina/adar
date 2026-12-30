import { Terminal, type ILink, type ITheme, type IMarker } from '@xterm/xterm'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { root, tell, listen } from './channel'
import { terminalLinks } from '../src/features/terminalLinks'
import { TerminalInput, isTerminalReply, type KeyStroke } from '../src/features/terminalKeys'
import { gridOffset, revealAxis, type Reading } from '../src/features/terminalPosition'
import { TerminalGrid, type SharedSize } from '../../packages/core/terminalGrid'

interface Options {
  type: 'init' | 'write' | 'reset' | 'clear' | 'resize' | 'bottom' | 'find' | 'focus' | 'blur' | 'control' | 'jump' | 'copy' | 'select' | 'deselect' | 'links' | 'shortcut'
  point?: Reading
  from?: number
  end?: number
  generation?: number
  data?: string
  initial?: string
  temporary?: boolean
  back?: boolean
  cols?: number
  rows?: number
  size?: number
  theme?: ITheme
  cursor?: 'block' | 'bar' | 'underline'
  family?: 'geist' | 'system'
  alt?: boolean
  screenReader?: boolean
  ticket?: number
}
const surface = document.createElement('div')
root.append(surface)
surface.style.cssText = 'width:max-content;min-width:100%;padding:8px'
const open = (_e: MouseEvent, uri: string) => openLink(uri)
const term = new Terminal({
  scrollback: 6500, allowProposedApi: true, fontFamily: 'Geist,monospace', fontSize: 13, lineHeight: 1.16,
  cursorBlink: false, disableStdin: true, minimumContrastRatio: 4.5,
  linkHandler: { activate: open, allowNonHttpProtocols: false },
  windowOptions: {}, rightClickSelectsWord: true, screenReaderMode: false
})
const search = new SearchAddon()
const grid = new TerminalGrid(term, 6500)
let requested: SharedSize = { cols: term.cols, rows: term.rows, temporary: false }
term.loadAddon(search)
term.loadAddon(new Unicode11Addon())
term.unicode.activeVersion = '11'
term.loadAddon(new WebLinksAddon(open))
term.open(surface)
const textarea = term.textarea!
textarea.setAttribute('autocorrect', 'off')
textarea.setAttribute('autocapitalize', 'none')
textarea.spellcheck = false
textarea.setAttribute('autocomplete','off')
// xterm's own nowrap collapses the space the field starts with. WebKit then
// puts the caret before it, and what is dictated or corrected cannot be read.
textarea.style.whiteSpace = 'pre'
let control = 0
let keySequence = 0
let interrupted = false
let committing = false
let modified = ''
const keys = new TerminalInput()
let manualScroll = false
let writing = 0
let follow = true
let unread = false
let generation = 0
let offset = 0
let lastAway: boolean | 'new' | undefined
const jumps: IMarker[] = []
let jump = 0
// onData includes replies to output from the Mac, mouse and focus reports
// and delayed diffs of the hidden textarea. Only send actual user keys and
// committed browser edits from the focused terminal.
function currentField() {
  return textarea.selectionStart === textarea.value.length ? textarea.value : undefined
}
function restoreField() {
  const field = control ? keys.field : ''
  if (field !== undefined && textarea.value !== field) textarea.value = field
}
function reportFocus() {
  if (control && !committing) tell('keyboard', { ticket:control, focused:document.activeElement===textarea && document.hasFocus() })
}
textarea.addEventListener('focus',reportFocus)
window.addEventListener('focus',reportFocus)
window.addEventListener('blur',reportFocus)
function relay(type: KeyStroke['type'] | 'shortcut', text?:string) {
  if (!control || interrupted) return
  const seq = ++keySequence
  // An explicit key on the native toolbar also works with the keyboard
  // dismissed. It has already been checked against this control ticket.
  if (type === 'refused' || (type !== 'shortcut' && !committing && document.activeElement !== textarea)) {
    interrupted = true
    tell('refused', { ticket:control, seq })
  } else tell(type, { ticket:control, seq, text })
}
// Send must not leave behind the word the keyboard is still composing, which
// on Android is almost always the last one. Leaving the field commits it.
function commit() {
  if (!keys.choosing || document.activeElement !== textarea) return
  committing = true
  try {
    textarea.blur()
    textarea.focus({ preventScroll:true })
  } finally { committing = false }
}
function bar(key: string) {
  if (key === '\r') commit()
  const text = keys.choosing ? 'composing' : key
  if (!keys.choosing) {
    modified = (text==='alt' || text==='ctrl') && modified !== text ? text : ''
    keys.reset()
    restoreField()
    if (!follow) bottom()
  }
  relay('shortcut',text)
}
function sendKey(key: KeyStroke | undefined) {
  if (key && control && !interrupted) {
    if (!follow) bottom()
    if (modified || key.type === 'paste') {
      modified = ''
      keys.reset()
    }
    relay(key.type, key.value)
  }
  restoreField()
}
term.onKey(({ key, domEvent }) => {
  if (control && domEvent.isTrusted && !isTerminalReply(key, domEvent.key)) sendKey(keys.key(key))
})
term.attachCustomKeyEventHandler(event => {
  if (!control || interrupted || !event.isTrusted) return false
  const ime = event.keyCode === 229 || event.isComposing
  // With a physical keyboard, the same as the Send button.
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.altKey && !ime) {
    event.preventDefault()
    if (event.type === 'keydown' && !event.repeat) bar('\r')
    return false
  }
  if (event.type === 'keydown' || event.type === 'keyup') {
    const lost = keys.keyBoundary(!ime && event.type === 'keydown' ? event.key : undefined)
    if (lost) { sendKey(lost); return false }
  }
  // Android uses 229 for an IME update even outside composition. Let
  // the browser make the edit without scheduling xterm's timeout.
  if (ime || (!term.options.macOptionIsMeta && event.key === 'Dead')) return false
  // On non-Mac platforms xterm always treats Alt as Meta. When off, keep
  // the printable character produced by the system keyboard (also AltGr).
  if (term.options.macOptionIsMeta || !event.altKey || event.ctrlKey || event.metaKey ||
    event.key.length !== 1 || /[\p{Cc}]/u.test(event.key)) return true
  if (event.type === 'keydown' && event.cancelable) {
    event.preventDefault()
    sendKey(keys.key(event.key))
  }
  return false
})
textarea.addEventListener('compositionstart', ev => {
  if (control && ev.isTrusted) keys.start()
})
textarea.addEventListener('compositionend', ev => {
  if (control) sendKey(keys.end(ev.data, ev.isTrusted, currentField()))
})
textarea.addEventListener('beforeinput', ev => {
  if (!control || !ev.isTrusted || !ev.cancelable) return
  const paste = keys.before(ev.inputType, ev.data, ev.isComposing)
  if (!paste) return
  ev.preventDefault()
  sendKey(paste)
})
textarea.addEventListener('input', ev => {
  if (!control || !ev.isTrusted || !(ev instanceof InputEvent)) return
  sendKey(keys.edit(ev.inputType, ev.data, ev.isComposing, currentField()))
})
textarea.addEventListener('blur', () => { sendKey(keys.blur()); reportFocus() })
document.addEventListener('paste', ev => {
  ev.preventDefault()
  ev.stopImmediatePropagation()
  if (control && ev.isTrusted) {
    const text = ev.clipboardData?.getData('text/plain')
    if (text) sendKey({ type: 'paste', value:text })
  }
}, true)
// Stream replays and terminal responses are the Mac renderer's concern.
for (const query of [
  { final:'c' }, { prefix:'>', final:'c' }, { final:'n' }, { prefix:'?', final:'n' },
  { intermediates:'$', final:'p' }, { prefix:'?', intermediates:'$', final:'p' }, { final:'t' }
]) term.parser.registerCsiHandler(query, () => true)
term.parser.registerDcsHandler({ intermediates:'$', final:'q' }, () => true)
for (const code of [4,10,11,12,52]) term.parser.registerOscHandler(code, () => true)
term.parser.registerOscHandler(7717, value => {
  if (value.startsWith('adar;command;')) {
    const marker=term.registerMarker()
    if (!marker) return true
    jumps.push(marker)
    if (jumps.length > 200) jumps.shift()?.dispose()
    jump = jumps.length
  }
  return true
})
term.registerLinkProvider({
  provideLinks(y, done) {
    const line = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? ''
    const links: ILink[] = []
    for (const match of line.matchAll(/(?:^|[\s("'`])((?:\.{0,2}\/)?[\p{L}\d._@-]+(?:\/[\p{L}\d._@-]+)*\.[a-z\d]{1,14}(?::\d+(?::\d+)?)?)/giu)) {
      const text = match[1]
      const x = match.index! + match[0].length - text.length + 1
      links.push({ text, range: { start: { x, y }, end: { x: x + text.length - 1, y } }, activate: open })
    }
    done(links)
  }
})
// The PTY keeps the Mac's grid. The mobile viewport may be smaller and
// the prompt may sit far above the last (blank) row, especially with an IME.
function cursor() {
  const b = term.buffer.active
  const screen = surface.querySelector<HTMLElement>('.xterm-screen')
  const h = (screen?.clientHeight || 0) / term.rows
  const w = (screen?.clientWidth || 0) / term.cols
  return { y: 8 + Math.ceil(h * (b.cursorY + 1)), x: 8 + Math.ceil(w * (b.cursorX + 1)), w,h }
}
// A tall Mac terminal can scroll *inside* the last grid on a phone.
// xterm considers that grid to be at the bottom, so remember its first
// buffer row before more output moves it into scrollback.
let held:IMarker|undefined
let heldCell=0
let heldFraction=0
let anchoring=false
function forgetRow() {
  held?.dispose()
  held=undefined
}
function holdRow() {
  const b=term.buffer.active
  if (follow || b.type!=='normal') return forgetRow()
  const {h,w}=cursor()
  if (!w || !h) return
  const row=root.scrollTop/h
  const top=b.viewportY+Math.floor(row)
  let first=top
  while (first>0 && top-first<256 && b.getLine(first)?.isWrapped) first--
  heldFraction=row-Math.floor(row)
  heldCell=(top-first)*term.cols+root.scrollLeft/w
  if (!held || held.isDisposed || held.line!==first) {
    forgetRow()
    held=term.registerMarker(first-b.baseY-b.cursorY)
  }
}
function restoreRow(resized=false) {
  const b=term.buffer.active
  if (!held || b.type!=='normal') return
  if (held.isDisposed) {
    forgetRow()
    tell('history-lost')
    return
  }
  let wraps=Math.floor(heldCell/term.cols)
  while (wraps>0 && !b.getLine(held.line+wraps)?.isWrapped) wraps--
  const line=held.line+wraps
  const {w,h}=cursor()
  if (!resized && b.viewportY+Math.floor(root.scrollTop/h)===line) return
  const first=Math.min(line,b.baseY)
  if (b.viewportY!==first) term.scrollToLine(first)
  root.scrollTop=gridOffset(line-first+heldFraction,1,h,term.rows,root.clientHeight)
  if (resized) root.scrollLeft=gridOffset(heldCell%term.cols,1,w,term.cols,root.clientWidth)
}
function resize(size:SharedSize) {
  anchoring=true
  try {
    grid.resize(size)
    if (follow) bottom()
    else { restoreRow(true); remember() }
  } finally { anchoring=false }
}
// An agent draws the end of its box, its hints and the rest of a message of
// several lines under the cursor. Show those too, never at the cursor's cost.
function below() {
  const b = term.buffer.active
  let rows = Math.min(4, term.rows - 1 - b.cursorY)
  while (rows > 0 && !b.getLine(b.baseY + b.cursorY + rows)?.translateToString(true).trim()) rows--
  return rows
}
function bottom() {
  forgetRow()
  follow = true
  term.scrollToBottom()
  const { y,x,w,h } = cursor()
  root.scrollTop = Math.max(0, Math.min(y + Math.ceil(h * below()) + 8 - root.clientHeight, Math.max(y + 8 - root.clientHeight, y - 2 * h)))
  if (control && (x > root.scrollLeft + root.clientWidth - 8 || x - w < root.scrollLeft)) {
    root.scrollLeft = Math.max(0, x + 12 - root.clientWidth)
  }
  if (!control) root.scrollLeft=0
  unread=false
  remember()
}
function setFont(size:number,family:Options['family']) {
  const name=family==='system'?'ui-monospace,Menlo,monospace':'Geist,monospace'
  if (term.options.fontSize===size && term.options.fontFamily===name) return
  const {w,h}=cursor()
  const left=root.scrollLeft, top=root.scrollTop, atEnd=follow
  term.options.fontFamily=name
  term.options.fontSize=size
  if (atEnd) {
    root.scrollLeft=0
    bottom()
    return
  }
  const cell=cursor()
  root.scrollLeft=gridOffset(left,w,cell.w,term.cols,root.clientWidth)
  root.scrollTop=gridOffset(top,h,cell.h,term.rows,root.clientHeight)
  position()
}
function position() {
  if (anchoring || !root.clientHeight || !root.clientWidth) return
  // WebKit and Android can deliver the scroll from clamping a resized
  // viewport before the resize event. It isn't a gesture. A fold with the
  // IME open can even take the viewport through zero height for one frame.
  if (!manualScroll && (root.clientWidth!==viewWidth || root.clientHeight!==viewHeight)) {
    resizeViewport()
    return
  }
  const b = term.buffer.active
  const { y,h } = cursor()
  const away = b.viewportY < b.baseY || (!control && root.scrollLeft>1) ||
    y - root.clientHeight - root.scrollTop > 2 || y - h < root.scrollTop - 2
  if (manualScroll || !writing) {
    follow = !away
    holdRow()
  }
  if (follow) unread=false
  remember()
}
let queued=false
function remember() {
  const away=follow?false:unread?'new':true
  if (away!==lastAway) {
    lastAway=away
    tell('away',away)
  }
  if (queued || !generation) return
  queued=true
  requestAnimationFrame(()=>{
    queued=false
    if (!offset) return
    const {w,h}=cursor()
    const {viewportY,baseY}=term.buffer.active
    if (!w || !h) return
    const point:Reading|null=follow?null:{offset,behind:baseY-viewportY,row:root.scrollTop/h,col:root.scrollLeft/w,cols:term.cols,rows:term.rows}
    tell('position',{generation,point})
  })
}
function restore(point:Reading) {
  const {baseY}=term.buffer.active
  if (point.behind>baseY) tell('history-lost')
  follow=false
  term.scrollToLine(Math.max(0,baseY-point.behind))
  const {w,h}=cursor()
  root.scrollTop=point.row*h
  root.scrollLeft=point.col*w
  position()
  holdRow()
}
function revealMatch() {
  const match=term.getSelectionPosition()
  if (!match) return
  const {w,h}=cursor()
  const {start,end}=match
  const width=end.y===start.y ? Math.max(1,end.x-start.x)*w : root.clientWidth
  root.scrollLeft=revealAxis(root.scrollLeft,root.clientWidth,8+start.x*w,width)
  root.scrollTop=revealAxis(root.scrollTop,root.clientHeight,8+(start.y-term.buffer.active.viewportY)*h,h)
  follow=false
  holdRow()
  remember()
}
let viewWidth=root.clientWidth, viewHeight=root.clientHeight
function resizeViewport() {
  viewWidth=root.clientWidth
  viewHeight=root.clientHeight
  if (!viewWidth || !viewHeight || manualScroll || anchoring) return
  anchoring=true
  try {
    if (follow) bottom()
    else { restoreRow(true); remember() }
  } finally { anchoring=false }
}
term.onScroll(position)
root.addEventListener('scroll', position)
new ResizeObserver(resizeViewport).observe(root)
window.addEventListener('resize',resizeViewport)
document.fonts.ready.then(() => term.refresh(0, term.rows - 1))
function keyboard(ticket = 0) {
  const active = !!ticket
  if (control !== ticket) {
    if (control) sendKey(keys.blur())
    control = ticket
    interrupted = false
    keySequence = 0
    modified = ''
    keys.reset()
    restoreField()
  }
  term.options.disableStdin = !active
  term.options.cursorBlink = active
  textarea.readOnly = !active
  if (!active) term.blur()
}
keyboard()
listen<Options>(m => {
  switch (m.type) {
    case 'init':
      term.options.screenReaderMode = !!m.screenReader
      // Preserve xterm's list of navigable lines, but never read process output
      // out loud on arrival. The native host announces new output at most once
      // per ten seconds across all panes.
      if (m.screenReader) {
        const live = surface.querySelector('.xterm-accessibility .live-region')
        live?.setAttribute('aria-live','off')
        live?.setAttribute('aria-hidden','true')
      }
      term.options.theme = m.theme
      setFont(m.size ?? 13,m.family)
      term.options.macOptionIsMeta=!!m.alt
      term.options.cursorStyle = m.cursor ?? 'block'
      document.body.style.backgroundColor = m.theme?.background ?? 'transparent'
      keyboard(m.ticket)
      break
    case 'control': keyboard(m.ticket); break
    case 'shortcut':
      // Round-trip the native key bar through this view so Return cannot
      // overtake a character that the IME has not committed yet.
      if (control && m.ticket === control && m.data) bar(m.data)
      break
    case 'reset':
      term.write('', () => {
        term.reset()
        jumps.length=0
        jump=0
        generation=m.generation ?? 0
        offset=0
        deselect()
        bottom()
      })
      if (m.initial) term.write(m.initial, () => {
        tell('drawn', { length: 0, generation:m.generation, bracketed:term.modes.bracketedPasteMode })
      })
      break
    case 'write': {
      if (!m.data) break
      const current=requested
      const point=m.point
      const reflow=point && (point.cols!==current.cols || point.rows!==current.rows)
      writing++
      if (point && reflow) term.write('',()=>resize({cols:point.cols,rows:point.rows,temporary:point.cols<current.cols}))
      term.write(m.data, () => {
        writing--
        offset=m.end ?? 0
        if (point) {
          restore(point)
          if (reflow) resize(current)
        }
        else if (follow && !manualScroll) bottom()
        else { restoreRow(); unread=true; remember() }
        tell('drawn', { length: m.data!.length, generation: m.generation, bracketed: term.modes.bracketedPasteMode })
      })
      break
    }
    case 'resize': {
      const next = requested = { cols:m.cols!, rows:m.rows!, temporary:!!m.temporary }
      term.write('', () => resize(next))
      break
    }
    case 'focus':
      if (control) {
        // What is typed goes to the prompt: show it, wherever they were reading.
        if (!follow) bottom()
        term.focus()
        reportFocus()
      }
      break
    case 'blur': term.blur(); break
    case 'bottom': bottom(); break
    case 'clear': forgetRow(); term.clear(); bottom(); break
    case 'copy':
      tell('selection', term.getSelection())
      if (term.hasSelection()) deselect()
      break
    case 'links': tell('links',linksInView()); break
    case 'select': selectMode(); break
    case 'deselect': deselect(); break
    case 'jump':
      jump = Math.min(jumps.length, Math.max(0, jump + (m.back ? -1 : 1)))
      if (jump === jumps.length) bottom()
      else if (jumps[jump].isDisposed) tell('history-lost')
      else {
        follow = false
        term.scrollToLine(jumps[jump].line)
        root.scrollLeft=0
        root.scrollTop=Math.max(0,(jumps[jump].line-term.buffer.active.viewportY)*cursor().h)
        position()
      }
      break
    case 'find':
      if (!m.data) {
        search.clearDecorations()
        if (!selecting) term.clearSelection()
      } else {
        const found=m.back ? search.findPrevious(m.data) : search.findNext(m.data)
        if (found) revealMatch()
        tell('found',found)
      }
      break
  }
})

// A touch moves through the fixed-size Mac grid and its scrollback as a
// single surface. The viewport alone cannot scroll past the Mac's rows
// when the phone is shorter or wider than the terminal.
type Cell = { x: number; y:number }
// The linkifier expects a mouse hover before a click. A finger has no
// hover. Resolve the visible logical line, accounting for wrapped lines,
// wide cells and combining characters, on the very first touch.
function logical(row:number,col=0) {
  const b=term.buffer.active
  let first=row, last=row
  while (first>0 && row-first<40 && b.getLine(first)?.isWrapped) first--
  while (last-row<40 && b.getLine(last+1)?.isWrapped) last++
  let text='', at=0
  for (let i=first;i<=last;i++) {
    const line=b.getLine(i)
    if (!line) break
    if (i===row) {
      const x=col && !line.getCell(col)?.getWidth()?col-1:col
      at=text.length+line.translateToString(false,0,x).length
    }
    text+=line.translateToString(i===last)
  }
  return {links:terminalLinks(text),at,last}
}
function tapped(cell:Cell) {
  const {links,at}=logical(cell.y,cell.x)
  return links.find(l=>l.start<=at && at<l.end)?.text
}
function linksInView() {
  const found=new Set<string>()
  const from=term.buffer.active.viewportY
  for (let i=from;i<from+term.rows && found.size<40;i++) {
    const {links,last}=logical(i)
    for (const link of links) if (found.size<40) found.add(link.text)
    i=last
  }
  return [...found]
}
let linked=0
function openLink(uri:string) {
  linked=Date.now()
  tell('link',{uri,printed:/^https?:/i.test(uri) ? linksInView() : []})
}
let start: Cell | undefined
let candidate: string | undefined
let selecting=false
let anchor: Cell | undefined
let longPress: number | undefined
let moved=false
let horizontal=false
let scrollY=0
function hit(x:number,y:number) {
  const box=surface.querySelector<HTMLElement>('.xterm-screen')?.getBoundingClientRect()
  if (!box || !box.width || !box.height || y<box.top || y>=box.bottom || x<box.left || x>=box.right) return
  const col=Math.floor((x-box.left)*term.cols/box.width)
  const row=term.buffer.active.viewportY+Math.floor((y-box.top)*term.rows/box.height)
  return {x:Math.min(term.cols-1,col),y:row}
}
function selectMode(at?:Cell) {
  selecting=true
  anchor=at
  term.clearSelection()
  if (at) term.select(at.x,at.y,1)
  tell('selecting',true)
}
function extend(to?:Cell) {
  if (!to) return
  if (!anchor) {selectMode(to);return}
  const index=(c:Cell)=>c.x+c.y*term.cols
  const a=index(anchor),b=index(to)
  const low=Math.min(a,b)
  term.select(low%term.cols,Math.floor(low/term.cols),1+Math.abs(a-b))
}
function deselect() {
  clearTimeout(longPress)
  if (selecting) tell('selecting',false)
  selecting=false
  anchor=undefined
  term.clearSelection()
}
function drag(dy:number) {
  const {h}=cursor()
  if (!h) return
  const b=term.buffer.active
  const max=b.baseY*h+Math.max(0,root.scrollHeight-root.clientHeight)
  scrollY=Math.max(0,Math.min(max,scrollY+dy))
  const line=Math.min(b.baseY,Math.floor(scrollY/h))
  if (line!==b.viewportY) term.scrollToLine(line)
  root.scrollTop=scrollY-line*h
  position()
}
root.addEventListener('touchstart',ev=>{
  clearTimeout(longPress)
  start=undefined
  if (ev.touches.length!==1) return
  const {clientX:x,clientY:y}=ev.touches[0]
  start={x,y}
  manualScroll=true
  moved=false
  scrollY=term.buffer.active.viewportY*cursor().h+root.scrollTop
  const at=hit(x,y)
  candidate=at ? tapped(at) : undefined
  if (selecting) {
    ev.preventDefault()
    ev.stopImmediatePropagation()
    extend(at)
  } else if (at) longPress=window.setTimeout(()=>selectMode(at),460)
},{passive:false,capture:true})
root.addEventListener('contextmenu',ev=>{ev.preventDefault()})
root.addEventListener('touchmove',ev=>{
  if (!start || ev.touches.length!==1) return
  const {clientX:x,clientY:y}=ev.touches[0]
  const dx=start.x-x,dy=start.y-y
  if (!moved && Math.abs(dx)+Math.abs(dy)<5) return
  ev.preventDefault()
  ev.stopImmediatePropagation()
  clearTimeout(longPress)
  if (!moved) horizontal=Math.abs(dx)>Math.abs(dy)
  moved=true
  if (selecting) extend(hit(x,y))
  else if (horizontal) root.scrollLeft+=dx
  else drag(dy)
  start={x,y}
},{passive:false,capture:true})
for (const name of ['touchend','touchcancel']) root.addEventListener(name,ev=>{
  clearTimeout(longPress)
  if (start && !moved && !selecting && candidate && ev.type==='touchend') {
    const cell=hit(start.x,start.y)
    if (cell && candidate===tapped(cell)) openLink(candidate)
    ev.preventDefault()
    ev.stopImmediatePropagation()
  } else if (start && (moved || selecting)) {
    ev.preventDefault()
    ev.stopImmediatePropagation()
  } else if (start && ev.type==='touchend') {
    // Until there is something to type with, the field cannot be edited. If
    // the touch gave it the focus now, no keyboard would come up later.
    if (!control) {
      ev.preventDefault()
      ev.stopImmediatePropagation()
    }
    tell('tap')
  }
  start=undefined
  manualScroll=false
  position()
},{passive:false,capture:true})
// A mouse or a trackpad sends no touches. A touch without control ends above.
root.addEventListener('click',ev=>{
  if (ev.isTrusted && !control && !selecting && !term.hasSelection() && Date.now()-linked>500) tell('tap')
})
