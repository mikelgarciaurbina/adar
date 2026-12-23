import { agentIn, taskOf, whereOf } from '@renderer/components/terminal/model'
import type { AgentKind, AgentRunState, TerminalInfo } from '@shared/terminal'
import type { FileChange, RefsResult, TabGroup, WorkingStatus } from '@shared/types'

export type Lane = AgentRunState | 'idle'

export interface BoardTab {
  path: string
  name: string
  status: WorkingStatus | null
  refs: Pick<RefsResult, 'head'> | null
}

export interface AgentRow {
  id: string
  owner: string
  agent: AgentKind
  task: string
  /** The open repository it works in; null in a folder that is none. */
  repo: string | null
  place: string
  branch: string | null
  files: number
  /** Commits its branch has to push. */
  ahead: number
  lane: Lane
  /** When it began to work, asked or finished. */
  since: number
  message: string
}

export interface Board {
  lanes: Array<{ lane: Lane; title: string; rows: AgentRow[] }>
  count: number
  projects: number
}

const LANES: Array<{ lane: Lane; title: string }> = [
  { lane: 'needs-you', title: 'Needs you' },
  { lane: 'working', title: 'Working' },
  { lane: 'finished', title: 'Finished' },
  { lane: 'idle', title: 'Nothing to do' }
]

export function changedFiles(status: WorkingStatus | null | undefined): FileChange[] {
  if (!status) return []
  const byPath = new Map<string, FileChange>()
  for (const c of status.conflicted) byPath.set(c.path, { path: c.path, status: 'conflicted' })
  for (const f of [...status.unstaged, ...status.staged]) if (!byPath.has(f.path)) byPath.set(f.path, f)
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/** The open repository a terminal is in: the innermost around its folder (a group's terminal has none of its own). */
export function tabOf<T extends { path: string }>(info: TerminalInfo, tabs: readonly T[]): T | null {
  const inside = (p: string) => info.cwd === p || info.cwd.startsWith(`${p}/`) || info.cwd.startsWith(`${p}\\`)
  return tabs.filter((t) => inside(t.path)).sort((a, b) => b.path.length - a.path.length)[0] ?? tabs.find((t) => t.path === info.owner) ?? null
}

/** Every agent running in Adar's terminals, what waits for the user first and then the latest to change. */
export function buildBoard(infos: Readonly<Record<string, TerminalInfo>>, tabs: readonly BoardTab[], groups: readonly TabGroup[]): Board {
  const rows: AgentRow[] = []
  for (const info of Object.values(infos)) {
    const agent = agentIn(info)
    if (!agent) continue
    const tab = tabOf(info, tabs)
    rows.push({
      id: info.id,
      owner: info.owner,
      agent,
      task: taskOf(info),
      repo: tab?.path ?? null,
      place: tab?.name ?? whereOf(info.owner, tabs, groups),
      branch: tab?.refs?.head.branch ?? tab?.status?.branch ?? null,
      files: changedFiles(tab?.status).length,
      ahead: tab?.status?.ahead ?? 0,
      lane: info.state ?? 'idle',
      since: info.since ?? info.startedAt,
      message: info.message
    })
  }
  rows.sort((a, b) => b.since - a.since)
  return {
    lanes: LANES.map((l) => ({ ...l, rows: rows.filter((r) => r.lane === l.lane) })).filter((l) => l.rows.length),
    count: rows.length,
    projects: new Set(rows.map((r) => r.repo ?? r.owner)).size
  }
}

export function nextWaiting(board: Board, seen: readonly string[]): AgentRow | undefined {
  return board.lanes.find((l) => l.lane === 'needs-you')?.rows.findLast((r) => !seen.includes(r.id))
}

/** "2 min", "1 h", "3 d": how long an agent has been as it is. */
export function howLong(since: number, now: number): string {
  const min = Math.floor(Math.max(0, now - since) / 60_000)
  if (min < 1) return 'now'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d`
}
