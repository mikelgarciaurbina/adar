// Pure helpers of the menu bar panel (src/renderer/menubar.html): the projects it offers to push or pull.

import { distinctParents } from '@renderer/components/layout/chrome'
import type { WorkingStatus } from '@shared/types'

export interface SyncRow {
  path: string
  name: string
  branch: string
  /** For Adar itself, since there may be a choice to make: commits on both sides, or a push to a branch of another name, which only Adar's window knows to be a main one. */
  action: 'push' | 'pull' | 'open'
  count: number
}

const basename = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p

export function toSync(paths: readonly string[], statuses: Readonly<Record<string, WorkingStatus>>): SyncRow[] {
  const hints = distinctParents(paths.map((path) => ({ path, name: basename(path) })))
  return paths.flatMap((path) => {
    const st = statuses[path]
    if (!st?.branch || !st.upstream || (!st.ahead && !st.behind)) return []
    const name = hints.has(path) ? `${basename(path)} — ${hints.get(path)}` : basename(path)
    const otherName = st.upstream.slice(st.upstream.indexOf('/') + 1) !== st.branch
    const action = st.ahead && (st.behind || otherName) ? 'open' : st.ahead ? 'push' : 'pull'
    return [{ path, name, branch: st.branch, action, count: st.ahead || st.behind }]
  })
}

/** "Fetched 2 min ago", by the project fetched longest ago. */
export function fetchedLabel(times: readonly number[], now = Date.now()): string {
  if (!times.length) return 'Not fetched yet'
  const min = Math.floor(Math.max(0, now - Math.min(...times)) / 60_000)
  if (min < 1) return 'Fetched just now'
  if (min < 60) return `Fetched ${min} min ago`
  const h = Math.floor(min / 60)
  return h < 24 ? `Fetched ${h} h ago` : `Fetched ${Math.floor(h / 24)} d ago`
}

/** One at a time: a repository and its worktrees share their remote branches, and git fails on the lock of one another fetch writes. */
export async function fetchEach(repos: readonly string[], fetch: (repo: string) => Promise<unknown>): Promise<string[]> {
  const failed: string[] = []
  for (const repo of repos) await fetch(repo).catch(() => failed.push(repo))
  return failed
}
