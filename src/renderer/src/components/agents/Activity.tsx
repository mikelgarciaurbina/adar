import { useEffect, useRef, useState } from 'react'
import { ArrowUp, FolderGit2, GitBranch, GitCommitHorizontal, X } from 'lucide-react'
import { showActivity, showWorktree } from '@renderer/actions/agents'
import { commit } from '@renderer/actions/git'
import { reviewTurn } from '@renderer/actions/workReview'
import { api } from '@renderer/api/client'
import { LineCounts } from '@renderer/components/common/LineCounts'
import { toast } from '@renderer/components/common/toast'
import { StatusIcon } from '@renderer/components/details/FileList'
import { fileBaseName, fileDirName } from '@renderer/components/details/fileTree'
import { nothingToShow } from '@renderer/components/diff/changesModel'
import { focusTerminal, termOf, useTerminals } from '@renderer/components/terminal/terminalStore'
import { useApp } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import { typedOf } from '@shared/terminal'
import type { DiffTarget, FileDiff } from '@shared/types'
import { agentName, askAgent, forgetQuestion, MAX_QUESTION, takes, useAsk, whereOf, type Place } from './ask'
import { itemsOf, reviewOf, toCommit, turnWords, type Item, type Turn } from './turn'
import { leaveTurn, openActivity, useActivity, writeMessage } from './activityStore'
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

function FileRow({ turn, item, counted, about, choose }: { turn: Turn; item: FileItem; counted: boolean; about: About | null; choose: Choose }) {
  const [open, setOpen] = useState(false)
  const [diff, setDiff] = useState<FileDiff | string | null>(null)
  const repo = item.away ? (turn.away?.path ?? turn.repo) : turn.repo
  const status = useApp((s) => (item.away ? null : s.tabs.find((t) => t.path === repo)?.status))
  const staged = !!status?.staged.some((f) => f.path === item.path) && !status.unstaged.some((f) => f.path === item.path)
  const wanted = counted || open
  useEffect(() => {
    if (!wanted) return
    let live = true
    const target: DiffTarget = item.committed ? { kind: 'commit', sha: item.committed, path: item.path } : { kind: staged ? 'staged' : 'unstaged', path: item.path }
    api.getDiff(repo, target).then(
      (d) => live && setDiff(d),
      (err: unknown) => live && setDiff(describeError(err))
    )
    return () => {
      live = false
    }
  }, [repo, item.path, item.at, item.committed, staged, item.committed ? null : status, wanted])
  const counts = typeof diff === 'object' && diff
  const dir = fileDirName(item.path)
  return (
    <li>
      <button aria-expanded={open} data-tip={item.path} onClick={() => setOpen(!open)}>
        <StatusIcon status={item.status} />
        <span className="ag-activity-words">
          <i>{dir && `${dir}/`}</i>
          {fileBaseName(item.path)}
        </span>
        {counts && <LineCounts additions={counts.additions} deletions={counts.deletions} />}
      </button>
      {open && (typeof diff === 'string' ? <p className="ag-diff-none">{diff}</p> : diff && <Lines diff={diff} repo={repo} path={item.path} about={about} choose={choose} />)}
    </li>
  )
}

const go = (to: () => Promise<unknown>): void => {
  openActivity(null)
  void to()
}

function useTurn(id: string): Turn | null {
  const on = useApp((s) => s.settings.terminalActivity)
  const turn = useActivity((s) => (s.left[id] ? undefined : s.turns[id]))
  return on && turn && itemsOf(turn).length ? turn : null
}

/** Text typed in a terminal leaves what its finished agent did; its terminal must be mounted by then. */
export function useLeaving(id: string): void {
  useEffect(() => {
    const off = termOf(id)?.onData((data) => typedOf(data) && leaveTurn(id))
    return () => off?.dispose()
  }, [id])
}

export function ActivityCard({ id }: { id: string }) {
  const turn = useTurn(id)
  const open = useActivity((s) => s.open === id)
  const gone = open && !turn
  useEffect(() => {
    if (gone) openActivity(null)
  }, [gone])
  return open && turn ? <Card id={id} turn={turn} /> : null
}

function Card({ id, turn }: { id: string; turn: Turn }) {
  const tab = useApp((s) => s.tabs.find((t) => t.path === turn.repo))
  const message = useActivity((s) => s.messages[id] ?? '')
  const [writing, setWriting] = useState(!!message)
  const [busy, setBusy] = useState(false)
  const at = useRef<HTMLDivElement>(null)
  const paths = toCommit(turn, tab?.status, tab?.info?.state ?? 'none')
  const writes = writing && Array.isArray(paths)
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

  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (e.target instanceof Element && (at.current?.contains(e.target) || e.target.closest('.ag-pill'))) return
      openActivity(null)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      // What is open over the terminal closes first.
      if (e.target !== document.body && !at.current?.closest('.tm-pane')?.contains(e.target as Node)) return
      // In the terminal it would stop the agent.
      e.preventDefault()
      e.stopPropagation()
      if (about) setAbout(null)
      else if (writes) setWriting(false)
      else openActivity(null)
      focusTerminal(id)
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [id, writes, about])

  const save = async () => {
    if (busy || !message.trim() || !Array.isArray(paths)) return
    setBusy(true)
    const sha = await commit(turn.repo, message, { paths })
    setBusy(false)
    if (!sha) return
    writeMessage(id, '')
    setWriting(false)
    if (useActivity.getState().open === id) focusTerminal(id)
  }

  return (
    <div
      className="ag-card"
      ref={at}
      role="group"
      aria-label="What changed since you asked"
      // The terminal keeps the keyboard, but for the message and the text of a diff.
      onMouseDown={(e) => !(e.target as Element).closest('input, .ag-diff') && e.preventDefault()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <ul className="ag-activity">
        {itemsOf(turn).map((item, n) =>
          item.kind === 'file' ? (
            <FileRow key={keyOf(item)} turn={turn} item={item} counted={n < COUNTED} about={about} choose={choose} />
          ) : (
            <li key={keyOf(item)}>
              <button data-tip={item.kind === 'commit' ? item.subject : undefined} onClick={() => go(() => showActivity(turn, item))}>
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
            {reviewOf(turn) && <button onClick={() => go(() => reviewTurn(turn))}>Review</button>}
            {paths && (
              <button className="ag-card-main" onClick={() => (paths === 'choose' ? go(() => showWorktree(turn.repo, turn.repo, 'changes')) : setWriting(true))}>
                Commit
              </button>
            )}
          </div>
        )
      )}
    </div>
  )
}

export function ActivityPill({ id }: { id: string }) {
  const turn = useTurn(id)
  const open = useActivity((s) => s.open === id)
  if (!turn) return null
  return (
    <button
      className="ag-pill"
      aria-expanded={open}
      data-tip="What changed since you asked"
      onMouseDown={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      onClick={() => {
        openActivity(open ? null : id)
        focusTerminal(id)
      }}
    >
      {turnWords(turn)}
    </button>
  )
}
