import { withRenameSources } from '@renderer/components/details/targets'
import type { Commit, FileChange, FileStatusCode, RepoOperationState, WorkingStatus } from '@shared/types'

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
  first: number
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

/** What changed in a repository since its agent was last asked something, whoever changed it, with the files of the turns before not committed yet. */
export interface Turn {
  repo: string
  start: number
  /** Files written since then count: before `start` when the turn before had not been read to its end. */
  from: number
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
  | { kind: 'file'; path: string; status: FileStatusCode; first: number; at: number; away: boolean }
  | { kind: 'branch'; branch: string; created: boolean; at: number }
  | { kind: 'commit'; sha: string; subject: string; at: number }
  | { kind: 'push'; to: string; at: number }

export type FileItem = Extract<Item, { kind: 'file' }>

const MAX_COMMITS = 50

const left = (files: readonly Touched[]): Touched[] => files.filter((f) => !f.committed)

export function startTurn(repo: string, start: number, look: Look | null, was?: Turn): Turn {
  const kept = was?.repo === repo ? was : null
  const unread = kept?.state === 'working' ? kept : null
  const here = look && new Set(look.files.map((f) => f.path))
  const away = kept?.away && { ...kept.away, files: left(kept.away.files) }
  return {
    repo,
    start,
    from: unread?.from ?? start,
    me: '',
    state: 'working',
    before: unread ? unread.before : here,
    branches: new Set(Object.keys(look?.branches ?? {})),
    last: look,
    files: left(kept?.files ?? []).filter((f) => !here || here.has(f.path)),
    moves: [],
    commits: [],
    push: null,
    away: away?.files.length ? away : null
  }
}

/** The files written since `start`. One whose time says nothing (deleted, or new or renamed with its old date) counts when it was not changed before. */
export function touchedFiles(files: readonly FileChange[], times: Readonly<Record<string, number>>, start: number, before: ReadonlySet<string> | null, known: readonly Touched[], now: number): Touched[] {
  const was = new Map(known.map((f) => [f.path, f]))
  return files.flatMap((f): Touched[] => {
    const time = times[f.path]
    const written = time !== undefined && time >= start
    const silent = time === undefined || f.status === 'untracked' || f.status === 'added' || f.status === 'renamed'
    if (!written && !was.has(f.path) && (!silent || !before || before.has(f.path))) return []
    const at = written ? Math.min(time, now) : (was.get(f.path)?.at ?? now)
    return [{ path: f.path, status: f.status, first: was.get(f.path)?.first ?? at, at, committed: null }]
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
  const files = [...touchedFiles(look.files, times, turn.from, turn.before, turn.files, now), ...committedFiles(turn.files, look.files, commits)]
  const { branch } = look
  const moves = branch && branch !== last.branch ? [...turn.moves.filter((m) => m.branch !== branch), { branch, created: turn.branches.size > 0 && !turn.branches.has(branch), at: now }] : turn.moves
  const push = look.upstream && pushed(last, look, commits) ? { to: look.upstream.name, at: now } : turn.push
  // A rebase has no branch while it goes on: it is still the one before.
  const seen = branch ? look : { ...look, branch: last.branch, upstream: last.upstream }
  return { ...turn, branches: turn.last ? turn.branches : new Set(Object.keys(look.branches)), last: seen, files, moves, commits, push }
}

export function itemsOf(turn: Turn): Item[] {
  const files = [...left(turn.away?.files ?? []).map((f) => ({ ...f, away: true })), ...left(turn.files).map((f) => ({ ...f, away: false }))]
  const rest: Array<Exclude<Item, { kind: 'away' | 'file' }>> = [
    ...(turn.push ? [{ kind: 'push' as const, ...turn.push }] : []),
    ...turn.commits.map((c) => ({ kind: 'commit' as const, ...c })),
    ...turn.moves.map((m) => ({ kind: 'branch' as const, ...m }))
  ]
  return [
    ...(turn.away ? [{ kind: 'away' as const, name: turn.away.name }] : []),
    ...files.sort((a, b) => b.first - a.first || b.at - a.at).map(({ path, status, first, at, away }) => ({ kind: 'file' as const, path, status, first, at, away })),
    ...rest.sort((a, b) => b.at - a.at)
  ]
}

/** The files by the path the card lists each under: with some here and some in another worktree, those say which. */
export function pathsOf(turn: Turn, items: readonly Item[]): Map<string, FileItem> {
  const files = items.filter((i) => i.kind === 'file')
  const both = files.some((f) => f.away) && files.some((f) => !f.away)
  return new Map(files.map((f) => [both && f.away ? `../${turn.away!.name}/${f.path}` : f.path, f]))
}

/** The folder where the work of a turn is, with its commits there; null when there is nothing to review. */
export function reviewOf(turn: Turn): { path: string; commits: Turn['commits'] } | null {
  const away = turn.away && (turn.away.files.length || turn.commits.some((c) => c.away)) ? turn.away : null
  const commits = turn.commits.filter((c) => c.away === !!away)
  return commits.length || (away ?? turn).files.length ? { path: away?.path ?? turn.repo, commits } : null
}

/** What Commit takes: the turn's files not committed yet; 'choose' where only the user can say what goes; null with none. */
export function toCommit(turn: Turn, status: WorkingStatus | null | undefined, state: RepoOperationState): string[] | 'choose' | null {
  const own = new Set(left(turn.files).map((f) => f.path))
  if (!own.size || !status) return null
  const unstaged = new Set(status.unstaged.map((f) => f.path))
  if (state !== 'none' || status.conflicted.length || status.staged.some((f) => own.has(f.path) && unstaged.has(f.path))) return 'choose'
  const changed = [...status.staged, ...status.unstaged].filter((f) => own.has(f.path))
  return changed.length ? withRenameSources([...new Set(changed.map((f) => f.path))], changed) : null
}

export const fileCount = (turn: Turn): number => left(turn.files).length + left(turn.away?.files ?? []).length

export const filesWords = (n: number): string => `${n} ${n === 1 ? 'file' : 'files'}`

export function turnWords(turn: Turn): string {
  const n = fileCount(turn)
  if (n) return filesWords(n)
  const far = turn.push
    ? 'pushed'
    : turn.commits.length
      ? `${turn.commits.length} ${turn.commits.length === 1 ? 'commit' : 'commits'}`
      : turn.away
        ? 'new worktree'
        : turn.moves.some((m) => m.created)
          ? 'new branch'
          : ''
  return far ? far[0].toUpperCase() + far.slice(1) : turn.state === 'working' ? 'No changes yet' : 'No changes'
}
