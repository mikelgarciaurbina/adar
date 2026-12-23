// The terminals of one owner (a repository's tab, or a tab group): the panes of the tab in front, each one a terminal,
// and the strip with its terminal tabs, which is in the toolbar (TerminalBar) where terminals are all there is in
// front and over the panes when they are docked under the graph. A tab is dragged along the strip to another place, and
// a pane by its header onto a side of another pane of its tab. Files dropped on a pane type their paths there.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Columns2, Ellipsis, Plus, Rows2, Search, X } from 'lucide-react'
import { showContextMenu, showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { prompt } from '@renderer/components/common/dialogs'
import { isMac } from '@renderer/api/client'
import { useApp } from '@renderer/store/appStore'
import { leaveTerminals } from '@renderer/actions/terminal'
import { type AgentRunState, type TerminalInfo, type TerminalLauncher } from '@shared/terminal'
import { hasPane, neighbour, panesOf, sideAt, type Direction, type PaneTree, type SplitPath } from './layout'
import { AgentIcon, LauncherIcon } from './LauncherIcon'
import { agentIn, labelText, markSays, offeredLaunchers, shortFolder, tabLabel, tabLabels, terminalLabel, type TabLabel } from './model'
import { ActivityCard, ActivityPill, useLeaving } from '@renderer/components/agents/Activity'
import type { AccentMenu } from './accents'
import { failed, tookText } from './commandMarks'
import { ReminderMark, StateDot } from './parts'
import {
  clearTerminal,
  closeTerminal,
  chooseAccent,
  closeTermTab,
  copySelection,
  cursorCell,
  dropFiles,
  ensureTerminal,
  equalizeSplits,
  FIND_EVENT,
  fitTerminal,
  focusTerminal,
  lookUpLaunchers,
  mountTerminal,
  movePaneTo,
  movePaneToward,
  moveTermTab,
  openTerminal,
  pasteInto,
  renameTermTab,
  heldFor,
  leaveCommand,
  linesInSight,
  marksOf,
  runLauncher,
  screenTop,
  searchOf,
  selectTermTab,
  setOwnerFolder,
  setSplitRatio,
  splitFocused,
  stepTermTabPlace,
  termOf,
  toggleZoom,
  useTerminals,
  type TermTab,
  type Workspace,
  cwdOf,
  locate
} from './terminalStore'
import './terminal.css'

/** "⌘D" on macOS, "Ctrl+Shift+D" elsewhere (Ctrl alone belongs to the shell). */
export function termShortcut(key: string, opts: { shift?: boolean; alt?: boolean; ctrl?: boolean } = {}): string {
  if (isMac) return `${opts.ctrl ? '⌃' : ''}${opts.alt ? '⌥' : ''}${opts.shift ? '⇧' : ''}⌘${key}`
  return `Ctrl+Shift+${opts.alt ? 'Alt+' : ''}${key}`
}

const EMPTY: Workspace = { tabs: [], active: '' }
const frontTab = (ws: Workspace): TermTab | undefined => ws.tabs.find((t) => t.id === ws.active) ?? ws.tabs[0]
const labelsOf = (ws: Workspace, infos: Record<string, TerminalInfo>, cwd: string): TabLabel[] =>
  tabLabels(
    ws.tabs.map((t) => ({ name: t.name, panes: panesOf(t.tree).map((id) => infos[id]) })),
    cwd
  )
/** A terminal tab dragged along its strip, and a pane dragged by its header: what the drag carries is its id. */
const TAB_MIME = 'application/x-adar-term-tab'
const PANE_MIME = 'application/x-adar-term-pane'
/** What is being dragged: a drag's data cannot be read until it is dropped, only its kind. */
let dragged: { kind: 'tab' | 'pane'; id: string; owner: string } | null = null
const drags = (e: React.DragEvent, kind: 'tab' | 'pane', owner: string): boolean =>
  dragged?.kind === kind && dragged.owner === owner && Array.from(e.dataTransfer.types).includes(kind === 'tab' ? TAB_MIME : PANE_MIME)
/** A drag that carries files (from the Finder, the desktop, another app). */
const carriesFiles = (e: React.DragEvent): boolean => Array.from(e.dataTransfer.types).includes('Files')
const SIDE_NAME: Record<Direction, string> = { left: 'Left', right: 'Right', up: 'Up', down: 'Down' }
const SIDES: readonly Direction[] = ['left', 'right', 'up', 'down']

function useLaunchers(cwd: string): TerminalLauncher[] {
  const launchers = useApp((s) => s.settings.terminalLaunchers)
  const missing = useTerminals((s) => s.missing)
  return offeredLaunchers(launchers, missing, cwd)
}

function newTerminalItems(owner: string, cwd: string, launchers: readonly TerminalLauncher[]): MenuItem[] {
  return [
    { label: 'Shell', icon: <LauncherIcon launcher={null} />, shortcut: termShortcut('T'), onClick: () => void openTerminal(owner, cwd) },
    ...launchers.map((l): MenuItem => ({ label: l.name, icon: <LauncherIcon launcher={l} />, onClick: () => void openTerminal(owner, cwd, { launcher: l.id }) })),
    { type: 'separator' },
    { label: 'Edit Launchers…', onClick: () => useApp.getState().openModal({ kind: 'settings', section: 'terminal' }) }
  ]
}

function LauncherButtons({ owner, cwd, front }: { owner: string; cwd: string; front: TerminalInfo | undefined }) {
  const launchers = useLaunchers(cwd)
  if (!launchers.length) return null
  return (
    <div className="tm-launchers" role="group" aria-label="Launchers">
      {launchers.map((l) => (
        <button
          key={l.id}
          className={`tm-launcher${markSays(l) ? '' : ' tm-launcher-named'}`}
          data-tip={front && !front.busy ? `Run ${l.name} here, or in a new tab when this terminal is not at its prompt` : `Run ${l.name} in a new tab`}
          aria-label={`Run ${l.name}`}
          onClick={(e) => e.detail < 2 && void runLauncher(owner, cwd, l.id)}
        >
          <LauncherIcon launcher={l} />
          <span className="tm-launcher-name">{l.name}</span>
        </button>
      ))}
    </div>
  )
}

const HOLD_MS = 350

function NewButton({ owner, cwd, launchers }: { owner: string; cwd: string; launchers: readonly TerminalLauncher[] }) {
  const at = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const held = useRef(false)
  const choose = () => at.current && showMenuBelow(at.current, newTerminalItems(owner, cwd, launchers))
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <button
      ref={at}
      className="tm-add"
      data-tip={`New terminal (${termShortcut('T')})\nHold to choose what it starts`}
      aria-label="New terminal"
      aria-haspopup="menu"
      onPointerDown={(e) => {
        held.current = false
        clearTimeout(timer.current)
        if (e.button === 0) timer.current = setTimeout(() => ((held.current = true), choose()), HOLD_MS)
      }}
      onPointerUp={() => clearTimeout(timer.current)}
      onPointerLeave={() => clearTimeout(timer.current)}
      onClick={() => {
        if (!held.current) void openTerminal(owner, cwd)
        held.current = false
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        clearTimeout(timer.current)
        choose()
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown') return
        e.preventDefault()
        choose()
      }}
    >
      <Plus size={14} />
    </button>
  )
}

function StripTabs({ owner, cwd, children }: { owner: string; cwd: string; children?: React.ReactNode }) {
  const ws = useTerminals((s) => s.workspaces[owner]) ?? EMPTY
  const infos = useTerminals((s) => s.infos)
  const tab = frontTab(ws)
  const labels = labelsOf(ws, infos, cwd)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const show = () => list.current?.querySelector('.tm-tab-active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    show()
    window.addEventListener('resize', show)
    return () => window.removeEventListener('resize', show)
  }, [tab?.id, ws.tabs.length])
  /** The tab a dragged one would land beside, and on which side. */
  const [tabDrop, setTabDrop] = useState<{ id: string; after: boolean } | null>(null)
  const overTab = useCallback((id: string, after: boolean | null) => {
    setTabDrop((d) => (after === null ? (d?.id === id ? null : d) : d && d.id === id && d.after === after ? d : { id, after }))
  }, [])
  // Past the last tab, on the strip itself: the end.
  const overStrip = (e: React.DragEvent) => {
    const last = ws.tabs.at(-1)
    if (!last || !drags(e, 'tab', owner) || (e.target as HTMLElement).closest('.tm-tab')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    overTab(last.id, true)
  }
  const dropOnStrip = (e: React.DragEvent) => {
    if (!drags(e, 'tab', owner) || (e.target as HTMLElement).closest('.tm-tab')) return
    e.preventDefault()
    const id = e.dataTransfer.getData(TAB_MIME) || dragged?.id
    setTabDrop(null)
    if (id) moveTermTab(owner, id, null)
  }

  return (
    <div ref={list} className="tm-tabs" role="tablist" aria-label="Terminals" onDragOver={overStrip} onDrop={dropOnStrip}>
      {ws.tabs.map((t, i) => (
        <TabButton
          key={t.id}
          owner={owner}
          tab={t}
          label={labels[i]}
          active={t.id === tab?.id}
          infos={infos}
          place={i === 0 ? (ws.tabs.length === 1 ? 'only' : 'first') : i === ws.tabs.length - 1 ? 'last' : 'middle'}
          next={ws.tabs[i + 1]?.id ?? null}
          drop={tabDrop?.id === t.id ? (tabDrop.after ? 'after' : 'before') : null}
          onOver={overTab}
        />
      ))}
      {children}
    </div>
  )
}

function paneItems(owner: string, cwd: string, tab: TermTab): MenuItem[] {
  const alone = panesOf(tab.tree).length < 2
  return [
    { label: 'Split right', icon: <Columns2 size={14} />, shortcut: termShortcut('D'), onClick: () => void splitFocused(owner, cwd, 'row') },
    { label: 'Split down', icon: <Rows2 size={14} />, shortcut: termShortcut('D', { shift: true }), onClick: () => void splitFocused(owner, cwd, 'column') },
    { label: tab.zoomed ? 'Show every pane' : 'Zoom the pane', shortcut: termShortcut('↩', { shift: true }), disabled: alone, onClick: () => toggleZoom(owner) },
    { label: 'Equalize Splits', shortcut: isMac ? '⌃⌘=' : undefined, disabled: alone, onClick: () => equalizeSplits(owner) },
    { type: 'separator' },
    { label: 'Find…', shortcut: termShortcut('F'), onClick: () => window.dispatchEvent(new CustomEvent(FIND_EVENT, { detail: owner })) },
    { label: 'Clear', shortcut: termShortcut('K'), onClick: () => clearTerminal(tab.focused) }
  ]
}

function TerminalStrip({ owner, cwd }: { owner: string; cwd: string }) {
  const ws = useTerminals((s) => s.workspaces[owner]) ?? EMPTY
  const infos = useTerminals((s) => s.infos)
  const launchers = useLaunchers(cwd)
  const tab = frontTab(ws)
  const more = (el: HTMLElement) => {
    if (!tab) return
    showMenuBelow(el, [
      ...paneItems(owner, cwd, tab),
      { type: 'separator' },
      { label: 'Rename Tab…', onClick: () => void renameTab(owner, tab, labelsOf(ws, infos, cwd)[ws.tabs.indexOf(tab)]) },
      { type: 'separator' },
      { label: 'Close Tab', danger: true, onClick: () => void closeTermTab(owner, tab.id) }
    ])
  }
  return (
    <div className="tm-strip">
      <StripTabs owner={owner} cwd={cwd}>
        <NewButton owner={owner} cwd={cwd} launchers={launchers} />
      </StripTabs>
      {tab && (tab.zoomed || tab.tree.kind === 'pane') && <ActivityPill id={tab.focused} />}
      <LauncherButtons owner={owner} cwd={cwd} front={tab && infos[tab.focused]} />
      <div className="tm-tools">
        <button className="tm-tool" data-tip="More" aria-label="More terminal actions" disabled={!tab} onClick={(e) => more(e.currentTarget)}>
          <Ellipsis size={15} />
        </button>
      </div>
    </div>
  )
}

export function TerminalBar({ owner, cwd }: { owner: string; cwd: string }) {
  const ws = useTerminals((s) => s.workspaces[owner]) ?? EMPTY
  const infos = useTerminals((s) => s.infos)
  const launchers = useLaunchers(cwd)
  const tab = frontTab(ws)
  return (
    <div className="tm-bar">
      <StripTabs owner={owner} cwd={cwd} />
      <div className="tm-tools">
        <NewButton owner={owner} cwd={cwd} launchers={launchers} />
        <button
          className="tm-tool tm-tool-narrow"
          data-tip="Start an agent, split, find…"
          aria-label="More terminal actions"
          aria-haspopup="menu"
          onClick={(e) => showMenuBelow(e.currentTarget, [...newTerminalItems(owner, cwd, launchers), ...(tab ? [{ type: 'separator' } as MenuItem, ...paneItems(owner, cwd, tab)] : [])])}
        >
          <ChevronDown size={13} />
        </button>
      </div>
      <LauncherButtons owner={owner} cwd={cwd} front={tab && infos[tab.focused]} />
      {tab && (tab.zoomed || tab.tree.kind === 'pane') && <ActivityPill id={tab.focused} />}
    </div>
  )
}

export function TerminalWorkspace({ owner, cwd, bare }: { owner: string; cwd: string; bare?: boolean }) {
  const ws = useTerminals((s) => s.workspaces[owner]) ?? EMPTY
  const starting = useTerminals((s) => !!s.starting[owner])
  const ready = useTerminals((s) => s.ready)
  const [finding, setFinding] = useState(false)
  const tab = frontTab(ws)
  const [begun, setBegun] = useState(() => !heldFor(owner))

  useEffect(() => setOwnerFolder(owner, cwd), [owner, cwd])

  // A view opened with no terminal starts a shell. Only then: a shell that ends takes the view with it, below.
  const folder = useRef(cwd)
  folder.current = cwd
  useLayoutEffect(() => {
    if (!ready) return
    void lookUpLaunchers()
    const begin = () => {
      setBegun(true)
      void ensureTerminal(owner, folder.current)
    }
    const held = heldFor(owner)
    if (!held) return begin()
    setBegun(false)
    const soon = setTimeout(begin, held)
    return () => clearTimeout(soon)
  }, [owner, ready])

  const had = useRef(false)
  useEffect(() => {
    if (tab) had.current = true
    else if (had.current && !starting) {
      had.current = false
      leaveTerminals(owner)
    }
  }, [owner, tab, starting])

  useEffect(() => {
    const open = (e: Event) => {
      if ((e as CustomEvent<string>).detail === owner) setFinding(true)
    }
    window.addEventListener(FIND_EVENT, open)
    return () => window.removeEventListener(FIND_EVENT, open)
  }, [owner])

  const panes = tab ? panesOf(tab.tree) : []
  const closeFind = useCallback(() => {
    setFinding(false)
    if (tab) {
      searchOf(tab.focused)?.clearDecorations()
      focusTerminal(tab.focused)
    }
  }, [tab])

  return (
    <div className="tm-root">
      {!bare && <TerminalStrip owner={owner} cwd={cwd} />}
      <div className="tm-body">
        {tab ? (
          tab.zoomed ? (
            <Pane key={tab.focused} owner={owner} cwd={cwd} tab={tab} id={tab.focused} only />
          ) : (
            <Tree owner={owner} cwd={cwd} tab={tab} node={tab.tree} at={[]} only={panes.length === 1} />
          )
        ) : ready && begun && !starting ? (
          <div className="tm-empty">
            <button className="ui-btn" onClick={() => void openTerminal(owner, cwd)}>
              Start a shell
            </button>
          </div>
        ) : null}
        {finding && tab && <FindBar id={tab.focused} onClose={closeFind} />}
      </div>
    </div>
  )
}

/** Is the pointer of a drag over the second half of the element it is on? */
const after = (e: React.DragEvent): boolean => {
  const r = e.currentTarget.getBoundingClientRect()
  return e.clientX > r.left + r.width / 2
}

/** The side of the element a drag's pointer is nearest to. */
const sideOf = (e: React.DragEvent): Direction => {
  const r = e.currentTarget.getBoundingClientRect()
  return sideAt((e.clientX - r.left) / (r.width || 1), (e.clientY - r.top) / (r.height || 1))
}

async function renameTab(owner: string, tab: TermTab, label: TabLabel): Promise<void> {
  const name = await prompt({ title: 'Rename terminal tab', label: 'Name', defaultValue: tab.name || label.text, confirmLabel: 'Rename' })
  if (name !== null) renameTermTab(owner, tab.id, name)
}

interface TabButtonProps {
  owner: string
  tab: TermTab
  label: TabLabel
  active: boolean
  infos: Record<string, TerminalInfo>
  /** Where it is on the strip, for Move Tab Left / Right. */
  place: 'only' | 'first' | 'middle' | 'last'
  /** The tab after it, if any. */
  next: string | null
  /** A dragged tab would land on this side of it. */
  drop: 'before' | 'after' | null
  onOver: (id: string, after: boolean | null) => void
}

function TabButton({ owner, tab, label, active, infos, place, next, drop, onOver }: TabButtonProps) {
  const ids = panesOf(tab.tree)
  // A tab says what its most urgent pane says.
  const state = ids.reduce<AgentRunState | null>((top, id) => {
    const s = infos[id]?.state ?? null
    const rank = (x: AgentRunState | null) => (x === 'needs-you' ? 3 : x === 'finished' ? 2 : x === 'working' ? 1 : 0)
    return rank(s) > rank(top) ? s : top
  }, null)
  const full = labelText(label)
  const agents = [...new Set(ids.map((id) => agentIn(infos[id])).filter((a) => a !== null))]
  const about = ids.map((id) => infos[id]).filter((t) => t !== undefined)
  // What any of its panes has set for later.
  const waiting = ids.flatMap((id) => (infos[id]?.reminders.length ? [infos[id]] : []))
  return (
    <div
      className={`tm-tab${active ? ' tm-tab-active' : ''}${drop ? ` tm-tab-drop-${drop}` : ''}`}
      draggable
      onDragStart={(e) => {
        dragged = { kind: 'tab', id: tab.id, owner }
        e.dataTransfer.setData(TAB_MIME, tab.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragOver={(e) => {
        if (!drags(e, 'tab', owner)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        // Its own place is no move: no line there.
        onOver(tab.id, dragged?.id === tab.id ? null : after(e))
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && onOver(tab.id, null)}
      onDrop={(e) => {
        if (!drags(e, 'tab', owner)) return
        e.preventDefault()
        const id = e.dataTransfer.getData(TAB_MIME) || dragged?.id
        onOver(tab.id, null)
        if (id && id !== tab.id) moveTermTab(owner, id, after(e) ? next : tab.id)
      }}
      onDragEnd={() => {
        dragged = null
        onOver(tab.id, null)
      }}
    >
      <button
        className="tm-tab-main"
        role="tab"
        aria-selected={active}
        data-tip={(about.length > 1 ? [full, ...about.map((t) => [labelText(tabLabel(t, t.cwd)), shortFolder(t.cwd), t.message].filter(Boolean).join(' — '))] : [about[0] ? `${full}\n${shortFolder(about[0].cwd)}` : full, about[0]?.message]).filter(Boolean).join('\n')}
        onClick={() => selectTermTab(owner, tab.id)}
        onDoubleClick={() => void renameTab(owner, tab, label)}
        onAuxClick={(e) => e.button === 1 && void closeTermTab(owner, tab.id)}
        onContextMenu={(e) =>
          showContextMenu(e, [
            { label: 'Rename Tab…', onClick: () => void renameTab(owner, tab, label) },
            { label: 'Move Tab Left', disabled: place === 'only' || place === 'first', onClick: () => stepTermTabPlace(owner, tab.id, -1) },
            { label: 'Move Tab Right', disabled: place === 'only' || place === 'last', onClick: () => stepTermTabPlace(owner, tab.id, 1) },
            { type: 'separator' },
            { label: 'Close Tab', danger: true, onClick: () => void closeTermTab(owner, tab.id) }
          ])
        }
      >
        {state && <StateDot state={state} />}
        {agents.length > 0 && (
          <span className="tm-tab-marks">
            {agents.map((a) => (
              <AgentIcon key={a} agent={a} size={13} />
            ))}
          </span>
        )}
        <span className={`tm-tab-name${ids.length > 1 ? ' tm-tab-name-split' : ''}`}>{label.text}</span>
        {label.detail && <span className="tm-tab-task">{label.detail}</span>}
        <ReminderMark reminders={waiting.flatMap((t) => t.reminders)} who={[...new Set(waiting.map((t) => t.name || 'an agent'))].join(', ')} />
      </button>
      <button className="tm-tab-close" data-tip="Close tab" aria-label={`Close ${full}`} onClick={() => void closeTermTab(owner, tab.id)}>
        <X size={12} />
      </button>
    </div>
  )
}

function Tree({ owner, cwd, tab, node, at, only }: { owner: string; cwd: string; tab: TermTab; node: PaneTree; at: SplitPath; only: boolean }) {
  if (node.kind === 'pane') return <Pane key={node.id} owner={owner} cwd={cwd} tab={tab} id={node.id} only={only} />
  return (
    <div className={`tm-split tm-split-${node.dir}`}>
      <div className="tm-side" style={{ flex: `${node.ratio} 1 0` }}>
        <Tree owner={owner} cwd={cwd} tab={tab} node={node.a} at={[...at, 0]} only={false} />
      </div>
      <Divider owner={owner} tabId={tab.id} dir={node.dir} at={at} />
      <div className="tm-side" style={{ flex: `${1 - node.ratio} 1 0` }}>
        <Tree owner={owner} cwd={cwd} tab={tab} node={node.b} at={[...at, 1]} only={false} />
      </div>
    </div>
  )
}

function Divider({ owner, tabId, dir, at }: { owner: string; tabId: string; dir: 'row' | 'column'; at: SplitPath }) {
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const el = e.currentTarget
    const box = el.parentElement?.getBoundingClientRect()
    if (!box) return
    el.setPointerCapture(e.pointerId)
    el.classList.add('tm-divider-drag')
    document.body.classList.add('ui-resizing')
    const move = (ev: PointerEvent) => {
      const ratio = dir === 'row' ? (ev.clientX - box.left) / box.width : (ev.clientY - box.top) / box.height
      setSplitRatio(owner, tabId, at, ratio)
    }
    const up = () => {
      el.classList.remove('tm-divider-drag')
      document.body.classList.remove('ui-resizing')
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  return <div className="tm-divider" role="separator" aria-orientation={dir === 'row' ? 'vertical' : 'horizontal'} onPointerDown={onPointerDown} onDoubleClick={() => equalizeSplits(owner)} />
}

function useMounted(id: string, body: React.RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const el = body.current
    if (!el) return
    const off = mountTerminal(id, el)
    let frame = 0
    const watch = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => fitTerminal(id))
    })
    watch.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      off()
    }
  }, [id])
}

const copyPasteItems = (id: string): MenuItem[] => [
  { label: 'Copy', shortcut: isMac ? '⌘C' : 'Ctrl+Shift+C', disabled: !termOf(id)?.hasSelection(), onClick: () => copySelection(id) },
  { label: 'Paste', shortcut: isMac ? '⌘V' : 'Ctrl+Shift+V', onClick: () => void pasteInto(id) }
]

export function LoneTerminal({ id }: { id: string }) {
  const info = useTerminals((s) => s.infos[id])
  const accents = useTerminals((s) => (s.accents?.id === id ? s.accents : null))
  const body = useRef<HTMLDivElement>(null)
  useMounted(id, body)
  return (
    <section
      className="tm-pane tm-pane-focused"
      aria-label={`Terminal: ${terminalLabel(info)}`}
      onMouseDown={() => focusTerminal(id)}
      onContextMenu={(e) => {
        focusTerminal(id)
        showContextMenu(e, [...copyPasteItems(id), { label: 'Clear', shortcut: termShortcut('K'), onClick: () => clearTerminal(id) }])
      }}
      onDragOver={(e) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={(e) => {
        if (!carriesFiles(e)) return
        e.preventDefault()
        const at = locate(id)
        dropFiles(id, Array.from(e.dataTransfer.files), (at && cwdOf(at.owner)) || (info?.cwd ?? ''))
      }}
    >
      <div className="tm-pane-body" ref={body} />
      {accents && <Accents id={id} menu={accents} />}
    </section>
  )
}

function Pane({ owner, cwd, tab, id, only }: { owner: string; cwd: string; tab: TermTab; id: string; only: boolean }) {
  const info = useTerminals((s) => s.infos[id])
  const hasKeyboard = useTerminals((s) => s.focus === id)
  const body = useRef<HTMLDivElement>(null)
  const launchers = useLaunchers(cwd)
  const focused = tab.focused === id
  const accents = useTerminals((s) => (s.accents?.id === id ? s.accents : null))
  /** Dragged by its header; and the side of it another pane of the tab would land on. */
  const [moving, setMoving] = useState(false)
  const [side, setSide] = useState<Direction | null>(null)
  /** Files are being dragged over it: dropped, their paths are typed here. */
  const [files, setFiles] = useState(false)
  const takes = (e: React.DragEvent) => drags(e, 'pane', owner) && dragged?.id !== id && hasPane(tab.tree, dragged?.id ?? '')
  // A drag that ends anywhere else leaves no mark here.
  useEffect(() => {
    if (!side && !files) return
    const clear = () => {
      setSide(null)
      setFiles(false)
    }
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [side, files])

  useMounted(id, body)
  useLeaving(id)

  const menu = (e: React.MouseEvent) => {
    focusTerminal(id)
    showContextMenu(e, [
      { label: 'New Terminal', shortcut: termShortcut('T'), onClick: () => void openTerminal(owner, cwd) },
      ...launchers.map((l): MenuItem => ({ label: `Run ${l.name}`, icon: <LauncherIcon launcher={l} />, onClick: () => void runLauncher(owner, cwd, l.id, id) })),
      { type: 'separator' },
      { label: 'Split Right', shortcut: termShortcut('D'), onClick: () => void splitFocused(owner, cwd, 'row') },
      { label: 'Split Down', shortcut: termShortcut('D', { shift: true }), onClick: () => void splitFocused(owner, cwd, 'column') },
      { label: tab.zoomed ? 'Show Every Pane' : 'Zoom Pane', shortcut: termShortcut('↩', { shift: true }), disabled: only && !tab.zoomed, onClick: () => toggleZoom(owner) },
      { label: 'Equalize Splits', shortcut: isMac ? '⌃⌘=' : undefined, disabled: only, onClick: () => equalizeSplits(owner) },
      // Past the pane beside it, where there is one (dragging the header does the same, onto any pane).
      ...(only ? [] : SIDES.filter((d) => neighbour(tab.tree, id, d)).map((d): MenuItem => ({ label: `Move Pane ${SIDE_NAME[d]}`, onClick: () => movePaneToward(id, d) }))),
      { type: 'separator' },
      ...copyPasteItems(id),
      { label: 'Find…', shortcut: termShortcut('F'), onClick: () => window.dispatchEvent(new CustomEvent(FIND_EVENT, { detail: owner })) },
      { label: 'Clear', shortcut: termShortcut('K'), onClick: () => clearTerminal(id) },
      { type: 'separator' },
      { label: 'Close Pane', shortcut: termShortcut('W'), danger: true, onClick: () => void closeTerminal(id) }
    ])
  }

  const state = info?.state ?? null
  return (
    <section
      className={`tm-pane${focused ? ' tm-pane-focused' : ''}${!focused && !only ? ' tm-pane-dim' : ''}${moving ? ' tm-pane-moving' : ''}`}
      aria-label={`Terminal: ${terminalLabel(info)}`}
      onMouseDownCapture={(e) => !hasKeyboard && !(e.target as Element).closest('.ag-card') && focusTerminal(id)}
      onContextMenu={menu}
      onDragOver={(e) => {
        if (carriesFiles(e)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
          return setFiles(true)
        }
        if (!takes(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const to = sideOf(e)
        setSide((s) => (s === to ? s : to))
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return
        setSide(null)
        setFiles(false)
      }}
      onDrop={(e) => {
        if (carriesFiles(e)) {
          e.preventDefault()
          setFiles(false)
          return dropFiles(id, Array.from(e.dataTransfer.files), cwd)
        }
        if (!takes(e)) return
        e.preventDefault()
        const from = e.dataTransfer.getData(PANE_MIME) || dragged?.id
        setSide(null)
        if (from) movePaneTo(from, id, sideOf(e))
      }}
    >
      {/* Alone, its tab says all of this. */}
      {!only && (
        <header
          className="tm-pane-head"
          draggable
          onDragStart={(e) => {
            dragged = { kind: 'pane', id, owner }
            e.dataTransfer.setData(PANE_MIME, id)
            e.dataTransfer.effectAllowed = 'move'
            setMoving(true)
          }}
          onDragEnd={() => {
            dragged = null
            setMoving(false)
          }}
        >
          <span className="tm-pane-name">{terminalLabel(info)}</span>
          <span className="tm-pane-cwd" data-tip={info?.cwd}>
            {info && info.cwd !== cwd ? shortFolder(info.cwd) : ''}
          </span>
          {info && <ReminderMark reminders={info.reminders} who={info.name} words />}
          {state && state !== 'working' && <StateDot state={state} title={info?.message || undefined} />}
          <ActivityPill id={id} />
          <button className="tm-pane-close" data-tip={`Close pane (${termShortcut('W')})`} aria-label="Close pane" onMouseDown={(e) => e.stopPropagation()} onClick={() => void closeTerminal(id)}>
            <X size={12} />
          </button>
        </header>
      )}
      <div className="tm-pane-body" ref={body} />
      <ActivityCard id={id} />
      {accents && <Accents id={id} menu={accents} />}
      <CommandMark id={id} />
      {side && <div className={`tm-pane-drop tm-pane-drop-${side}`} aria-hidden="true" />}
      {files && (
        <div className="tm-pane-drop tm-pane-drop-files" aria-hidden="true">
          <span>Drop to type the path here</span>
        </div>
      )}
    </section>
  )
}

/**
 * The accents of the letter held, over it: their numbers choose them, as on the Mac; so do a click, and the arrows
 * with Enter. Esc, or any other key, leaves the letter as it was.
 */
function Accents({ id, menu }: { id: string; menu: AccentMenu }) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const box = el?.offsetParent ?? el?.parentElement
    if (!el || !box) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    const cell = cursorCell(id, box)
    if (!cell) return setAt({ left: 8, top: Math.max(4, box.clientHeight - h - 8) })
    const left = Math.min(Math.max(4, cell.left + cell.width / 2 - w / 2), Math.max(4, box.clientWidth - w - 4))
    const above = cell.top - h - 6
    setAt({ left, top: above >= 4 ? above : Math.min(cell.top + cell.height + 6, Math.max(4, box.clientHeight - h - 4)) })
  }, [id, menu.base])
  return (
    <div
      ref={ref}
      className="tm-accents"
      role="listbox"
      aria-label={`Accents of ${menu.base}`}
      style={at ?? { visibility: 'hidden' }}
      // The terminal keeps the keyboard.
      onMouseDown={(e) => e.preventDefault()}
    >
      {menu.options.map((ch, i) => (
        <button key={ch} type="button" role="option" aria-selected={i === menu.at} tabIndex={-1} className={`tm-accent${i === menu.at ? ' tm-accent-on' : ''}`} onClick={() => chooseAccent(id, ch)}>
          <span className="tm-accent-char">{ch}</span>
          <span className="tm-accent-key">{i + 1}</span>
        </button>
      ))}
    </div>
  )
}

function CommandMark({ id }: { id: string }) {
  const at = useTerminals((s) => (s.command?.id === id ? s.command.at : null))
  const area = useRef<HTMLDivElement>(null)
  const [, draw] = useState(0)
  const [copied, setCopied] = useState(false)
  useLayoutEffect(() => {
    const term = termOf(id)
    if (!at || !term) return
    setCopied(false)
    let frame = 0
    const again = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => (at.from.isDisposed ? leaveCommand(id) : draw((n) => n + 1)))
    }
    const offs = [term.onRender(again), term.onScroll(again), term.onResize(again)]
    draw((n) => n + 1)
    return () => {
      cancelAnimationFrame(frame)
      offs.forEach((off) => off.dispose())
    }
  }, [id, at])
  const term = termOf(id)
  const marks = marksOf(id)
  if (!at || !term || !marks) return null
  const box = area.current?.offsetParent
  const cell = box && cursorCell(id, box)
  const screen = box ? screenTop(id, box) : null
  const lines = linesInSight(id, at)
  const wrong = failed(at)
  return (
    <div ref={area} className="tm-command-area">
      {lines && cell && screen !== null && (
        <div
          className={`tm-command${wrong ? ' tm-command-failed' : ''}`}
          style={{ top: screen + lines[0] * cell.height, height: (lines[1] - lines[0]) * cell.height }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="tm-command-end" role="status" aria-label={`${at.text || 'Command'}${wrong ? `, failed with ${at.status}` : ''}`}>
            {at.ms !== null && at.ms >= 100 && <span data-tip={wrong ? `It ended with ${at.status}` : undefined}>{tookText(at.ms)}</span>}
            <button
              onClick={() =>
                void navigator.clipboard.writeText(marks.outputOf(at)).then(
                  () => setCopied(true),
                  () => undefined
                )
              }
            >
              {copied ? 'Copied' : 'Copy output'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function FindBar({ id, onClose }: { id: string; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<boolean | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])

  const find = (text: string, back = false, incremental = false) => {
    const search = searchOf(id)
    if (!search || !text) {
      search?.clearDecorations()
      return setFound(null)
    }
    const css = getComputedStyle(document.documentElement)
    const colour = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
    const options = {
      incremental,
      decorations: {
        matchBackground: colour('--term-match', '#3a3a3a'),
        matchOverviewRuler: colour('--term-match', '#3a3a3a'),
        activeMatchBackground: colour('--term-match-active', '#8a6400'),
        activeMatchColorOverviewRuler: colour('--term-match-active', '#8a6400')
      }
    }
    setFound(back ? search.findPrevious(text, options) : search.findNext(text, options))
  }

  return (
    <div className="tm-find" role="search">
      <Search size={13} />
      <input
        ref={input}
        className="tm-find-input"
        aria-label="Find in the terminal"
        placeholder="Find"
        value={query}
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value)
          find(e.target.value, false, true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            find(query, e.shiftKey)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onClose()
          }
        }}
      />
      {found === false && <span className="tm-find-none">No results</span>}
      <button className="tm-tool" data-tip="Close (Esc)" aria-label="Close find" onClick={onClose}>
        <X size={13} />
      </button>
    </div>
  )
}
