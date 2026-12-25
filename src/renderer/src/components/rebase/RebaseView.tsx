import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, GripVertical, RefreshCw, X } from 'lucide-react'
import { api, isMac } from '@renderer/api/client'
import { handleOperationResult, record, showGraph, type Note } from '@renderer/actions/git'
import { Button, EmptyState, IconButton, Spinner } from '@renderer/components/common/Button'
import { showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { confirm } from '@renderer/components/common/dialogs'
import { toast } from '@renderer/components/common/toast'
import { absoluteTime, pluralize, shortSha } from '@renderer/lib/format'
import { isEditableTarget, isMod } from '@renderer/lib/keys'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import type { Commit, OperationResult, RebaseAction } from '@shared/types'
import {
  ACTION_INFO,
  actionForKey,
  buildTodo,
  computeGroups,
  customGroupMessage,
  dropTargetTodoIndex,
  groupMessage,
  initialEntries,
  keepPlan,
  keptPlan,
  planKey,
  isMeld,
  isModified,
  moveEntry,
  REBASE_ACTIONS,
  resultCount,
  setAction,
  setGroupMessage,
  setMessage,
  toDisplayIndex,
  validateRebase,
  type RebaseEntry
} from './rebaseModel'
import './rebase.css'

const ROW_DRAG_MIME = 'application/x-adar-rebase-row'

type LoadState = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; commits: Commit[]; mergeCount: number }

const tabOf = (repo: string) => useApp.getState().tabs.find((t) => t.path === repo)

/**
 * Options for api.interactiveRebase, or null when the user backed out. The rebase replays only the
 * regular commits of the range: merge commits are flattened away, and with them any change made
 * while resolving them. The backend refuses such a range unless flattenMerges is set, so ask first.
 */
export async function confirmRebaseOptions(mergeCount: number): Promise<{ flattenMerges?: boolean } | null> {
  if (mergeCount <= 0) return {}
  const ok = await confirm({
    title: `Flatten ${pluralize(mergeCount, 'merge commit')}?`,
    message: mergeMessage(mergeCount),
    confirmLabel: 'Flatten and rebase',
    danger: true
  })
  return ok ? { flattenMerges: true } : null
}

function mergeMessage(mergeCount: number): string {
  const those = mergeCount === 1 ? 'One merge commit is' : `${mergeCount} merge commits are`
  return `${those} not listed: the rebase leaves ${mergeCount === 1 ? 'it' : 'them'} out, and what was changed in the merge itself (a conflict resolved, a fix) is lost.`
}

function isDirty(tab: RepoTab | undefined | null): boolean {
  const st = tab?.status
  return !!st && (st.staged.length > 0 || st.unstaged.some((f) => f.status !== 'untracked') || st.conflicted.length > 0)
}

// ── RebaseView ─────────────────────────────────────────────────────────────

export function RebaseView({ tab, base }: { tab: RepoTab; base: string }) {
  const repo = tab.path
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const closeRef = useRef(() => showGraph(repo))

  useEffect(() => {
    let alive = true
    setLoad({ status: 'loading' })
    Promise.all([api.getRebaseCommits(repo, base), api.getRebaseMergeCount(repo, base)]).then(
      ([commits, mergeCount]) => alive && setLoad({ status: 'ready', commits, mergeCount }),
      (err) => alive && setLoad({ status: 'error', error: describeError(err) })
    )
    return () => {
      alive = false
    }
  }, [repo, base, reloadKey])

  const branch = tab.info?.head.branch ?? tab.refs?.head.branch ?? null
  const baseInfo = useMemo(() => describeBase(base, tab.commits), [base, tab.commits])

  return (
    <div className="rb-root">
      <header className="rb-header">
        <span className="rb-title">
          Rebase <b>{branch ?? 'HEAD'}</b> {baseInfo.root ? 'from the first commit' : 'onto'} {!baseInfo.root && <b data-tip={baseInfo.subject}>{baseInfo.label}</b>}
        </span>
        <span className="rb-spacer" />
        <IconButton label="Close (Esc)" size="sm" onClick={() => closeRef.current()}>
          <X size={15} />
        </IconButton>
      </header>

      {load.status === 'loading' && (
        <div className="rb-center">
          <Spinner size="lg" />
        </div>
      )}
      {load.status === 'error' && (
        <EmptyState icon={<AlertTriangle size={30} />} title="Could not load the commits to rebase">
          <div className="rb-error-text">{load.error}</div>
          <div className="rb-error-actions">
            <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => setReloadKey((k) => k + 1)}>
              Retry
            </Button>
            <Button size="sm" variant="ghost" onClick={() => showGraph(repo)}>
              Back to graph
            </Button>
          </div>
        </EmptyState>
      )}
      {load.status === 'ready' &&
        (load.commits.length === 0 ? (
          <EmptyState title="Nothing to rebase">
            <div>There are no commits between {baseInfo.root ? 'the root' : baseInfo.label} and HEAD.</div>
            <div className="rb-error-actions">
              <Button size="sm" variant="ghost" onClick={() => showGraph(repo)}>
                Back to graph
              </Button>
            </div>
          </EmptyState>
        ) : (
          <RebaseEditor key={reloadKey} tab={tab} base={base} commits={load.commits} mergeCount={load.mergeCount} closeRef={closeRef} />
        ))}
    </div>
  )
}

function describeBase(base: string, commits: readonly Commit[]): { root: boolean; label: string; subject?: string } {
  if (base === 'ROOT') return { root: true, label: 'root' }
  if (/^[0-9a-f]{7,40}$/i.test(base)) {
    const c = commits.find((x) => x.sha.startsWith(base.toLowerCase()))
    return { root: false, label: shortSha(base), subject: c?.subject }
  }
  return { root: false, label: base }
}

// ── Editor ─────────────────────────────────────────────────────────────────

export interface RebaseEditorProps {
  tab: RepoTab
  closeRef?: { current: () => void }
  base: string
  /** OLDEST first. */
  commits: Commit[]
  /** Merge commits in the range: they are not listed, and the rebase would flatten them. */
  mergeCount?: number
}

/** The editable todo list (exported for tests; mounted by RebaseView once commits are loaded). */
export function RebaseEditor({ tab, base, commits, mergeCount = 0, closeRef }: RebaseEditorProps) {
  const repo = tab.path
  const plan = planKey(repo, base, commits)
  const [entries, setEntries] = useState<RebaseEntry[]>(() => keptPlan(plan) ?? initialEntries(commits))
  const [selectedSha, setSelectedSha] = useState<string>(() => commits[commits.length - 1]?.sha ?? '')
  const [running, setRunning] = useState(false)
  const [armed, setArmed] = useState<number | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const itemEls = useRef(new Map<string, HTMLDivElement>())
  const refCallbacks = useRef(new Map<string, (el: HTMLDivElement | null) => void>())
  /** Stable callback ref per commit (keeps memoised rows from re-rendering). */
  const itemRefFor = (sha: string) => {
    let cb = refCallbacks.current.get(sha)
    if (!cb) {
      cb = (el) => {
        if (el) itemEls.current.set(sha, el)
        else itemEls.current.delete(sha)
      }
      refCallbacks.current.set(sha, cb)
    }
    return cb
  }

  const n = entries.length
  const groupInfo = useMemo(() => computeGroups(entries), [entries])
  const issues = useMemo(() => validateRebase(entries), [entries])
  const issueByIndex = useMemo(() => {
    const m = new Map<number, string>()
    for (const i of issues) if (i.index !== null && !m.has(i.index)) m.set(i.index, i.message)
    return m
  }, [issues])
  const globalIssues = issues.filter((i) => i.index === null)
  const modified = isModified(entries, commits)
  useEffect(() => {
    keepPlan(plan, modified ? entries : null)
  }, [plan, entries, modified])
  const opState = tab.info?.state ?? 'none'
  const dirty = isDirty(tab)

  // Commits of the range that are already on the upstream (rewriting them needs a force push).
  const pushedCount = useMemo(() => {
    const cur = tab.refs?.branches.find((b) => b.isHead)
    if (!cur?.upstream || cur.upstreamGone || typeof cur.ahead !== 'number') return 0
    return Math.max(0, entries.length - cur.ahead)
  }, [tab.refs, entries.length])

  const problem =
    opState !== 'none'
      ? 'Another operation is in progress. Finish or abort it first.'
      : dirty
        ? 'Commit or stash your changes first.'
        : (globalIssues[0]?.message ?? null)
  const blockedReason = problem ?? (issues.length ? 'Fix the problems above first.' : null)
  const canStart = !blockedReason && !running
  const kept = resultCount(entries)

  // Latest state for stable callbacks.
  const latest = useRef({ entries, groupInfo, selectedSha })
  latest.current = { entries, groupInfo, selectedSha }

  useEffect(() => {
    listRef.current?.focus({ preventScroll: true })
  }, [])

  // Keep the selected row visible when it moves or the selection changes.
  useEffect(() => {
    itemEls.current.get(selectedSha)?.scrollIntoView({ block: 'nearest' })
  }, [selectedSha, entries])

  // Disarm the drag handle when the pointer is released anywhere.
  useEffect(() => {
    if (armed === null) return
    const up = () => setArmed(null)
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [armed])

  // ── Mutations ──

  const changeAction = useCallback((index: number, action: RebaseAction) => {
    setEntries((prev) => setAction(prev, index, action))
  }, [])

  const changeMessage = useCallback((index: number, message: string) => {
    setEntries((prev) => setMessage(prev, index, message))
  }, [])

  const changeGroupMessage = useCallback((head: number, message: string | null) => {
    setEntries((prev) => {
      const gi = computeGroups(prev)
      const g = gi.groupOf[head] >= 0 ? gi.groups[gi.groupOf[head]] : null
      return g ? setGroupMessage(prev, g, message) : prev
    })
  }, [])

  const move = useCallback((from: number, to: number) => {
    setEntries((prev) => moveEntry(prev, from, to))
  }, [])

  // The selection also lives in a ref updated eagerly, so several key presses handled before
  // React re-renders (key repeat, scripted input) act on the right commit.
  const selRef = useRef(selectedSha)
  selRef.current = selectedSha
  const select = useCallback((sha: string) => {
    selRef.current = sha
    setSelectedSha(sha)
  }, [])

  /** Apply an edit to the selected commit, looked up by sha in the latest entries. */
  const editSelected = useCallback((fn: (list: RebaseEntry[], index: number) => RebaseEntry[]) => {
    const sha = selRef.current
    setEntries((prev) => {
      const i = prev.findIndex((x) => x.commit.sha === sha)
      return i < 0 ? prev : fn(prev, i)
    })
  }, [])

  const openActionMenu = useCallback(
    (el: HTMLElement, index: number) => {
      const { entries: list } = latest.current
      const e = list[index]
      if (!e) return
      const hasOlderKept = list.slice(0, index).some((x) => x.action !== 'drop')
      const items: MenuItem[] = REBASE_ACTIONS.map((a) => ({
        label: a.label,
        shortcut: a.key.toUpperCase(),
        checked: e.action === a.action,
        disabled: isMeld(a.action) && !hasOlderKept,
        onClick: () => changeAction(index, a.action)
      }))
      showMenuBelow(el, items)
    },
    [changeAction]
  )

  // ── Drag & drop (display space) ──
  // The drag source / drop position live in a ref too, so dragover/drop handlers never see a
  // stale render (events can arrive before React re-rendered after dragstart).
  const drag = useRef<{ from: number | null; at: number | null }>({ from: null, at: null })

  const onDragStart = useCallback((e: React.DragEvent, index: number) => {
    e.dataTransfer.setData(ROW_DRAG_MIME, String(index))
    e.dataTransfer.effectAllowed = 'move'
    drag.current = { from: index, at: null }
    setDragging(index)
    select(latest.current.entries[index]?.commit.sha ?? '')
  }, [select])

  const onDragOverItem = useCallback((e: React.DragEvent, displayIndex: number) => {
    if (drag.current.from === null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const insertBefore = e.clientY < r.top + r.height / 2 ? displayIndex : displayIndex + 1
    drag.current.at = insertBefore
    setDropAt((cur) => (cur === insertBefore ? cur : insertBefore))
  }, [])

  const endDrag = useCallback(() => {
    drag.current = { from: null, at: null }
    setDragging(null)
    setDropAt(null)
    setArmed(null)
  }, [])

  const onDrop = (e: React.DragEvent) => {
    const { from, at } = drag.current
    if (from === null || at === null) return endDrag()
    e.preventDefault()
    const to = dropTargetTodoIndex(latest.current.entries.length, from, at)
    if (to !== from) move(from, to)
    endDrag()
  }

  // ── Keyboard ──

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isMod(e) && e.key === 'Enter') {
      e.preventDefault()
      void start()
      return
    }
    const target = e.target as HTMLElement
    if (isEditableTarget(target)) {
      if (e.key === 'Escape') {
        e.preventDefault()
        target.blur()
        listRef.current?.focus({ preventScroll: true })
      }
      return
    }
    if (e.metaKey || e.ctrlKey) return
    // A context menu handles its own arrow/enter keys.
    if (document.querySelector('.ui-menu')) return
    if (e.key === 'Escape' && !e.altKey && !e.shiftKey) {
      if (document.querySelector('.ui-backdrop')) return
      e.preventDefault()
      void cancel()
      return
    }
    const list = latest.current.entries
    const count = list.length
    const idx = list.findIndex((x) => x.commit.sha === selRef.current)
    const d = idx >= 0 ? toDisplayIndex(count, idx) : -1
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowDown': {
        e.preventDefault()
        const dir = e.key === 'ArrowUp' ? -1 : 1
        if (e.altKey) {
          // Up in the display = newer = later in the todo.
          if (idx >= 0) editSelected((l, i) => moveEntry(l, i, i - dir))
          return
        }
        const nd = d < 0 ? 0 : Math.max(0, Math.min(count - 1, d + dir))
        select(list[toDisplayIndex(count, nd)].commit.sha)
        return
      }
      case 'Home':
      case 'End': {
        e.preventDefault()
        const nd = e.key === 'Home' ? 0 : count - 1
        select(list[toDisplayIndex(count, nd)].commit.sha)
        return
      }
      case 'Enter': {
        if (idx < 0) return
        e.preventDefault()
        const el = itemEls.current.get(selRef.current)?.querySelector<HTMLTextAreaElement>('textarea')
        el?.focus()
        return
      }
    }
    if (e.altKey || e.shiftKey) return
    const action = actionForKey(e.key)
    if (action && idx >= 0) {
      e.preventDefault()
      editSelected((l, i) => setAction(l, i, action))
    }
  }

  // ── Footer actions ──

  const reset = () => {
    setEntries(initialEntries(commits))
  }

  const cancel = async () => {
    if (running) return
    if (modified) {
      const ok = await confirm({
        title: 'Discard rebase plan?',
        message: 'Your changes to the commit list are lost. The branch is not modified.',
        confirmLabel: 'Discard',
        danger: true
      })
      if (!ok) return
    }
    keepPlan(plan, null)
    showGraph(repo)
  }
  useEffect(() => {
    if (closeRef) closeRef.current = () => void cancel()
  })

  const confirming = useRef(false)
  const start = async () => {
    if (!canStart) {
      if (blockedReason && !running) toast.warning(blockedReason)
      return
    }
    if (confirming.current) return
    confirming.current = true
    let opts: { flattenMerges?: boolean } | null
    try {
      opts = await confirmRebaseOptions(mergeCount)
    } finally {
      confirming.current = false
    }
    if (!opts) return
    const todo = buildTodo(entries)
    const store = useApp.getState()
    const busyKey = `rebase:${repo}`
    setRunning(true)
    store.setBusy(busyKey, 'Rebasing…')
    let res: OperationResult | undefined
    try {
      res = await api.interactiveRebase(repo, base, todo, opts)
    } catch (err) {
      toast.error(err)
    } finally {
      useApp.getState().setBusy(busyKey, null)
    }
    const note: Note = {}
    const ok = handleOperationResult(repo, res, 'Rebase completed', note)
    await useApp.getState().refresh(repo)
    if (ok || (res && res.state !== 'none')) keepPlan(plan, null)
    if (ok) {
      pushUndo(repo, res?.moved, note)
      showGraph(repo)
    } else if (res && res.state !== 'none') {
      // Stopped on conflicts or at an "edit" commit: the operation banner takes over.
      showGraph(repo)
    } else {
      setRunning(false)
    }
  }

  // ── Render ──

  const displayEntries = useMemo(() => entries.map((_, d) => toDisplayIndex(entries.length, d)), [entries])

  return (
    <div className="rb-editor">
      {mergeCount > 0 && (
        <div className="rb-notice" role="alert">
          <AlertTriangle size={14} />
          <span>{mergeMessage(mergeCount)}</span>
        </div>
      )}

      <div
        ref={listRef}
        className={`rb-list${dragging !== null ? ' rb-list-dragging' : ''}`}
        tabIndex={0}
        role="listbox"
        aria-label="Commits to rebase, newest first"
        aria-activedescendant={selectedSha ? `rb-row-${selectedSha}` : undefined}
        onKeyDown={onKeyDown}
        onDragOver={(e) => {
          if (drag.current.from !== null) e.preventDefault()
        }}
        onDrop={onDrop}
      >
        {displayEntries.map((todoIndex, d) => {
          const entry = entries[todoIndex]
          const sha = entry.commit.sha
          const target = groupInfo.targetOf[todoIndex]
          const gIdx = groupInfo.groupOf[todoIndex]
          const group = gIdx >= 0 ? groupInfo.groups[gIdx] : null
          const isHeadOfSquash = !!group && group.head === todoIndex && group.squashMembers.length > 0
          return (
            <RebaseRow
              key={sha}
              entry={entry}
              todoIndex={todoIndex}
              displayIndex={d}
              selected={sha === selectedSha}
              armed={armed === todoIndex}
              isDragging={dragging === todoIndex}
              dropBefore={dropAt === d && dragging !== null}
              dropAfter={dropAt === n && d === n - 1 && dragging !== null}
              meldTarget={target !== null && isMeld(entry.action) ? entries[target].commit : null}
              error={issueByIndex.get(todoIndex)}
              groupMessage={isHeadOfSquash ? groupMessage(entries, group!) : null}
              groupCustom={isHeadOfSquash ? customGroupMessage(entries, group!) !== undefined : false}
              groupSize={isHeadOfSquash ? group!.members.length + 1 : 0}
              disabled={running}
              itemRef={itemRefFor(sha)}
              onSelect={select}
              onOpenMenu={openActionMenu}
              onMessage={changeMessage}
              onGroupMessage={changeGroupMessage}
              onArm={setArmed}
              onDragStart={onDragStart}
              onDragOverItem={onDragOverItem}
              onDragEnd={endDrag}
            />
          )
        })}
      </div>

      <footer className="rb-footer">
        {problem ? (
          <span className="rb-note rb-note-error" role="alert">
            <AlertTriangle size={14} /> {problem}
          </span>
        ) : (
          pushedCount > 0 && (
            <span className="rb-note" data-tip="Pushing them again needs a force push">
              <AlertTriangle size={14} /> Rewrites {pluralize(pushedCount, 'pushed commit')}
            </span>
          )
        )}
        <span className="rb-spacer" />
        {modified && (
          <Button variant="ghost" disabled={running} onClick={reset}>
            Reset
          </Button>
        )}
        <Button variant="ghost" disabled={running} onClick={() => void cancel()}>
          Cancel
        </Button>
        <Button
          variant="primary"
          loading={running}
          disabled={!canStart}
          data-tip={blockedReason ?? `Rewrite the branch (${isMac ? '⌘' : 'Ctrl+'}Enter)`}
          onClick={() => void start()}
        >
          {kept === n ? 'Rebase' : `Rebase to ${pluralize(kept, 'commit')}`}
        </Button>
      </footer>
    </div>
  )
}

/** Undo = move the branch back to where it was before the rebase (redo = forward again). */
function pushUndo(repo: string, moved: OperationResult['moved'], note: Note): void {
  if (!moved) return
  const { from: before, to: after, branch } = moved
  const ensureClean = () => {
    if (isDirty(tabOf(repo))) throw new Error('Commit or stash your changes before undoing or redoing the rebase.')
  }
  record(repo, {
    label: 'Interactive rebase',
    head: { sha: after, branch },
    undo: async (at) => {
      ensureClean()
      await api.reset(repo, before, 'hard', at)
      await useApp.getState().refresh(repo)
    },
    redo: async (at) => {
      ensureClean()
      await api.reset(repo, after, 'hard', at)
      await useApp.getState().refresh(repo)
    }
  }, note)
}

// ── Row ────────────────────────────────────────────────────────────────────

interface RowProps {
  entry: RebaseEntry
  todoIndex: number
  displayIndex: number
  selected: boolean
  armed: boolean
  isDragging: boolean
  dropBefore: boolean
  dropAfter: boolean
  meldTarget: Commit | null
  error?: string
  /** Combined message editor (only on the head of a group with squash members). */
  groupMessage: string | null
  groupCustom: boolean
  groupSize: number
  disabled: boolean
  itemRef(el: HTMLDivElement | null): void
  onSelect(sha: string): void
  onOpenMenu(el: HTMLElement, index: number): void
  onMessage(index: number, message: string): void
  onGroupMessage(head: number, message: string | null): void
  onArm(index: number | null): void
  onDragStart(e: React.DragEvent, index: number): void
  onDragOverItem(e: React.DragEvent, displayIndex: number): void
  onDragEnd(): void
}

const RebaseRow = memo(function RebaseRow(p: RowProps) {
  const { entry, todoIndex, displayIndex } = p
  const { commit, action } = entry
  const info = ACTION_INFO[action]

  const cls = [
    'rb-item',
    `rb-item-${action}`,
    p.selected ? 'rb-selected' : '',
    p.isDragging ? 'rb-dragging' : '',
    p.dropBefore ? 'rb-drop-before' : '',
    p.dropAfter ? 'rb-drop-after' : '',
    p.error ? 'rb-invalid' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      ref={p.itemRef}
      id={`rb-row-${commit.sha}`}
      role="option"
      aria-selected={p.selected}
      className={cls}
      draggable={p.armed && !p.disabled}
      onDragStart={(e) => p.onDragStart(e, todoIndex)}
      onDragOver={(e) => p.onDragOverItem(e, displayIndex)}
      onDragEnd={p.onDragEnd}
      onMouseDown={() => p.onSelect(commit.sha)}
    >
      <div className="rb-row">
        <span
          className="rb-handle"
          role="img"
          aria-label="Drag to reorder"
          data-tip="Drag to reorder"
          onPointerDown={(e) => {
            if (e.button === 0 && !p.disabled) p.onArm(todoIndex)
          }}
        >
          <GripVertical size={14} />
        </span>
        <button
          type="button"
          className={`rb-action rb-action-${action}`}
          disabled={p.disabled}
          data-tip={`${info.label}\n${info.description} (${info.key.toUpperCase()})`}
          onClick={(e) => p.onOpenMenu(e.currentTarget, todoIndex)}
        >
          <span className="rb-action-label">{info.label}</span>
          <ChevronDown size={11} />
        </button>
        <span className="rb-subject" data-tip={`${commit.subject}${commit.body ? `\n\n${commit.body}` : ''}\n\n${commit.authorName}, ${absoluteTime(commit.authorDate)}`}>
          {action === 'reword' && entry.message ? firstLineOf(entry.message) : commit.subject}
        </span>
        {isMeld(action) && p.meldTarget && <span className="rb-meld-hint">into {shortSha(p.meldTarget.sha)}</span>}
        <span className="rb-sha">{shortSha(commit.sha)}</span>
      </div>

      {action === 'reword' && (
        <MessageEditor
          label="New message"
          value={entry.message ?? ''}
          disabled={p.disabled}
          onChange={(v) => p.onMessage(todoIndex, v)}
        />
      )}

      {p.groupMessage !== null && (
        <MessageEditor
          label={`Message for the ${p.groupSize} commits together`}
          value={p.groupMessage}
          disabled={p.disabled}
          onChange={(v) => p.onGroupMessage(todoIndex, v)}
          onReset={p.groupCustom ? () => p.onGroupMessage(todoIndex, null) : undefined}
        />
      )}

      {p.error && (
        <div className="rb-row-error" role="alert">
          <AlertTriangle size={12} /> {p.error}
        </div>
      )}
    </div>
  )
})

function firstLineOf(s: string): string {
  const t = s.trimStart()
  const i = t.indexOf('\n')
  return i >= 0 ? t.slice(0, i) : t
}

function MessageEditor({
  label,
  value,
  disabled,
  onChange,
  onReset
}: {
  label: string
  value: string
  disabled: boolean
  onChange(v: string): void
  onReset?: () => void
}) {
  const lines = value.split('\n').length
  const rows = Math.max(2, Math.min(12, lines + 1))
  const summary = value.split('\n')[0] ?? ''
  return (
    <div className="rb-msg">
      <div className="rb-msg-head">
        <span className="rb-msg-label">{label}</span>
        {summary.length > 72 && (
          <span className="rb-msg-count" data-tip="Keep the first line within 72 characters">
            {summary.length}
          </span>
        )}
        {onReset && (
          <button type="button" className="ui-link rb-msg-reset" onClick={onReset}>
            Start over
          </button>
        )}
      </div>
      <textarea
        className="ui-input ui-mono rb-msg-input"
        value={value}
        rows={rows}
        spellCheck
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
      />
    </div>
  )
}
