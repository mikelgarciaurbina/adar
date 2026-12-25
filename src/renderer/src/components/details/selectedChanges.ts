import { openChanges, showGraph } from '@renderer/actions/git'
import { api } from '@renderer/api/client'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import type { DiffTarget, FileChange } from '@shared/types'
import { loadCached } from './cache'
import { displayOrder } from './fileTree'
import { makeTarget, orderPair, sameScope, type ChangeScope } from './targets'
import { useFileViewMode, viewModeFor } from './viewMode'

export const commitDetailsKey = (repo: string, sha: string): string => `${repo}\u0000commit\u0000${sha}`
export const stashDetailsKey = (repo: string, sha: string): string => `${repo}\u0000stash\u0000${sha}`
export const compareFilesKey = (repo: string, from: string, to: string): string => `${repo}\u0000compare\u0000${from}..${to}`

type Selected = Pick<RepoTab, 'selection' | 'multiSelect' | 'commits' | 'refs'>

/** What the right panel lists the files of; null when it lists none (nothing committed, a pull request, several commits). */
export function selectedScope({ selection, multiSelect, commits, refs }: Selected): ChangeScope | null {
  if (selection.kind === 'stash') {
    const stash = refs?.stashes.find((s) => s.sha === selection.sha)
    return stash ? { kind: 'stash', index: stash.index, sha: stash.sha, baseSha: stash.baseSha } : null
  }
  if (selection.kind !== 'commit' || multiSelect.length > 2) return null
  if (multiSelect.length < 2) return { kind: 'commit', sha: selection.sha }
  const [from, to] = orderPair(commits, multiSelect[0], multiSelect[1])
  return { kind: 'compare', from, to }
}

export async function filesOf(repo: string, scope: ChangeScope): Promise<FileChange[]> {
  if (scope.kind === 'commit') return (await loadCached(commitDetailsKey(repo, scope.sha), () => api.getCommitDetails(repo, scope.sha))).files
  if (scope.kind === 'stash') return (await loadCached(stashDetailsKey(repo, scope.sha), () => api.getStashDetails(repo, scope.index, scope.sha))).files
  return loadCached(compareFilesKey(repo, scope.from, scope.to), () => api.getCompareFiles(repo, scope.from, scope.to))
}

/** Whether `target` is of that commit, stash or comparison, in either direction. */
export function isOf(target: DiffTarget | undefined, scope: ChangeScope): boolean {
  if (!target) return false
  const same = (s: ChangeScope): boolean => sameScope(target, makeTarget(s, { path: '' }))
  return same(scope) || (scope.kind === 'compare' && same({ ...scope, from: scope.to, to: scope.from }))
}

/** Put the changes of `scope` in the place of the ones under the graph, while there are some there. */
export async function showChangesOf(repo: string, scope: ChangeScope, still: () => boolean): Promise<void> {
  const files = await filesOf(repo, scope).catch(() => null)
  if (!still()) return
  if (!files) return showGraph(repo)
  const center = useApp.getState().tabs.find((t) => t.path === repo)?.center
  if (center?.kind !== 'changes' || !center.below) return
  // One of its files was opened from the panel meanwhile.
  if (center.targets[0] && sameScope(center.targets[0], makeTarget(scope, { path: '' }))) return
  const ordered = displayOrder(files, viewModeFor(useFileViewMode.getState().mode, files.length))
  openChanges(repo, ordered, ordered.map((f) => makeTarget(scope, f)), undefined, true)
}
