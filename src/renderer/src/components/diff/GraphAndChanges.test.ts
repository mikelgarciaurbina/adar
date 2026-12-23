import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fitsBelow } from './changesModel'

const calls = vi.hoisted(() => ({ getCommitDetails: vi.fn() }))
vi.mock('@renderer/api/client', async (original) => ({
  ...(await original<typeof import('@renderer/api/client')>()),
  api: new Proxy(calls, { get: (known, prop: string) => (known as Record<string, unknown>)[prop] ?? (async () => undefined) })
}))
const { useApp } = await import('@renderer/store/appStore')
const { isOf, selectedScope, showChangesOf } = await import('@renderer/components/details/selectedChanges')
const { graphInSight } = await import('@renderer/store/panels')

const REPO = '/r'
const file = (path: string) => ({ path, status: 'modified' as const })
const commits = [{ sha: 'new' }, { sha: 'old' }]
const refs = { stashes: [{ index: 1, sha: 's1', baseSha: 'b1' }] }
const given = (tab: object) => ({ selection: { kind: 'none' }, multiSelect: [], commits, refs, ...tab }) as never
const center = () => useApp.getState().tabs[0].center
const open = (sha: string, path: string, below = true) =>
  useApp.setState({ tabs: [{ path: REPO, center: { kind: 'changes', files: [file(path)], targets: [{ kind: 'commit', sha, path }], path, below } } as never] })

describe('what the changes under the graph are of', () => {
  it('is what the right panel lists: a commit, two compared, a stash', () => {
    expect(selectedScope(given({ selection: { kind: 'commit', sha: 'new' } }))).toEqual({ kind: 'commit', sha: 'new' })
    expect(selectedScope(given({ selection: { kind: 'commit', sha: 'old' }, multiSelect: ['new', 'old'] }))).toEqual({ kind: 'compare', from: 'old', to: 'new' })
    expect(selectedScope(given({ selection: { kind: 'stash', index: 0, sha: 's1' } }))).toEqual({ kind: 'stash', index: 1, sha: 's1', baseSha: 'b1' })
  })

  it('is told apart from what was selected before, but not from its own comparison swapped', () => {
    const target = { kind: 'compare' as const, from: 'new', to: 'old', path: 'a' }
    expect(isOf(target, { kind: 'compare', from: 'old', to: 'new' })).toBe(true)
    expect(isOf(target, { kind: 'compare', from: 'old', to: 'other' })).toBe(false)
    expect(isOf({ kind: 'commit', sha: 'a', path: 'a' }, { kind: 'commit', sha: 'b' })).toBe(false)
    expect(isOf(undefined, { kind: 'commit', sha: 'b' })).toBe(false)
  })

  it('is nothing for the changes not committed, several commits or a stash that is gone', () => {
    expect(selectedScope(given({ selection: { kind: 'wip' } }))).toBeNull()
    expect(selectedScope(given({ selection: { kind: 'commit', sha: 'a' }, multiSelect: ['a', 'b', 'c'] }))).toBeNull()
    expect(selectedScope(given({ selection: { kind: 'stash', index: 0, sha: 'gone' } }))).toBeNull()
  })
})

describe('going to another commit', () => {
  beforeEach(() => {
    calls.getCommitDetails.mockReset()
  })

  it('shows its changes under the graph', async () => {
    open('c1', 'a.ts')
    calls.getCommitDetails.mockResolvedValue({ files: [file('b.ts')] })
    await showChangesOf(REPO, { kind: 'commit', sha: 'c2' }, () => true)
    expect(center()).toMatchObject({ kind: 'changes', below: true, targets: [{ kind: 'commit', sha: 'c2', path: 'b.ts' }] })
  })

  it('stays open on a commit that changes no file', async () => {
    open('c1', 'a.ts')
    calls.getCommitDetails.mockResolvedValue({ files: [] })
    await showChangesOf(REPO, { kind: 'commit', sha: 'empty' }, () => true)
    expect(center()).toMatchObject({ kind: 'changes', below: true, files: [] })
  })

  it('leaves alone a file already opened of it, another view, and what was left meanwhile', async () => {
    calls.getCommitDetails.mockResolvedValue({ files: [file('b.ts')] })
    open('c3', 'z.ts')
    await showChangesOf(REPO, { kind: 'commit', sha: 'c3' }, () => true)
    expect(center()).toMatchObject({ path: 'z.ts' })
    open('c1', 'a.ts', false)
    await showChangesOf(REPO, { kind: 'commit', sha: 'c4' }, () => true)
    expect(center()).toMatchObject({ below: false, path: 'a.ts' })
    open('c1', 'a.ts')
    await showChangesOf(REPO, { kind: 'commit', sha: 'c5' }, () => false)
    expect(center()).toMatchObject({ path: 'a.ts' })
  })

  it('closes rather than show the changes of another commit when its own cannot be read', async () => {
    open('c1', 'a.ts')
    calls.getCommitDetails.mockRejectedValue(new Error('no'))
    await showChangesOf(REPO, { kind: 'commit', sha: 'c6' }, () => true)
    expect(center()).toEqual({ kind: 'graph' })
  })
})

it('leaves the graph in sight only while it is above', () => {
  const changes = { kind: 'changes' as const, files: [], targets: [] }
  expect(graphInSight({ ...changes, below: true })).toBe(true)
  expect(graphInSight({ ...changes, below: false })).toBe(false)
  expect(graphInSight(changes)).toBe(false)
})

it('needs room for both', () => {
  expect(fitsBelow(700)).toBe(true)
  expect(fitsBelow(300)).toBe(false)
})
