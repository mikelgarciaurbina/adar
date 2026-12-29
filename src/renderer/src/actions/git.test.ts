// Unit tests for git actions: push of a branch behind its upstream (offer a force push before pushing,
// and after a rejection the refs did not foresee), deleting the checked-out branch and deleting a branch git
// calls not fully merged (asked about only when commits would be lost).

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HistoryEntry, RepoTab } from '@renderer/store/appStore'
import type { Ref } from '@shared/types'

type FormOpts = {
  title: string
  message: string
  confirmLabel: string
  fields: { name: string; options: { value: string }[]; defaultValue?: string }[]
}

const apiMock = vi.hoisted(() => ({
  push: vi.fn(async (_repo: string, _opts: unknown): Promise<void> => undefined),
  checkout: vi.fn(async (_repo: string, _ref: string, _opts?: unknown): Promise<void> => undefined),
  deleteBranch: vi.fn(async (_repo: string, _name: string, _opts?: unknown): Promise<void> => undefined),
  createBranch: vi.fn(async (): Promise<void> => undefined),
  merge: vi.fn(async () => ({ ok: true, state: 'none', conflicts: [], message: '', moved: { from: 'b'.repeat(40), to: 'c'.repeat(40), branch: 'next' } })),
  reset: vi.fn(async (): Promise<void> => undefined),
  commit: vi.fn(async (): Promise<string> => 'd'.repeat(40)),
  cancelCommit: vi.fn(async (): Promise<boolean> => true),
  fetch: vi.fn(async (): Promise<void> => undefined),
  stashSave: vi.fn(async (_repo: string, _opts: unknown): Promise<string> => 'new'),
  stashDrop: vi.fn(async (): Promise<void> => undefined),
  stashApply: vi.fn(async () => ({ ok: true, state: 'none', conflicts: [], message: '' })),
  getRefs: vi.fn(async () => ({ stashes: [{ sha: 'older', index: 0 }, { sha: 'new', index: 1 }] })),
  getBranchOwnCommits: vi.fn(async (_repo: string, _name: string): Promise<number> => 0)
}))
const dialogs = vi.hoisted(() => ({
  choose: vi.fn(),
  confirm: vi.fn(async (_opts: { title: string; message: string; confirmLabel: string; danger: boolean }) => true),
  form: vi.fn(async (_opts: FormOpts): Promise<Record<string, string> | null> => null),
  prompt: vi.fn(),
  validateRefName: () => null
}))
const toasts = vi.hoisted(() => ({ success: vi.fn((_m: string) => 7), error: vi.fn(), info: vi.fn(), warning: vi.fn(), loading: vi.fn(() => 1), update: vi.fn(), dismiss: vi.fn() }))

vi.mock('@renderer/api/client', () => ({ api: apiMock, isMac: true, isElectron: true, newOpId: () => 'op', onAdarEvent: () => () => undefined }))
vi.mock('@renderer/components/common/dialogs', () => dialogs)
vi.mock('@renderer/components/common/toast', () => ({ toast: toasts }))

import { usePulls } from '@renderer/components/pulls/pullStore'
import { useApp } from '@renderer/store/appStore'
import { AdarError } from '@shared/errors'
import type { PullRequest, RepoPullRequests } from '@shared/hosting'
import { checkoutRemote, commit, deleteBranch, dropStash, fetchAll, merge, push, reset, silentFetch, stash } from './git'

const REPO = '/repo'

function branch(name: string, extra: Partial<Ref> = {}): Ref {
  return { name, fullName: `refs/heads/${name}`, type: 'branch', sha: 'a'.repeat(40), upstream: `origin/${name}`, ...extra }
}

function setBranches(branches: Ref[], remotes: Ref[] = []): void {
  const tab = {
    path: REPO,
    commits: [],
    name: 'repo',
    info: {
      path: REPO,
      name: 'repo',
      gitDir: '/repo/.git',
      isBare: false,
      head: { sha: 'a'.repeat(40), branch: 'next', detached: false, unborn: false },
      state: { kind: 'none' },
      remotes: [{ name: 'origin', fetchUrl: 'x', pushUrl: 'x' }]
    },
    refs: { head: { sha: 'a'.repeat(40), branch: 'next', detached: false, unborn: false }, branches, remotes, tags: [], stashes: [], submodules: [] }
  } as unknown as RepoTab
  useApp.setState({ tabs: [tab], busy: {}, refresh: vi.fn(async () => undefined), pushHistory: vi.fn() })
}

const rejected = () =>
  new AdarError({
    code: 'GIT_FAILED',
    message: 'Push rejected: the remote branch has commits you do not have. Pull first, or force push.',
    stderr: " ! [rejected]        next -> next (fetch first)\nerror: failed to push some refs to 'x'"
  })

const forceModes = () => apiMock.push.mock.calls.map(([, o]) => (o as { force: unknown }).force)

beforeEach(() => {
  vi.clearAllMocks()
  usePulls.setState({ repos: {} })
})

describe('push of a branch behind its upstream', () => {
  it('offers a force push with lease before pushing a diverged branch', async () => {
    setBranches([branch('next', { isHead: true, ahead: 16, behind: 1 })])
    await push(REPO)
    expect(dialogs.confirm).toHaveBeenCalledTimes(1)
    expect(dialogs.confirm.mock.calls[0][0]).toMatchObject({
      title: 'Force push next?',
      message:
        'origin/next has 1 commit that next does not have. Force pushing replaces origin/next with your local next and removes that commit from the remote for everyone.',
      confirmLabel: 'Force push',
      danger: true
    })
    expect(forceModes()).toEqual(['with-lease'])
    expect(toasts.success).toHaveBeenCalledWith('Force pushed next')
  })

  it('does not push when the force push is cancelled', async () => {
    setBranches([branch('next', { isHead: true, ahead: 0, behind: 2 })])
    dialogs.confirm.mockResolvedValueOnce(false)
    await push(REPO)
    expect(dialogs.confirm.mock.calls[0][0]).toMatchObject({ message: expect.stringContaining('origin/next has 2 commits') })
    expect(apiMock.push).not.toHaveBeenCalled()
  })

  it('pushes right away when the branch is not behind', async () => {
    setBranches([branch('next', { isHead: true, ahead: 2, behind: 0 })])
    await push(REPO)
    expect(dialogs.confirm).not.toHaveBeenCalled()
    expect(forceModes()).toEqual([false])
    expect(toasts.success).toHaveBeenCalledWith('Pushed next to origin/next')
  })

  it('asks once when a force push was requested explicitly', async () => {
    setBranches([branch('next', { isHead: true, ahead: 1, behind: 1 })])
    await push(REPO, { force: 'with-lease' })
    expect(dialogs.confirm).toHaveBeenCalledTimes(1)
    expect(forceModes()).toEqual(['with-lease'])
  })

  it('offers a force push when the remote rejects a push the refs did not foresee', async () => {
    setBranches([branch('next', { isHead: true, ahead: 1, behind: 0 })])
    apiMock.push.mockRejectedValueOnce(rejected())
    await push(REPO)
    expect(dialogs.confirm.mock.calls[0][0]).toMatchObject({ title: 'Push rejected', confirmLabel: 'Force push' })
    expect(forceModes()).toEqual([false, 'with-lease'])
  })
})

describe('delete of the checked-out branch', () => {
  const originHead: Ref = { name: 'origin/HEAD', fullName: 'refs/remotes/origin/HEAD', type: 'remote', sha: 'b'.repeat(40), remote: 'origin', isSymbolic: true, target: 'origin/develop' }

  it('asks which branch to check out, preselecting the remote default branch, then deletes', async () => {
    const pre = branch('pre', { isHead: true })
    setBranches([pre, branch('main'), branch('develop'), branch('feature/x', { upstream: undefined })], [originHead])
    dialogs.form.mockResolvedValueOnce({ target: 'main' })
    await deleteBranch(REPO, pre)
    const opts = dialogs.form.mock.calls[0][0]
    expect(opts).toMatchObject({ title: 'Delete branch pre?', confirmLabel: 'Check out and delete', danger: true })
    expect(opts.message).toBe('pre is checked out, so Adar checks out another branch before deleting it. The remote branch origin/pre is not deleted.')
    expect(opts.fields[0].options.map((o) => o.value)).toEqual(['main', 'develop', 'feature/x'])
    expect(opts.fields[0].defaultValue).toBe('develop')
    expect(apiMock.checkout).toHaveBeenCalledWith(REPO, 'main', { force: undefined })
    expect(apiMock.deleteBranch).toHaveBeenCalledWith(REPO, 'pre', { force: false, expect: 'a'.repeat(40) })
    expect(apiMock.checkout.mock.invocationCallOrder[0]).toBeLessThan(apiMock.deleteBranch.mock.invocationCallOrder[0])
    expect(dialogs.confirm).not.toHaveBeenCalled()
    expect(toasts.success).toHaveBeenCalledWith('Deleted branch pre')
  })

  it('does nothing when cancelled or when the checkout fails', async () => {
    const pre = branch('pre', { isHead: true })
    setBranches([pre, branch('main')])
    await deleteBranch(REPO, pre)
    expect(dialogs.form.mock.calls[0][0].fields[0].defaultValue).toBe('main')
    expect(apiMock.checkout).not.toHaveBeenCalled()

    dialogs.form.mockResolvedValueOnce({ target: 'main' })
    apiMock.checkout.mockRejectedValueOnce(new AdarError({ code: 'GIT_FAILED', message: 'boom' }))
    await deleteBranch(REPO, pre)
    expect(apiMock.deleteBranch).not.toHaveBeenCalled()
  })

  it('refuses when it is the only local branch', async () => {
    const pre = branch('pre', { isHead: true })
    setBranches([pre])
    await deleteBranch(REPO, pre)
    expect(dialogs.form).not.toHaveBeenCalled()
    expect(toasts.warning).toHaveBeenCalledWith('pre is the only local branch. Create another branch to delete it.')
  })

  it('still confirms and deletes another branch directly', async () => {
    const pre = branch('pre')
    setBranches([branch('main', { isHead: true }), pre])
    await deleteBranch(REPO, pre)
    expect(dialogs.form).not.toHaveBeenCalled()
    expect(dialogs.confirm.mock.calls[0][0]).toMatchObject({ title: 'Delete branch pre?', confirmLabel: 'Delete' })
    expect(apiMock.checkout).not.toHaveBeenCalled()
    expect(apiMock.deleteBranch).toHaveBeenCalledWith(REPO, 'pre', { force: false, expect: 'a'.repeat(40) })
  })
})

describe('delete of a branch git calls not fully merged', () => {
  const notMerged = () =>
    new AdarError({ code: 'GIT_FAILED', message: "error: the branch 'feat' is not fully merged", stderr: "error: the branch 'feat' is not fully merged\nhint: If you are sure you want to delete it, run 'git branch -D feat'" })
  const forces = () => apiMock.deleteBranch.mock.calls.map(([, , o]) => (o as { force: boolean }).force)
  const mergedPull = (p: Partial<PullRequest> = {}): PullRequest => ({ provider: 'github', number: 41, state: 'merged', headRef: 'feat', headSha: 'a'.repeat(40), headFork: null, ...p }) as PullRequest
  const setPulls = (list: PullRequest[]) =>
    usePulls.setState({ repos: { [REPO]: { data: { remote: 'origin', defaultBranch: 'main', pulls: list } as RepoPullRequests, error: null, loading: false, at: 1 } } })
  // Merged on the remote, and its branch deleted there: git has only HEAD to compare it with.
  const feat = () => branch('feat', { upstreamGone: true })

  it('deletes without a second question when every commit is in another branch', async () => {
    setBranches([branch('main', { isHead: true }), feat()])
    apiMock.deleteBranch.mockRejectedValueOnce(notMerged())
    await deleteBranch(REPO, feat())
    expect(dialogs.confirm).toHaveBeenCalledTimes(1)
    // The branch is gone on the remote: nothing to say about it.
    expect(dialogs.confirm.mock.calls[0][0]).toMatchObject({ title: 'Delete branch feat?', message: undefined })
    expect(apiMock.getBranchOwnCommits).toHaveBeenCalledWith(REPO, 'feat')
    expect(forces()).toEqual([false, true])
    expect(toasts.success).toHaveBeenCalledWith('Deleted branch feat')
    expect(useApp.getState().pushHistory).toHaveBeenCalledTimes(1)
  })

  it('says how many commits would be lost, and deletes only on a yes', async () => {
    setBranches([branch('main', { isHead: true }), feat()])
    apiMock.deleteBranch.mockRejectedValueOnce(notMerged())
    apiMock.getBranchOwnCommits.mockResolvedValueOnce(3)
    dialogs.confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await deleteBranch(REPO, feat())
    expect(dialogs.confirm.mock.calls[1][0]).toMatchObject({
      title: 'feat is not fully merged',
      message: 'It has 3 commits that are in no other branch, here or on a remote. After deleting, only Undo brings them back. Delete anyway?',
      confirmLabel: 'Force delete',
      danger: true
    })
    expect(forces()).toEqual([false])
    expect(toasts.success).not.toHaveBeenCalled()

    apiMock.deleteBranch.mockRejectedValueOnce(notMerged())
    apiMock.getBranchOwnCommits.mockResolvedValueOnce(1)
    await deleteBranch(REPO, feat())
    expect(dialogs.confirm.mock.calls[3][0].message).toBe('It has 1 commit that is in no other branch, here or on a remote. After deleting, only Undo brings it back. Delete anyway?')
    expect(forces()).toEqual([false, false, true])
    expect(toasts.success).toHaveBeenCalledWith('Deleted branch feat')
  })

  it('deletes a branch whose pull request was merged with this very commit, and says so', async () => {
    setBranches([branch('main', { isHead: true }), feat()])
    setPulls([mergedPull({ provider: 'gitlab', number: 12 })])
    apiMock.deleteBranch.mockRejectedValueOnce(notMerged())
    apiMock.getBranchOwnCommits.mockResolvedValueOnce(2)
    await deleteBranch(REPO, feat())
    expect(dialogs.confirm).toHaveBeenCalledTimes(1)
    expect(forces()).toEqual([false, true])
    expect(toasts.update).toHaveBeenCalledWith(7, expect.objectContaining({ detail: 'Its merge request !12 was merged' }))
  })

  it('still asks when the branch moved on after its pull request, or the pull request is not merged', async () => {
    setBranches([branch('main', { isHead: true }), feat()])
    setPulls([mergedPull({ headSha: 'b'.repeat(40) }), mergedPull({ number: 42, state: 'closed' })])
    apiMock.deleteBranch.mockRejectedValueOnce(notMerged())
    apiMock.getBranchOwnCommits.mockResolvedValueOnce(2)
    dialogs.confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await deleteBranch(REPO, feat())
    expect(dialogs.confirm.mock.calls[1][0]).toMatchObject({ title: 'feat is not fully merged', message: expect.stringContaining('It has 2 commits') })
    expect(forces()).toEqual([false])
  })

  it('asks as before when the commits could not be counted', async () => {
    setBranches([branch('main', { isHead: true }), feat()])
    apiMock.deleteBranch.mockRejectedValueOnce(notMerged())
    apiMock.getBranchOwnCommits.mockRejectedValueOnce(new AdarError({ code: 'GIT_FAILED', message: 'boom' }))
    dialogs.confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await deleteBranch(REPO, feat())
    expect(dialogs.confirm.mock.calls[1][0]).toMatchObject({ message: 'Deleting it may lose commits that are not on any other branch. Delete anyway?', confirmLabel: 'Force delete' })
    expect(forces()).toEqual([false])
  })

  it('reports any other failure without counting or forcing', async () => {
    setBranches([branch('main', { isHead: true }), feat()])
    apiMock.deleteBranch.mockRejectedValueOnce(new AdarError({ code: 'INVALID_ARGUMENT', message: "cannot delete branch 'feat' used by worktree" }))
    await deleteBranch(REPO, feat())
    expect(apiMock.getBranchOwnCommits).not.toHaveBeenCalled()
    expect(forces()).toEqual([false])
    expect(toasts.error).toHaveBeenCalledTimes(1)
  })
})

describe('stashing only what is staged', () => {
  it('asks git for that alone, and undoes that very stash', async () => {
    setBranches([branch('next')])
    const tab = useApp.getState().tabs[0]
    useApp.setState({ tabs: [{ ...tab, refs: { ...tab.refs!, stashes: [{ sha: 'new', index: 0 }] as never } }] })
    await stash(REPO, { staged: true })
    expect(apiMock.stashSave).toHaveBeenLastCalledWith(REPO, { message: undefined, staged: true })
    const entry = vi.mocked(useApp.getState().pushHistory).mock.calls[0][1] as HistoryEntry
    await entry.undo()
    expect(apiMock.stashApply).toHaveBeenLastCalledWith(REPO, 1, { pop: true, restoreIndex: true, sha: 'new' })
  })
})

describe('undo in the toast', () => {
  const offered = () => (toasts.update.mock.calls.at(-1)![1] as { actions?: { label: string; onClick: () => void }[] }).actions?.[0]
  const entries: HistoryEntry[] = []
  beforeEach(() => {
    entries.length = 0
    setBranches([branch('next', { isHead: true }), branch('feat')])
    useApp.setState({ pushHistory: vi.fn((_repo, entry) => void entries.push(entry)) })
  })

  it('offers it for what was just done, and only in the newest toast', async () => {
    await deleteBranch(REPO, branch('feat'))
    expect(toasts.update).toHaveBeenLastCalledWith(7, expect.objectContaining({ detail: 'It was at aaaaaaa', actions: [expect.objectContaining({ label: 'Undo', hint: '⌘Z' })] }))
    toasts.success.mockReturnValueOnce(8)
    await deleteBranch(REPO, branch('feat'))
    expect(toasts.update).toHaveBeenCalledWith(7, { actions: undefined })
    expect(offered()?.label).toBe('Undo')
  })

  it('undoes that action or nothing', async () => {
    await deleteBranch(REPO, branch('feat'))
    const undo = vi.fn(async () => true)
    const tab = useApp.getState().tabs[0]
    const newer = { label: 'Commit "x"', undo: async () => undefined, redo: async () => undefined }
    useApp.setState({ undo, tabs: [{ ...tab, undoStack: [entries[0] as never, newer], redoStack: [] }] })
    offered()!.onClick()
    await vi.waitFor(() => expect(toasts.info).toHaveBeenCalledWith('Undo “Commit "x"” first'))
    expect(undo).not.toHaveBeenCalled()
  })

  it('takes the branch back after a merge without touching uncommitted changes', async () => {
    await merge(REPO, 'feat')
    expect(entries[0].label).toBe('Merge feat')
    const at = { sha: 'c'.repeat(40), branch: 'next' }
    expect(entries[0].head).toEqual(at)
    await entries[0].undo(at)
    expect(apiMock.reset).toHaveBeenCalledWith(REPO, 'b'.repeat(40), 'keep', at)
    apiMock.merge.mockResolvedValueOnce({ ok: true, state: 'none', conflicts: [], message: '' } as never)
    await merge(REPO, 'feat')
    expect(entries).toHaveLength(1)
  })

  it('amends and resets only from the HEAD the user saw, and undoes a commit only from that commit', async () => {
    const seen = { sha: 'a'.repeat(40), branch: 'next' }
    await commit(REPO, 'Again', { amend: true })
    expect(apiMock.commit).toHaveBeenCalledWith(REPO, expect.objectContaining({ amend: true, expect: seen }))
    expect(entries[0].head).toEqual({ sha: 'd'.repeat(40), branch: 'next' })
    await reset(REPO, 'e'.repeat(40), 'mixed')
    expect(apiMock.reset).toHaveBeenCalledWith(REPO, 'e'.repeat(40), 'mixed', seen)
    expect(entries[1].head).toEqual({ sha: 'e'.repeat(40), branch: 'next' })
  })

  it('protects the first commit with the name of the branch the user saw', async () => {
    const tab = useApp.getState().tabs[0]
    const head = { sha: null, branch: 'first', detached: false, unborn: true }
    useApp.setState({ tabs: [{ ...tab, refs: { ...tab.refs!, head } }] })
    await commit(REPO, 'First', { paths: ['a.ts'] })
    expect(apiMock.commit).toHaveBeenLastCalledWith(REPO, expect.objectContaining({ expect: { sha: null, branch: 'first' } }))
  })

  it('commits from the HEAD there was when it was asked for, not from the one there is by then', async () => {
    const asked = { sha: 'f'.repeat(40), branch: 'before' }
    await commit(REPO, 'Theirs', { paths: ['a.ts'], expect: asked })
    expect(apiMock.commit).toHaveBeenLastCalledWith(REPO, expect.objectContaining({ expect: asked }))
  })

  it('undoes and redoes a commit of some files without the composer or the files as they are now', async () => {
    const tab = useApp.getState().tabs[0]
    useApp.setState({ tabs: [{ ...tab, draft: { summary: 'Mine', description: '' }, commits: [{ sha: 'a'.repeat(40), parents: ['b'] }] } as unknown as RepoTab] })
    await commit(REPO, 'Theirs', { paths: ['a.ts'] })
    expect(apiMock.commit).toHaveBeenLastCalledWith(REPO, expect.objectContaining({ paths: ['a.ts'], expect: { sha: 'a'.repeat(40), branch: 'next' } }))
    const at = { sha: 'd'.repeat(40), branch: 'next' }
    const entry = entries.at(-1)!
    await entry.undo(at)
    expect(useApp.getState().tabs[0].draft.summary).toBe('Mine')
    apiMock.commit.mockClear()
    await entry.redo(at)
    expect(apiMock.commit).not.toHaveBeenCalled()
    expect(apiMock.reset).toHaveBeenLastCalledWith(REPO, 'd'.repeat(40), 'soft', at)
  })
})

describe('what changed since it was on screen', () => {
  const recorded = () => vi.mocked(useApp.getState().pushHistory).mock.calls.at(-1)?.[1] as HistoryEntry | undefined

  it('asks where a branch that tracks main is to be pushed', async () => {
    setBranches([branch('next', { isHead: true, ahead: 1, behind: 0, upstream: 'origin/main' })])
    dialogs.choose.mockResolvedValueOnce(null)
    await push(REPO)
    expect(dialogs.choose.mock.calls[0][0]).toMatchObject({ title: 'Push next to origin/main?' })
    expect(apiMock.push).not.toHaveBeenCalled()
    dialogs.choose.mockResolvedValueOnce('own')
    await push(REPO)
    expect(apiMock.push).toHaveBeenLastCalledWith(REPO, expect.objectContaining({ remote: 'origin', branch: 'next', remoteBranch: 'next', setUpstream: true }))
    dialogs.choose.mockResolvedValueOnce('main')
    await push(REPO)
    expect(apiMock.push.mock.calls.at(-1)![1]).not.toMatchObject({ setUpstream: true })
  })

  it('deletes the stash that was chosen', async () => {
    setBranches([branch('next')])
    await dropStash(REPO, { index: 0, sha: 'older' })
    expect(apiMock.stashDrop).toHaveBeenCalledWith(REPO, 0, 'older')
  })

  it('resets the branch the question named, or none', async () => {
    setBranches([branch('next', { isHead: true })])
    dialogs.choose.mockImplementationOnce(async () => {
      const now = useApp.getState().tabs[0]
      const head = { sha: 'e'.repeat(40), branch: 'other', detached: false, unborn: false }
      useApp.setState({ tabs: [{ ...now, info: { ...now.info!, head }, refs: { ...now.refs!, head } }] })
      return 'hard'
    })
    await reset(REPO, 'c'.repeat(40))
    expect(apiMock.reset).toHaveBeenCalledWith(REPO, 'c'.repeat(40), 'hard', expect.objectContaining({ sha: 'a'.repeat(40), branch: 'next' }))
  })

  it('does not check out a branch of the same name that is somewhere else without saying so', async () => {
    setBranches([branch('main', { upstream: 'origin/main' })])
    const theirs = { ...branch('upstream/main'), type: 'remote', remote: 'upstream', sha: 'f'.repeat(40) } as Ref
    dialogs.choose.mockResolvedValueOnce(null)
    await checkoutRemote(REPO, theirs)
    expect(dialogs.choose.mock.calls[0][0]).toMatchObject({ title: 'You already have a branch called main' })
    expect(apiMock.checkout).not.toHaveBeenCalled()
  })

  it('can undo a commit whose parent the graph does not show, and keeps the draft typed since', async () => {
    setBranches([branch('next', { isHead: true })])
    const updateDraft = vi.fn()
    useApp.setState({ updateDraft })
    await commit(REPO, 'one')
    const entry = recorded()!
    const now = useApp.getState().tabs[0]
    useApp.setState({ tabs: [{ ...now, draft: { summary: 'typed for the next one', description: '', amend: false } }] })
    await entry.undo()
    expect(updateDraft).not.toHaveBeenCalled()
    useApp.setState({ tabs: [{ ...now, draft: { summary: '', description: '', amend: false } }] })
    await entry.undo()
    expect(updateDraft).toHaveBeenCalledWith(REPO, { summary: 'one', description: '' })
  })
})

describe('a commit whose hooks take long', () => {
  it('offers to stop it after a while, and says it was stopped', async () => {
    vi.useFakeTimers()
    try {
      setBranches([branch('next', { isHead: true })])
      let stop = (_e: Error): void => undefined
      apiMock.commit.mockImplementationOnce(() => new Promise((_done, fail) => (stop = fail)))
      const done = commit(REPO, 'one')
      await vi.advanceTimersByTimeAsync(4000)
      expect(toasts.loading).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1500)
      const [said, opts] = toasts.loading.mock.calls[0] as unknown as [string, { actions: { label: string; onClick: () => void }[] }]
      expect([said, opts.actions[0].label]).toEqual(['Still committing in repo', 'Cancel commit'])
      opts.actions[0].onClick()
      expect(apiMock.cancelCommit).toHaveBeenCalledWith(REPO)
      stop(new AdarError({ code: 'CANCELLED', message: 'Cancelled' }))
      expect(await done).toBeNull()
      expect(toasts.info).toHaveBeenCalledWith('Commit cancelled. Your changes are still here.')
      expect(toasts.dismiss).toHaveBeenCalled()
      expect(toasts.error).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('an automatic fetch that is not let in', () => {
  const refused = () => new AdarError({ code: 'AUTH_FAILED', message: 'Authentication required for example.com' })
  const said = () => useApp.getState().tabs[0].fetchRefused ?? null

  it('is told until a fetch works, and no more once the user saw it fail', async () => {
    setBranches([branch('next', { isHead: true })])
    apiMock.fetch.mockRejectedValueOnce(new AdarError({ code: 'NETWORK', message: 'offline' }))
    await silentFetch(REPO)
    expect(said()).toBeNull()
    apiMock.fetch.mockRejectedValueOnce(refused())
    await silentFetch(REPO)
    expect(said()).toBe('Authentication required for example.com')
    expect(toasts.error).not.toHaveBeenCalled()
    await silentFetch(REPO)
    expect(said()).toBeNull()

    apiMock.fetch.mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused())
    await silentFetch(REPO)
    await fetchAll(REPO)
    expect(said()).toBeNull()
    await silentFetch(REPO)
    expect(said()).toBeNull()
    await fetchAll(REPO)
    apiMock.fetch.mockRejectedValueOnce(refused())
    await silentFetch(REPO)
    expect(said()).not.toBeNull()
  })
})

it('asks before pushing to the main branch a remote names, whatever it is called', async () => {
  const head = { name: 'origin/HEAD', fullName: 'refs/remotes/origin/HEAD', type: 'remote', sha: 'b'.repeat(40), remote: 'origin', isSymbolic: true, target: 'origin/release' } as Ref
  setBranches([branch('my-fix', { isHead: true, upstream: 'origin/release', ahead: 1 })], [head])
  dialogs.choose.mockResolvedValueOnce('own')
  await push(REPO)
  expect(dialogs.choose.mock.calls[0][0]).toMatchObject({ title: 'Push my-fix to origin/release?' })
  expect(apiMock.push.mock.calls[0][1]).toMatchObject({ remote: 'origin', remoteBranch: 'my-fix', setUpstream: true })
})
