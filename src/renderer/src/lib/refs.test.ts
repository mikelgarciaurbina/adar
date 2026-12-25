import { describe, expect, it } from 'vitest'
import type { Ref, RefsResult } from '@shared/types'
import { mainBranch, mainItTracks } from './refs'

const SHA = 'a'.repeat(40)
const local = (name: string, upstream?: string): Ref => ({ name, fullName: `refs/heads/${name}`, type: 'branch', sha: SHA, upstream })
const head = (remote: string, target: string): Ref => ({
  name: `${remote}/HEAD`,
  fullName: `refs/remotes/${remote}/HEAD`,
  type: 'remote',
  sha: SHA,
  remote,
  isSymbolic: true,
  target
})
const refs = (branches: Ref[], remotes: Ref[] = []): RefsResult => ({
  head: { sha: SHA, branch: branches[0]?.name ?? null, detached: false, unborn: false },
  branches,
  remotes,
  tags: [],
  stashes: [],
  submodules: []
})

describe('mainBranch', () => {
  it('prefers the local branch of the remote default branch, by upstream or by name', () => {
    expect(mainBranch(refs([local('main'), local('dev', 'origin/develop')], [head('origin', 'origin/develop')]))?.name).toBe('dev')
    expect(mainBranch(refs([local('main'), local('develop')], [head('origin', 'origin/develop')]))?.name).toBe('develop')
    expect(mainBranch(refs([local('main'), local('trunk')], [head('team/a', 'team/a/trunk')]))?.name).toBe('trunk')
  })

  it('prefers origin over other remotes', () => {
    const r = refs([local('main'), local('develop')], [head('fork', 'fork/main'), head('origin', 'origin/develop')])
    expect(mainBranch(r)?.name).toBe('develop')
  })

  it('falls back to main, master, develop or trunk, then the first branch, never the excluded one', () => {
    expect(mainBranch(refs([local('feature'), local('master')]))?.name).toBe('master')
    expect(mainBranch(refs([local('main'), local('master')]), 'main')?.name).toBe('master')
    expect(mainBranch(refs([local('develop'), local('pre')], [head('origin', 'origin/develop')]), 'develop')?.name).toBe('pre')
    expect(mainBranch(refs([local('pre')]), 'pre')).toBeUndefined()
    expect(mainBranch(null)).toBeUndefined()
  })
})

describe('mainItTracks', () => {
  it('finds a branch whose push would go to a main branch of another name', () => {
    expect(mainItTracks({ name: 'my-fix', upstream: 'origin/main' })).toEqual({ remote: 'origin', branch: 'main' })
    for (const b of [{ name: 'main', upstream: 'origin/main' }, { name: 'x', upstream: 'origin/y' }, { name: 'x' }, { name: 'x', upstream: 'origin/main', upstreamGone: true }]) expect(mainItTracks(b)).toBeNull()
  })

  it('knows a main branch of any name by its remote or its service', () => {
    const b = { name: 'my-fix', upstream: 'origin/release/next' }
    const found = { remote: 'origin', branch: 'release/next' }
    expect(mainItTracks(b)).toBeNull()
    expect(mainItTracks(b, refs([], [head('origin', 'origin/release/next')]))).toEqual(found)
    expect(mainItTracks(b, refs([], [head('origin', 'origin/main')]))).toBeNull()
    expect(mainItTracks(b, null, ['origin/release/next'])).toEqual(found)
  })
})
