import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, ChevronUp, FolderGit2, GitBranch, GitCommitHorizontal, X } from 'lucide-react'
import { showActivity, showWorktree } from '@renderer/actions/agents'
import { commit } from '@renderer/actions/git'
import { reviewTurn } from '@renderer/actions/workReview'
import { api } from '@renderer/api/client'
import { LineCounts } from '@renderer/components/common/LineCounts'
import { toast } from '@renderer/components/common/toast'
import { FileList } from '@renderer/components/details/FileList'
import { foldersOver } from '@renderer/components/details/fileTree'
import { forgetView, steadyViewMode, useFileViewMode } from '@renderer/components/details/viewMode'
import { nothingToShow } from '@renderer/components/diff/changesModel'
import { focusTerminal, useTerminals } from '@renderer/components/terminal/terminalStore'
import { useApp } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import type { DiffTarget, FileChange, FileDiff } from '@shared/types'
import { agentName, askAgent, forgetQuestion, MAX_QUESTION, takes, useAsk, whereOf, type Place } from './ask'
import { fileCount, filesWords, itemsOf, pathsOf, reviewOf, toCommit, type FileItem, type Item, type Turn } from './turn'
import { changesSince, kept, type Shown } from './shown'
import { foldActivity, useActivity, writeMessage } from './activityStore'
import { possibleSecret, protectedBranch, sharedChanges } from './reviewChecks'
import './agents.css'

const MAX_LINES = 400
const COUNTED = 12

const repoOf = (turn: Turn, item: FileItem): string => (item.away ? (turn.away?.path ?? turn.repo) : turn.repo)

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

type Read = (FileDiff & { sensitive: boolean }) | string

function ReadDiff({ turn, item, onRead }: { turn: Turn; item: FileItem; onRead: (key: string, read: Read) => void }) {
  const repo = repoOf(turn, item)
  const status = useApp((s) => (item.away ? null : s.tabs.find((t) => t.path === repo)?.status))
  const staged = !!status?.staged.some((f) => f.path === item.path) && !status.unstaged.some((f) => f.path === item.path)
  // At work, the time it was written says it changed.
  const seen = turn.state === 'working' ? null : status
  const key = keyOf(item)
  useEffect(() => {
    let live = true
    const target: DiffTarget = { kind: staged ? 'staged' : 'unstaged', path: item.path }
    api.getDiff(repo, target).then(
      (d) => live && onRead(key, { ...d, sensitive: possibleSecret(d) }),
      (err: unknown) => live && onRead(key, describeError(err))
    )
    return () => {
      live = false
    }
  }, [repo, item.path, item.at, staged, seen, key, onRead])
  return null
}

export function useUncommitted(id: string): Turn | null {
  const on = useApp((s) => s.settings.terminalActivity)
  const turn = useActivity((s) => s.turns[id])
  const followed = useApp((s) => s.tabs.some((t) => t.path === turn?.repo))
  return on && followed && turn && fileCount(turn) ? turn : null
}

const shown = new Map<string, Shown>()
const viewOf = (id: string): string => `card:${id}`
useActivity.subscribe(({ turns }, was) => {
  if (turns === was.turns) return
  for (const id of Object.keys(was.turns)) {
    if (turns[id] && fileCount(turns[id])) continue
    shown.delete(id)
    forgetView(viewOf(id))
  }
})
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const ROW_MS = 220

function mark(row: Element, delay: number): void {
  const lit = 'color-mix(in srgb, var(--c-added) var(--wash-strong), transparent)'
  row.animate([{ background: lit }, { background: lit, offset: 0.3 }, { background: 'transparent' }], { duration: 1300, delay, fill: 'backwards' })
}

function useEntrance(id: string, card: React.RefObject<HTMLDivElement | null>, files: ReadonlyMap<string, FileItem>): void {
  useLayoutEffect(() => {
    const now: Shown = new Map([...files.values()].map((f) => [keyOf(f), f.at]))
    const pathOf = new Map([...files].map(([path, f]) => [keyOf(f), path]))
    const { first, added, touched } = changesSince(shown.get(id), now)
    shown.set(id, now)
    const el = card.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (first) el.animate([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE })
    const rowAt = (path: string) => el.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)
    const folders = new Set<HTMLElement>()
    const rowOf = (key: string) => {
      const path = pathOf.get(key)!
      const row = rowAt(path)
      const folder = !row && foldersOver(path).map(rowAt).find((r) => r !== null)
      if (folder) folders.add(folder)
      return row
    }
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
    for (const folder of folders) mark(folder, 0)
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

function Others({ turn, items }: { turn: Turn; items: readonly Item[] }) {
  const others = items.filter((i) => i.kind !== 'file')
  if (!others.length) return null
  return (
    <ul className="ag-activity">
      {others.map((item) => (
        <li key={keyOf(item)}>
          <button data-tip={item.kind === 'commit' ? item.subject : undefined} onClick={() => void showActivity(turn, item)}>
            <Mark item={item} />
            <span className="ag-activity-words">
              <Words item={item} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function Card({ id, turn }: { id: string; turn: Turn }) {
  const tab = useApp((s) => s.tabs.find((t) => t.path === turn.repo))
  const message = useActivity((s) => s.messages[id] ?? '')
  const [writing, setWriting] = useState(false)
  const [busy, setBusy] = useState(false)
  const at = useRef<HTMLDivElement>(null)
  const turns = useActivity((s) => s.turns)
  const shared = useMemo(() => sharedChanges(id, turns), [id, turns])
  const reviewBranches = useApp((s) => s.settings.terminalReviewBranches)
  const branch = tab?.refs?.head.branch ?? tab?.status?.branch ?? null
  const guarded = reviewBranches && protectedBranch(branch, tab?.info?.keptBranches ?? [])
  const selection = toCommit(turn, tab?.status, tab?.info?.state ?? 'none')
  const paths = selection && (guarded || shared.size) ? 'choose' : selection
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
  const byPath = useMemo(() => pathsOf(turn, items), [turn, items])
  const files = useMemo(() => [...byPath.values()], [byPath])
  const mode = steadyViewMode(
    useFileViewMode((s) => s.mode),
    viewOf(id),
    files.length
  )
  /** The files whose diff was opened, and whether it still is. */
  const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const [reads, setReads] = useState<ReadonlyMap<string, Read>>(() => new Map())
  const onRead = useCallback((key: string, read: Read) => setReads((s) => new Map(s).set(key, read)), [])
  const countsOf = (item: FileItem) => {
    const read = reads.get(keyOf(item))
    return typeof read === 'object' ? read : null
  }
  const counted = mode === 'path' || files.length <= COUNTED ? COUNTED : 0
  /** The ones read again as they change: only these say their lines, since a count left from before would be wrong. */
  const followed = useMemo(() => files.filter((f, n) => n < counted || opened.has(keyOf(f))), [files, counted, opened])
  useEffect(() => {
    setOpened((s) => kept(s, new Set(files.map(keyOf))))
    setReads((s) => kept(s, new Set(followed.map(keyOf))))
  }, [files, followed])
  const [list, setList] = useState<HTMLDivElement | null>(null)
  const listed = useMemo(
    () => [...byPath].map(([path, item]): FileChange => ({ path, status: item.status, additions: countsOf(item)?.additions, deletions: countsOf(item)?.deletions })),
    [byPath, reads]
  )
  useEntrance(id, at, byPath)
  const show = (path: string) => {
    const key = keyOf(byPath.get(path)!)
    setOpened(new Map(opened).set(key, !opened.get(key)))
  }
  const known = files.flatMap((f) => countsOf(f) ?? [])
  const sensitive = useMemo(() => files.filter((f) => {
    const diff = reads.get(keyOf(f))
    return typeof diff === 'object' && diff.sensitive
  }), [files, reads])
  const incomplete = known.length !== files.length || known.some((d) => d.binary || d.tooLarge || d.encodingLossy)
  const reviewFirst = paths === 'choose' || sensitive.length > 0 || incomplete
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
    if (reviewFirst) return void showWorktree(turn.repo, turn.repo, 'changes')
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
        <b data-tip={[agentName(info) || info?.name, info?.process, info?.state, branch, info?.resumes && 'Resumes on restart'].filter(Boolean).join(' · ')}>{filesWords(files.length)}</b>
        {total && <LineCounts additions={known.reduce((n, c) => n + c.additions, 0)} deletions={known.reduce((n, c) => n + c.deletions, 0)} />}
        <button aria-label="Fold the changes" aria-expanded data-tip="Fold" onClick={() => foldCard(id)}>
          <ChevronUp size={14} />
        </button>
      </header>
      {followed.map((item) => (
        <ReadDiff key={keyOf(item)} turn={turn} item={item} onRead={onRead} />
      ))}
      <div className="ag-card-list" ref={setList}>
        {shared.size > 0 && (
          <details className="ag-review-note">
            <summary>{filesWords(shared.size)} seen in multiple sessions</summary>
            {Array.from(shared, ([path, ids]) => (
              <div key={path}>{path} · {ids.map((key) => agentName(useTerminals.getState().infos[key]) || 'Another session').join(', ')}</div>
            ))}
          </details>
        )}
        {sensitive.map((f) => <div key={keyOf(f)} className="ag-review-note">Possible credential in {f.path}</div>)}
        {guarded && paths && <div className="ag-review-note">Review changes before committing to {branch}</div>}
        <Others turn={turn} items={items.filter((i) => i.kind === 'away')} />
        <FileList
          dense
          asGiven
          foldBig
          scroller={list}
          files={listed}
          mode={mode}
          ariaLabel="Files not committed"
          expanded={new Set([...byPath].flatMap(([path, item]) => (opened.get(keyOf(item)) ? [path] : [])))}
          onRowClick={(f) => show(f.path)}
          onActivate={(f) => show(f.path)}
          renderBelow={(f) => {
            const item = byPath.get(f.path)!
            const read = reads.get(keyOf(item))
            if (!read) return null
            return typeof read === 'string' ? <p className="ag-diff-none">{read}</p> : <Lines diff={read} repo={repoOf(turn, item)} path={item.path} about={about} choose={choose} />
          }}
        />
        <Others turn={turn} items={items.filter((i) => i.kind !== 'away')} />
      </div>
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
            {reviewFirst ? 'Open Changes' : 'Commit'}
          </button>
        </form>
      ) : (
        (paths || reviewOf(turn)) && (
          <div className="ag-card-end">
            {reviewOf(turn) && <button onClick={() => void reviewTurn(turn)}>Review</button>}
            {paths && (
              <button className="ag-card-main" onClick={() => (reviewFirst ? void showWorktree(turn.repo, turn.repo, 'changes') : setWriting(true))}>
                {reviewFirst ? 'Open Changes' : 'Commit'}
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
