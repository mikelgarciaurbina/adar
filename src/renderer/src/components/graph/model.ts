// Pure view-model helpers for the commit graph: display rows (WIP / stash pseudo
// rows layered on top of the lane layout), ref pills, WIP counters, selection keys,
// keyboard navigation and ancestry checks. No React, no store — unit tested.

import { commitDay, pluralize } from '@renderer/lib/format'
import { remoteBranchName } from '@renderer/lib/refs'
import type { Selection } from '@renderer/store/appStore'
import type { Commit, Ref, RefsResult, WorkingStatus, WorktreeHead } from '@shared/types'
import { WIP_KEY, stashKey, type DisplayModel, type DisplayRow } from '../../../../../packages/git-graph/display'
export * from '../../../../../packages/git-graph/display'

// ── Selection & navigation ─────────────────────────────────────────────────

export function selectionKey(sel: Selection): string | null {
  switch (sel.kind) {
    case 'wip':
      return WIP_KEY
    case 'commit':
      return sel.sha
    case 'stash':
      return stashKey(sel.sha)
    default:
      return null
  }
}

export function rowSelection(row: DisplayRow): Selection {
  switch (row.kind) {
    case 'wip':
      return { kind: 'wip' }
    case 'stash':
      return { kind: 'stash', index: row.stash.index, sha: row.stash.sha }
    default:
      return { kind: 'commit', sha: row.commit.sha }
  }
}

/** Display index of a selection; falls back to a sha-prefix scan for abbreviated shas. */
export function findSelectionIndex(model: DisplayModel, sel: Selection): number {
  const key = selectionKey(sel)
  if (!key) return -1
  const idx = model.index.get(key)
  if (idx !== undefined) return idx
  if (sel.kind === 'commit' && sel.sha.length >= 4 && sel.sha.length < 40) {
    for (let i = 0; i < model.rows.length; i++) {
      const r = model.rows[i]
      if (r.kind === 'commit' && r.commit.sha.startsWith(sel.sha)) return i
    }
  }
  return -1
}

export type NavKey = 'ArrowDown' | 'ArrowUp' | 'Home' | 'End' | 'PageDown' | 'PageUp'

/** New row index after a navigation key, or null when the key is not a navigation key / nothing to do. */
export function navigate(current: number, key: string, count: number, pageRows: number): number | null {
  if (count <= 0) return null
  const last = count - 1
  const page = Math.max(1, pageRows)
  let next: number
  switch (key) {
    case 'ArrowDown':
      next = current < 0 ? 0 : current + 1
      break
    case 'ArrowUp':
      next = current < 0 ? 0 : current - 1
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = last
      break
    case 'PageDown':
      next = current < 0 ? 0 : current + page
      break
    case 'PageUp':
      next = current < 0 ? 0 : current - page
      break
    default:
      return null
  }
  return Math.max(0, Math.min(last, next))
}

/** First commit row at or after `from` walking in `dir` (±1); -1 when there is none. */
export function nearestCommitRow(rows: readonly DisplayRow[], from: number, dir: 1 | -1): number {
  for (let i = from; i >= 0 && i < rows.length; i += dir) if (rows[i].kind === 'commit') return i
  return -1
}

/** True when `ancestor` is reachable from `descendant` through loaded commits (inclusive). */
export function isAncestor(commits: readonly Commit[], ancestor: string, descendant: string): boolean {
  if (ancestor === descendant) return true
  const bySha = new Map<string, Commit>()
  for (const c of commits) bySha.set(c.sha, c)
  if (!bySha.has(ancestor)) return false
  const seen = new Set<string>([descendant])
  const stack = [descendant]
  while (stack.length) {
    const sha = stack.pop()!
    const c = bySha.get(sha)
    if (!c) continue
    for (const p of c.parents) {
      if (p === ancestor) return true
      if (!seen.has(p)) {
        seen.add(p)
        stack.push(p)
      }
    }
  }
  return false
}

/** Commits of a multi-selection ordered oldest first (the order to cherry-pick them). */
export function oldestFirst(commits: readonly Commit[], shas: readonly string[]): Commit[] {
  const wanted = new Set(shas)
  const out: Commit[] = []
  for (let i = commits.length - 1; i >= 0; i--) if (wanted.has(commits[i].sha)) out.push(commits[i])
  return out
}

// ── WIP ────────────────────────────────────────────────────────────────────

export interface WipCounts {
  modified: number
  added: number
  deleted: number
  conflicts: number
}

export function hasWorkingChanges(status: WorkingStatus | null | undefined): boolean {
  return !!status && (status.staged.length > 0 || status.unstaged.length > 0 || status.conflicted.length > 0)
}

/** Per-file counters for the WIP row (a file staged and modified again counts once). */
export function wipCounts(status: WorkingStatus | null | undefined): WipCounts {
  const out: WipCounts = { modified: 0, added: 0, deleted: 0, conflicts: 0 }
  if (!status) return out
  const conflicted = new Set(status.conflicted.map((c) => c.path))
  const kinds = new Map<string, 'added' | 'deleted' | 'modified'>()
  const visit = (path: string, st: string) => {
    if (conflicted.has(path) || st === 'conflicted') return
    const kind = st === 'added' || st === 'untracked' ? 'added' : st === 'deleted' ? 'deleted' : 'modified'
    const prev = kinds.get(path)
    if (!prev || prev === 'modified') kinds.set(path, kind)
  }
  for (const f of status.staged) visit(f.path, f.status)
  for (const f of status.unstaged) visit(f.path, f.status)
  for (const k of kinds.values()) out[k] += 1
  out.conflicts = conflicted.size
  return out
}

/**
 * Going down the graph, where the date is written: a period that starts (today, yesterday, this week, a year: 'next', or
 * 'first' at the top) and any other commit of another day than the one above ('again').
 */
export function dayStarts(rows: readonly DisplayRow[], now: number): Map<string, 'first' | 'next' | 'again'> {
  const out = new Map<string, 'first' | 'next' | 'again'>()
  let last = -1
  let above = ''
  for (const row of rows) {
    if (row.kind !== 'commit') continue
    const { group } = commitDay(row.commit.authorDate, now)
    const here = new Date(row.commit.authorDate * 1000).toDateString()
    if (group > last) out.set(row.key, out.size ? 'next' : 'first')
    else if (here !== above) out.set(row.key, 'again')
    last = Math.max(last, group)
    above = here
  }
  return out
}

/** The row's name; none at all happens during a merge whose resolution left nothing to commit but the merge. */
export function wipTitle({ modified, added, deleted, conflicts }: WipCounts): string {
  const n = modified + added + deleted + conflicts
  return n ? pluralize(n, 'uncommitted change') : 'Merge to finish'
}

export interface LabelMove {
  name: string
  from: number
  to: number
}

/** Remote branches that went up to a commit already in the graph, as a push does; none when many move at once. */
export function remoteMoves(prev: RefsResult | null, next: RefsResult | null, index: ReadonlyMap<string, number>): LabelMove[] {
  if (!prev || !next || prev === next) return []
  const was = new Map(prev.remotes.map((r) => [r.fullName, r.sha]))
  const out: LabelMove[] = []
  for (const r of next.remotes) {
    const from = index.get(was.get(r.fullName) ?? '')
    const to = index.get(r.sha)
    if (!r.isSymbolic && from !== undefined && to !== undefined && to < from) out.push({ name: r.name, from, to })
  }
  return out.length <= 3 ? out : []
}

// ── Ref pills ──────────────────────────────────────────────────────────────

export interface Pill {
  key: string
  /** 'worktree': another worktree's detached HEAD. */
  kind: 'branch' | 'remote' | 'tag' | 'detached' | 'worktree'
  /** Primary ref (the local branch for merged local+remote pills). Synthetic for 'detached' and 'worktree'. */
  ref: Ref
  /** Remote branches with the same name at the same commit, merged into a local pill. */
  remotes: Ref[]
  label: string
  /** Quieter words after the label: the worktree a 'worktree' pill's HEAD is in. */
  sub?: string
  /** The worktree of a 'worktree' pill. */
  worktree?: WorktreeHead
  isHead: boolean
}

export interface PillOptions {
  hidden: ReadonlySet<string>
  showRemotes: boolean
  showTags: boolean
}

/**
 * Pills per commit sha: checked-out branch first, then local branches (merged with
 * same-named remote branches at the same commit), other worktrees' detached HEADs,
 * remote-only branches, then tags.
 */
export function buildPillMap(refs: RefsResult | null, opts: PillOptions): Map<string, Pill[]> {
  const map = new Map<string, Pill[]>()
  if (!refs) return map
  const push = (sha: string, pill: Pill) => {
    const list = map.get(sha)
    if (list) list.push(pill)
    else map.set(sha, [pill])
  }
  const visibleRemotes = opts.showRemotes ? refs.remotes.filter((r) => !r.isSymbolic && !opts.hidden.has(r.fullName)) : []
  const remotesBySha = new Map<string, Ref[]>()
  for (const r of visibleRemotes) {
    const list = remotesBySha.get(r.sha)
    if (list) list.push(r)
    else remotesBySha.set(r.sha, [r])
  }
  const consumed = new Set<string>()

  const locals = refs.branches.filter((b) => !opts.hidden.has(b.fullName))
  locals.sort((a, b) => (a.isHead === b.isHead ? 0 : a.isHead ? -1 : 1))
  if (refs.head.detached && refs.head.sha) {
    const sha = refs.head.sha
    push(sha, {
      key: 'HEAD',
      kind: 'detached',
      ref: { name: 'HEAD', fullName: 'HEAD', type: 'branch', sha, isHead: true },
      remotes: [],
      label: 'HEAD',
      isHead: true
    })
  }
  for (const b of locals) {
    const remotes = (remotesBySha.get(b.sha) ?? []).filter((r) => !consumed.has(r.fullName) && remoteBranchName(r) === b.name)
    // Prefer the configured upstream first in the merged list.
    remotes.sort((x, y) => (x.name === b.upstream ? -1 : y.name === b.upstream ? 1 : 0))
    for (const r of remotes) consumed.add(r.fullName)
    push(b.sha, { key: b.fullName, kind: 'branch', ref: b, remotes, label: b.name, isHead: !!b.isHead })
  }
  for (const w of refs.worktreeHeads ?? []) {
    const key = `worktree:${w.path}`
    const ref: Ref = { name: 'HEAD', fullName: key, type: 'branch', sha: w.sha, isHead: false }
    push(w.sha, { key, kind: 'worktree', ref, remotes: [], label: 'HEAD', sub: w.name, worktree: w, isHead: false })
  }
  for (const r of visibleRemotes) {
    if (consumed.has(r.fullName)) continue
    push(r.sha, { key: r.fullName, kind: 'remote', ref: r, remotes: [], label: r.name, isHead: false })
  }
  if (opts.showTags) {
    for (const t of refs.tags) {
      if (opts.hidden.has(t.fullName)) continue
      push(t.sha, { key: t.fullName, kind: 'tag', ref: t, remotes: [], label: t.name, isHead: false })
    }
  }
  return map
}

/** Tooltip text for a pill. */
export function pillTitle(p: Pill): string {
  switch (p.kind) {
    case 'detached':
      return `HEAD (detached) at ${p.ref.sha.slice(0, 7)}`
    case 'worktree': {
      const w = p.worktree
      const where = w ? `${w.path}${w.missing ? ' (its folder is gone)' : ''}` : ''
      return `HEAD of the worktree ${p.sub ?? ''}, detached at ${p.ref.sha.slice(0, 7)} (no branch)\n${where}`.trimEnd()
    }
    case 'tag':
      return `Tag ${p.ref.name}${p.ref.tagMessage ? ` — ${p.ref.tagMessage}` : ''}`
    case 'remote':
      return `Remote branch ${p.ref.name}`
    default: {
      const parts = [`${p.isHead ? 'Checked out: ' : 'Local branch '}${p.ref.name}`]
      if (p.ref.worktree) parts.push(`checked out in the worktree ${p.ref.worktree}`)
      if (p.remotes.length) parts.push(`also ${p.remotes.map((r) => r.name).join(', ')}`)
      if (p.ref.upstream && !p.remotes.some((r) => r.name === p.ref.upstream)) {
        const ab = [p.ref.ahead ? `${p.ref.ahead} ahead` : '', p.ref.behind ? `${p.ref.behind} behind` : ''].filter(Boolean).join(', ')
        parts.push(`tracking ${p.ref.upstream}${p.ref.upstreamGone ? ' (gone)' : ab ? ` (${ab})` : ''}`)
      }
      return parts.join(' · ')
    }
  }
}

/** A pill's words as one line (labels of the "+N" badge). */
export function pillText(p: Pill): string {
  return p.sub ? `${p.label} · ${p.sub}` : p.label
}

// ── Commits in no branch ───────────────────────────────────────────────────

/**
 * How many of the loose commits a detached HEAD at `sha` leads to, leaving out the ones the HEADs at
 * `others` lead to as well: what only that HEAD keeps (and a branch there would keep).
 */
export function looseFrom(
  commits: readonly Pick<Commit, 'sha' | 'parents'>[],
  loose: ReadonlySet<string>,
  sha: string,
  others: readonly string[] = []
): number {
  if (!loose.has(sha)) return 0
  const bySha = new Map(commits.map((c) => [c.sha, c]))
  const walk = (from: readonly string[], skip: ReadonlySet<string>): Set<string> => {
    const seen = new Set<string>()
    const todo = [...from]
    while (todo.length) {
      const at = todo.pop() as string
      if (seen.has(at) || skip.has(at) || !loose.has(at)) continue
      seen.add(at)
      for (const p of bySha.get(at)?.parents ?? []) todo.push(p)
    }
    return seen
  }
  return walk([sha], walk(others, new Set())).size
}

/** Local branches at a commit that are visible (used for double-click checkout). */
export function localBranchesIn(pills: readonly Pill[] | undefined): Ref[] {
  return (pills ?? []).filter((p) => p.kind === 'branch').map((p) => p.ref)
}

/** Literal, case-insensitive highlight ranges of `query` inside `text`. */
export function highlightRanges(text: string, query: string): Array<[number, number]> {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const t = text.toLowerCase()
  const out: Array<[number, number]> = []
  let from = 0
  while (from <= t.length - q.length) {
    const i = t.indexOf(q, from)
    if (i < 0) break
    out.push([i, i + q.length])
    from = i + q.length
  }
  return out
}
