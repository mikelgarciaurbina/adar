// Lane colour of the commit each branch points at, per repository, as laid out by the commit graph.
// Other views (the left panel's branch dots) read it so a branch keeps one colour everywhere.

import { create } from 'zustand'

interface LaneState {
  /** repo path → (commit sha → colour index of its lane, see lib/colors branchColor). */
  tips: Record<string, ReadonlyMap<string, number>>
  setTips(repo: string, tips: ReadonlyMap<string, number>): void
}

export const useLanes = create<LaneState>((set) => ({
  tips: {},
  setTips: (repo, tips) => set((s) => (s.tips[repo] === tips ? s : { tips: { ...s.tips, [repo]: tips } }))
}))
