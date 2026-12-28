import { useApp } from '@renderer/store/appStore'
import type { DiffTarget, FileChange, WorkingStatus } from '@shared/types'
import { displayOrder } from './fileTree'
import { sameTarget, uniquePathCount } from './targets'
import { steadyViewMode, useFileViewMode } from './viewMode'

export type WipKind = 'unstaged' | 'staged'
/** `part`: some of the file's changes are staged and some are not. */
export type Mark = 'off' | 'on' | 'part'

export interface OneList {
  files: FileChange[]
  marks: ReadonlyMap<string, Mark>
}

const sum = (a?: number, b?: number) => (a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0))

function both(staged: FileChange, unstaged: FileChange): FileChange {
  const kept = staged.status === 'deleted' || unstaged.status === 'deleted' ? unstaged : staged
  return {
    ...kept,
    ...((staged.binary || unstaged.binary) && { binary: true }),
    additions: sum(staged.additions, unstaged.additions),
    deletions: sum(staged.deletions, unstaged.deletions)
  }
}

export function oneList(unstaged: readonly FileChange[], staged: readonly FileChange[]): OneList {
  const files = new Map(staged.map((f) => [f.path, f]))
  const marks = new Map<string, Mark>(staged.map((f) => [f.path, 'on']))
  for (const f of unstaged) {
    const s = files.get(f.path)
    files.set(f.path, s ? both(s, f) : f)
    marks.set(f.path, s ? 'part' : 'off')
  }
  return { files: [...files.values()], marks }
}

export function markOf(paths: readonly string[], marks: ReadonlyMap<string, Mark>): Mark {
  const all = new Set(paths.map((p) => marks.get(p) ?? 'off'))
  return all.size === 1 ? [...all][0] : all.size ? 'part' : 'off'
}

export const kindOf = (mark: Mark | undefined): WipKind => (mark === 'on' ? 'staged' : 'unstaged')

/** What [ and ] go through from an open file: the list it is in on screen, in its order. */
export function wipSiblings(repo: string, status: WorkingStatus, { kind, path: open }: { kind: WipKind; path: string }): DiffTarget[] {
  const mode = steadyViewMode(useFileViewMode.getState().mode, repo, uniquePathCount(status.unstaged, status.staged, status.conflicted))
  const conflicted = new Set(status.conflicted.map((c) => c.path))
  const listed = (files: FileChange[]) => files.filter((f) => !conflicted.has(f.path))
  const [unstaged, staged] = [listed(status.unstaged), listed(status.staged)]
  if (useApp.getState().settings.changesLists === 'two') return displayOrder(kind === 'staged' ? staged : unstaged, mode, [...unstaged, ...staged]).map((f) => ({ kind, path: f.path }))
  const { files, marks } = oneList(unstaged, staged)
  return displayOrder(files, mode).map((f) => ({ kind: f.path === open ? kind : kindOf(marks.get(f.path)), path: f.path }))
}

/** `siblings` of an open file as they are now: others may have been staged since it was opened. */
export function liveSiblings(repo: string, status: WorkingStatus | null | undefined, target: DiffTarget, siblings: DiffTarget[] | undefined): DiffTarget[] | undefined {
  if (!siblings || !status || (target.kind !== 'unstaged' && target.kind !== 'staged')) return siblings
  const now = wipSiblings(repo, status, target)
  if (now.some((s) => sameTarget(s, target))) return now
  const byPath = new Map(now.map((s) => [s.path, s]))
  return siblings.map((s) => (s.path === target.path ? s : (byPath.get(s.path) ?? s)))
}
