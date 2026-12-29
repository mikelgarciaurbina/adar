import { keepMatches, LONG_LIVED } from '@renderer/lib/cleanup'
import type { FileDiff } from '@shared/types'
import type { Turn } from './turn'

/** One write may be visible to several sessions. The filesystem cannot identify its author. */
export function sharedChanges(id: string, turns: Record<string, Turn>): Map<string, string[]> {
  const turn = turns[id]
  const found = new Map<string, string[]>()
  if (!turn) return found
  for (const [otherId, other] of Object.entries(turns)) {
    if (otherId === id) continue
    const since = Math.max(turn.start, other.start)
    for (const here of [turn, turn.away]) {
      if (!here) continue
      const root = 'repo' in here ? here.repo : here.path
      const there = other.repo === root ? other : other.away?.path === root ? other.away : null
      if (!there) continue
      const paths = new Set(there.files.filter((f) => !f.committed && f.at >= since).map((f) => f.path))
      for (const file of here.files) {
        if (file.committed || file.at < since || !paths.has(file.path)) continue
        const label = here === turn ? file.path : turn.away!.name + '/' + file.path
        const ids = found.get(label) ?? []
        ids.push(otherId)
        found.set(label, ids)
      }
    }
  }
  return found
}

export function protectedBranch(branch: string | null, kept: readonly string[]): boolean {
  return !!branch && (LONG_LIVED.includes(branch) || kept.some((pattern) => keepMatches(pattern, branch)))
}

// Local hints only. Never return or store the matching line.
const credential = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|\b(?:gh[pousr]_[a-zA-Z0-9]{36,}|github_pat_[a-zA-Z0-9_]{60,}|sk_live_[a-zA-Z0-9]{20,}|AKIA[A-Z0-9]{16})\b/

export function possibleSecret(diff: FileDiff): boolean {
  return diff.hunks.some((hunk) => hunk.lines.some((line) => line.type === 'add' && credential.test(line.content)))
}
