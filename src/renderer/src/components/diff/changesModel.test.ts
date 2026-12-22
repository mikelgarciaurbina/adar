import { describe, expect, it } from 'vitest'
import type { FileChange, FileDiff } from '@shared/types'
import { fileAt, foldedWhy, heightGuess, nothingToShow } from './changesModel'

const file = (path: string, additions = 1, deletions = 0): FileChange => ({ path, status: 'modified', additions, deletions })
const diff = (over: Partial<FileDiff>) => ({ path: 'a', status: 'modified', binary: false, isImage: false, tooLarge: false, hunks: [], ...over }) as unknown as FileDiff

describe('a commit’s files one after another', () => {
  it('folds generated and very long files, and says why', () => {
    expect(foldedWhy(file('package-lock.json', 214, 98))).toBe('Generated file, folded')
    expect(foldedWhy(file('src/data.ts', 5000))).toBe('5000 lines, folded')
    expect(foldedWhy(file('src/a.ts', 40, 10))).toBeNull()
  })

  it('leaves room for a file before its diff is read', () => {
    expect(heightGuess(file('a', 10, 4))).toBe(400)
    expect(heightGuess(file('a', 90_000))).toBe(24_000)
  })

  it('says why a file has no lines to show', () => {
    expect(nothingToShow(diff({ status: 'renamed' }), false)).toBe('Renamed, with the same content')
    expect(nothingToShow(diff({ binary: true }), false)).toBe('Binary file')
    expect(nothingToShow(diff({}), true)).toBe('Only spaces changed')
    expect(nothingToShow(diff({ isImage: true, binary: true }), false)).toBeNull()
  })

  it('knows which file is being read', () => {
    const tops = [{ path: 'a', top: -300 }, { path: 'b', top: -10 }, { path: 'c', top: 400 }]
    expect(fileAt(tops, 40)).toBe('b')
    expect(fileAt(tops, -900)).toBe('a')
    expect(fileAt([], 0)).toBeNull()
  })
})
