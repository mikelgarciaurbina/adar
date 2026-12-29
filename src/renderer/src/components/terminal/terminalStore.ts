// Terminals, UI side. Each terminal the main process runs (src/main/terminal) is drawn by one xterm.js instance
// kept here for as long as the terminal lives: its element moves in and out of the page as tabs and views change,
// so nothing is lost when the graph is in front. The store holds what React draws: each owner's terminal tabs
// (a repository's, or a tab group's), their panes as a split tree, which pane has the keyboard, and what each
// terminal says it is doing. The layout survives a reload of the window (localStorage); the terminals themselves
// live in the main process.

import { fontStack } from '@renderer/lib/editorFont'
import { userIsHere } from '@renderer/lib/windowFocus'
import { useEffect } from 'react'
import { create } from 'zustand'
import { Terminal, type IBufferLine, type ILink, type ILinkProvider, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { DesktopGrid, type SharedSize } from './grid'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import type { AppSettings } from '@shared/types'
import { isAnswer, isGroupOwner, SHELL_LAUNCHER, typedOf, typedPaths, wslDistroOf, type AgentRunState, type PathStyle, type TerminalInfo, type TerminalPut } from '@shared/terminal'
import { api, filePath, isElectron, isMac, onAdarEvent, platform, terminalWindow } from '@renderer/api/client'
import { confirm } from '@renderer/components/common/dialogs'
import { returnKeyboardTo } from '@renderer/components/common/modalFocus'
import { toast } from '@renderer/components/common/toast'
import { describeError } from '@shared/errors'
import { addCloseGuard, AGENTS_VIEW, useApp } from '@renderer/store/appStore'
import {
  equalize,
  hasPane,
  moveBefore,
  movePane,
  neighbour,
  nudge,
  pane,
  panesOf,
  parseTree,
  removePane,
  setRatio,
  replacePane,
  splitPane,
  stepPane,
  type Direction,
  type PaneTree,
  type SplitPath
} from './layout'
import { CommandMarks, type Command } from './commandMarks'
import { accentStep, type AccentMenu } from './accents'
import { findPaths, linkTarget, type LinkTarget } from './links'
import { openPage } from '@renderer/components/web/webStore'
import { openMarkdown } from '@renderer/components/markdown/markdownStore'
import { closeQuestion, noticeFor, ownerNews, shouldNotify, toldAfter } from './model'

export interface TermTab {
  id: string
  tree: PaneTree
  /** The pane that takes the keyboard when the tab is in front. */
  focused: string
  /** Only the focused pane is drawn, over the whole tab. */
  zoomed: boolean
  /** A name the user gave it ('' = the name of what runs in it). */
  name: string
}

export interface Workspace {
  tabs: TermTab[]
  /** The tab in front ('' when there is none). */
  active: string
}

interface TerminalsState {
  /** Every running terminal, by id. */
  infos: Record<string, TerminalInfo>
  /** Those with nothing to tell on the tab bar (`toldAfter`). */
  told: readonly string[]
  /** Terminal tabs by owner: a repository's path, or `group:<id>`. */
  workspaces: Record<string, Workspace>
  focus: string | null
  starting: Record<string, number>
  /** The agents' launchers whose program is not on this computer; null until that is known. */
  missing: readonly string[] | null
  /** The list of running terminals was read (after a reload): the stored layout is in. */
  ready: boolean
  /** The accents of a held letter, on offer in one terminal. */
  accents: AccentMenu | null
  /** The link under the pointer in a terminal, where it goes, and where the pointer came onto it (window pixels). */
  link: { id: string; target: LinkTarget; x: number; y: number } | null
  /** A picture a terminal links to, shown large (⌘-click on its link). */
  viewer: { id: string; path: string } | null
  /** The command of a terminal the user went to with its keys. */
  command: { id: string; at: Command } | null
}

export const useTerminals = create<TerminalsState>()(() => ({ infos: {}, told: [], workspaces: {}, focus: null, starting: {}, missing: null, ready: false, accents: null, link: null, viewer: null, command: null }))

const EMPTY: Workspace = { tabs: [], active: '' }

export function workspaceOf(owner: string): Workspace {
  return useTerminals.getState().workspaces[owner] ?? EMPTY
}

const activeTab = (ws: Workspace): TermTab | undefined => ws.tabs.find((t) => t.id === ws.active) ?? ws.tabs[0]

/** Where a terminal is drawn: its owner and tab. */
export function locate(id: string): { owner: string; tab: TermTab } | null {
  for (const [owner, ws] of Object.entries(useTerminals.getState().workspaces)) {
    const tab = ws.tabs.find((t) => hasPane(t.tree, id))
    if (tab) return { owner, tab }
  }
  return null
}

// ── Layout changes ─────────────────────────────────────────────────────────

const STORE_KEY = 'adar.terminals.v1'
let tabSeq = 0
const newTabId = () => `tab${++tabSeq}-${Date.now().toString(36)}`

function save(): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(useTerminals.getState().workspaces))
  } catch {
    // Storage is full or blocked: the layout is rebuilt as one tab per terminal next time.
  }
}

function setWorkspace(owner: string, change: (ws: Workspace) => Workspace): void {
  useTerminals.setState((s) => {
    const cur = s.workspaces[owner] ?? EMPTY
    const next = change(cur)
    if (next === cur) return s
    const workspaces = { ...s.workspaces }
    if (next.tabs.length) workspaces[owner] = next
    else delete workspaces[owner]
    return { workspaces }
  })
  save()
}

function changeTab(owner: string, tabId: string, change: (t: TermTab) => TermTab): void {
  setWorkspace(owner, (ws) => {
    let changed = false
    const tabs = ws.tabs.map((t) => {
      if (t.id !== tabId) return t
      const next = change(t)
      if (next !== t) changed = true
      return next
    })
    return changed ? { ...ws, tabs } : ws
  })
}

/** Take a terminal out of the layout (it was closed or its shell ended). */
function dropPane(id: string): void {
  const at = locate(id)
  if (!at) return
  setWorkspace(at.owner, (ws) => {
    const tabs: TermTab[] = []
    for (const t of ws.tabs) {
      if (t.id !== at.tab.id) {
        tabs.push(t)
        continue
      }
      const tree = removePane(t.tree, id)
      if (!tree) continue
      const focused = t.focused === id ? stepWithin(t.tree, id) : t.focused
      tabs.push({ ...t, tree, focused: hasPane(tree, focused) ? focused : panesOf(tree)[0], zoomed: t.zoomed && t.focused !== id })
    }
    const i = ws.tabs.findIndex((t) => t.id === at.tab.id)
    const active = tabs.some((t) => t.id === ws.active) ? ws.active : (tabs[Math.min(i, tabs.length - 1)]?.id ?? '')
    return { tabs, active }
  })
}

function dropFocused(id: string): void {
  const owner = useTerminals.getState().focus === id ? locate(id)?.owner : undefined
  dropPane(id)
  if (!owner) return
  useTerminals.setState({ focus: null })
  const next = activeTab(workspaceOf(owner))?.focused
  if (next) giveKeyboard(next)
}

/** The pane that takes over from one that goes: the one before it, else the one after. */
function stepWithin(tree: PaneTree, id: string): string {
  const all = panesOf(tree)
  const i = all.indexOf(id)
  return all[i > 0 ? i - 1 : 1] ?? id
}

// ── xterm instances ────────────────────────────────────────────────────────

interface Entry {
  term: Terminal
  grid: DesktopGrid
  search: SearchAddon
  webgl: WebglAddon | null
  /** The element xterm draws in; it moves between the page and nowhere. */
  host: HTMLDivElement
  opened: boolean
  mounted: boolean
  /** Its output so far was painted: what arrives goes straight in. */
  ready: boolean
  queue: (string | SharedSize)[]
  /** Output drawn and not yet reported to the main process. */
  drawn: number
  marks: CommandMarks
}

const entries = new Map<string, Entry>()
const ACK_EVERY = 20_000

const cssVar = (name: string, fallback: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

/** The terminal's colours, from the theme in use (styles/theme.css: --term-*). */
export function terminalTheme(): ITheme {
  const c = (n: string, f: string) => cssVar(`--term-${n}`, f)
  return {
    background: c('bg', '#0c0c0c'),
    foreground: c('fg', '#d0d0d0'),
    cursor: c('cursor', '#f5f5f5'),
    cursorAccent: c('bg', '#0c0c0c'),
    selectionBackground: cssVar('--accent', 'rgb(197, 245, 106)').replace(/^rgb\((.*)\)$/, 'rgba($1, 0.26)'),
    selectionInactiveBackground: c('selection-inactive', 'rgba(245, 245, 245, 0.14)'),
    scrollbarSliderBackground: c('scrollbar', 'rgba(245, 245, 245, 0.14)'),
    scrollbarSliderHoverBackground: c('scrollbar-hover', 'rgba(245, 245, 245, 0.24)'),
    scrollbarSliderActiveBackground: c('scrollbar-hover', 'rgba(245, 245, 245, 0.24)'),
    black: c('black', '#202020'),
    red: c('red', '#ff8c5f'),
    green: c('green', '#46e2b4'),
    yellow: c('yellow', '#ffd36e'),
    blue: c('blue', '#6cb4ff'),
    magenta: c('magenta', '#b595ff'),
    cyan: c('cyan', '#6fd8e0'),
    white: c('white', '#d0d0d0'),
    brightBlack: c('bright-black', '#77837c'),
    brightRed: c('bright-red', '#ffa988'),
    brightGreen: c('bright-green', '#7af0cc'),
    brightYellow: c('bright-yellow', '#ffe19a'),
    brightBlue: c('bright-blue', '#9ccbff'),
    brightMagenta: c('bright-magenta', '#cbb5ff'),
    brightCyan: c('bright-cyan', '#9be7ec'),
    brightWhite: c('bright-white', '#f5f5f5')
  }
}

/** Geist Mono, then fonts with the symbols prompts like to use, when the system has one. */
const FONT_FALLBACK = "'Geist Mono', 'Symbols Nerd Font Mono', 'SF Mono', ui-monospace, Menlo, Consolas, monospace"

const SCROLLBACK = 10_000

type TermSettings = Pick<AppSettings, 'terminalFontFamily' | 'terminalFontSize' | 'terminalCursor' | 'terminalOptionAsMeta'>

const fontOf = (s: TermSettings): string => fontStack(s.terminalFontFamily, FONT_FALLBACK)

function applySettings(term: Terminal, s: TermSettings): void {
  term.options.fontFamily = fontOf(s)
  term.options.fontSize = s.terminalFontSize
  term.options.cursorStyle = s.terminalCursor
  term.options.macOptionIsMeta = s.terminalOptionAsMeta
}

// ── Links ─────────────────────────────────────────────────────────────

/** Like other terminals: a plain click selects (or is the program's), Cmd-click (Ctrl-click elsewhere) opens. */
const opens = (e: MouseEvent): boolean => e.button === 0 && (isMac ? e.metaKey : e.ctrlKey)

/** Where a link in a terminal goes, read against its folder. */
function targetOf(id: string, uri: string): LinkTarget | null {
  return linkTarget(uri, useTerminals.getState().infos[id]?.cwd ?? '', useApp.getState().appInfo?.homeDir ?? '')
}

function hoverLink(id: string, uri: string, e: MouseEvent): void {
  const target = targetOf(id, uri)
  useTerminals.setState({ link: target ? { id, target, x: e.clientX, y: e.clientY } : null })
}

function leaveLink(id: string): void {
  if (useTerminals.getState().link?.id === id) useTerminals.setState({ link: null })
}

/** How a file of text or code named in a terminal is opened to edit (the editor's side sets it: see actions/editor). */
let editFile: ((path: string, at: { line?: number; column?: number }, terminal: string) => void) | null = null
export function onTerminalFile(open: typeof editFile): void {
  editFile = open
}

/**
 * Open what a link of a terminal leads to: a page of the web beside it (`outside`: in the browser), a picture large in Adar, a Markdown
 * document's preview, a file of text or code to edit, a web page or a PDF with its app, any other file in its folder.
 */
export function openTerminalLink(id: string, target: LinkTarget, outside = false): void {
  useTerminals.setState({ link: null })
  const failed = (err: unknown) => toast.error(describeError(err))
  const owner = useTerminals.getState().infos[id]?.owner
  if (target.kind === 'web' && isElectron && owner && !outside) {
    focusTerminal(id)
    openPage(owner, target.url, useApp.getState().groupView === AGENTS_VIEW ? id : null)
  } else if (target.kind === 'web') void api.openExternal(target.url).catch(failed)
  else if (target.kind === 'image') useTerminals.setState({ viewer: { id, path: target.path } })
  else if (target.kind === 'markdown') openMarkdown(target.path, { terminal: id })
  else if (target.kind === 'code' && editFile) editFile(target.path, { line: target.line, column: target.column }, id)
  else if (target.kind === 'page') void api.terminalOpenFile(target.path).catch(failed)
  else void api.showInFolder(target.path).catch(failed)
}

function activateLink(id: string, uri: string, e: MouseEvent): void {
  if (!opens(e)) return
  const target = targetOf(id, uri)
  if (target) openTerminalLink(id, target, e.shiftKey)
}

/** A line of a terminal as text, and the cell where each of its characters is (wide ones take two). */
function lineCells(line: IBufferLine): { text: string; cols: number[] } {
  let text = ''
  const cols: number[] = []
  for (let x = 0; x < line.length; x++) {
    const cell = line.getCell(x)
    if (!cell || cell.getWidth() === 0) continue
    const chars = cell.getChars() || ' '
    for (let i = 0; i < chars.length; i++) cols.push(x)
    text += chars
  }
  return { text, cols }
}

/** The paths of pictures, web pages and PDFs a terminal prints, as links (underlined while the pointer is over them). */
function pathLinks(id: string, term: Terminal): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const line = term.buffer.active.getLine(y - 1)
      if (!line) return callback(undefined)
      const { text, cols } = lineCells(line)
      const links: ILink[] = findPaths(text).map((m) => ({
        range: { start: { x: cols[m.start] + 1, y }, end: { x: cols[m.end - 1] + 1, y } },
        text: m.text,
        decorations: { pointerCursor: true, underline: true },
        activate: (e, uri) => activateLink(id, uri, e),
        hover: (e, uri) => hoverLink(id, uri, e),
        leave: () => leaveLink(id)
      }))
      callback(links.length ? links : undefined)
    }
  }
}

/**
 * Cmd-click on a link is Adar's: the program in the terminal does not get it, even when it follows the mouse (Codex
 * would open its own panel), and the link opens.
 */
function claimLinkClicks(id: string, host: HTMLElement): void {
  let claimedAt = 0
  host.addEventListener(
    'mousedown',
    (e) => {
      const link = useTerminals.getState().link
      if (!link || link.id !== id || !opens(e)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      claimedAt = Date.now()
      openTerminalLink(id, link.target, e.shiftKey)
    },
    true
  )
  for (const type of ['mouseup', 'click'] as const) {
    host.addEventListener(
      type,
      (e) => {
        if (Date.now() - claimedAt > 1500) return
        e.preventDefault()
        e.stopImmediatePropagation()
        if (type === 'click') claimedAt = 0
      },
      true
    )
  }
}

function send(id: string, data: string): void {
  void api.terminalWrite(id, data).catch(() => undefined)
}

function createEntry(id: string): Entry {
  const s = useApp.getState().settings
  const term = new Terminal({
    allowProposedApi: true,
    cols: 80,
    rows: 24,
    fontFamily: fontOf(s),
    fontSize: s.terminalFontSize,
    fontWeight: 400,
    fontWeightBold: 600,
    lineHeight: 1.2,
    cursorStyle: s.terminalCursor,
    cursorBlink: true,
    cursorInactiveStyle: 'outline',
    scrollback: SCROLLBACK,
    macOptionIsMeta: s.terminalOptionAsMeta,
    macOptionClickForcesSelection: true,
    drawBoldTextInBrightColors: false,
    minimumContrastRatio: 3,
    theme: terminalTheme(),
    // Hyperlinks a program prints (OSC 8), to a file as well as to the web: see openTerminalLink.
    linkHandler: {
      activate: (e, uri) => activateLink(id, uri, e),
      hover: (e, uri) => hoverLink(id, uri, e),
      leave: () => leaveLink(id),
      allowNonHttpProtocols: true
    }
  })
  const fit = new FitAddon()
  const search = new SearchAddon()
  term.loadAddon(fit)
  term.loadAddon(search)
  term.loadAddon(new WebLinksAddon((e, uri) => activateLink(id, uri, e), { hover: (e, uri) => hoverLink(id, uri, e), leave: () => leaveLink(id) }))
  term.registerLinkProvider(pathLinks(id, term))
  const unicode = new Unicode11Addon()
  term.loadAddon(unicode)
  term.unicode.activeVersion = '11'

  const host = document.createElement('div')
  host.className = 'tm-host'
  const grid = new DesktopGrid(term, fit, (cols, rows) => {
    void api.terminalResize(id, cols, rows).catch(() => undefined)
  }, () => fitTerminal(id))
  const entry: Entry = { term, grid, search, webgl: null, host, opened: false, mounted: false, ready: false, queue: [], drawn: 0, marks: new CommandMarks(term) }
  claimLinkClicks(id, host)
  host.addEventListener('mousedown', () => leaveCommand(id), true)
  entries.set(id, entry)

  let replaying = false
  term.onData((data) => {
    // What a program asked its terminal before this window drew it was answered then: again, it would be typed at the prompt.
    if (replaying && (isAnswer(data) || !typedOf(data))) return
    if (typedOf(data)) leaveCommand(id)
    send(id, data)
  })
  term.onBinary((data) => send(id, data))
  term.onSelectionChange(() => {
    if (!useApp.getState().settings.terminalCopyOnSelect || !term.hasSelection()) return
    void navigator.clipboard.writeText(term.getSelection()).catch(() => undefined)
  })
  term.attachCustomKeyEventHandler((ev) => !accentKey(id, ev) && !handleKey(id, ev))

  // What it printed before this window drew it, then what follows.
  void api.terminalAttach(id).then(
    ({ info, replay, again, mobileGrid }) => {
      if (mobileGrid) entry.grid.apply({ ...mobileGrid, temporary: true })
      useTerminals.setState((st) => ({ infos: { ...st.infos, [id]: info } }))
      replaying = again
      term.write(replay, () => {
        replaying = false
        entry.marks.live = true
      })
      entry.ready = true
      for (const data of entry.queue.splice(0)) {
        if (typeof data === 'string') write(id, entry, data)
        else entry.grid.apply(data)
      }
    },
    () => {
      // It ended before it was drawn.
      entry.ready = true
      forget(id)
    }
  )
  return entry
}

function write(id: string, entry: Entry, data: string): void {
  entry.term.write(data, () => {
    entry.drawn += data.length
    if (entry.drawn < ACK_EVERY) return
    const n = entry.drawn
    entry.drawn = 0
    void api.terminalAck(id, n).catch(() => undefined)
  })
}

function useGpu(entry: Entry): void {
  if (entry.webgl) return
  try {
    const gl = new WebglAddon()
    // The context can be taken away (too many of them, the GPU restarting): the DOM renderer takes over.
    gl.onContextLoss(() => {
      gl.dispose()
      if (entry.webgl === gl) entry.webgl = null
    })
    entry.term.loadAddon(gl)
    entry.webgl = gl
  } catch {
    entry.webgl = null
  }
}

/** Put a terminal's element into the page; returns what takes it out again. */
export function mountTerminal(id: string, container: HTMLElement): () => void {
  const entry = entries.get(id) ?? createEntry(id)
  container.appendChild(entry.host)
  if (!entry.opened) {
    entry.term.open(entry.host)
    entry.opened = true
    const area = entry.term.textarea
    area?.addEventListener('focus', () => onFocus(id))
    area?.addEventListener('blur', () => onBlur(id))
  }
  entry.mounted = true
  noteSight()
  // Only the terminals on screen hold a GPU context (browsers allow few).
  useGpu(entry)
  fitTerminal(id)
  markSeenIfLookedAt(id)
  return () => {
    entry.mounted = false
    noteSight()
    entry.webgl?.dispose()
    entry.webgl = null
    entry.host.remove()
  }
}

/** Make the terminal as many columns and rows as fit its element. */
export function fitTerminal(id: string): void {
  const entry = entries.get(id)
  if (!entry?.opened || !entry.mounted) return
  if (entry.host.clientWidth < 20 || entry.host.clientHeight < 20) return
  try {
    entry.grid.fit()
  } catch {
    // Not laid out yet.
  }
}

export function forget(id: string): void {
  closeAccents(id)
  leaveCommand(id)
  leaveLink(id)
  // First: taking a focused element off the page takes the keyboard from it.
  dropFocused(id)
  const entry = entries.get(id)
  if (entry) {
    entries.delete(id)
    entry.webgl?.dispose()
    entry.host.remove()
    entry.term.dispose()
  }
  useTerminals.setState((s) => {
    if (!(id in s.infos) && s.focus !== id) return s
    const infos = { ...s.infos }
    delete infos[id]
    return { infos, focus: s.focus === id ? null : s.focus }
  })
}

export function searchOf(id: string): SearchAddon | null {
  return entries.get(id)?.search ?? null
}

export function termOf(id: string): Terminal | null {
  return entries.get(id)?.term ?? null
}

// ── Focus ──────────────────────────────────────────────────────────────────

function onFocus(id: string): void {
  const at = locate(id)
  if (at && at.tab.focused !== id) changeTab(at.owner, at.tab.id, (t) => ({ ...t, focused: id }))
  if (useTerminals.getState().focus !== id) useTerminals.setState({ focus: id })
  // Elsewhere than macOS the menu's shortcuts are Ctrl-based, which a shell needs for itself.
  void terminalWindow.terminalFocusChanged(true).catch(() => undefined)
  markSeenIfLookedAt(id)
}

function onBlur(id: string): void {
  closeAccents(id)
  if (useTerminals.getState().focus === id) useTerminals.setState({ focus: null })
  void terminalWindow.terminalFocusChanged(false).catch(() => undefined)
}

/** The keyboard to a terminal, once React put it on the page. `then` runs after. */
function giveKeyboard(id: string, then?: () => void): void {
  requestAnimationFrame(() => {
    const term = entries.get(id)?.term
    if (document.querySelector('.ui-modal, .doc-sheet')) returnKeyboardTo(term?.textarea)
    else term?.focus()
    then?.()
  })
}

/** Give a pane the keyboard (and bring its tab to the front of its owner's). */
export function focusTerminal(id: string): void {
  const at = locate(id)
  if (!at) return
  setWorkspace(at.owner, (ws) => (ws.active === at.tab.id ? ws : { ...ws, active: at.tab.id }))
  changeTab(at.owner, at.tab.id, (t) => (t.focused === id ? t : { ...t, focused: id }))
  // The user went to it: what it said is seen (whether or not the window hears the element take focus).
  giveKeyboard(id, () => markSeenIfLookedAt(id))
}

/** The terminal that has the keyboard, or would take it in the owner in front. */
export function currentTerminal(owner: string | null): string | null {
  const s = useTerminals.getState()
  if (s.focus && (!owner || locate(s.focus)?.owner === owner)) return s.focus
  if (!owner) return null
  return activeTab(workspaceOf(owner))?.focused ?? null
}

// ── Accents of a held letter ───────────────────────────────────────

/** Holding a letter offers its accents: on the Mac, while its own press and hold is on and the setting too. */
function pressAndHold(): boolean {
  const app = useApp.getState()
  return !!app.appInfo?.pressAndHold && app.settings.terminalPressAndHold
}

const swallow = (ev: KeyboardEvent): true => {
  ev.preventDefault()
  ev.stopPropagation()
  return true
}

/** A key in a terminal, for the accents: true when it was theirs (the terminal then leaves it). */
function accentKey(id: string, ev: KeyboardEvent): boolean {
  const menu = useTerminals.getState().accents
  if (!menu && (!ev.repeat || ev.type !== 'keydown')) return false
  const step = accentStep(menu, id, ev, pressAndHold())
  switch (step.kind) {
    case 'pass':
      return false
    case 'swallow':
      return swallow(ev)
    case 'open':
      useTerminals.setState({ accents: step.menu })
      return swallow(ev)
    case 'move':
      useTerminals.setState((s) => (s.accents ? { accents: { ...s.accents, at: step.at } } : s))
      return swallow(ev)
    case 'choose':
      chooseAccent(id, step.text)
      return swallow(ev)
    case 'close':
      useTerminals.setState({ accents: null })
      return step.pass ? false : swallow(ev)
  }
}

/** An accent takes the place of the letter held, typed already: as in any text field of the Mac. */
export function chooseAccent(id: string, text: string): void {
  useTerminals.setState({ accents: null })
  send(id, `\x7f${text}`)
}

function closeAccents(id: string): void {
  if (useTerminals.getState().accents?.id === id) useTerminals.setState({ accents: null })
}

/** Where the character before a terminal's cursor is drawn, relative to `box` (for the accents, over it). */
export function cursorCell(id: string, box: Element): { left: number; top: number; width: number; height: number } | null {
  const entry = entries.get(id)
  const screen = entry?.host.querySelector('.xterm-screen')
  if (!entry || !screen || !entry.term.cols || !entry.term.rows) return null
  const s = screen.getBoundingClientRect()
  const b = box.getBoundingClientRect()
  const buf = entry.term.buffer.active
  const width = s.width / entry.term.cols
  const height = s.height / entry.term.rows
  const col = Math.max(0, buf.cursorX - 1)
  const row = Math.min(entry.term.rows - 1, Math.max(0, buf.cursorY + buf.baseY - buf.viewportY))
  return { left: s.left - b.left + col * width, top: s.top - b.top + row * height, width, height }
}

export function screenTop(id: string, box: Element): number | null {
  const screen = entries.get(id)?.host.querySelector('.xterm-screen')
  return screen ? screen.getBoundingClientRect().top - box.getBoundingClientRect().top : null
}

/** Is this terminal on screen right now, in a window the user is looking at? (Then it needs no notification.) */
function onScreen(id: string): boolean {
  return !!entries.get(id)?.mounted && userIsHere() && document.visibilityState === 'visible'
}

const agentsInFront = (): boolean => useApp.getState().groupView === AGENTS_VIEW

function noteSight(): void {
  const before = useTerminals.getState()
  const told = toldAfter(before.told, before.infos, (id) => onScreen(id) && (!agentsInFront() || before.focus === id))
  if (told.join() !== before.told.join()) useTerminals.setState({ told })
}

/** For the marks outside the terminals' own view. */
export function useNews(owner: string): AgentRunState | null {
  return useTerminals((s) => ownerNews(s.infos, owner, s.told))
}

/**
 * Has the user seen what it says: on screen, and the pane of its tab they are in (alone in its tab, it is that one).
 * With panes side by side the others keep their news (finished, a bell) until the user goes to them, and so does the
 * one the agents view shows until it is typed in.
 */
function lookedAt(id: string): boolean {
  if (!onScreen(id)) return false
  return agentsInFront() ? useTerminals.getState().focus === id : locate(id)?.tab.focused === id
}

function markSeenIfLookedAt(id: string): void {
  const info = useTerminals.getState().infos[id]
  if (!info?.state || info.state === 'working' || !lookedAt(id)) return
  void api.terminalSeen(id).catch(() => undefined)
}

// ── Actions ────────────────────────────────────────────────────────────────

export interface OpenOptions {
  launcher?: string
  /** Share the place of this pane (row: to its right, column: below it), in the folder it is in; a new tab when absent. */
  beside?: { pane: string; dir: 'row' | 'column' }
  /** Take the place of this pane, whose shell nobody used and which is closed, in the folder it is in. */
  into?: string
  /** Leave the keyboard where it is, unless it was asked for meanwhile (`keyboardWhenOpen`). */
  quiet?: boolean
}

let keyboardFor: string | null = null
/** The owner's next terminal takes the keyboard, however it is started. */
export function keyboardWhenOpen(owner: string): void {
  keyboardFor = owner
}

const count = (owner: string, by: 1 | -1) =>
  useTerminals.setState((s) => ({ starting: { ...s.starting, [owner]: Math.max(0, (s.starting[owner] ?? 0) + by) } }))

export async function openTerminal(owner: string, cwd: string, opts: OpenOptions = {}): Promise<string | null> {
  const { beside, into } = opts
  const from = beside?.pane ?? into
  const folder = (from && useTerminals.getState().infos[from]?.cwd) || cwd
  let info: TerminalInfo
  count(owner, 1)
  try {
    info = await api.terminalOpen({ owner, cwd: folder, cols: 80, rows: 24, launcher: opts.launcher ?? SHELL_LAUNCHER })
  } catch (err) {
    count(owner, -1)
    toast.error('Could not start the terminal', { detail: describeError(err) })
    return null
  }
  useTerminals.setState((s) => ({ infos: { ...s.infos, [info.id]: info } }))
  createEntry(info.id)
  setWorkspace(owner, (cur) => {
    const target = beside && cur.tabs.find((t) => hasPane(t.tree, beside.pane))
    if (beside && target) {
      return { ...cur, tabs: cur.tabs.map((t) => (t.id === target.id ? { ...t, tree: splitPane(t.tree, beside.pane, info.id, beside.dir), focused: info.id, zoomed: false } : t)) }
    }
    const place = into && cur.tabs.find((t) => hasPane(t.tree, into))
    if (into && place) {
      return { ...cur, tabs: cur.tabs.map((t) => (t.id === place.id ? { ...t, tree: replacePane(t.tree, into, info.id), focused: t.focused === into ? info.id : t.focused } : t)) }
    }
    const added: TermTab = { id: newTabId(), tree: pane(info.id), focused: info.id, zoomed: false, name: '' }
    return { tabs: [...cur.tabs, added], active: added.id }
  })
  count(owner, -1)
  if (into) void api.terminalClose(into).catch(() => undefined)
  if (!opts.quiet || keyboardFor === owner) giveKeyboard(info.id)
  if (keyboardFor === owner) keyboardFor = null
  return info.id
}

export async function ensureTerminal(owner: string, cwd: string): Promise<void> {
  const s = useTerminals.getState()
  if (!s.ready || s.starting[owner] || s.workspaces[owner]?.tabs.length) return
  await openTerminal(owner, cwd, { quiet: true })
}

export async function splitFocused(owner: string, cwd: string, dir: 'row' | 'column'): Promise<string | null> {
  const tab = activeTab(workspaceOf(owner))
  return tab ? openTerminal(owner, cwd, { beside: { pane: tab.focused, dir } }) : null
}

const launching = new Set<string>()
/**
 * Turn the owner's focused terminal into a launcher's: at its prompt, or in its place when its shell does not say when
 * it is there (bash, fish, PowerShell) and nobody used it yet; a new tab when that one is not free.
 */
export async function runLauncher(owner: string, cwd: string, launcher: string, id = activeTab(workspaceOf(owner))?.focused): Promise<void> {
  if (launching.has(owner)) return
  launching.add(owner)
  try {
    const found = id ? await api.terminalRun(id, launcher).catch(() => 'taken' as const) : 'taken'
    if (id && found === 'runs') return focusTerminal(id)
    await openTerminal(owner, cwd, { launcher, into: found === 'unused' ? id : undefined })
  } finally {
    launching.delete(owner)
  }
}

const LOOK_AGAIN_MS = 60_000
let lookedUp = 0

let lookUps = 0
/** Look up which agents are on this computer; once known, again only while one is missing, and not within a minute. */
export async function lookUpLaunchers(opts: { again?: boolean } = {}): Promise<void> {
  const { missing } = useTerminals.getState()
  if (!opts.again && (missing || lookedUp) && (missing?.length === 0 || Date.now() - lookedUp < LOOK_AGAIN_MS)) return
  lookedUp = Date.now()
  const asked = ++lookUps
  const found = await api.terminalMissing().catch(() => [])
  // Launchers edited meanwhile were asked about again: that answer counts.
  if (asked === lookUps) useTerminals.setState({ missing: found })
}

/** What to ask before these terminals are closed ('' for nothing), by what the main process knows of them now. */
function askToClose(terminals: readonly TerminalInfo[], running: (busy: TerminalInfo[]) => string): string {
  return closeQuestion(terminals, useApp.getState().settings.terminalConfirmClose, running, Date.now())
}

/** Close a terminal; asks first when a program runs in it or an agent set something for later there (unless told not to). */
export async function closeTerminal(id: string, opts: { ask?: boolean } = {}): Promise<boolean> {
  if (opts.ask !== false) {
    // What is in front right now, not what was when its info last changed.
    const live = (await api.terminalList().catch(() => [])).filter((t) => t.id === id)
    const message = askToClose(live, ([t]) => `${t.name || t.process || 'A program'} is still running in it and will be stopped.`)
    if (message && !(await confirm({ title: 'Close this terminal?', message, confirmLabel: 'Close', danger: true }))) return false
  }
  await api.terminalClose(id).catch(() => undefined)
  // Its 'terminal-exit' event follows; the pane goes now so the layout does not wait for it.
  dropFocused(id)
  return true
}

export async function closeTermTab(owner: string, tabId: string): Promise<void> {
  const tab = workspaceOf(owner).tabs.find((t) => t.id === tabId)
  if (!tab) return
  const ids = panesOf(tab.tree)
  const live = (await api.terminalList().catch(() => [])).filter((t) => ids.includes(t.id))
  const message = askToClose(live, (busy) => `${busy.length === 1 ? `${busy[0].name || busy[0].process || 'A program'} is` : `${busy.length} programs are`} still running in it and will be stopped.`)
  if (message && !(await confirm({ title: 'Close this terminal tab?', message, confirmLabel: 'Close', danger: true }))) return
  for (const id of ids) await closeTerminal(id, { ask: false })
}

/**
 * Every terminal of an owner goes (its tab or group was closed); asks first when programs run in them or an agent set
 * something for later there. False: keep them.
 */
export async function closeOwner(owner: string, title?: string): Promise<boolean> {
  const go = await mayCloseOwner(owner, title)
  if (go) go()
  return !!go
}

export async function mayCloseOwner(owner: string, title = 'Close this tab and its terminals?'): Promise<false | (() => void)> {
  const idsNow = () => workspaceOf(owner).tabs.flatMap((t) => panesOf(t.tree))
  const ids = idsNow()
  if (!ids.length) return () => undefined
  const live = (await api.terminalList().catch(() => [])).filter((t) => ids.includes(t.id))
  const message = askToClose(live, (busy) => {
    const names = [...new Set(busy.map((t) => t.name || t.process || 'a program'))].join(', ')
    return `${busy.length === 1 ? 'A terminal is' : `${busy.length} terminals are`} still running ${names}, and will be stopped.`
  })
  if (message && !(await confirm({ title, message, confirmLabel: 'Close', danger: true }))) return false
  return () => {
    for (const id of idsNow()) void closeTerminal(id, { ask: false })
  }
}

// A repository's terminals go with its tab.
addCloseGuard(async (path,remote) => {
  if (!remote) return mayCloseOwner(path)
  // Mobile confirmed an exact set. Never include a new terminal that
  // appeared in this owner's pane while the close guards were running.
  return () => {
    for (const id of remote.sessions) void closeTerminal(id, { ask: false })
  }
})

// A group that no longer exists takes its terminals, and its view, with it (forgetGroup in actions/groups asks first).
useApp.subscribe((state, prev) => {
  if (state.settings.tabGroups === prev.settings.tabGroups) return
  const alive = new Set(state.settings.tabGroups.map((g) => `group:${g.id}`))
  for (const owner of Object.keys(useTerminals.getState().workspaces)) {
    if (isGroupOwner(owner) && !alive.has(owner)) for (const id of workspaceOf(owner).tabs.flatMap((t) => panesOf(t.tree))) void closeTerminal(id, { ask: false })
  }
  if (state.groupView && isGroupOwner(state.groupView) && !alive.has(state.groupView)) state.setGroupView(null)
})

export function selectTermTab(owner: string, tabId: string): void {
  setWorkspace(owner, (ws) => (ws.active === tabId ? ws : { ...ws, active: tabId }))
  const tab = workspaceOf(owner).tabs.find((t) => t.id === tabId)
  if (tab) giveKeyboard(tab.focused)
}

export function stepTermTab(owner: string, step: 1 | -1): void {
  const ws = workspaceOf(owner)
  if (ws.tabs.length < 2) return
  const i = ws.tabs.findIndex((t) => t.id === ws.active)
  selectTermTab(owner, ws.tabs[(i + step + ws.tabs.length) % ws.tabs.length].id)
}

export function renameTermTab(owner: string, tabId: string, name: string): void {
  changeTab(owner, tabId, (t) => ({ ...t, name: name.trim().slice(0, 40) }))
}

/** Put a tab just before another one of its owner (at the end when null): dragging a tab, Move Tab Left / Right. */
export function moveTermTab(owner: string, tabId: string, before: string | null): void {
  setWorkspace(owner, (ws) => {
    const tabs = moveBefore(ws.tabs, tabId, before)
    return tabs === ws.tabs ? ws : { ...ws, tabs: [...tabs] }
  })
}

/** A tab one place to the left (-1) or right (1). */
export function stepTermTabPlace(owner: string, tabId: string, step: 1 | -1): void {
  const tabs = workspaceOf(owner).tabs
  const i = tabs.findIndex((t) => t.id === tabId)
  const to = i + step
  if (i < 0 || to < 0 || to >= tabs.length) return
  moveTermTab(owner, tabId, step < 0 ? tabs[to].id : (tabs[to + 1]?.id ?? null))
}

/** Put a pane on a side of another pane of its tab (dragging its header there); it keeps the keyboard. */
export function movePaneTo(id: string, target: string, side: Direction): void {
  const at = locate(id)
  if (!at || !hasPane(at.tab.tree, target)) return
  changeTab(at.owner, at.tab.id, (t) => {
    const tree = movePane(t.tree, id, target, side)
    return tree === t.tree ? t : { ...t, tree, focused: id, zoomed: false }
  })
  giveKeyboard(id)
}

/** Move a pane past the one beside it in a direction (Move Pane Left…): it lands on that side of its neighbour. */
export function movePaneToward(id: string, dir: Direction): void {
  const at = locate(id)
  const target = at && neighbour(at.tab.tree, id, dir)
  if (target) movePaneTo(id, target, dir)
}

export function moveFocus(owner: string, to: Direction | 1 | -1): void {
  const tab = activeTab(workspaceOf(owner))
  if (!tab) return
  const next = typeof to === 'number' ? stepPane(tab.tree, tab.focused, to) : neighbour(tab.tree, tab.focused, to)
  if (!next || next === tab.focused) return
  // Moving out of a zoomed pane shows them all again.
  changeTab(owner, tab.id, (t) => ({ ...t, focused: next, zoomed: false }))
  giveKeyboard(next)
}

export function toggleZoom(owner: string): void {
  const tab = activeTab(workspaceOf(owner))
  if (!tab || panesOf(tab.tree).length < 2) return
  changeTab(owner, tab.id, (t) => ({ ...t, zoomed: !t.zoomed }))
  giveKeyboard(tab.focused)
}

export function equalizeSplits(owner: string): void {
  const tab = activeTab(workspaceOf(owner))
  if (tab) changeTab(owner, tab.id, (t) => ({ ...t, tree: equalize(t.tree) }))
}

export function resizeSplit(owner: string, dir: Direction): void {
  const tab = activeTab(workspaceOf(owner))
  if (tab) changeTab(owner, tab.id, (t) => ({ ...t, tree: nudge(t.tree, t.focused, dir) }))
}

export function setSplitRatio(owner: string, tabId: string, at: SplitPath, ratio: number): void {
  changeTab(owner, tabId, (t) => ({ ...t, tree: setRatio(t.tree, at, ratio) }))
}

/** Clear the screen and what scrolled away; the program redraws its prompt (Ctrl-L). */
export function clearTerminal(id: string): void {
  const term = entries.get(id)?.term
  if (!term) return
  term.clear()
  send(id, '\x0c')
}

export function copySelection(id: string): void {
  const term = entries.get(id)?.term
  if (term?.hasSelection()) void navigator.clipboard.writeText(term.getSelection()).catch(() => undefined)
}

export async function pasteInto(id: string): Promise<void> {
  const text = await navigator.clipboard.readText().catch(() => '')
  if (text) entries.get(id)?.term.paste(text)
}

/** Type text into a terminal as if pasted (a review's notes for the agent running there). */
export function typeInto(id: string, text: string): void {
  entries.get(id)?.term.paste(text)
}

export const putInto = (id: string, text: string): Promise<TerminalPut> =>
  api.terminalPut(id, text, !!entries.get(id)?.term.modes.bracketedPasteMode).catch(() => 'gone' as const)

let held = { owner: '', until: 0 }
/** The first click of the double one that folds a group brings its view too: no shell starts for that. */
export const holdShell = (owner: string): void => void (held = { owner, until: performance.now() + 500 })
export const heldFor = (owner: string): number => (held.owner === owner ? Math.max(0, held.until - performance.now()) : 0)

// ── The commands a shell ran ───────────────────────────────────────────────

export function leaveCommand(id: string): void {
  if (useTerminals.getState().command?.id === id) useTerminals.setState({ command: null })
}

export function linesInSight(id: string, at: Command): [number, number] | null {
  const entry = entries.get(id)
  const buf = entry?.term.buffer.active
  if (!entry || !buf || buf.type !== 'normal' || at.from.isDisposed) return null
  const from = Math.max(0, at.from.line - buf.viewportY)
  const to = Math.min(entry.term.rows, entry.marks.endOf(at) - buf.viewportY)
  return to > from ? [from, to] : null
}

function commandInSight(id: string): boolean {
  const now = useTerminals.getState().command
  return now?.id === id && !!linesInSight(id, now.at)
}

export const marksOf = (id: string): CommandMarks | null => entries.get(id)?.marks ?? null

export function stepCommand(id: string, dir: 1 | -1): boolean {
  const entry = entries.get(id)
  if (!entry || entry.term.buffer.active.type !== 'normal' || !entry.marks.list().length) return false
  const { term, marks } = entry
  const now = useTerminals.getState().command
  const at = marks.step(now?.id === id ? now.at : null, dir)
  useTerminals.setState({ command: at && { id, at } })
  if (!at) term.scrollToBottom()
  else {
    const top = term.buffer.active.viewportY
    if (at.from.line < top || Math.min(marks.endOf(at), at.from.line + term.rows - 1) > top + term.rows) term.scrollToLine(Math.max(0, at.from.line - 1))
  }
  return true
}

/**
 * Files dropped on a terminal: their paths are typed there for the user to go on from, as other terminals do (an
 * agent takes a screenshot that way). `folder` is the one the owner's terminals start in: inside WSL, so is its shell.
 */
export function dropFiles(id: string, files: readonly File[], folder: string): void {
  const distro = platform === 'win32' ? wslDistroOf(folder) : null
  const style: PathStyle = distro ? { shell: 'wsl', distro } : platform === 'win32' ? { shell: 'powershell' } : { shell: 'posix' }
  const { text, left } = typedPaths(files.map(filePath), style)
  if (text) {
    focusTerminal(id)
    typeInto(id, text)
  }
  if (left) toast.info('Only files and folders on your disk can be dropped on a terminal')
}

// ── Keyboard ───────────────────────────────────────────────────────────────

/** The find bar of the owner in front asks to open (the view listens). */
export const FIND_EVENT = 'adar-terminal-find'

const ARROWS: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }

const OF_TABS = new Set(['d', 't', 'w', 'f', 'Enter', '[', ']', '{', '}'])

/**
 * Terminal shortcuts, from the keyboard itself (macOS's native menu takes most of them first: see commands.ts).
 * Cmd on macOS; Ctrl+Shift elsewhere, where Ctrl alone belongs to the shell. True when the key was one of ours.
 */
export function handleKey(id: string, ev: KeyboardEvent): boolean {
  if (ev.type !== 'keydown') return false
  const at = locate(id)
  if (!at) return false
  const owner = at.owner
  const mod = isMac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && ev.shiftKey && !ev.metaKey
  const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key
  const done = () => {
    ev.preventDefault()
    ev.stopPropagation()
    return true
  }
  // Shift+Enter: a new line in the agents' prompts, which a bare terminal cannot tell from Enter.
  if (ev.key === 'Enter' && ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
    send(id, '\x1b\r')
    return done()
  }
  if (isMac && ev.metaKey && ev.ctrlKey) {
    if (agentsInFront()) return false
    if (ARROWS[ev.key]) return resizeSplit(owner, ARROWS[ev.key]), done()
    if (key === '=') return equalizeSplits(owner), done()
    return false
  }
  if (key === 'Escape' && !ev.metaKey && !ev.ctrlKey && !ev.altKey && commandInSight(id)) return leaveCommand(id), done()
  if (!mod) return false
  if ((key === 'ArrowUp' || key === 'ArrowDown') && !ev.altKey && (!isMac || !ev.shiftKey)) return stepCommand(id, key === 'ArrowUp' ? -1 : 1) && done()
  // macOS line editing, as other terminals map it: to the start or end of the line, delete to its start.
  if (isMac && !ev.altKey && !ev.shiftKey) {
    if (ev.key === 'ArrowLeft') return send(id, '\x01'), done()
    if (ev.key === 'ArrowRight') return send(id, '\x05'), done()
    if (ev.key === 'Backspace') return send(id, '\x15'), done()
  }
  const arrow = ARROWS[ev.key]
  if (arrow && ev.altKey && agentsInFront()) return done()
  if (arrow && ev.altKey) return moveFocus(owner, arrow), done()
  if (ev.altKey) return false
  // The rest would act on tabs and panes nobody sees; the shell must not get the key either (Ctrl+D ends it).
  if (agentsInFront() && OF_TABS.has(key)) return done()
  const shift = isMac ? ev.shiftKey : false
  switch (key) {
    case 'd':
      return void splitFocused(owner, cwdOf(owner), shift ? 'column' : 'row'), done()
    case 't':
      return void openTerminal(owner, cwdOf(owner)), done()
    case 'w':
      return void closeTerminal(id), done()
    case 'k':
      return clearTerminal(id), done()
    case 'f':
      return window.dispatchEvent(new CustomEvent(FIND_EVENT, { detail: owner })), done()
    case 'Enter':
      return shift || !isMac ? (toggleZoom(owner), done()) : false
    case '[':
      return moveFocus(owner, -1), done()
    case ']':
      return moveFocus(owner, 1), done()
    case '{':
      return stepTermTab(owner, -1), done()
    case '}':
      return stepTermTab(owner, 1), done()
    case 'c':
      // Ctrl+Shift+C elsewhere; macOS copies through its Edit menu.
      return isMac ? false : (copySelection(id), done())
    case 'v':
      return isMac ? false : (void pasteInto(id), done())
  }
  return false
}

/** Where an owner's new terminals start: the repository's folder, or the folder a group's first terminal got. */
const owners = new Map<string, string>()
export function setOwnerFolder(owner: string, cwd: string): void {
  owners.set(owner, cwd)
}
export function cwdOf(owner: string): string {
  return owners.get(owner) ?? (isGroupOwner(owner) ? '' : owner)
}

// ── Keeping in step with the main process ──────────────────────────────────

/** Rebuild the tabs after a reload: the stored layout for the terminals still running, a tab for each other one. */
function restore(list: readonly TerminalInfo[]): void {
  const known = new Set(list.map((t) => t.id))
  let stored: Record<string, { tabs?: unknown[]; active?: unknown }> = {}
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as unknown
    if (raw && typeof raw === 'object') stored = raw as typeof stored
  } catch {
    stored = {}
  }
  const workspaces: Record<string, Workspace> = {}
  const placed = new Set<string>()
  for (const [owner, ws] of Object.entries(stored)) {
    const tabs: TermTab[] = []
    for (const raw of Array.isArray(ws?.tabs) ? ws.tabs : []) {
      const t = raw as Partial<TermTab> | null
      const tree = parseTree(t?.tree, known)
      if (!tree || typeof t?.id !== 'string') continue
      const ids = panesOf(tree).filter((id) => !placed.has(id) && list.find((i) => i.id === id)?.owner === owner)
      if (ids.length !== panesOf(tree).length) continue
      ids.forEach((id) => placed.add(id))
      tabs.push({ id: t.id, tree, focused: typeof t.focused === 'string' && ids.includes(t.focused) ? t.focused : ids[0], zoomed: false, name: typeof t.name === 'string' ? t.name : '' })
    }
    if (tabs.length) workspaces[owner] = { tabs, active: tabs.some((t) => t.id === ws.active) ? (ws.active as string) : tabs[0].id }
  }
  for (const info of list) {
    if (placed.has(info.id)) continue
    const ws = workspaces[info.owner] ?? { tabs: [], active: '' }
    const tab: TermTab = { id: newTabId(), tree: pane(info.id), focused: info.id, zoomed: false, name: '' }
    workspaces[info.owner] = { tabs: [...ws.tabs, tab], active: ws.active || tab.id }
  }
  useTerminals.setState({ infos: Object.fromEntries(list.map((t) => [t.id, t])), workspaces, ready: true })
  save()
}

function onInfo(info: TerminalInfo): void {
  const before = useTerminals.getState().infos[info.id]
  useTerminals.setState((s) => ({ infos: { ...s.infos, [info.id]: info } }))
  noteSight()
  if (!info.state || info.state === before?.state) return
  if (onScreen(info.id)) return markSeenIfLookedAt(info.id)
  const app = useApp.getState()
  if (!shouldNotify(info, app.settings)) return
  const notice = noticeFor(info, app.tabs, app.settings.tabGroups)
  if (notice) void api.notifyTerminal(notice).catch(() => undefined)
}

/** Place a session opened on mobile without stealing focus on the Mac. */
function onRemoteOpen(info: TerminalInfo): void {
  const { workspaces } = useTerminals.getState()
  const ws = workspaces[info.owner] ?? { tabs: [], active: '' }
  if (ws.tabs.some(t => panesOf(t.tree).includes(info.id))) return
  const tab: TermTab = { id: newTabId(), tree: pane(info.id), focused: info.id, zoomed: false, name: '' }
  useTerminals.setState({
    workspaces: { ...workspaces, [info.owner]: { tabs: [...ws.tabs, tab], active: ws.active || tab.id } }
  })
  onInfo(info)
  save()
}

function applyToAll(): void {
  const s = useApp.getState().settings
  const theme = terminalTheme()
  for (const [id, e] of entries) {
    applySettings(e.term, s)
    e.term.options.theme = theme
    fitTerminal(id)
  }
}

/** Keep this window's terminals in step with the main process, the theme and the settings. */
export function useTerminalSync(onOpen: (owner: string, id: string) => void): void {
  const ready = useApp((s) => s.ready)

  useEffect(() => {
    if (!ready) return
    let cancelled = false
    void api.terminalList().then(
      (list) => !cancelled && restore(list),
      () => !cancelled && useTerminals.setState({ ready: true })
    )
    // The bundled font must be in before xterm measures a cell.
    void document.fonts?.load("13px 'Geist Mono'").then(() => !cancelled && applyToAll(), () => undefined)
    return () => {
      cancelled = true
    }
  }, [ready])

  useEffect(
    () =>
      onAdarEvent((ev) => {
        if (ev.type === 'terminal-data') {
          const entry = entries.get(ev.id)
          if (!entry) return
          if (entry.ready) write(ev.id, entry, ev.data)
          else entry.queue.push(ev.data)
        } else if (ev.type === 'mobile-terminal-grid') {
          const entry = entries.get(ev.id)
          if (!entry) return
          if (entry.ready) entry.grid.apply(ev)
          else entry.queue.push(ev)
        } else if (ev.type === 'terminal-info') onInfo(ev.info)
        else if (ev.type === 'mobile-terminal-opened') onRemoteOpen(ev.info)
        else if (ev.type === 'terminal-exit') forget(ev.id)
        else if (ev.type === 'open-terminal') onOpen(ev.owner, ev.id)
      }),
    [onOpen]
  )

  // The main process reads the launchers from the saved settings, which are written a moment after they change.
  const launchers = useApp((s) => s.settings.terminalLaunchers)
  useEffect(() => {
    if (!ready || !isElectron) return
    const timer = setTimeout(() => void lookUpLaunchers({ again: !!useTerminals.getState().missing }), useTerminals.getState().missing ? 600 : 0)
    return () => clearTimeout(timer)
  }, [ready, launchers])

  const font = useApp((s) => `${s.settings.terminalFontFamily}|${s.settings.terminalFontSize}|${s.settings.terminalCursor}|${s.settings.terminalOptionAsMeta}`)
  useEffect(() => applyToAll(), [font])
  useEffect(() => {
    const watch = new MutationObserver(() => requestAnimationFrame(applyToAll))
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    let accent = cssVar('--accent', '')
    const recolour = new MutationObserver(() => {
      if (accent === (accent = cssVar('--accent', ''))) return
      const theme = terminalTheme()
      for (const e of entries.values()) e.term.options.theme = theme
    })
    recolour.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    return () => {
      watch.disconnect()
      recolour.disconnect()
    }
  }, [])

  // Back in front: what finished meanwhile and is on screen has been seen.
  useEffect(() => {
    const seen = () => {
      noteSight()
      for (const id of entries.keys()) markSeenIfLookedAt(id)
    }
    const changes = ['focus', 'blur', 'visibilitychange']
    for (const c of changes) window.addEventListener(c, seen, true)
    return () => changes.forEach((c) => window.removeEventListener(c, seen, true))
  }, [])
}

/** Terminals with a program running, by what the main process knows now (asked before quitting). */
export async function busyTerminals(): Promise<TerminalInfo[]> {
  return (await api.terminalList().catch(() => [])).filter((t) => t.busy)
}
