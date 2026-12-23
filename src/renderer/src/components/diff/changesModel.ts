import { isGenerated } from '@renderer/components/review/model'
import { pluralize } from '@renderer/lib/format'
import type { FileChange, FileDiff } from '@shared/types'
import { modeChangeText } from './targets'

/** With more files than this, one opens on its own instead of all of them one after another. */
export const MAX_FILES = 300
const LARGE = 1200
export const GRAPH_MIN_H = 160
export const CHANGES_MIN_H = 180
const ROW = 20

const linesOf = (f: FileChange): number => (f.additions ?? 0) + (f.deletions ?? 0)

export function foldedWhy(f: FileChange): string | null {
  if (isGenerated(f.path)) return 'Generated file, folded'
  return linesOf(f) > LARGE ? `${pluralize(linesOf(f), 'line')}, folded` : null
}

/** Whether the graph's place is high enough for the graph and the changes under it. */
export const fitsBelow = (height: number): boolean => height >= GRAPH_MIN_H + CHANGES_MIN_H + 40

/** So many lines get a box of their own to scroll in: outside one, every line is drawn at once. */
export function needsOwnScroll(diff: FileDiff): boolean {
  return diff.hunks.reduce((n, h) => n + h.lines.length, 0) > LARGE
}

/** The room a file takes until its diff is read, so what follows it hardly moves then. */
export function heightGuess(f: FileChange): number {
  return Math.min(LARGE, Math.max(2, linesOf(f) + 6)) * ROW
}

/** What to say of a file with no lines to show; null when it has them. */
export function nothingToShow(diff: FileDiff, ignoreWhitespace: boolean): string | null {
  if (diff.tooLarge) return 'Too large to show here'
  if (diff.isImage) return null
  if (diff.binary) return 'Binary file'
  if (diff.hunks.length) return null
  const mode = modeChangeText(diff)
  if (mode) return mode
  if (diff.status === 'renamed') return 'Renamed, with the same content'
  if (diff.status === 'added') return 'An empty file'
  return ignoreWhitespace ? 'Only spaces changed' : 'No content changes'
}

/** The file being read: the last one whose top is at or above the line, or the first. */
export function fileAt(tops: ReadonlyArray<{ path: string; top: number }>, line: number): string | null {
  let at = tops[0]?.path ?? null
  for (const t of tops) if (t.top <= line) at = t.path
  return at
}
