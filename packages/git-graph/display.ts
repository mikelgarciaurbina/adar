import type { Commit, RefsResult, Stash } from '../core'
import type { Edge, GraphLayout, LayoutRow } from './index'

// ── Display rows ───────────────────────────────────────────────────────────

/** Colour index used for stash connectors (rendered neutral). */
export const NEUTRAL_COLOR = -1
export const WIP_KEY = 'wip'

export function stashKey(sha: string): string {
  return `stash:${sha}`
}

interface RowBase {
  /** Stable identity: 'wip', 'stash:<sha>' or the commit sha. */
  key: string
  lane: number
  color: number
  edges: readonly Edge[]
}

export interface WipRow extends RowBase {
  kind: 'wip'
}
export interface StashRow extends RowBase {
  kind: 'stash'
  stash: Stash
}
export interface CommitRow extends RowBase {
  kind: 'commit'
  commit: Commit
  isMerge: boolean
}
export type DisplayRow = WipRow | StashRow | CommitRow

export interface DisplayModel {
  rows: DisplayRow[]
  maxLanes: number
  /** row key → display index */
  index: Map<string, number>
}

export interface DisplayInput {
  commits: readonly Commit[]
  layout: GraphLayout
  /** Commit HEAD points at (null when unborn). */
  headSha: string | null
  /** Show the row of uncommitted changes at the top. */
  showWip: boolean
  /** Stashes to draw (already filtered by settings). */
  stashes: readonly Stash[]
  /** Cache of untouched commit rows so their identity survives rebuilds (memoised rendering). */
  cache?: WeakMap<LayoutRow, CommitRow>
}

function commitRow(lr: LayoutRow, commit: Commit, edges: readonly Edge[] = lr.edges): CommitRow {
  return { kind: 'commit', key: commit.sha, lane: lr.lane, color: lr.color, edges, commit, isMerge: commit.parents.length > 1 }
}

/** Lanes touched anywhere in a row (node, lines, curve endpoints). */
function touchedLanes(row: { lane: number; edges: readonly Edge[] }, into: Set<number>): void {
  into.add(row.lane)
  for (const e of row.edges) {
    into.add(e.from)
    into.add(e.to)
  }
}

/** Lanes with a line arriving at the top of a layout row. */
function topLanesOf(edges: readonly Edge[]): Set<number> {
  const s = new Set<number>()
  for (const e of edges) if (e.type === 'pass' || e.type === 'in') s.add(e.from)
  return s
}

/**
 * Lane for the WIP connector: HEAD's own lane (GitKraken puts the WIP node right
 * above HEAD) unless a commit row between the top and HEAD already uses it, in
 * which case the first lane that is free all the way down to HEAD.
 */
function wipLaneFor(layout: GraphLayout, headIdx: number): number {
  const busy = new Set<number>()
  for (let r = 0; r < headIdx; r++) touchedLanes(layout.rows[r], busy)
  for (const l of topLanesOf(layout.rows[headIdx].edges)) busy.add(l)
  const headLane = layout.rows[headIdx].lane
  if (!busy.has(headLane)) return headLane
  let lane = 0
  while (busy.has(lane)) lane++
  return lane
}

/**
 * Build the rows the graph renders: an optional WIP row on top, stash pseudo-rows
 * right above their base commit and every commit row. WIP / stash connectors are
 * dashed and routed through lanes that are free in the rows they cross, so adding
 * them never re-flows the commit layout. The WIP lane is chosen first (HEAD's lane
 * when possible); stash rows between the WIP row and HEAD branch off to the side.
 */
export function buildDisplayRows(input: DisplayInput): DisplayModel {
  const { commits, layout, headSha, showWip, cache } = input
  const rows: DisplayRow[] = []
  let maxLanes = layout.maxLanes
  const n = Math.min(commits.length, layout.rows.length)

  const stashByBase = new Map<string, Stash[]>()
  for (const s of input.stashes) {
    const list = stashByBase.get(s.baseSha)
    if (list) list.push(s)
    else stashByBase.set(s.baseSha, [s])
  }
  for (const list of stashByBase.values()) list.sort((a, b) => a.index - b.index)

  // HEAD's position among the commits and the WIP connector lane.
  let headCommitIdx = -1
  if (showWip && headSha) {
    for (let i = 0; i < n; i++) {
      if (commits[i].sha === headSha) {
        headCommitIdx = i
        break
      }
    }
  }
  const wipLane = headCommitIdx >= 0 ? wipLaneFor(layout, headCommitIdx) : 0

  if (showWip) rows.push({ kind: 'wip', key: WIP_KEY, lane: wipLane, color: 0, edges: [] })

  let headIndex = -1
  for (let i = 0; i < n; i++) {
    const commit = commits[i]
    const lr = layout.rows[i]
    const group = stashByBase.size ? stashByBase.get(commit.sha) : undefined
    if (group) {
      // Lines crossing the gap above the base commit pass through the stash rows.
      const gap: Edge[] = []
      const used = new Set<number>()
      for (const e of lr.edges) {
        if (e.type === 'pass' || e.type === 'in') {
          gap.push({ type: 'pass', from: e.from, to: e.from, color: e.color, dashed: e.dashed })
          used.add(e.from)
        }
      }
      // Stash rows above (or right on top of) HEAD sit under the WIP connector.
      if (headCommitIdx >= 0 && i <= headCommitIdx) used.add(wipLane)
      // Stashes always branch off to the side (never inline, where they would read
      // as a newer commit of the branch): first free lanes right of the base commit.
      used.add(lr.lane)
      const stashLanes: number[] = []
      let cand = lr.lane + 1
      for (let j = 0; j < group.length; j++) {
        while (used.has(cand)) cand++
        stashLanes.push(cand)
        used.add(cand)
      }
      for (let j = 0; j < group.length; j++) {
        const lane = stashLanes[j]
        const edges: Edge[] = gap.slice()
        for (let k = 0; k < j; k++) edges.push({ type: 'pass', from: stashLanes[k], to: stashLanes[k], color: NEUTRAL_COLOR, dashed: true })
        edges.push({ type: 'out', from: lane, to: lane, color: NEUTRAL_COLOR, dashed: true })
        rows.push({ kind: 'stash', key: stashKey(group[j].sha), lane, color: NEUTRAL_COLOR, edges, stash: group[j] })
        if (lane + 1 > maxLanes) maxLanes = lane + 1
      }
      const edges: Edge[] = lr.edges.slice()
      for (const lane of stashLanes) edges.push({ type: 'in', from: lane, to: lr.lane, color: NEUTRAL_COLOR, dashed: true })
      rows.push(commitRow(lr, commit, edges))
    } else {
      let row = cache?.get(lr)
      if (!row || row.commit !== commit) {
        row = commitRow(lr, commit)
        cache?.set(lr, row)
      }
      rows.push(row)
    }
    if (i === headCommitIdx) headIndex = rows.length - 1
  }

  if (showWip && headIndex > 0) {
    const head = rows[headIndex]
    const lane = wipLane
    const dash = (e: Omit<Edge, 'color' | 'dashed'>): Edge => ({ ...e, color: head.color, dashed: true })
    rows[0] = { kind: 'wip', key: WIP_KEY, lane, color: head.color, edges: [dash({ type: 'out', from: lane, to: lane })] }
    for (let r = 1; r < headIndex; r++) {
      const row = rows[r]
      rows[r] = { ...row, edges: [...row.edges, dash({ type: 'pass', from: lane, to: lane })] } as DisplayRow
    }
    rows[headIndex] = { ...head, edges: [...head.edges, dash({ type: 'in', from: lane, to: head.lane })] } as DisplayRow
    if (lane + 1 > maxLanes) maxLanes = lane + 1
  }

  const index = new Map<string, number>()
  for (let i = 0; i < rows.length; i++) index.set(rows[i].key, i)
  return { rows, maxLanes: Math.max(maxLanes, rows.length ? 1 : 0), index }
}

/**
 * Lanes needed to draw rows `from`..`to` (inclusive, clamped): highest lane any of
 * them touches (node, lines, curve ends) + 1; 0 for an empty range.
 */
/**
 * Colour index of the commit HEAD and each branch (local or remote) point at, for those whose tip is in
 * the graph: the left panel draws its branch dots in these colours.
 */
export function branchTipColors(rows: readonly DisplayRow[], refs: RefsResult | null): Map<string, number> {
  const out = new Map<string, number>()
  if (!refs) return out
  const tips = new Set<string>()
  for (const r of refs.branches) tips.add(r.sha)
  for (const r of refs.remotes) tips.add(r.sha)
  if (refs.head.sha) tips.add(refs.head.sha)
  for (const row of rows) if (row.kind === 'commit' && tips.has(row.commit.sha)) out.set(row.commit.sha, row.color)
  return out
}

export function lanesInRange(rows: readonly DisplayRow[], from: number, to: number): number {
  let max = -1
  const end = Math.min(to, rows.length - 1)
  for (let i = Math.max(0, from); i <= end; i++) {
    const r = rows[i]
    if (r.lane > max) max = r.lane
    for (const e of r.edges) {
      if (e.from > max) max = e.from
      if (e.to > max) max = e.to
    }
  }
  return max + 1
}

const NO_LOOSE: ReadonlySet<string> = new Set()

/**
 * Commits of the graph that no branch, remote branch or tag holds: only a detached
 * HEAD keeps them, this repository's or another worktree's (`git log --all` walks
 * every worktree's HEAD). Their lines are drawn dashed and their rows faded. One pass:
 * the log lists every child before its parents, so a commit is held when a ref points
 * at it or a held commit has it as a parent — exact for the commits loaded so far.
 */
export function looseCommits(commits: readonly Pick<Commit, 'sha' | 'parents'>[], refs: RefsResult | null): ReadonlySet<string> {
  if (!refs) return NO_LOOSE
  const heads: string[] = []
  if (refs.head.detached && refs.head.sha) heads.push(refs.head.sha)
  for (const w of refs.worktreeHeads ?? []) heads.push(w.sha)
  if (!heads.length) return NO_LOOSE
  const held = new Set<string>()
  for (const list of [refs.branches, refs.remotes, refs.tags]) for (const r of list) held.add(r.sha)
  // Reached from a detached HEAD: commits only other refs keep (refs/pull/…) are not counted.
  const reached = new Set(heads)
  const out = new Set<string>()
  for (const c of commits) {
    if (held.has(c.sha)) {
      for (const p of c.parents) held.add(p)
    } else if (reached.has(c.sha)) {
      out.add(c.sha)
      for (const p of c.parents) reached.add(p)
    }
  }
  return out.size ? out : NO_LOOSE
}
