import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Eye, FolderGit2, GitBranch, GitCommitHorizontal } from 'lucide-react'
import { showActivity } from '@renderer/actions/agents'
import { reviewTurn } from '@renderer/actions/workReview'
import { Button } from '@renderer/components/common/Button'
import { StatusIcon } from '@renderer/components/details/FileList'
import { fileBaseName, fileDirName } from '@renderer/components/details/fileTree'
import { useNow } from '@renderer/components/layout/hooks'
import { StateDot } from '@renderer/components/terminal/parts'
import { focusTerminal, termOf, textInCorner, useTerminals } from '@renderer/components/terminal/terminalStore'
import { pluralize } from '@renderer/lib/format'
import { useApp } from '@renderer/store/appStore'
import { typedOf } from '@shared/terminal'
import { itemsOf, reviewOf, summaryOf, turnWords, type Item, type Turn } from './turn'
import { leaveTurn, setCrowded, useActivity } from './activityStore'
import { howLong } from './board'
import './agents.css'

const ROWS = 4
const WIDTH = 320
const ROW = 26
const LEAST_PANE = 560
const FRESH_MS = 20_000

function Words({ item }: { item: Item }) {
  switch (item.kind) {
    case 'away':
      return <>In another worktree <b>{item.name}</b></>
    case 'file':
      return <><i>{fileDirName(item.path) && `${fileDirName(item.path)}/`}</i>{fileBaseName(item.path)}</>
    case 'files':
      return <>{pluralize(item.count, 'file')}{item.folder && <i> in {item.folder}/</i>}</>
    case 'branch':
      return <>{item.created ? 'New branch' : 'Switched to'} <b>{item.branch}</b></>
    case 'commit':
      return <>{item.subject}</>
    case 'push':
      return <>Pushed to <b>{item.to}</b></>
  }
}

function Mark({ item }: { item: Item }) {
  if (item.kind === 'file') return <StatusIcon status={item.status} />
  if (item.kind === 'files') return <StatusIcon status="modified" />
  const Icon = item.kind === 'away' ? FolderGit2 : item.kind === 'branch' ? GitBranch : item.kind === 'commit' ? GitCommitHorizontal : ArrowUp
  return <Icon size={14} />
}

const keyOf = (item: Item): string => `${item.kind}:${item.kind === 'file' ? `${item.away}:${item.path}` : item.kind === 'files' ? item.away : item.kind === 'commit' ? item.sha : item.kind === 'branch' ? item.branch : ''}`

export function ActivityRows({ turn, items }: { turn: Turn; items: readonly Item[] }) {
  const now = useNow(10_000)
  const latest = turn.state === 'working' ? items.find((i): i is Exclude<Item, { kind: 'away' }> => i.kind !== 'away') : undefined
  return (
    <ul className="ag-activity">
      {items.map((item) => (
        <li key={keyOf(item)}>
          <button className={latest && item === latest && now - latest.at < FRESH_MS ? 'ag-activity-new' : undefined} title={item.kind === 'file' ? item.path : item.kind === 'commit' ? item.subject : undefined} onClick={() => void showActivity(turn, item)}>
            <Mark item={item} />
            <span className="ag-activity-words">
              <Words item={item} />
            </span>
            {item.kind !== 'away' && <span className="ag-activity-when">{howLong(item.at, now)}</span>}
          </button>
        </li>
      ))}
    </ul>
  )
}

function useTurn(id: string): Turn | null {
  const on = useApp((s) => s.settings.terminalActivity)
  const turn = useActivity((s) => (s.left[id] ? undefined : s.turns[id]))
  return on && turn && itemsOf(turn).length ? turn : null
}

function Head({ id, turn }: { id: string; turn: Turn }) {
  const now = useNow(10_000)
  const asks = useTerminals((s) => s.infos[id]?.state === 'needs-you')
  return (
    <div className="ag-card-head">
      {turn.state !== 'stopped' && <StateDot state={turn.state === 'finished' ? 'finished' : asks ? 'needs-you' : 'working'} />}
      <span>{turn.state === 'finished' ? 'Finished' : 'Since you asked'}</span>
      <span className="ag-activity-when">{howLong(turn.start, now)}</span>
    </div>
  )
}

function Card({ id, turn }: { id: string; turn: Turn }) {
  const all = itemsOf(turn)
  const items = turn.state === 'working' ? all : summaryOf(all)
  const shown = items.slice(0, ROWS)
  const more = items.length - shown.length
  return (
    // The terminal keeps the keyboard.
    <div className="ag-card" style={{ width: WIDTH }} role="group" aria-label="What changed since you asked" onMouseDown={(e) => e.preventDefault()}>
      <Head id={id} turn={turn} />
      <ActivityRows turn={turn} items={shown} />
      {more > 0 && <div className="ag-card-more">and {more} more</div>}
      {turn.state !== 'working' && reviewOf(turn) && (
        <Button icon={<Eye size={14} />} onClick={() => void reviewTurn(turn)}>
          Review the changes
        </Button>
      )}
    </div>
  )
}

export function ActivityCard({ id }: { id: string }) {
  const turn = useTurn(id)
  const crowded = useActivity((s) => !!s.crowded[id])
  const at = useRef<HTMLSpanElement>(null)
  const shows = !!turn
  const rows = turn ? Math.min(ROWS + 1, itemsOf(turn).length) : 0
  const height = 60 + rows * ROW + (turn && turn.state !== 'working' ? 40 : 0)

  useEffect(() => {
    if (!shows) return
    let clear: ReturnType<typeof setTimeout> | undefined
    let soon: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      soon = undefined
      const pane = at.current?.closest<HTMLElement>('.tm-pane')
      if (!pane) return
      const full = pane.clientWidth < LEAST_PANE || pane.clientHeight < height + 40 || !!pane.closest('.tm-body')?.querySelector('.tm-find') || textInCorner(id, WIDTH + 24, height)
      if (full) {
        clearTimeout(clear)
        clear = undefined
        setCrowded(id, true)
      } else if (useActivity.getState().crowded[id]) clear ??= setTimeout(() => setCrowded(id, false), 1200)
    }
    const later = () => {
      soon ??= setTimeout(check, 100)
    }
    let offs: Array<{ dispose(): void } | undefined> = []
    // The pane makes the terminal in an effect of its own, after this one.
    const attach = setTimeout(() => {
      const term = termOf(id)
      offs = [term?.onRender(later), term?.onScroll(later), term?.onData((data) => typedOf(data) && leaveTurn(id))]
      check()
    })
    const size = new ResizeObserver(later)
    const pane = at.current?.closest('.tm-pane')
    if (pane) size.observe(pane)
    return () => {
      clearTimeout(attach)
      clearTimeout(clear)
      clearTimeout(soon)
      size.disconnect()
      offs.forEach((off) => off?.dispose())
    }
  }, [id, shows, height])

  return (
    <span ref={at} className="ag-card-at">
      {turn && !crowded && <Card id={id} turn={turn} />}
    </span>
  )
}

export function ActivityPill({ id }: { id: string }) {
  const turn = useTurn(id)
  const crowded = useActivity((s) => !!s.crowded[id])
  const [open, setOpen] = useState(false)
  const at = useRef<HTMLDivElement>(null)
  const shows = !!turn && crowded
  useEffect(() => setOpen(false), [id, shows])
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return
        // In the terminal it would stop the agent.
        e.preventDefault()
        e.stopPropagation()
      } else if (at.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', close, true)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', close, true)
    }
  }, [open])
  if (!turn || !crowded) return null
  const latest = itemsOf(turn).find((i) => i.kind === 'file')
  return (
    <div className="ag-pill-at" ref={at}>
      <button
        className="ag-pill"
        aria-expanded={open}
        title="What changed since you asked"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setOpen(!open)
          focusTerminal(id)
        }}
      >
        <span>{turnWords(turn)}</span>
        {latest?.kind === 'file' && <span className="ag-pill-file">{fileBaseName(latest.path)}</span>}
      </button>
      {open && <Card id={id} turn={turn} />}
    </div>
  )
}
