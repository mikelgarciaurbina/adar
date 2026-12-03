// The terminals of one owner (a repository's tab, or a tab group): a strip with its terminal tabs and the split
// controls, and under it the panes of the tab in front, each one a terminal. Used on its own (the Terminal view),
// docked under the graph (Both) and as a tab group's view. A tab is dragged along the strip to another place, and
// a pane by its header onto a side of another pane of its tab. Files dropped on a pane type their paths there.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Bot, ChevronDown, Columns2, Ellipsis, Maximize2, Minimize2, Play, Plus, Rows2, Search, SquareTerminal, X } from 'lucide-react'
import { showContextMenu, showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { prompt } from '@renderer/components/common/dialogs'
import { isMac } from '@renderer/api/client'
import { useApp } from '@renderer/store/appStore'
import { agentOfCommand, SHELL_LAUNCHER, STATE_LABEL, type AgentRunState, type TerminalInfo } from '@shared/terminal'
import { hasPane, isChoice, namingPane, neighbour, panesOf, sideAt, type Direction, type PaneTree, type SplitPath } from './layout'
import { labelText, shortFolder, tabLabels, terminalLabel, type TabLabel } from './model'
import type { AccentMenu } from './accents'
import { ReminderMark, StateDot } from './parts'
import {
  choiceFocused,
  clearTerminal,
  closeTerminal,
  chooseAccent,
  closeTermTab,
  copySelection,
  currentTerminal,
  cursorCell,
  dropFiles,
  equalizeSplits,
  FIND_EVENT,
  fitTerminal,
  focusTerminal,
  mountTerminal,
  movePaneTo,
  movePaneToward,
  moveTermTab,
  offerSplit,
  openTerminal,
  pasteInto,
  renameTermTab,
  searchOf,
  selectTermTab,
  setOwnerFolder,
  setSplitRatio,
  stepTermTabPlace,
  termOf,
  toggleZoom,
  useTerminals,
  type TermTab,
  type Workspace
} from './terminalStore'
import './terminal.css'

/** "⌘D" on macOS, "Ctrl+Shift+D" elsewhere (Ctrl alone belongs to the shell). */
export function termShortcut(key: string, opts: { shift?: boolean; alt?: boolean; ctrl?: boolean } = {}): string {
  if (isMac) return `${opts.ctrl ? '⌃' : ''}${opts.alt ? '⌥' : ''}${opts.shift ? '⇧' : ''}⌘${key}`
  return `Ctrl+Shift+${opts.alt ? 'Alt+' : ''}${key}`
}

const EMPTY: Workspace = { tabs: [], active: '' }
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

function launcherItems(owner: string, cwd: string): MenuItem[] {
  const launchers = useApp.getState().settings.terminalLaunchers
  return [
    { label: 'Shell', icon: <SquareTerminal size={14} />, onClick: () => void openTerminal(owner, cwd, { launcher: SHELL_LAUNCHER }) },
    ...launchers.map((l): MenuItem => ({ label: l.name, onClick: () => void openTerminal(owner, cwd, { launcher: l.id }) }))
  ]
}

export function TerminalWorkspace({ owner, cwd }: { owner: string; cwd: string }) {
  const ws = useTerminals((s) => s.workspaces[owner]) ?? EMPTY
  const infos = useTerminals((s) => s.infos)
  const choices = useTerminals((s) => s.choices)
  const ready = useTerminals((s) => s.ready)
  const [finding, setFinding] = useState(false)
  const tab = ws.tabs.find((t) => t.id === ws.active) ?? ws.tabs[0]
  const labels = tabLabels(
    ws.tabs.map((t) => ({ name: t.name, info: infos[namingPane(t, (c) => choices[c]?.from)] })),
    cwd
  )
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

  useEffect(() => setOwnerFolder(owner, cwd), [owner, cwd])

  useEffect(() => {
    const open = (e: Event) => {
      // A pane that offers what to start has nothing to find in.
      if ((e as CustomEvent<string>).detail === owner && !isChoice(currentTerminal(owner) ?? '')) setFinding(true)
    }
    window.addEventListener(FIND_EVENT, open)
    return () => window.removeEventListener(FIND_EVENT, open)
  }, [owner])

  const panes = tab ? panesOf(tab.tree) : []
  /** The focused pane is a terminal (not a choice of what to start). */
  const hasTerminal = !!tab && !isChoice(tab.focused)
  const closeFind = useCallback(() => {
    setFinding(false)
    if (tab) {
      searchOf(tab.focused)?.clearDecorations()
      focusTerminal(tab.focused)
    }
  }, [tab])

  const more = (el: HTMLElement) => {
    if (!tab) return
    showMenuBelow(el, [
      { label: 'Find…', shortcut: termShortcut('F'), disabled: !hasTerminal, onClick: () => setFinding(true) },
      { label: 'Clear', shortcut: termShortcut('K'), disabled: !hasTerminal, onClick: () => clearTerminal(tab.focused) },
      { type: 'separator' },
      { label: 'Equalize Splits', shortcut: isMac ? '⌃⌘=' : undefined, disabled: panes.length < 2, onClick: () => equalizeSplits(owner) },
      { label: 'Rename Tab…', onClick: () => void renameTab(owner, tab, labels[ws.tabs.indexOf(tab)]) },
      { type: 'separator' },
      { label: 'Close Tab', danger: true, onClick: () => void closeTermTab(owner, tab.id) }
    ])
  }

  return (
    <div className="tm-root">
      <div className="tm-strip">
        <div className="tm-tabs" role="tablist" aria-label="Terminals" onDragOver={overStrip} onDrop={dropOnStrip}>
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
          <button className="tm-add" title={`New terminal (${termShortcut('T')})`} aria-label="New terminal: shell, or one of the launchers" onClick={(e) => showMenuBelow(e.currentTarget, launcherItems(owner, cwd))}>
            <Plus size={14} />
            <ChevronDown size={11} />
          </button>
        </div>
        <div className="tm-tools">
          <button className="tm-tool" title={`Split right (${termShortcut('D')})`} aria-label="Split right" disabled={!tab} onClick={() => offerSplit(owner, cwd, 'row')}>
            <Columns2 size={15} />
          </button>
          <button className="tm-tool" title={`Split down (${termShortcut('D', { shift: true })})`} aria-label="Split down" disabled={!tab} onClick={() => offerSplit(owner, cwd, 'column')}>
            <Rows2 size={15} />
          </button>
          <button
            className="tm-tool"
            title={`${tab?.zoomed ? 'Show every pane' : 'Zoom the focused pane'} (${termShortcut('↩', { shift: true })})`}
            aria-label="Zoom the focused pane"
            aria-pressed={!!tab?.zoomed}
            disabled={panes.length < 2}
            onClick={() => toggleZoom(owner)}
          >
            {tab?.zoomed ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button className="tm-tool" title={`Find (${termShortcut('F')})`} aria-label="Find in the terminal" aria-pressed={finding} disabled={!hasTerminal} onClick={() => (finding ? closeFind() : setFinding(true))}>
            <Search size={14} />
          </button>
          <button className="tm-tool" title="More" aria-label="More terminal actions" disabled={!tab} onClick={(e) => more(e.currentTarget)}>
            <Ellipsis size={15} />
          </button>
        </div>
      </div>
      <div className="tm-body">
        {tab ? (
          tab.zoomed ? (
            <PaneOf key={tab.focused} owner={owner} cwd={cwd} tab={tab} id={tab.focused} only />
          ) : (
            <Tree owner={owner} cwd={cwd} tab={tab} node={tab.tree} at={[]} only={panes.length === 1} />
          )
        ) : ready ? (
          <StartChoice owner={owner} cwd={cwd} />
        ) : null}
        {finding && hasTerminal && <FindBar id={tab.focused} onClose={closeFind} />}
      </div>
    </div>
  )
}

/**
 * What to start, the shell or one of the launchers of Settings › Terminal: over the whole view when nothing runs
 * there yet (the view was just opened, or its last terminal closed), or in the pane a split just made (`pane`: the
 * choice's id). Nothing starts until the user says which: a click, Enter on the option with the keyboard (the shell
 * comes first) or the option's number; the arrows go from one to the next, and in a pane Esc closes it.
 */
export function StartChoice({ owner, cwd, pane }: { owner: string; cwd: string; pane?: string }) {
  const launchers = useApp((s) => s.settings.terminalLaunchers)
  const options = [{ id: SHELL_LAUNCHER, name: 'Shell', command: '' }, ...launchers]
  // One terminal per choice, however fast the clicks.
  const starting = useRef(false)
  const start = (launcher: string) => {
    if (starting.current) return
    starting.current = true
    void openTerminal(owner, cwd, { launcher, into: pane }).then((id) => {
      if (!id) starting.current = false
    })
  }
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (/^[1-9]$/.test(e.key)) {
      const option = options[Number(e.key) - 1]
      if (!option) return
      e.preventDefault()
      return start(option.id)
    }
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (step) {
      const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('.tm-empty-button'))
      const at = buttons.indexOf(document.activeElement as HTMLElement)
      e.preventDefault()
      return buttons[at < 0 ? (step > 0 ? 0 : buttons.length - 1) : (at + step + buttons.length) % buttons.length]?.focus()
    }
    if (e.key === 'Escape' && pane) {
      e.preventDefault()
      e.stopPropagation()
      void closeTerminal(pane)
    }
  }
  return (
    <div className={`tm-empty${pane ? ' tm-choice' : ''}`} data-owner={pane ? undefined : owner} data-choice={pane} onKeyDown={onKeyDown}>
      {!pane && (
        <>
          <div className="tm-empty-title">Start a terminal</div>
          <div className="tm-empty-folder" title={cwd}>
            {shortFolder(cwd)}
          </div>
        </>
      )}
      <div className="tm-empty-actions" role="group" aria-label="What to start">
        {options.map((o, i) => {
          const shell = o.id === SHELL_LAUNCHER
          return (
            <button key={o.id} className="tm-empty-button" aria-label={shell ? 'Start a shell' : `Start ${o.name}`} title={shell ? undefined : o.command} onClick={() => start(o.id)}>
              {shell ? <SquareTerminal size={16} /> : agentOfCommand(o.command) ? <Bot size={16} /> : <Play size={16} />}
              <span className="tm-empty-name">{o.name}</span>
              {i < 9 && <kbd className="tm-empty-key">{i + 1}</kbd>}
              {shell ? <span className="tm-empty-what">Your login shell</span> : <code className="tm-empty-what">{o.command}</code>}
            </button>
          )
        })}
      </div>
      <button className="tm-empty-more" onClick={() => useApp.getState().openModal({ kind: 'settings', section: 'terminal' })}>
        Edit launchers…
      </button>
    </div>
  )
}

/** A pane of the tree: a terminal, or a choice of what to start there. */
function PaneOf(props: { owner: string; cwd: string; tab: TermTab; id: string; only: boolean }) {
  return isChoice(props.id) ? <ChoicePane {...props} /> : <Pane {...props} />
}

/**
 * A pane a split just made: what to start there, until the user says which. It has the keyboard as a terminal would
 * (⌘W closes it, ⌘D splits it again); closed with nothing chosen, the pane it was split from has the keyboard back.
 */
function ChoicePane({ owner, cwd, tab, id, only }: { owner: string; cwd: string; tab: TermTab; id: string; only: boolean }) {
  const folder = useTerminals((s) => s.choices[id]?.cwd) || cwd
  const hasKeyboard = useTerminals((s) => s.focus === id)
  const dim = useApp((s) => s.settings.terminalDimUnfocused)
  const focused = tab.focused === id
  // Alone in its tab (⌘T), it is the tab's: closing it closes the tab.
  const what = tab.tree.kind === 'pane' ? 'tab' : 'pane'
  return (
    <section
      className={`tm-pane tm-pane-choice${focused ? ' tm-pane-focused' : ''}${hasKeyboard ? ' tm-pane-keyboard' : ''}${dim && !focused && !only ? ' tm-pane-dim' : ''}`}
      aria-label={`New ${what}: what to start here`}
      onFocus={() => choiceFocused(id, true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && choiceFocused(id, false)}
      onMouseDown={(e) => {
        // Anywhere but an option: the keyboard goes to the first one.
        if ((e.target as HTMLElement).closest('button')) return
        e.preventDefault()
        focusTerminal(id)
      }}
      onContextMenu={(e) => showContextMenu(e, [{ label: `Close ${what === 'tab' ? 'Tab' : 'Pane'}`, shortcut: termShortcut('W'), danger: true, onClick: () => void closeTerminal(id) }])}
    >
      <header className="tm-pane-head">
        <span className="tm-pane-name">new {what}</span>
        <span className="tm-pane-cwd" title={folder}>
          {shortFolder(folder)}
        </span>
        <button className="tm-pane-close" title={`Close ${what} (Esc)`} aria-label={`Close ${what}`} onClick={() => void closeTerminal(id)}>
          <X size={12} />
        </button>
      </header>
      <div className="tm-pane-body">
        <StartChoice owner={owner} cwd={folder} pane={id} />
      </div>
    </section>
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
  const choices = useTerminals((s) => s.choices)
  const folder = infos[namingPane(tab, (c) => choices[c]?.from)]?.cwd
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
        title={folder ? `${full} — ${shortFolder(folder)}` : full}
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
        <span className="tm-tab-name">{label.text}</span>
        {label.detail && <span className="tm-tab-task">{label.detail}</span>}
        {ids.length > 1 && <span className="tm-tab-count">{ids.length} panes</span>}
        <ReminderMark reminders={waiting.flatMap((t) => t.reminders)} who={[...new Set(waiting.map((t) => t.name || 'an agent'))].join(', ')} />
      </button>
      <button className="tm-tab-close" title="Close tab" aria-label={`Close ${full}`} onClick={() => void closeTermTab(owner, tab.id)}>
        <X size={12} />
      </button>
    </div>
  )
}

function Tree({ owner, cwd, tab, node, at, only }: { owner: string; cwd: string; tab: TermTab; node: PaneTree; at: SplitPath; only: boolean }) {
  if (node.kind === 'pane') return <PaneOf key={node.id} owner={owner} cwd={cwd} tab={tab} id={node.id} only={only} />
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

function Pane({ owner, cwd, tab, id, only }: { owner: string; cwd: string; tab: TermTab; id: string; only: boolean }) {
  const info = useTerminals((s) => s.infos[id])
  const hasKeyboard = useTerminals((s) => s.focus === id)
  const dim = useApp((s) => s.settings.terminalDimUnfocused)
  const body = useRef<HTMLDivElement>(null)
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

  const menu = (e: React.MouseEvent) => {
    focusTerminal(id)
    const selected = !!termOf(id)?.hasSelection()
    showContextMenu(e, [
      ...launcherItems(owner, cwd).map((i) => (i.type === undefined || i.type === 'item' ? { ...i, label: i.label === 'Shell' ? 'New Terminal' : `Run ${i.label}` } : i)),
      { type: 'separator' },
      { label: 'Split Right', shortcut: termShortcut('D'), onClick: () => offerSplit(owner, cwd, 'row') },
      { label: 'Split Down', shortcut: termShortcut('D', { shift: true }), onClick: () => offerSplit(owner, cwd, 'column') },
      { label: tab.zoomed ? 'Show Every Pane' : 'Zoom Pane', shortcut: termShortcut('↩', { shift: true }), disabled: only && !tab.zoomed, onClick: () => toggleZoom(owner) },
      { label: 'Equalize Splits', shortcut: isMac ? '⌃⌘=' : undefined, disabled: only, onClick: () => equalizeSplits(owner) },
      // Past the pane beside it, where there is one (dragging the header does the same, onto any pane).
      ...(only ? [] : SIDES.filter((d) => neighbour(tab.tree, id, d)).map((d): MenuItem => ({ label: `Move Pane ${SIDE_NAME[d]}`, onClick: () => movePaneToward(id, d) }))),
      { type: 'separator' },
      { label: 'Copy', shortcut: isMac ? '⌘C' : 'Ctrl+Shift+C', disabled: !selected, onClick: () => copySelection(id) },
      { label: 'Paste', shortcut: isMac ? '⌘V' : 'Ctrl+Shift+V', onClick: () => void pasteInto(id) },
      { label: 'Find…', shortcut: termShortcut('F'), onClick: () => window.dispatchEvent(new CustomEvent(FIND_EVENT, { detail: owner })) },
      { label: 'Clear', shortcut: termShortcut('K'), onClick: () => clearTerminal(id) },
      { type: 'separator' },
      { label: 'Close Pane', shortcut: termShortcut('W'), danger: true, onClick: () => void closeTerminal(id) }
    ])
  }

  const state = info?.state ?? null
  return (
    <section
      className={`tm-pane${focused ? ' tm-pane-focused' : ''}${hasKeyboard ? ' tm-pane-keyboard' : ''}${dim && !focused && !only ? ' tm-pane-dim' : ''}${moving ? ' tm-pane-moving' : ''}`}
      aria-label={`Terminal: ${terminalLabel(info)}`}
      onMouseDownCapture={() => !hasKeyboard && focusTerminal(id)}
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
      <header
        className={`tm-pane-head${only ? '' : ' tm-pane-head-movable'}`}
        draggable={!only}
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
        <span className="tm-pane-cwd" title={info?.cwd}>
          {info ? shortFolder(info.cwd) : ''}
        </span>
        {info && <ReminderMark reminders={info.reminders} who={info.name} words />}
        {state && (
          <span className={`tm-pane-state tm-state-${state}`} title={info?.message || undefined}>
            {STATE_LABEL[state]}
          </span>
        )}
        <button className="tm-pane-close" title={`Close pane (${termShortcut('W')})`} aria-label="Close pane" onMouseDown={(e) => e.stopPropagation()} onClick={() => void closeTerminal(id)}>
          <X size={12} />
        </button>
      </header>
      <div className="tm-pane-body" ref={body} />
      {accents && <Accents id={id} menu={accents} />}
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
        matchBackground: colour('--term-match', '#3a4a2a'),
        matchOverviewRuler: colour('--term-match', '#3a4a2a'),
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
      <button className="tm-tool" title="Close (Esc)" aria-label="Close find" onClick={onClose}>
        <X size={13} />
      </button>
    </div>
  )
}
