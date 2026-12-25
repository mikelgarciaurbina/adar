// What removing a worktree, or cleaning up after a merge, must never take with it: work that is nowhere else.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => [] as unknown[][])
const answers = vi.hoisted(() => ({}) as Record<string, (...a: never[]) => unknown>)
vi.mock('@renderer/api/client', () => ({
  api: new Proxy({}, { get: (_t, method: string) => async (...args: never[]) => (calls.push([method, ...args]), answers[method]?.(...args)) }),
  isMac: true,
  isElectron: true,
  platform: 'darwin',
  newOpId: () => 'op',
  setZoom: () => undefined,
  onAdarEvent: () => () => undefined
}))
const dialogs = vi.hoisted(() => ({ confirm: vi.fn(async (_o: { title: string; message?: unknown }) => true), choose: vi.fn(), form: vi.fn(), prompt: vi.fn(), validateRefName: () => null }))
vi.mock('@renderer/components/common/dialogs', () => dialogs)
const toasts = vi.hoisted(() => ({ success: vi.fn((_m: string) => 7), error: vi.fn(), info: vi.fn(), warning: vi.fn(), loading: vi.fn(() => 1), update: vi.fn(), dismiss: vi.fn() }))
vi.mock('@renderer/components/common/toast', () => ({ toast: toasts }))

import type { RepoPullRequests, PullRequest } from '@shared/hosting'
import type { Worktree } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/types'
import { addCloseGuard, useApp } from '@renderer/store/appStore'
import { cleanUpAfterMerge } from './pulls'
import { finishWorktree, removeWorktree } from './worktrees'

const [BASE, MERGED, LATER] = ['a', 'b', 'c'].map((c) => c.repeat(40))
const ref = (name: string, sha: string, extra = {}) => ({ name, fullName: `refs/heads/${name}`, type: 'branch', sha, isHead: false, ...extra })
let featAt = MERGED
let remoteAt = MERGED
const refs = () => ({
  head: { sha: BASE, branch: 'main', detached: false },
  branches: [ref('main', BASE, { isHead: true }), ref('feat', featAt, { upstream: 'origin/feat' })],
  remotes: [ref('origin/feat', remoteAt, { type: 'remote', fullName: 'refs/remotes/origin/feat' })],
  tags: [],
  stashes: [],
  worktreeHeads: []
})
const tab = (path: string) =>
  ({
    path,
    name: path.slice(1),
    info: { path, head: refs().head, remotes: [{ name: 'origin' }], state: 'none', ...(path === '/wt' && { mainWorktree: '/main' }) },
    refs: refs(),
    status: { staged: [], unstaged: [], conflicted: [] },
    commits: [],
    loading: {},
    error: null,
    selection: { kind: 'none' },
    multiSelect: [],
    center: { kind: 'graph' },
    hiddenRefs: [],
    soloRef: null,
    undoStack: [],
    redoStack: [],
    draft: {},
    search: {}
  }) as never
const wt = (extra: Partial<Worktree> = {}) => ({ path: '/wt', name: 'wt', branch: 'feat', changes: 0, changedFiles: [], detached: false, sha: featAt, ...extra }) as Worktree
const pr = (extra: Partial<PullRequest> = {}) => ({ provider: 'github', number: 7, title: 't', state: 'merged', headRef: 'feat', headSha: MERGED, headFork: null, baseRef: 'main', commitCount: 1, ...extra }) as PullRequest
const data = { provider: 'github', host: 'github.com', owner: 'o', name: 'r', remote: 'origin', deleteBranchOnMerge: false, pulls: [] } as unknown as RepoPullRequests
const deleted = () => calls.filter(([m]) => /^(removeWorktree|deleteBranch|deleteRemoteBranch)$/.test(m as string))

let refuse = false
addCloseGuard(async () => !refuse && (() => undefined))
beforeEach(() => {
  vi.clearAllMocks()
  dialogs.confirm.mockResolvedValue(true)
  calls.length = 0
  refuse = false
  featAt = remoteAt = MERGED
  for (const k of Object.keys(answers)) delete answers[k]
  Object.assign(answers, {
    getRepoInfo: (p: string) => (tab(p) as { info: unknown }).info,
    getRefs: refs,
    getLog: () => ({ commits: [], hasMore: false }),
    getStatus: () => ({ staged: [], unstaged: [], conflicted: [] }),
    getWorktrees: () => [],
    getWorktreeOwnCommits: () => 0,
    getBranchOwnCommits: () => 0
  })
  useApp.setState({ tabs: [tab('/main'), tab('/wt')], activePath: '/wt', busy: {}, settings: { ...DEFAULT_SETTINGS }, ready: true })
})

describe('removing a worktree', () => {
  it('stops when its tab stays open', async () => {
    refuse = true
    await removeWorktree('/main', wt())
    await finishWorktree('/main', wt(), pr(), data)
    expect(deleted()).toEqual([])
    expect(useApp.getState().tabs.map((t) => t.path)).toContain('/wt')
  })

  it('says how many commits only a detached one keeps, whatever the graph shows', async () => {
    answers.getWorktreeOwnCommits = () => 3
    dialogs.confirm.mockResolvedValue(false)
    await removeWorktree('/main', wt({ detached: true, branch: null }))
    expect(JSON.stringify(dialogs.confirm.mock.calls[0][0])).toMatch(/3 commits/)
    expect(deleted()).toEqual([])
  })

  it('never forces it when it is done again', async () => {
    await removeWorktree('/main', wt())
    await useApp.getState().undo('/main')
    calls.length = 0
    await useApp.getState().redo('/main')
    expect(deleted()).toEqual([['removeWorktree', '/main', '/wt', { force: false }]])
  })
})

describe('after a merge', () => {
  it('asks before a worktree goes with commits the merge did not have', async () => {
    featAt = LATER
    useApp.setState({ tabs: [tab('/main'), tab('/wt')] })
    answers.getBranchOwnCommits = () => 2
    dialogs.confirm.mockResolvedValue(false)
    await finishWorktree('/main', wt(), pr(), data)
    expect(dialogs.confirm.mock.calls[0][0].message).toMatch(/2 commits are in no other branch/)
    expect(deleted()).toEqual([])
  })

  it('deletes the branch where the user saw it, here and on the remote', async () => {
    await finishWorktree('/main', wt(), pr(), data)
    expect(deleted()).toEqual([
      ['removeWorktree', '/main', '/wt', { force: false }],
      ['deleteBranch', '/main', 'feat', { force: true, expect: MERGED }],
      ['deleteRemoteBranch', '/main', 'origin', 'feat', { expect: MERGED }]
    ])
  })

  it('leaves the remote branch when someone pushed to it since, or the local one stays', async () => {
    remoteAt = LATER
    useApp.setState({ tabs: [tab('/main')], activePath: '/main' })
    await cleanUpAfterMerge('/main', pr(), data)
    expect(deleted().map(([m]) => m)).toEqual(['deleteBranch'])

    calls.length = 0
    remoteAt = MERGED
    featAt = LATER
    answers.getBranchOwnCommits = () => 1
    answers.deleteBranch = () => {
      throw Object.assign(new Error('not fully merged'), { code: 'NOT_MERGED', stderr: "error: The branch 'feat' is not fully merged." })
    }
    dialogs.confirm.mockResolvedValue(false)
    useApp.setState({ tabs: [tab('/main')], activePath: '/main' })
    await cleanUpAfterMerge('/main', pr(), data)
    expect(deleted().map(([m]) => m)).not.toContain('deleteRemoteBranch')
  })

  it('keeps a branch such as develop after it is merged into main', async () => {
    const develop = [ref('develop', MERGED, { upstream: 'origin/develop' })]
    answers.getRefs = () => ({ ...refs(), branches: [...refs().branches, ...develop] })
    useApp.setState({ tabs: [{ ...(tab('/main') as object), refs: (answers.getRefs as () => unknown)() } as never], activePath: '/main' })
    await cleanUpAfterMerge('/main', pr({ headRef: 'develop' }), data)
    expect(deleted()).toEqual([])
  })

  it('deletes the branch made here for a fork’s main, and says when there was nothing to do', async () => {
    const fork = pr({ headRef: 'main', headFork: 'someone/r' })
    const withFork = () => ({ ...refs(), branches: [...refs().branches, ref('pr/7', MERGED)] })
    answers.getRefs = withFork
    useApp.setState({ tabs: [{ ...(tab('/main') as object), refs: withFork() } as never], activePath: '/main' })
    await cleanUpAfterMerge('/main', fork, data)
    expect(deleted()).toEqual([['deleteBranch', '/main', 'pr/7', { force: true, expect: MERGED }]])
    answers.getRefs = refs
    await cleanUpAfterMerge('/main', fork, data)
    expect(toasts.info.mock.calls[0][0]).toMatch(/^Nothing to clean up/)
  })
})
