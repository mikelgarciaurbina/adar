import { describe, expect, it } from 'vitest'
import type { Commit } from '@shared/types'
import { contains } from './pullStore'

const commits = [
  { sha: 'M', parents: ['B', 'F'] },
  { sha: 'F', parents: ['A'] },
  { sha: 'X', parents: ['A'] },
  { sha: 'B', parents: ['A'] },
  { sha: 'A', parents: [] }
] as unknown as Commit[]

describe('contains', () => {
  it('finds merged work behind the default branch, and not work of its own', () => {
    expect(contains(commits, 'M', 'F')).toBe(true)
    expect(contains(commits, 'M', 'X')).toBe(false)
    expect(contains(commits, 'M', 'M')).toBe(true)
  })
})
