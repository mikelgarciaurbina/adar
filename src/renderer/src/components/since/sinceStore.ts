import { useEffect } from 'react'
import { create } from 'zustand'
import { useApp } from '@renderer/store/appStore'
import { AWAY_MS, parseVisits, tipsOf, withVisit, type Visit } from './model'

export interface Since extends Visit {
  dismissed: boolean
  /** The new commits, while they are what stands out in the graph. */
  marked: ReadonlySet<string> | null
}

const VISITS_KEY = 'adar.visits.v1'
const EVERY_MS = 60_000

export const useSince = create<{ repos: Record<string, Since> }>()(() => ({ repos: {} }))

export function patchSince(repo: string, patch: Partial<Since>): void {
  useSince.setState((s) => (s.repos[repo] ? { repos: { ...s.repos, [repo]: { ...s.repos[repo], ...patch } } } : s))
}

/** The user is here: what the repository in front looked like the last time is kept aside when that was long ago. */
export function visitNow(now = Date.now()): void {
  const s = useApp.getState()
  const tab = s.groupView ? undefined : s.tabs.find((t) => t.path === s.activePath)
  if (!tab?.refs || !tab.info) return
  // Its worktrees share its branches: what was seen in one is not news in another.
  const key = tab.info.mainWorktree ?? tab.path
  try {
    const visits = parseVisits(localStorage.getItem(VISITS_KEY))
    const last = visits[key]
    if (last && now - last.at > AWAY_MS)
      useSince.setState((c) => ({ repos: { ...c.repos, [tab.path]: { ...last, dismissed: false, marked: null } } }))
    localStorage.setItem(VISITS_KEY, JSON.stringify(withVisit(visits, key, { at: now, tips: tipsOf(tab.refs) })))
  } catch {
    return
  }
}

/** Only what the user does counts as being here: a window left open all night, fetching, is not a visit. */
export function useVisits(): void {
  const front = useApp((s) => (s.groupView ? null : s.activePath))
  const loaded = useApp((s) => s.tabs.some((t) => t.path === s.activePath && t.refs && t.info))
  useEffect(() => {
    visitNow()
    let last = Date.now()
    const here = () => {
      if (Date.now() - last < EVERY_MS) return
      last = Date.now()
      visitNow()
    }
    const events = ['focus', 'pointerdown', 'keydown'] as const
    for (const e of events) window.addEventListener(e, here, true)
    return () => {
      for (const e of events) window.removeEventListener(e, here, true)
    }
  }, [front, loaded])
}
