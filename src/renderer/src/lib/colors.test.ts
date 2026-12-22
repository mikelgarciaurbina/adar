import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/types'
import { branchColor, branchInk, accentTokens } from './colors'
import { projectColor } from './tabGroups'

describe('the accent', () => {
  it('goes to the current branch, whose own goes to the lane that had it', () => {
    expect(accentTokens('ember', 1)).toEqual({
      '--accent': 'var(--group-ember-ink)',
      '--accent-fill': 'var(--fill-ember)',
      '--branch-2': 'var(--group-ember)',
      '--branch-2-ink': 'var(--group-ember-ink)',
      '--branch-5': 'var(--lane-2)',
      '--branch-5-ink': 'var(--lane-2-ink)'
    })
    expect(branchColor(7)).toBe('var(--branch-2)')
    expect(branchInk(1)).toBe('var(--branch-2-ink)')
  })

  it('moves no lane while the one of the current branch is not known', () => {
    expect(accentTokens('ember', undefined)).toEqual({ '--accent': 'var(--group-ember-ink)',
      '--accent-fill': 'var(--fill-ember)' })
  })

  it('takes no other lane when none had it', () => {
    expect(Object.keys(accentTokens('bone', 0))).toEqual(['--accent', '--accent-fill', '--branch-1', '--branch-1-ink'])
    expect(accentTokens('#e8559a', 6)['--branch-1']).toBe('light-dark(#e75499, #ff73b1)')
    expect(accentTokens('fern', 0)).toEqual({ '--accent': 'var(--group-fern-ink)', '--accent-fill': 'var(--fill-fern)' })
    expect(accentTokens('#e8559a', 6)['--accent-fill']).toBe('#ff73b1')
  })

  it("is its group's, or its tab's own while it is in none", () => {
    const settings = { ...DEFAULT_SETTINGS, tabColors: { '/a': 'sea' as const, '/b': 'sun' as const }, tabGroups: [{ id: 'g', name: 'mirai', color: 'ember' as const, repos: ['/a'], collapsed: false }] }
    expect(projectColor(settings, '/a')).toBe('ember')
    expect(projectColor(settings, '/b')).toBe('sun')
    expect(projectColor(settings, '/c')).toBeNull()
  })
})
