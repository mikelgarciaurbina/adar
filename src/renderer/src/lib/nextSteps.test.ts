import { describe, expect, it } from 'vitest'
import { nextSteps, standing, type Situation } from './nextSteps'

const quiet: Situation = {
  branch: { name: 'main', upstream: 'origin/main', ahead: 0, behind: 0 },
  hasCommits: true,
  hasRemotes: true,
  canCreatePull: false,
  inOperation: false,
  noun: 'pull request',
  staged: 0,
  unstaged: 0,
  conflicted: 0,
  cleanable: 0,
  waiting: 0
}
const labels = (over: Partial<Situation>) => nextSteps({ ...quiet, ...over }).map((s) => s.label)

describe('nextSteps', () => {
  it('has nothing to say when nothing waits', () => {
    expect(nextSteps(quiet)).toEqual([])
    expect(standing(quiet)).toBe('main is the same as origin/main')
  })

  it('goes from the most pressing to the least', () => {
    expect(labels({ staged: 1, unstaged: 4, branch: { name: 'main', upstream: 'origin/main', ahead: 2 }, waiting: 1, cleanable: 2 })).toEqual([
      'Commit 1 staged file',
      'Push 2 commits',
      'Look at 1 pull request',
      'Clean up 2 branches'
    ])
    expect(labels({ conflicted: 1, staged: 3 })).toEqual(['Resolve 1 conflicted file'])
  })

  it('pulls before it pushes and never offers both', () => {
    const branch = { name: 'main', upstream: 'origin/main', ahead: 1, behind: 3 }
    expect(labels({ branch })).toEqual(['Pull 3 commits'])
    expect(standing({ ...quiet, branch })).toBe('main and origin/main have both moved on')
  })

  it('force pushes a branch rewritten here instead of bringing its old commits back', () => {
    const branch = { name: 'fix', upstream: 'origin/fix', ahead: 1, behind: 1, rewritten: true }
    expect(labels({ branch })).toEqual(['Force push fix'])
    expect(standing({ ...quiet, branch })).toBe('fix was rewritten after it was pushed')
  })

  it('knows a branch that is only here, and one with nowhere to go', () => {
    expect(labels({ branch: { name: 'x', upstream: 'origin/x', upstreamGone: true } })).toEqual([])
    expect(labels({ branch: { name: 'x' } })).toEqual(['Push x'])
    expect(labels({ branch: { name: 'x' }, inOperation: true })).toEqual([])
    expect(labels({ branch: { name: 'x' }, hasRemotes: false })).toEqual([])
    expect(labels({ branch: null })).toEqual([])
  })
})
