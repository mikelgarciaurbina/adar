import { agentsNamed, coAuthorAgents } from '@shared/agents'
import type { Commit, RefsResult } from '@shared/types'
import { commitDay, pluralize } from '@renderer/lib/format'

export interface Visit {
  at: number
  /** Where every branch, tag and HEAD was. */
  tips: string[]
}

export const AWAY_MS = 4 * 3_600_000
const MAX_VISITS = 50
const MAX_TIPS = 2000

export function tipsOf(refs: RefsResult): string[] {
  const shas = [refs.head.sha, ...[...refs.branches, ...refs.remotes, ...refs.tags].map((r) => r.sha), ...(refs.worktreeHeads ?? []).map((h) => h.sha)]
  return [...new Set(shas.filter((s): s is string => !!s))].slice(0, MAX_TIPS)
}

const agentOfCommit = (c: Commit): string | null => coAuthorAgents([c.body])[0] ?? agentsNamed([c.authorName])[0] ?? null

export interface NewCommits {
  /** Newest first. */
  shas: string[]
  agents: Map<string, number>
}

/** Commits no tip of the visit reached, without the user's own; null when none of those tips is loaded to tell from. */
export function newCommits(commits: readonly Commit[], tips: readonly string[], mine: string): NewCommits | null {
  const byId = new Map(commits.map((c) => [c.sha, c]))
  const known = new Set<string>()
  const stack = tips.filter((t) => byId.has(t))
  if (!stack.length) return null
  while (stack.length) {
    const sha = stack.pop()!
    if (known.has(sha)) continue
    known.add(sha)
    stack.push(...(byId.get(sha)?.parents ?? []))
  }
  const out: NewCommits = { shas: [], agents: new Map() }
  for (const c of commits) {
    if (known.has(c.sha)) continue
    const agent = agentOfCommit(c)
    if (!agent && c.authorEmail.toLowerCase() === mine.toLowerCase()) continue
    out.shas.push(c.sha)
    if (agent) out.agents.set(agent, (out.agents.get(agent) ?? 0) + 1)
  }
  return out
}

export function commitsText({ shas, agents }: NewCommits): string {
  const total = `${shas.length} new ${shas.length === 1 ? 'commit' : 'commits'}`
  const [first] = agents
  if (!first) return total
  if (agents.size === 1 && first[1] === shas.length) return `${total} by ${first[0]}`
  return [total, ...[...agents].map(([name, n]) => `${n} by ${name}`)].join(', ')
}

export const pullsText = (n: number): string => `${pluralize(n, 'pull request')} ${n === 1 ? 'waits' : 'wait'} for you`

export function sinceText(at: number, now: number): string {
  const { word, text, group } = commitDay(Math.floor(at / 1000), now)
  if (word === 'Yesterday') return 'Since yesterday'
  if (group === 2) return `Since ${new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(at)}`
  return `Since ${text}`
}

export function parseVisits(raw: string | null): Record<string, Visit> {
  try {
    const all = JSON.parse(raw ?? '{}') as Record<string, Partial<Visit> | null>
    const out: Record<string, Visit> = {}
    for (const [repo, v] of Object.entries(all)) if (v && typeof v.at === 'number' && Array.isArray(v.tips)) out[repo] = { at: v.at, tips: v.tips.filter((t) => typeof t === 'string') }
    return out
  } catch {
    return {}
  }
}

export function withVisit(visits: Record<string, Visit>, repo: string, visit: Visit): Record<string, Visit> {
  const all = Object.entries({ ...visits, [repo]: visit })
  return Object.fromEntries(all.sort((a, b) => b[1].at - a[1].at).slice(0, MAX_VISITS))
}
