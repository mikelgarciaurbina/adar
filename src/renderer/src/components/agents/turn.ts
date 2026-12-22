import type { Commit, FileChange, FileStatusCode } from '@shared/types'

export interface Look {
  branch: string | null
  head: string | null
  branches: Readonly<Record<string, string>>
  remotes: readonly string[]
  upstream: { name: string; sha: string } | null
  files: readonly FileChange[]
  commits: readonly Commit[]
}

export interface Touched {
  path: string
  status: FileStatusCode
  at: number
  /** The commit of this turn that has it, once no longer among the changes. */
  committed: string | null
}

export interface AwayWorktree {
  path: string
  name: string
  branch: string | null
  files: Touched[]
}

/** What changed in a repository since its agent was last asked something, whoever changed it. */
export interface Turn {
  repo: string
  start: number
  /** The email commits made here carry: one with it was not brought by a pull. */
  me: string
  state: 'working' | 'finished' | 'stopped'
  /** What was changed already, and the branches there were; null when the turn was found half way. */
  before: ReadonlySet<string> | null
  branches: ReadonlySet<string>
  last: Look | null
  files: Touched[]
  moves: Array<{ branch: string; created: boolean; at: number }>
  commits: Array<{ sha: string; subject: string; at: number; away: boolean }>
  push: { to: string; at: number } | null
  /** A worktree made during the turn: the work may be there. */
  away: AwayWorktree | null
}

export type Item =
  | { kind: 'away'; name: string }
  | { kind: 'file'; path: string; status: FileStatusCode; at: number; committed: string | null; away: boolean }
  | { kind: 'files'; count: number; folder: string; at: number; committed: string | null; away: boolean }
  | { kind: 'branch'; branch: string; created: boolean; at: number }
  | { kind: 'commit'; sha: string; subject: string; at: number }
  | { kind: 'push'; to: string; at: number }

const MAX_COMMITS = 50

export function startTurn(repo: string, start: number, look: Look | null): Turn {
  return {
    repo,
    start,
    me: '',
    state: 'working',
    before: look && new Set(look.files.map((f) => f.path)),
    branches: new Set(Object.keys(look?.branches ?? {})),
    last: look,
    files: [],
    moves: [],
    commits: [],
    push: null,
    away: null
  }
}

/** The files written since `start`. One whose time says nothing (deleted, or new with its old date) counts when it was not changed before. */
export function touchedFiles(files: readonly FileChange[], times: Readonly<Record<string, number>>, start: number, before: ReadonlySet<string> | null, known: readonly Touched[], now: number): Touched[] {
  const was = new Map(known.map((f) => [f.path, f]))
  return files.flatMap((f): Touched[] => {
    const time = times[f.path]
    const written = time !== undefined && time >= start
    const silent = time === undefined || f.status === 'untracked' || f.status === 'added'
    if (!written && !was.has(f.path) && (!silent || !before || before.has(f.path))) return []
    return [{ path: f.path, status: f.status, at: written ? Math.min(time, now) : (was.get(f.path)?.at ?? now), committed: null }]
  })
}

/** Files no longer among the changes, with the commit that took each; one that no commit took was put back. */
export function committedFiles(known: readonly Touched[], here: readonly FileChange[], commits: Turn['commits']): Touched[] {
  const changed = new Set(here.map((f) => f.path))
  return known.flatMap((f): Touched[] => {
    if (changed.has(f.path)) return []
    // Commits tell their second, files their millisecond.
    const by = commits.find((c) => c.sha === f.committed) ?? commits.findLast((c) => c.at + 999 >= f.at)
    return by ? [{ ...f, committed: by.sha }] : []
  })
}

function commitsOf(turn: Turn, look: Look, last: Look): Turn['commits'] {
  const bySha = new Map(look.commits.map((c) => [c.sha, c]))
  const known = new Map(turn.commits.map((c) => [c.sha, c]))
  const from = Math.floor(turn.start / 1000)
  const pulled = new Set<string>()
  if (look.upstream && last.remotes.includes(look.upstream.name)) {
    const queue = [look.upstream.sha]
    for (let sha = queue.pop(); sha; sha = queue.pop()) {
      const c = bySha.get(sha)
      if (!c || pulled.has(sha) || c.committerDate < from) continue
      pulled.add(sha)
      queue.push(...c.parents)
    }
  }
  const found = new Map<string, Turn['commits'][number]>()
  const walk = (sha: string | null | undefined, away: boolean) => {
    for (let c = sha ? bySha.get(sha) : undefined; c && c.committerDate >= from && !found.has(c.sha) && found.size < MAX_COMMITS; c = bySha.get(c.parents[0])) {
      if (!known.has(c.sha) && pulled.has(c.sha) && c.committerEmail !== turn.me) continue
      found.set(c.sha, known.get(c.sha) ?? { sha: c.sha, subject: c.subject, at: c.committerDate * 1000, away })
    }
  }
  walk(look.head, false)
  if (turn.away?.branch) walk(look.branches[turn.away.branch], true)
  // One of a branch left meanwhile is still of this turn; one amended is in no branch.
  for (const c of turn.commits) if (bySha.has(c.sha) && !found.has(c.sha)) found.set(c.sha, c)
  return [...found.values()].sort((a, b) => b.at - a.at)
}

function pushed(last: Look, look: Look, commits: Turn['commits']): boolean {
  if (!look.upstream || look.upstream.sha !== look.head) return false
  const ours = commits.some((c) => c.sha === look.head)
  if (!last.remotes.includes(look.upstream.name)) return ours || last.head === look.head
  // HEAD moving to where the remote is at once is a pull, unless the commit is of this turn.
  return last.branch === look.branch && last.upstream?.sha !== look.upstream.sha && (ours || last.head === look.head)
}

export function readTurn(turn: Turn, look: Look, times: Readonly<Record<string, number>>, now: number): Turn {
  if (turn.state !== 'working') {
    const here = new Set(look.files.map((f) => f.path))
    const files = turn.files.filter((f) => f.committed || here.has(f.path))
    return files.length === turn.files.length ? turn : { ...turn, files }
  }
  const last = turn.last ?? look
  const commits = commitsOf(turn, look, last)
  const files = [...touchedFiles(look.files, times, turn.start, turn.before, turn.files, now), ...committedFiles(turn.files, look.files, commits)]
  const { branch } = look
  const moves = branch && branch !== last.branch ? [...turn.moves.filter((m) => m.branch !== branch), { branch, created: turn.branches.size > 0 && !turn.branches.has(branch), at: now }] : turn.moves
  const push = look.upstream && pushed(last, look, commits) ? { to: look.upstream.name, at: now } : turn.push
  // A rebase has no branch while it goes on: it is still the one before.
  const seen = branch ? look : { ...look, branch: last.branch, upstream: last.upstream }
  return { ...turn, branches: turn.last ? turn.branches : new Set(Object.keys(look.branches)), last: seen, files, moves, commits, push }
}

export function itemsOf(turn: Turn): Item[] {
  const items: Array<Exclude<Item, { kind: 'away' }>> = [
    ...(turn.push ? [{ kind: 'push' as const, ...turn.push }] : []),
    ...turn.commits.map((c) => ({ kind: 'commit' as const, ...c })),
    ...(turn.away?.files ?? []).map((f) => ({ kind: 'file' as const, ...f, away: true })),
    ...turn.files.map((f) => ({ kind: 'file' as const, ...f, away: false })),
    ...turn.moves.map((m) => ({ kind: 'branch' as const, ...m }))
  ]
  items.sort((a, b) => b.at - a.at)
  return turn.away ? [{ kind: 'away', name: turn.away.name }, ...items] : items
}

function sharedFolder(paths: readonly string[]): string {
  const parts = paths.map((p) => p.split('/').slice(0, -1))
  const first = parts[0] ?? []
  const n = first.findIndex((name, i) => parts.some((p) => p[i] !== name))
  return (n < 0 ? first : first.slice(0, n)).join('/')
}

export function summaryOf(items: readonly Item[]): Item[] {
  let out = [...items]
  for (const away of [true, false]) {
    const files = out.filter((i) => i.kind === 'file' && i.away === away) as Array<Extract<Item, { kind: 'file' }>>
    if (files.length < 2) continue
    const committed = files.every((f) => f.committed) ? files[0].committed : null
    const one: Item = { kind: 'files', count: files.length, folder: sharedFolder(files.map((f) => f.path)), at: files[0].at, committed, away }
    out = out.flatMap((i) => (i === files[0] ? [one] : files.includes(i as (typeof files)[number]) ? [] : [i]))
  }
  return out
}

/** The folder where the work of a turn is, with its commits there; null when there is nothing to review. */
export function reviewOf(turn: Turn): { path: string; commits: Turn['commits'] } | null {
  const away = turn.away && (turn.away.files.length || turn.commits.some((c) => c.away)) ? turn.away : null
  const commits = turn.commits.filter((c) => c.away === !!away)
  return commits.length || (away ?? turn).files.length ? { path: away?.path ?? turn.repo, commits } : null
}

export const fileCount = (turn: Turn): number => turn.files.length + (turn.away?.files.length ?? 0)

export function turnWords(turn: Turn): string {
  const n = fileCount(turn)
  const far = turn.push
    ? 'pushed'
    : turn.commits.length
      ? `${turn.commits.length} ${turn.commits.length === 1 ? 'commit' : 'commits'}`
      : turn.away
        ? 'new worktree'
        : turn.moves.some((m) => m.created)
          ? 'new branch'
          : ''
  const words = [n ? `${n} ${n === 1 ? 'file' : 'files'}` : '', far].filter(Boolean).join(' · ')
  return words ? words[0].toUpperCase() + words.slice(1) : turn.state === 'working' ? 'No changes yet' : 'No changes'
}
