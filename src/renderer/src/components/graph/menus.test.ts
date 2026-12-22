import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MenuItem } from '@renderer/components/common/ContextMenu'
import type { Commit, RefsResult } from '@shared/types'

const state = { tabs: [] as unknown[], settings: { bitbucketServers: [], gitlabServers: [], githubServers: [] }, hiddenRefs: [] }
vi.mock('@renderer/store/appStore', async (original) => ({ ...(await original<object>()), useApp: Object.assign(() => undefined, { getState: () => state, subscribe: () => () => undefined }) }))
vi.mock('@renderer/actions/git', async (original) => ({
  ...(await original<object>()),
  checkout: vi.fn(),
  checkoutRef: vi.fn(),
  createBranch: vi.fn(),
  createTag: vi.fn(),
  cherryPick: vi.fn(),
  revert: vi.fn(),
  reset: vi.fn(),
  startInteractiveRebase: vi.fn(),
  copyText: vi.fn()
}))

const worktreeLists: { lists: Record<string, Array<{ path: string; locked: boolean }>> } = { lists: {} }
vi.mock('@renderer/actions/worktrees', async (original) => ({
  ...(await original<object>()),
  openWorktree: vi.fn(),
  removeWorktreeAt: vi.fn(),
  forgetMissingWorktrees: vi.fn(),
  useWorktrees: { getState: () => worktreeLists }
}))

const git = await import('@renderer/actions/git')
const worktrees = await import('@renderer/actions/worktrees')
const { commitMenu, refMenu } = await import('./menus')
const { buildPillMap } = await import('./model')
const { localBranchMenu } = await import('../sidebar/menus')

function commit(sha: string, ...parents: string[]): Commit {
  return {
    sha,
    shortSha: sha.slice(0, 7),
    parents,
    authorName: 'A',
    authorEmail: 'a@x',
    authorDate: 0,
    committerName: 'A',
    committerEmail: 'a@x',
    committerDate: 0,
    subject: `subject ${sha}`,
    body: ''
  }
}

function refs(headSha: string): RefsResult {
  return {
    head: { sha: headSha, branch: 'main', detached: false, unborn: false },
    branches: [{ name: 'main', fullName: 'refs/heads/main', type: 'branch', sha: headSha, isHead: true }],
    remotes: [],
    tags: [],
    stashes: [],
    submodules: []
  }
}

function setTab(commits: Commit[], headSha: string) {
  state.tabs = [{ path: '/repo', commits, refs: refs(headSha), info: null }]
}

type Item = Extract<MenuItem, { label: string; type?: 'item' }>
const labels = (menu: MenuItem[]) =>
  menu.filter((i): i is Item => i.type === undefined || i.type === 'item').map((i) => i.label)
const find = (menu: MenuItem[], label: string) =>
  menu.find((i): i is Item => (i.type === undefined || i.type === 'item') && i.label === label)

// orphan ── x          (unrelated root on another branch, not in HEAD's history)
// root ── a ── b (HEAD, main)
const root = commit('r'.repeat(40))
const a = commit('a'.repeat(40), root.sha)
const b = commit('b'.repeat(40), a.sha)
const orphan = commit('0'.repeat(40))
const x = commit('c'.repeat(40), orphan.sha)

beforeEach(() => vi.clearAllMocks())

describe('commitMenu — interactive rebase', () => {
  it('offers rebasing from the root on the root commit of HEAD', () => {
    setTab([b, a, x, root, orphan], b.sha)
    const m = commitMenu('/repo', root, undefined)
    expect(labels(m)).toContain('Interactive rebase main from root…')
    // "From here" (the commits after it) stays available.
    expect(labels(m)).toContain('Interactive rebase main from here…')
    void find(m, 'Interactive rebase main from root…')!.onClick!()
    expect(git.startInteractiveRebase).toHaveBeenCalledWith('/repo', 'ROOT')
    void find(m, 'Interactive rebase main from here…')!.onClick!()
    expect(git.startInteractiveRebase).toHaveBeenLastCalledWith('/repo', root.sha)
  })

  it('offers it when the root commit is HEAD itself (single-commit history)', () => {
    setTab([root], root.sha)
    const m = commitMenu('/repo', root, undefined)
    expect(labels(m)).toContain('Interactive rebase main from root…')
    expect(labels(m)).not.toContain('Interactive rebase main from here…')
  })

  it('does not offer it for commits with parents', () => {
    setTab([b, a, root], b.sha)
    const m = commitMenu('/repo', a, undefined)
    expect(labels(m)).toContain('Interactive rebase main from here…')
    expect(labels(m)).not.toContain('Interactive rebase main from root…')
  })

  it('does not offer it for a root commit outside HEAD\'s history', () => {
    setTab([b, a, x, root, orphan], b.sha)
    const m = commitMenu('/repo', orphan, undefined)
    expect(labels(m).some((l) => l.startsWith('Interactive rebase'))).toBe(false)
  })
})

describe('refMenu — another worktree\'s detached HEAD', () => {
  const head = { path: '/tmp/repo-pre', name: 'repo-pre', sha: b.sha, missing: false }
  const pillOf = (w: typeof head) =>
    buildPillMap({ ...refs(a.sha), worktreeHeads: [w] }, { hidden: new Set(), showRemotes: true, showTags: true }).get(b.sha)![0]

  it('opens the worktree, makes a branch there or removes it', () => {
    setTab([b, a, root], a.sha)
    const m = refMenu('/repo', pillOf(head))
    expect(m[0]).toEqual({ type: 'header', label: `HEAD of repo-pre (detached at ${b.sha.slice(0, 7)})` })
    expect(labels(m)).toEqual(['Open in a new tab', 'Create branch here…', 'Copy commit SHA', 'Remove worktree…'])
    void find(m, 'Open in a new tab')!.onClick!()
    expect(worktrees.openWorktree).toHaveBeenCalledWith('/repo', '/tmp/repo-pre')
    void find(m, 'Create branch here…')!.onClick!()
    expect(git.createBranch).toHaveBeenCalledWith('/repo', b.sha)
    void find(m, 'Remove worktree…')!.onClick!()
    expect(worktrees.removeWorktreeAt).toHaveBeenCalledWith('/repo', '/tmp/repo-pre')
  })

  it('is not removed while locked, and is forgotten once its folder is gone', () => {
    setTab([b, a, root], a.sha)
    worktreeLists.lists = { '/repo': [{ path: '/tmp/repo-pre', locked: true }] }
    expect(find(refMenu('/repo', pillOf(head)), 'Remove worktree…')!.disabled).toBe(true)
    worktreeLists.lists = {}
    const gone = refMenu('/repo', pillOf({ ...head, missing: true }))
    expect(find(gone, 'Open in a new tab')!.disabled).toBe(true)
    expect(labels(gone)).toContain('Forget missing worktrees')
    expect(labels(gone)).not.toContain('Remove worktree…')
  })

  it('is listed in the commit\'s menu as HEAD · its folder', () => {
    setTab([b, a, root], a.sha)
    expect(labels(commitMenu('/repo', b, [pillOf(head)]))[0]).toBe('HEAD · repo-pre')
  })
})

describe('refMenu — a branch', () => {
  it('is the menu the left panel has', () => {
    setTab([b, a, root], b.sha)
    const all = refs(b.sha)
    const pill = buildPillMap(all, { hidden: new Set(), showRemotes: true, showTags: true }).get(b.sha)![0]
    expect(labels(refMenu('/repo', pill))).toEqual(labels(localBranchMenu({ repo: '/repo', refs: all, remotes: [], hidden: new Set(), soloRef: null }, all.branches[0])))
    expect(labels(refMenu('/repo', pill))).toContain('Rename…')
  })
})
