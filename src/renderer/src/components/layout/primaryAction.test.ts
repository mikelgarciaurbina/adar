import { describe, expect, it } from 'vitest'
import { primaryAction, type PrimaryInput } from './primaryAction'

const at = (branch: PrimaryInput['branch'], rest: Partial<PrimaryInput> = {}) => primaryAction({ branch, hasCommits: true, hasRemotes: true, canCreatePull: false, ...rest })

describe('the toolbar’s main button', () => {
  it('pushes what is ahead and pulls first when the branch is also behind', () => {
    expect(at({ upstream: 'origin/main', ahead: 1, behind: 0 })).toEqual({ kind: 'push', count: '1', main: true })
    expect(at({ upstream: 'origin/main', ahead: 2, behind: 3 })).toEqual({ kind: 'pull', count: '3', main: true })
  })

  it('publishes a branch without an upstream, or whose upstream is gone, once it has commits', () => {
    expect(at({})).toEqual({ kind: 'push', count: '', main: true })
    expect(at({ upstream: 'origin/x', upstreamGone: true, ahead: 0, behind: 4 }).kind).toBe('push')
    expect(at({}, { hasCommits: false }).kind).toBe('fetch')
  })

  it('offers the pull request of a pushed branch only when nothing waits to be pushed or pulled', () => {
    expect(at({ upstream: 'origin/x' }, { canCreatePull: true }).kind).toBe('create-pull')
    expect(at({ upstream: 'origin/x', ahead: 1 }, { canCreatePull: true }).kind).toBe('push')
  })

  it('fetches, without the accent, when there is nothing to do', () => {
    const idle = { kind: 'fetch', count: '', main: false }
    expect(at({ upstream: 'origin/main' })).toEqual(idle)
    expect(at(null)).toEqual(idle)
    expect(at({ ahead: 2 }, { hasRemotes: false })).toEqual(idle)
  })
})
