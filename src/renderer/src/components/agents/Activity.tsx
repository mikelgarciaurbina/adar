import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, ChevronUp, FolderGit2, GitBranch, GitCommitHorizontal, X } from 'lucide-react'
import { showActivity, showWorktree } from '@renderer/actions/agents'
import { commit } from '@renderer/actions/git'
import { reviewTurn } from '@renderer/actions/workReview'
import { api } from '@renderer/api/client'
import { LineCounts } from '@renderer/components/common/LineCounts'
import { toast } from '@renderer/components/common/toast'
import { StatusIcon } from '@renderer/components/details/FileList'
import { fileBaseName, fileDirName } from '@renderer/components/details/fileTree'
import { nothingToShow } from '@renderer/components/diff/changesModel'
import { focusTerminal, useTerminals } from '@renderer/components/terminal/terminalStore'
import { useApp } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import type { DiffTarget, FileDiff } from '@shared/types'
import { agentName, askAgent, forgetQuestion, MAX_QUESTION, takes, useAsk, whereOf, type Place } from './ask'
import { fileCount, filesWords, itemsOf, reviewOf, toCommit, type Item, type Turn } from './turn'
import { changesSince, type Shown } from './shown'
import { foldActivity, useActivity, writeMessage } from './activityStore'
import './agents.css'

const MAX_LINES = 400
const COUNTED = 12

type FileItem = Extract<Item, { kind: 'file' }>

function Words({ item }: { item: Exclude<Item, FileItem> }) {
  switch (item.kind) {
    case 'away':
      return <>In another worktree <b>{item.name}</b></>
    case 'branch':
      return <>{item.created ? 'New branch' : 'Switched to'} <b>{item.branch}</b></>
    case 'commit':
      return <>{item.subject}</>
    case 'push':
      return <>Pushed to <b>{item.to}</b></>
  }
}

function Mark({ item }: { item: Exclude<Item, FileItem> }) {
  const Icon = item.kind === 'away' ? FolderGit2 : item.kind === 'branch' ? GitBranch : item.kind === 'commit' ? GitCommitHorizontal : ArrowUp
  return <Icon size={14} />
}

const keyOf = (item: Item): string => `${item.kind}:${item.kind === 'file' ? `${item.away}:${item.path}` : item.kind === 'commit' ? item.sha : item.kind === 'branch' ? item.branch : ''}`

interface About {
  place: Place
  content: string
}
type Choose = ((about: About) => void) | null

function Lines({ diff, repo, path, about, choose }: { diff: FileDiff; repo: string; path: string; about: About | null; choose: Choose }) {
  const nothing = diff.isImage ? 'A picture' : nothingToShow(diff, false)
  if (nothing) return <p className="ag-diff-none">{nothing}</p>
  const lines = diff.hunks.flatMap((h, n) => h.lines.map((l, i) => ({ ...l, starts: n > 0 && i === 0 })))
  return (
    <div className="ag-diff selectable" tabIndex={0} aria-label={`Changes in ${diff.path}`}>
      <div>
        {lines.slice(0, MAX_LINES).map((l, i) => {
          const removed = l.type === 'del'
          const line = removed ? l.oldLine : l.newLine
          const at = about?.place
          const asked = at?.repo === repo && at.path === path && at.line === line && at.removed === removed && about?.content === l.content
          return (
            <div
              key={i}
              className={`ag-diff-line ag-diff-${l.type}${l.starts ? ' ag-diff-starts' : ''}${choose ? ' ag-diff-ask' : ''}${asked ? ' ag-diff-asked' : ''}`}
              onClick={choose && line ? () => getSelection()?.isCollapsed !== false && choose({ place: { repo, path, line, removed }, content: l.content }) : undefined}
            >
              <span>
                {l.type === 'add' ? '+' : removed ? '−' : ' '} {l.content}
              </span>
            </div>
          )
        })}
        {lines.length > MAX_LINES && <div className="ag-diff-line">… {lines.length - MAX_LINES} more lines</div>}
      </div>
    </div>
  )
}

type Counts = Pick<FileDiff, 'additions' | 'deletions'>

function FileRow({ turn, item, counted, about, choose, onCounts }: { turn: Turn; item: FileItem; counted: boolean; about: About | null; choose: Choose; onCounts: (key: string, counts: Counts) => void }) {
  const [open, setOpen] = useState(false)
  const [diff, setDiff] = useState<FileDiff | string | null>(null)
  const repo = item.away ? (turn.away?.path ?? turn.repo) : turn.repo
  const status = useApp((s) => (item.away ? null : s.tabs.find((t) => t.path === repo)?.status))
  const staged = !!status?.staged.some((f) => f.path === item.path) && !status.unstaged.some((f) => f.path === item.path)
  const wanted = counted || open
  // At work, the time it was written says it changed.
  const seen = turn.state === 'working' ? null : status
  useEffect(() => {
    if (!wanted) return
    let live = true
    const target: DiffTarget = { kind: staged ? 'staged' : 'unstaged', path: item.path }
    api.getDiff(repo, target).then(
      (d) => live && setDiff(d),
      (err: unknown) => live && setDiff(describeError(err))
    )
    return () => {
      live = false
    }
  }, [repo, item.path, item.at, staged, seen, wanted])
  const counts = typeof diff === 'object' && diff
  const key = keyOf(item)
  useEffect(() => {
    if (counts) onCounts(key, counts)
  }, [key, counts, onCounts])
  const dir = fileDirName(item.path)
  return (
    <li data-file={key}>
      <button aria-expanded={open} data-tip={item.path} onClick={() => setOpen(!open)}>
        <StatusIcon status={item.status} />
        <span className="ag-activity-words">
          {fileBaseName(item.path)}
          {dir && <i> {dir}/</i>}
        </span>
        {counts && <LineCounts additions={counts.additions} deletions={counts.deletions} />}
      </button>
      {open && (typeof diff === 'string' ? <p className="ag-diff-none">{diff}</p> : diff && <Lines diff={diff} repo={repo} path={item.path} about={about} choose={choose} />)}
    </li>
  )
}

export function useUncommitted(id: string): Turn | null {
  const on = useApp((s) => s.settings.terminalActivity)
  const turn = useActivity((s) => s.turns[id])
  const followed = useApp((s) => s.tabs.some((t) => t.path === turn?.repo))
  return on && followed && turn && fileCount(turn) ? turn : null
}

const shown = new Map<string, Shown>()
useActivity.subscribe(({ turns }) => {
  for (const id of shown.keys()) if (!turns[id] || !fileCount(turns[id])) shown.delete(id)
})
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const ROW_MS = 220

function mark(row: Element, delay: number): void {
  const lit = 'color-mix(in srgb, var(--c-added) var(--wash-strong), transparent)'
  row.animate([{ background: lit }, { background: lit, offset: 0.3 }, { background: 'transparent' }], { duration: 1300, delay, fill: 'backwards' })
}

function useEntrance(id: string, card: React.RefObject<HTMLDivElement | null>, files: readonly FileItem[]): void {
  useLayoutEffect(() => {
    const now: Shown = new Map(files.map((f) => [keyOf(f), f.at]))
    const { first, added, touched } = changesSince(shown.get(id), now)
    shown.set(id, now)
    const el = card.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (first) el.animate([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE })
    const rowOf = (key: string) => el.querySelector<HTMLElement>(`[data-file="${CSS.escape(key)}"]`)
    added.reverse().forEach((key, n) => {
      const row = rowOf(key)
      if (!row) return
      const delay = Math.min(n, 4) * ROW_MS
      row.animate([{ height: 0, opacity: 0 }, { height: `${row.offsetHeight}px`, opacity: 1 }], { duration: 260, delay, easing: EASE, fill: 'backwards' })
      mark(row, delay)
    })
    for (const key of touched) {
      const row = rowOf(key)
      if (row) mark(row, 0)
    }
  }, [id, card, files])
}

export function foldCard(id: string): void {
  const typing = document.activeElement?.closest('.ag-card')
  foldActivity(id, true)
  if (typing) focusTerminal(id)
}

export function Activity({ id }: { id: string }) {
  const turn = useUncommitted(id)
  const folded = useActivity((s) => !!s.folded[id])
  if (!turn) return null
  return folded ? <Pill id={id} turn={turn} /> : <Card id={id} turn={turn} />
}

function Card({ id, turn }: { id: string; turn: Turn }) {
  const tab = useApp((s) => s.tabs.find((t) => t.path === turn.repo))
  const message = useActivity((s) => s.messages[id] ?? '')
  const [writing, setWriting] = useState(false)
  const [busy, setBusy] = useState(false)
  const at = useRef<HTMLDivElement>(null)
  const paths = toCommit(turn, tab?.status, tab?.info?.state ?? 'none')
  const writes = writing && Array.isArray(paths)
  const stopped = writing && !writes
  // Its field takes the keyboard when it shows: only a click may bring it back.
  useEffect(() => {
    if (stopped) setWriting(false)
  }, [stopped])
  const [about, setAbout] = useState<About | null>(null)
  const [question, setQuestion] = useState('')
  const info = useTerminals((s) => s.infos[id])
  const waiting = useAsk((s) => s.waiting[id])
  const choose = takes(info) === 'no' ? null : setAbout
  const ask = () => {
    if (!about || !question.trim()) return
    if (!askAgent(id, about.place, question)) return void toast.info('The agent is not running any more')
    setAbout(null)
    setQuestion('')
    focusTerminal(id)
  }

  const items = useMemo(() => itemsOf(turn), [turn])
  const files = useMemo(() => items.filter((i) => i.kind === 'file'), [items])
  useEntrance(id, at, files)
  const [counts, setCounts] = useState<Record<string, Counts>>({})
  const onCounts = useCallback((key: string, c: Counts) => setCounts((s) => ({ ...s, [key]: c })), [])
  const known = files.flatMap((f) => counts[keyOf(f)] ?? [])
  const total = files.length > 1 && known.length === files.length

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
    e.preventDefault()
    e.stopPropagation()
    if (about) setAbout(null)
    else setWriting(false)
    focusTerminal(id)
  }

  const save = async () => {
    if (busy || !message.trim() || !Array.isArray(paths)) return
    setBusy(true)
    focusTerminal(id)
    const sha = await commit(turn.repo, message, { paths })
    setBusy(false)
    if (!sha) return
    writeMessage(id, '')
    setWriting(false)
  }

  return (
    <div
      className="ag-card"
      data-terminal={id}
      ref={at}
      role="group"
      aria-label="Changes not committed"
      onKeyDown={onKeyDown}
      // The terminal keeps the keyboard, but for the message and the text of a diff.
      onMouseDown={(e) => {
        e.stopPropagation()
        if (!(e.target as Element).closest('input, .ag-diff')) e.preventDefault()
      }}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <header className="ag-card-head">
        <b>{filesWords(files.length)}</b>
        {total && <LineCounts additions={known.reduce((n, c) => n + c.additions, 0)} deletions={known.reduce((n, c) => n + c.deletions, 0)} />}
        <button aria-label="Fold the changes" aria-expanded data-tip="Fold" onClick={() => foldCard(id)}>
          <ChevronUp size={14} />
        </button>
      </header>
      <ul className="ag-activity">
        {items.map((item, n) =>
          item.kind === 'file' ? (
            <FileRow key={keyOf(item)} turn={turn} item={item} counted={n < COUNTED} about={about} choose={choose} onCounts={onCounts} />
          ) : (
            <li key={keyOf(item)}>
              <button data-tip={item.kind === 'commit' ? item.subject : undefined} onClick={() => void showActivity(turn, item)}>
                <Mark item={item} />
                <span className="ag-activity-words">
                  <Words item={item} />
                </span>
              </button>
            </li>
          )
        )}
      </ul>
      {waiting?.map((q, i) => (
        <div key={i} className="ag-wait">
          <span data-tip={`${q}\nIt will be in the prompt when ${agentName(info)} stops`}>Waits: {q}</span>
          <button aria-label="Forget this question" onClick={() => forgetQuestion(id, i)}>
            <X size={12} />
          </button>
        </div>
      ))}
      {about ? (
        <form
          className="ag-card-end"
          onSubmit={(e) => {
            e.preventDefault()
            ask()
          }}
        >
          <input
            key={whereOf(about.place)}
            autoFocus
            value={question}
            maxLength={MAX_QUESTION}
            placeholder={`Ask about line ${about.place.line}`}
            aria-label={`Ask about ${whereOf(about.place)}`}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button className="ag-card-main" disabled={!question.trim()}>
            Ask
          </button>
        </form>
      ) : writes ? (
        <form
          className="ag-card-end"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <input autoFocus value={message} readOnly={busy} placeholder="What changed?" aria-label="Commit message" onChange={(e) => writeMessage(id, e.target.value)} />
          <button className="ag-card-main" disabled={busy || !message.trim()}>
            Commit
          </button>
        </form>
      ) : (
        (paths || reviewOf(turn)) && (
          <div className="ag-card-end">
            {reviewOf(turn) && <button onClick={() => void reviewTurn(turn)}>Review</button>}
            {paths && (
              <button className="ag-card-main" onClick={() => (paths === 'choose' ? void showWorktree(turn.repo, turn.repo, 'changes') : setWriting(true))}>
                Commit
              </button>
            )}
          </div>
        )
      )}
    </div>
  )
}

function Pill({ id, turn }: { id: string; turn: Turn }) {
  return (
    <button
      className="ag-pill"
      aria-expanded={false}
      data-tip="Show what is not committed"
      onMouseDown={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      onClick={(e) => {
        const focused = document.activeElement === e.currentTarget
        foldActivity(id, false)
        if (focused) focusTerminal(id)
      }}
    >
      {filesWords(fileCount(turn))}
    </button>
  )
}
