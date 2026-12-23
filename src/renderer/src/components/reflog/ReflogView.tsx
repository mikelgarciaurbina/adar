import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ChevronDown, ChevronRight, Copy, Ellipsis, GitBranchPlus, GitCommitHorizontal, History, RefreshCw, RotateCcw, Undo2, X } from 'lucide-react'
import * as git from '@renderer/actions/git'
import { branchFromLost, moveBranchBack, openReflog, restoreBranch, type ReflogMode } from '@renderer/actions/reflog'
import { Button, EmptyState, IconButton, Spinner } from '@renderer/components/common/Button'
import { showContextMenu, showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { absoluteTime, relativeTime, shortSha } from '@renderer/lib/format'
import { isEditableTarget } from '@renderer/lib/keys'
import { currentBranch } from '@renderer/lib/refs'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import type { DanglingCommit, LostCommit, LostGroup, ReflogEntry } from '@shared/types'
import { groupDetail, groupTitle, keptText, moveText, rewrittenText, splitGroups } from './model'
import { forgetDeeper, loadLostCommits, loadMoves, lookDeeper, movesKey, useReflog } from './reflogStore'
import './reflog.css'

const FOLDED = 5
const ROW = 36

export function ReflogView({ tab, mode }: { tab: RepoTab; mode: ReflogMode }) {
  const repo = tab.path
  const rootRef = useRef<HTMLDivElement>(null)
  const [ref, setRef] = useState<string | null>(null)
  const selected = tab.selection.kind === 'commit' ? tab.selection.sha : null
  const select = (sha: string) => useApp.getState().select(repo, { kind: 'commit', sha })
  // Reload whenever branches or HEAD move (a restore, a reset, a commit in a terminal).
  const refsKey = useMemo(() => [tab.refs?.head.sha, ...(tab.refs?.branches ?? []).map((b) => `${b.name}@${b.sha}`)].join('\n'), [tab.refs])
  useEffect(() => {
    void loadLostCommits(repo)
    // What looking deeper found may be on a branch now: look again when asked.
    forgetDeeper(repo)
  }, [repo, refsKey])
  useEffect(() => {
    if (mode === 'moves') void loadMoves(repo, ref)
  }, [repo, mode, ref, refsKey])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || isEditableTarget(e.target) || document.querySelector('.ui-backdrop, .ui-menu')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        git.showGraph(repo)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [repo])

  const lost = useReflog((s) => s.lost[repo])
  const moves = useReflog((s) => s.moves[movesKey(repo, ref)])
  const groups = lost?.data?.groups
  const { shown, rewritten } = useMemo(() => splitGroups(groups ?? []), [groups])
  const onto = currentBranch(tab.refs)?.name ?? 'HEAD'

  const commitMenu = (e: MouseEvent, c: { sha: string; subject: string }, opts: { lost: boolean; moves?: boolean }) => {
    select(c.sha)
    const items: MenuItem[] = [
      { type: 'header', label: `${shortSha(c.sha)} · ${c.subject}` },
      { label: 'Create branch here…', icon: <GitBranchPlus size={14} />, onClick: () => void branchFromLost(repo, c) },
      { label: 'Check out (detached)', icon: <GitCommitHorizontal size={14} />, onClick: () => void git.checkout(repo, c.sha) },
      { label: `Cherry-pick onto ${onto}`, icon: <RotateCcw size={14} />, disabled: !currentBranch(tab.refs), onClick: () => void git.cherryPick(repo, [c.sha]) }
    ]
    if (opts.moves && opts.lost) items.push({ label: 'Show in Lost commits', icon: <History size={14} />, onClick: () => openReflog(repo, 'lost') })
    if (opts.moves) items.push({ type: 'separator' }, { label: `Reset ${onto} to here…`, icon: <Undo2 size={14} />, danger: true, onClick: () => void git.reset(repo, c.sha) })
    items.push({ type: 'separator' }, { label: 'Copy commit SHA', icon: <Copy size={14} />, onClick: () => git.copyText(c.sha, 'Commit SHA copied') })
    showContextMenu(e, items)
  }

  const viewMenu: MenuItem[] = [
    { label: 'Lost commits', checked: mode === 'lost', onClick: () => openReflog(repo, 'lost') },
    { label: 'Every move', checked: mode === 'moves', onClick: () => openReflog(repo, 'moves') },
    { type: 'separator' },
    ...(mode === 'lost' ? [{ label: 'Look deeper', icon: <History size={14} />, onClick: () => void lookDeeper(repo) }] : []),
    { label: 'Read again', icon: <RefreshCw size={14} />, onClick: () => void (mode === 'lost' ? loadLostCommits(repo) : loadMoves(repo, ref)) }
  ]

  return (
    <div className="rl-view" ref={rootRef}>
      <div className="rl-titlebar">
        <span className="rl-title">{mode === 'lost' ? 'Lost commits' : 'Every move'}</span>
        {mode === 'moves' && (
          <select className="ui-input rl-ref" aria-label="Whose moves" value={ref ?? ''} onChange={(e) => setRef(e.target.value || null)}>
            <option value="">HEAD</option>
            {(tab.refs?.branches ?? []).map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        <span className="rl-spacer" />
        <IconButton size="sm" label="More" aria-haspopup="menu" onClick={(e) => showMenuBelow(e.currentTarget, viewMenu)}>
          <Ellipsis size={15} />
        </IconButton>
        <IconButton size="sm" label="Close (Esc)" onClick={() => git.showGraph(repo)}>
          <X size={15} />
        </IconButton>
      </div>
      {mode === 'lost' ? (
        <LostList tab={tab} groups={shown} rewritten={rewritten} selected={selected} onSelect={select} onMenu={commitMenu} />
      ) : (
        <MoveList repo={repo} entries={moves} selected={selected} onSelect={select} onMenu={commitMenu} />
      )}
    </div>
  )
}

type Menu = (e: MouseEvent, c: { sha: string; subject: string }, opts: { lost: boolean; moves?: boolean }) => void

function LostList(props: { tab: RepoTab; groups: LostGroup[]; rewritten: LostGroup[]; selected: string | null; onSelect(sha: string): void; onMenu: Menu }) {
  const { tab, groups, rewritten, selected, onSelect, onMenu } = props
  const repo = tab.path
  const lost = useReflog((s) => s.lost[repo])
  const dangling = useReflog((s) => s.dangling[repo])
  const [showRewritten, setShowRewritten] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  const known = useMemo(() => new Set((lost?.data?.groups ?? []).flatMap((g) => g.commits.map((c) => c.sha))), [lost?.data])
  const deeper = useMemo(() => dangling?.data?.filter((c) => !known.has(c.sha)) ?? null, [dangling?.data, known])

  const visible = useMemo(() => [...groups, ...(showRewritten ? rewritten : [])].flatMap((g) => g.commits.map((c) => c.sha)), [groups, rewritten, showRewritten])
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const i = selected ? visible.indexOf(selected) : -1
    const next = visible[Math.max(0, Math.min(visible.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
    if (next) onSelect(next)
  }

  if (!lost || (lost.loading && !lost.data)) {
    return (
      <div className="rl-center">
        <Spinner /> Reading the reflog…
      </div>
    )
  }
  if (lost.error && !lost.data) {
    return <EmptyState title="Could not read the reflog">{lost.error}</EmptyState>
  }
  if (!groups.length && !rewritten.length && !deeper && !dangling?.loading) return <EmptyState title="Nothing lost" />
  return (
    <div className="rl-list" ref={listRef} tabIndex={0} onKeyDown={onKey}>
      {groups.map((g) => (
        <GroupRows key={`${g.kind}:${g.commits[0].sha}`} repo={repo} group={g} selected={selected} onSelect={onSelect} onMenu={onMenu} />
      ))}
      {rewritten.length > 0 && (
        <button type="button" className="rl-fold" aria-expanded={showRewritten} onClick={() => setShowRewritten((v) => !v)}>
          {showRewritten ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {rewrittenText(rewritten.reduce((n, g) => n + g.commits.length, 0))}
        </button>
      )}
      {showRewritten &&
        rewritten.map((g) => <GroupRows key={`${g.kind}:${g.commits[0].sha}`} repo={repo} group={g} selected={selected} onSelect={onSelect} onMenu={onMenu} />)}
      {deeper && <DeeperRows repo={repo} commits={deeper} selected={selected} onSelect={onSelect} onMenu={onMenu} />}
      {dangling?.loading && (
        <div className="rl-gh">
          <Spinner size="sm" /> Looking through every commit git still has…
        </div>
      )}
    </div>
  )
}

export function GroupRows(props: { repo: string; group: LostGroup; selected: string | null; onSelect(sha: string): void; onMenu: Menu }) {
  const { repo, group: g, selected, onSelect, onMenu } = props
  const [open, setOpen] = useState(false)
  const kept = keptText(g.daysLeft)
  const rows = open ? g.commits : g.commits.slice(0, FOLDED)
  const back =
    g.kind === 'reset' && g.canMoveBack && g.branch
      ? { label: `Move ${g.branch} back`, run: () => void moveBranchBack(repo, g) }
      : g.kind === 'deleted' && g.canRestore && g.branch
        ? { label: `Restore ${g.branch}`, run: () => void restoreBranch(repo, g) }
        : null
  return (
    <section className="rl-group" aria-label={groupTitle(g)}>
      <header className="rl-gh">
        <span className="rl-gtitle" data-tip={`${groupDetail(g)}\n${absoluteTime(g.date)}`}>
          {groupTitle(g)}, {relativeTime(g.date)}
        </span>
        {kept && <span className="rl-kept">{kept}</span>}
        <span className="rl-spacer" />
        {back && (
          <Button size="sm" onClick={back.run}>
            {back.label}
          </Button>
        )}
      </header>
      {rows.map((c) => (
        <CommitRow key={c.sha} repo={repo} commit={c} selected={selected === c.sha} onSelect={onSelect} onMenu={onMenu} restorable={!back} />
      ))}
      {g.commits.length > FOLDED && (
        <button type="button" className="rl-fold" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {open ? 'Show fewer' : `${g.commits.length - FOLDED} more`}
        </button>
      )}
    </section>
  )
}

function CommitRow(props: {
  repo: string
  commit: Pick<LostCommit, 'sha' | 'subject' | 'author' | 'date'>
  selected: boolean
  onSelect(sha: string): void
  onMenu: Menu
  restorable: boolean
  note?: string
}) {
  const { repo, commit: c, selected, onSelect, onMenu, restorable, note } = props
  return (
    <div className={`rl-row${selected ? ' rl-row-sel' : ''}`} onContextMenu={(e) => onMenu(e, c, { lost: true })}>
      <button type="button" className="rl-row-main" aria-current={selected || undefined} data-tip={absoluteTime(c.date)} onClick={() => (onSelect(c.sha), useApp.getState().showRight())}>
        <span className="rl-subject">{c.subject || '(no message)'}</span>
        {note && <span className="rl-who">{note}</span>}
        <span className="rl-who">{c.author}</span>
        <span className="rl-sha">{shortSha(c.sha)}</span>
      </button>
      {restorable && (
        <Button size="sm" data-tip="Make a branch here" onClick={() => void branchFromLost(repo, c)}>
          Restore…
        </Button>
      )}
    </div>
  )
}

function DeeperRows(props: { repo: string; commits: DanglingCommit[]; selected: string | null; onSelect(sha: string): void; onMenu: Menu }) {
  const { repo, commits, selected, onSelect, onMenu } = props
  return (
    <section className="rl-group" aria-label="Found by looking deeper">
      <header className="rl-gh">
        <span className="rl-gtitle">{commits.length ? 'In no branch and no reflog' : 'Nothing more found'}</span>
      </header>
      {commits.map((c) => (
        <CommitRow key={c.sha} repo={repo} commit={c} note={c.stash ? 'dropped stash' : undefined} selected={selected === c.sha} onSelect={onSelect} onMenu={onMenu} restorable />
      ))}
    </section>
  )
}

function MoveList(props: {
  repo: string
  entries: { data: ReflogEntry[] | null; loading: boolean; error: string | null } | undefined
  selected: string | null
  onSelect(sha: string): void
  onMenu: Menu
}) {
  const { entries, selected, onSelect, onMenu } = props
  const scrollRef = useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = useState(-1)
  const list = entries?.data ?? []
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({ count: list.length, getScrollElement: () => scrollRef.current, estimateSize: () => ROW, overscan: 12 })

  if (!entries || (entries.loading && !entries.data)) {
    return (
      <div className="rl-center">
        <Spinner /> Reading the reflog…
      </div>
    )
  }
  if (entries.error && !entries.data) return <EmptyState title="Could not read the reflog">{entries.error}</EmptyState>
  if (!list.length) return <EmptyState title="No moves recorded">git keeps no reflog for this branch.</EmptyState>

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const next = Math.max(0, Math.min(list.length - 1, cursor + (e.key === 'ArrowDown' ? 1 : -1)))
    setCursor(next)
    onSelect(list[next].sha)
    virtualizer.scrollToIndex(next)
  }

  return (
    <div className="rl-moves">
      <div className="rl-th">
        <span>When</span>
        <span>What happened</span>
        <span>Commit</span>
      </div>
      <div className="rl-moves-scroll" ref={scrollRef} tabIndex={0} onKeyDown={onKey}>
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((v) => {
            const m = list[v.index]
            const sel = v.index === cursor || (cursor < 0 && selected === m.sha && v.index === list.findIndex((x) => x.sha === selected))
            return (
              <button
                key={v.key}
                type="button"
                className={`rl-move${sel ? ' rl-row-sel' : ''}`}
                style={{ position: 'absolute', top: 0, left: 0, right: 0, height: ROW, transform: `translateY(${v.start}px)` }}
                onClick={() => {
                  setCursor(v.index)
                  onSelect(m.sha)
                  useApp.getState().showRight()
                }}
                onContextMenu={(e) => {
                  setCursor(v.index)
                  onMenu(e, m, { lost: m.lost, moves: true })
                }}
              >
                <span className="rl-when" data-tip={absoluteTime(m.date)}>
                  {relativeTime(m.date)}
                </span>
                <span className="rl-what" data-tip={m.detail}>
                  {moveText(m)}
                </span>
                <span className="rl-subject">{m.subject}</span>
                <span className="rl-sha">{shortSha(m.sha)}</span>
                <span>{m.lost && <span className="rl-lost">lost</span>}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
