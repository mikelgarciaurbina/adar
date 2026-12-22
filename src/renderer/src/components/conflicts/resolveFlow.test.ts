// Unit tests for the conflict tool's resolve flow: which file opens next, the
// toasts, and continuing the operation with the drafted merge message.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RepoTab } from '@renderer/store/appStore'
import type { ConflictKind, RepoOperationState } from '@shared/types'

const actions = vi.hoisted(() => ({
  continueOperation: vi.fn(async (_repo: string, _message?: string) => undefined),
  markResolved: vi.fn(async (_repo: string, _paths: string[]) => true),
  openConflict: vi.fn(),
  showGraph: vi.fn()
}))
const toasts = vi.hoisted(() => {
  let id = 0
  type Opts = { actions: { label: string; onClick: () => void }[]; duration: number }
  return { success: vi.fn((_message: string, _opts?: Opts) => ++id), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() }
})
const apiMock = vi.hoisted(() => ({ resolveConflict: vi.fn(async (_repo: string, _path: string, _resolution: unknown) => undefined) }))
const dialogs = vi.hoisted(() => ({ choose: vi.fn(async (_opts: unknown): Promise<unknown> => null) }))

vi.mock('@renderer/actions/git', () => actions)
vi.mock('@renderer/components/common/toast', () => ({ toast: toasts }))
vi.mock('@renderer/api/client', () => ({ api: apiMock, isMac: true, newOpId: () => 'op', onAdarEvent: () => () => undefined }))
vi.mock('@renderer/components/common/dialogs', () => dialogs)

import { useApp } from '@renderer/store/appStore'
import { AdarError } from '@shared/errors'
import {
  advanceAfterResolve,
  
  continueWithDraft,
  
  
  isChangedOnDisk,
  markResolvedAndAdvance,
  resolveAndAdvance
} from './resolveFlow'

const REPO = '/repo'

function makeTab(state: RepoOperationState, conflicted: string[], centerPath: string | null): RepoTab {
  return {
    path: REPO,
    name: 'repo',
    info: {
      path: REPO,
      name: 'repo',
      gitDir: '/repo/.git',
      isBare: false,
      head: { sha: 'a'.repeat(40), branch: 'main', detached: false, unborn: false },
      state,
      remotes: []
    },
    refs: null,
    commits: [],
    hasMore: false,
    status: {
      staged: [],
      unstaged: [],
      conflicted: conflicted.map((path) => ({ path, kind: 'both-modified' as ConflictKind })),
      branch: 'main',
      upstream: null,
      ahead: 0,
      behind: 0
    },
    loading: { log: false, refs: false, status: false, more: false },
    error: null,
    selection: { kind: 'none' },
    multiSelect: [],
    center: centerPath ? { kind: 'conflict', path: centerPath } : { kind: 'graph' },
    search: { open: false, query: '', mode: 'message', results: [], index: 0, loading: false },
    hiddenRefs: [],
    soloRef: null,
    undoStack: [],
    redoStack: [],
    draft: { summary: '', description: '', amend: false },
    lastFetch: null
  }
}

function setTab(tab: RepoTab): void {
  useApp.setState({ tabs: [tab], activePath: REPO })
}
const tab = () => useApp.getState().tabs[0]
const patchTab = (patch: Partial<RepoTab>) => useApp.setState({ tabs: [{ ...tab(), ...patch }] })

beforeEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('advanceAfterResolve', () => {
  it('opens the next file in the original order and reports how many are left', () => {
    // b.txt was just resolved; the refreshed status still lists a.txt and c.txt.
    setTab(makeTab('merge', ['a.txt', 'c.txt'], 'b.txt'))
    advanceAfterResolve(REPO, 'b.txt', ['a.txt', 'b.txt', 'c.txt'])
    expect(actions.openConflict).toHaveBeenCalledWith(REPO, 'c.txt')
    expect(toasts.success).toHaveBeenCalledWith('Resolved b.txt · 2 conflicted files left')
  })

  it('stays quiet when the caller already toasted, and never steers a user who navigated away', () => {
    setTab(makeTab('merge', ['a.txt'], null))
    advanceAfterResolve(REPO, 'b.txt', ['a.txt', 'b.txt'], { quiet: true })
    expect(actions.openConflict).not.toHaveBeenCalled()
    expect(toasts.success).not.toHaveBeenCalled()
  })

  it('goes back to the graph when everything is resolved, and leaves the rest to the banner', () => {
    setTab(makeTab('cherry-pick', [], 'x.txt'))
    advanceAfterResolve(REPO, 'x.txt', ['x.txt'])
    expect(actions.showGraph).toHaveBeenCalledWith(REPO)
    expect(toasts.success).not.toHaveBeenCalled()
  })

  it('says that all is resolved where there is no banner to continue from', () => {
    setTab(makeTab('bisect', [], 'x.txt'))
    advanceAfterResolve(REPO, 'x.txt', ['x.txt'])
    expect(toasts.success).toHaveBeenCalledWith('All conflicts resolved')
  })
})

describe('continueWithDraft', () => {
  it('commits a merge with the drafted message and clears the draft once the merge is done', async () => {
    setTab(makeTab('merge', [], null))
    patchTab({ draft: { summary: 'Merge feature', description: 'Body text', amend: false } })
    actions.continueOperation.mockImplementationOnce(async () => {
      patchTab({ info: { ...tab().info!, state: 'none' } })
    })
    await continueWithDraft(REPO)
    expect(actions.continueOperation).toHaveBeenCalledWith(REPO, 'Merge feature\n\nBody text')
    expect(tab().draft.summary).toBe('')
  })

  it('keeps the draft when the merge did not complete, and sends no message for other operations', async () => {
    setTab(makeTab('merge', [], null))
    patchTab({ draft: { summary: 'Keep me', description: '', amend: false } })
    await continueWithDraft(REPO)
    expect(tab().draft.summary).toBe('Keep me')

    setTab(makeTab('rebase', [], null))
    patchTab({ draft: { summary: 'Unrelated draft', description: '', amend: false } })
    await continueWithDraft(REPO)
    expect(actions.continueOperation).toHaveBeenLastCalledWith(REPO, undefined)
  })
})

describe('resolveAndAdvance / markResolvedAndAdvance', () => {
  it('writes the resolution, refreshes and advances; busy is cleared afterwards', async () => {
    setTab(makeTab('merge', ['a.txt', 'b.txt'], 'a.txt'))
    const refresh = vi.spyOn(useApp.getState(), 'refresh').mockImplementation(async () => {
      patchTab({ status: { ...tab().status!, conflicted: [{ path: 'b.txt', kind: 'both-modified' }] } })
    })
    useApp.setState({ refresh })
    expect(await resolveAndAdvance(REPO, 'a.txt', { kind: 'ours' })).toBe(true)
    expect(apiMock.resolveConflict).toHaveBeenCalledWith(REPO, 'a.txt', { kind: 'ours' })
    expect(actions.openConflict).toHaveBeenCalledWith(REPO, 'b.txt')
    expect(Object.keys(useApp.getState().busy)).toEqual([])
  })

  it('reports a failed write and does not advance', async () => {
    setTab(makeTab('merge', ['a.txt'], 'a.txt'))
    apiMock.resolveConflict.mockRejectedValueOnce(new Error('disk full'))
    expect(await resolveAndAdvance(REPO, 'a.txt', { kind: 'theirs' })).toBe(false)
    expect(toasts.error).toHaveBeenCalled()
    expect(actions.openConflict).not.toHaveBeenCalled()
  })

  it('uses the shared markResolved action (which toasts) and advances quietly', async () => {
    setTab(makeTab('revert', ['a.txt', 'b.txt'], 'a.txt'))
    actions.markResolved.mockImplementationOnce(async () => {
      patchTab({ status: { ...tab().status!, conflicted: [{ path: 'b.txt', kind: 'both-modified' }] } })
      return true
    })
    expect(await markResolvedAndAdvance(REPO, 'a.txt')).toBe(true)
    expect(actions.markResolved).toHaveBeenCalledWith(REPO, ['a.txt'])
    expect(actions.openConflict).toHaveBeenCalledWith(REPO, 'b.txt')
    expect(toasts.success).not.toHaveBeenCalled()

    actions.markResolved.mockResolvedValueOnce(false)
    expect(await markResolvedAndAdvance(REPO, 'b.txt')).toBe(false)
  })
})

describe('resolveAndAdvance: file changed on disk since the merge tool loaded it', () => {
  const changed = () => new AdarError({ code: 'CONFLICT', message: 'a.txt changed on disk since it was loaded' })
  const content = { kind: 'content' as const, content: 'resolved\n', expected: 'a\n<<<<<<< HEAD\n' }

  function stubRefresh() {
    const refresh = vi.fn(async () => patchTab({ status: { ...tab().status!, conflicted: [] } }))
    useApp.setState({ refresh })
    return refresh
  }

  it('recognises only the CONFLICT refusal of a content resolution that carried `expected`', () => {
    expect(isChangedOnDisk(changed(), content)).toBe(true)
    expect(isChangedOnDisk({ code: 'CONFLICT', message: 'x' }, content)).toBe(true)
    expect(isChangedOnDisk(changed(), { kind: 'content', content: 'x' })).toBe(false)
    expect(isChangedOnDisk(changed(), { kind: 'ours' })).toBe(false)
    expect(isChangedOnDisk(new Error('disk full'), content)).toBe(false)
  })

  it('asks before overwriting; "Overwrite" saves again without the check', async () => {
    setTab(makeTab('merge', ['a.txt'], 'a.txt'))
    stubRefresh()
    apiMock.resolveConflict.mockRejectedValueOnce(changed())
    dialogs.choose.mockResolvedValueOnce('overwrite')
    expect(await resolveAndAdvance(REPO, 'a.txt', content, { onReload: vi.fn() })).toBe(true)
    expect(dialogs.choose).toHaveBeenCalledTimes(1)
    const opts = dialogs.choose.mock.calls[0][0] as { title: string; options: Array<{ value: string }> }
    expect(opts.title).toBe('a.txt changed on disk')
    expect(opts.options.map((o) => o.value)).toEqual(['reload', 'overwrite'])
    expect(apiMock.resolveConflict.mock.calls.map((c) => c[2])).toEqual([content, { kind: 'content', content: 'resolved\n' }])
    expect(toasts.error).not.toHaveBeenCalled()
    expect(Object.keys(useApp.getState().busy)).toEqual([])
  })

  it('"Reload from disk" reloads instead of writing; cancelling writes nothing either', async () => {
    setTab(makeTab('merge', ['a.txt'], 'a.txt'))
    const refresh = stubRefresh()
    const onReload = vi.fn()
    apiMock.resolveConflict.mockRejectedValueOnce(changed())
    dialogs.choose.mockResolvedValueOnce('reload')
    expect(await resolveAndAdvance(REPO, 'a.txt', content, { onReload })).toBe(false)
    expect(onReload).toHaveBeenCalledTimes(1)
    expect(apiMock.resolveConflict).toHaveBeenCalledTimes(1)

    apiMock.resolveConflict.mockRejectedValueOnce(changed())
    dialogs.choose.mockResolvedValueOnce(null)
    expect(await resolveAndAdvance(REPO, 'a.txt', content, { onReload })).toBe(false)
    expect(onReload).toHaveBeenCalledTimes(1)
    expect(apiMock.resolveConflict).toHaveBeenCalledTimes(2)
    expect(refresh).not.toHaveBeenCalled()
    expect(actions.showGraph).not.toHaveBeenCalled()
    expect(toasts.error).not.toHaveBeenCalled()
  })

  it('other failures are reported as before, without asking', async () => {
    setTab(makeTab('merge', ['a.txt'], 'a.txt'))
    apiMock.resolveConflict.mockRejectedValueOnce(new AdarError({ code: 'GIT_FAILED', message: 'index.lock exists' }))
    expect(await resolveAndAdvance(REPO, 'a.txt', content, { onReload: vi.fn() })).toBe(false)
    expect(dialogs.choose).not.toHaveBeenCalled()
    expect(toasts.error).toHaveBeenCalled()
  })
})
