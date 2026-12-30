// Worktrees on a real repository: adding (existing and new branches), listing with changes, branches
// checked out elsewhere in refs and in the cleanup data, removing (refused with changes unless forced),
// locking, forgetting one whose folder is gone, and the detached HEADs of other worktrees in the refs.

import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cleanupTmp, commitFile, git, initRepo, isolateGitConfig, testContext, tmpDir } from '../../write/__tests__/helpers'
import { createWorktreeWriteOps, missingDisk } from '../../write/worktrees'
import { createRefsOps } from '../refs'
import { createRepoOps } from '../repo'
import { createWorktreeReadOps, parseWorktreeList, worktreeDetails } from '../worktrees'

beforeAll(() => isolateGitConfig())
afterAll(() => cleanupTmp())

describe('worktrees', () => {
  it('parses git worktree list --porcelain', () => {
    expect(
      parseWorktreeList('worktree /r\nHEAD aaa\nbranch refs/heads/main\n\nworktree /r-x\nHEAD bbb\ndetached\nlocked on a drive\n\nworktree /gone\nHEAD ccc\nbranch refs/heads/old\nprunable gitdir file points to non-existent location\n')
    ).toEqual([
      { path: '/r', sha: 'aaa', branch: 'main', bare: false, locked: false, prunable: false },
      { path: '/r-x', sha: 'bbb', branch: null, bare: false, locked: true, prunable: false },
      { path: '/gone', sha: 'ccc', branch: 'old', bare: false, locked: false, prunable: true }
    ])
  })

  it('never passes a zero hash from an unborn branch to rev-list',()=>{
    expect(parseWorktreeList('worktree /a\nHEAD '+'0'.repeat(40)+'\nbranch refs/heads/pending\n')[0].sha).toBeNull()
  })

  it('adds, lists, marks, locks, removes and forgets worktrees', async () => {
    const repo = fs.realpathSync(initRepo())
    commitFile(repo, 'a.txt', 'a\n', 'first')
    git(repo, ['branch', 'feat/x'])
    const ctx = testContext()
    const ops = createWorktreeWriteOps(ctx)
    const read = createWorktreeReadOps(ctx)
    const parent = fs.realpathSync(tmpDir('adar-wt-'))

    const x = await ops.addWorktree(repo, { path: path.join(parent, 'repo-x'), branch: 'feat/x' })
    expect(x).toBe(path.join(parent, 'repo-x'))
    const y = await ops.addWorktree(repo, { path: path.join(parent, 'repo-y'), branch: 'feat/y', from: 'main' })
    await expect(ops.addWorktree(repo, { path: path.join(parent, 'repo-z'), branch: 'feat/x' })).rejects.toThrow(/already checked out/)
    await expect(ops.addWorktree(repo, { path: x, branch: 'main' })).rejects.toThrow(/already exists/)
    await expect(ops.addWorktree(repo, { path: 'relative', branch: 'main' })).rejects.toThrow(/absolute/)
    fs.writeFileSync(path.join(x, 'b.txt'), 'b\n')

    const list = await read.getWorktrees(repo)
    expect(list.map((w) => [w.name, w.branch, w.isMain, w.isCurrent, w.changes, w.changedFiles])).toEqual([
      [path.basename(repo), 'main', true, true, 0, []],
      ['repo-x', 'feat/x', false, false, 1, ['b.txt']],
      ['repo-y', 'feat/y', false, false, 0, []]
    ])
    const inspected:string[]=[]
    const scoped=await worktreeDetails({...ctx,git:(dir,args,options)=>{
      if (args[0]==='status') inspected.push(dir)
      return ctx.git(dir,args,options)
    }},repo,dir=>dir===y)
    expect(inspected).toEqual([y])
    expect(scoped.find(t=>t.path===x)).toMatchObject({changes:null,changedFiles:[]})
    expect(scoped.find(t=>t.path===y)).toMatchObject({changes:0,ignored:[]})
    // From the worktree, the main one is not "current".
    expect((await read.getWorktrees(x)).find((w) => w.isCurrent)?.name).toBe('repo-x')

    const refs = await createRefsOps(ctx).getRefs(repo)
    expect(Object.fromEntries(refs.branches.map((b) => [b.name, b.worktree ?? null]))).toEqual({ main: null, 'feat/x': x, 'feat/y': y })
    const cleanup = await createRefsOps(ctx).getBranchCleanup(repo, { base: 'main', remote: null })
    expect(cleanup.local.find((b) => b.name === 'feat/y')?.worktree).toBe(y)

    const repoOps = createRepoOps(ctx, { settings: {}, watcher: {} } as never)
    expect((await repoOps.getRepoInfo(x)).mainWorktree).toBe(repo)
    expect((await repoOps.getRepoInfo(repo)).mainWorktree).toBeNull()

    await expect(ops.removeWorktree(repo, x)).rejects.toMatchObject({ code: 'DIRTY_WORKTREE' })
    await expect(ops.removeWorktree(repo, repo)).rejects.toThrow(/main worktree/)
    await expect(ops.removeWorktree(x, x)).rejects.toThrow(/another tab/)
    await ops.setWorktreeLocked(repo, y, true)
    expect((await read.getWorktrees(repo)).find((w) => w.name === 'repo-y')?.locked).toBe(true)
    await expect(ops.removeWorktree(repo, y)).rejects.toThrow(/locked/)
    await ops.setWorktreeLocked(repo, y, false)
    await ops.removeWorktree(repo, x, { force: true })
    expect(fs.existsSync(x)).toBe(false)
    expect(git(repo, ['branch', '--list', 'feat/x']).trim()).toContain('feat/x')

    fs.rmSync(y, { recursive: true, force: true })
    expect((await read.getWorktrees(repo)).find((w) => w.name === 'repo-y')).toMatchObject({ missing: true, changes: null })
    await ops.pruneWorktrees(repo)
    expect((await read.getWorktrees(repo)).map((w) => w.name)).toEqual([path.basename(repo)])
  })

  it('forgets a worktree whose parent folder was deleted too, never one whose disk may be away', async () => {
    const repo = fs.realpathSync(initRepo())
    commitFile(repo, 'a.txt', 'a\n', 'first')
    const ctx = testContext()
    const ops = createWorktreeWriteOps(ctx)
    const root = fs.realpathSync(tmpDir('adar-wt-'))
    const x = path.join(root, 'app', 'x')
    fs.mkdirSync(path.dirname(x))
    git(repo, ['worktree', 'add', '-q', '-b', 'x', x])
    fs.rmSync(path.join(root, 'app'), { recursive: true })
    // An empty folder may be where its disk is mounted.
    await expect(ops.pruneWorktrees(repo)).rejects.toThrow(/is empty/)
    fs.writeFileSync(path.join(root, 'notes'), '')
    await ops.pruneWorktrees(repo)
    expect(git(repo, ['worktree', 'list'])).not.toContain('app')
    git(repo, ['branch', '-D', 'x'])
  })

  it.runIf(process.platform === 'darwin')('tells a disk that is not connected from a deleted folder', async () => {
    const root = fs.realpathSync(tmpDir('adar-wt-'))
    fs.writeFileSync(path.join(root, 'notes'), '')
    fs.symlinkSync('/Volumes/adar-no-such-disk/work', path.join(root, 'work'))
    expect(await missingDisk('/Volumes/adar-no-such-disk/repo/x')).toMatch(/not connected/)
    expect(await missingDisk('/Volumes/adar-no-such-disk')).toMatch(/not connected/)
    expect(await missingDisk(path.join(root, 'work', 'x'))).toMatch(/not connected/)
    expect(await missingDisk('/adar-no-such-folder/x')).toMatch(/not connected/)
    expect(await missingDisk(path.join(root, 'gone', 'x'))).toBeNull()
    expect(await missingDisk(path.join(root, 'x'))).toBeNull()
  })

  it('names the detached HEADs of other worktrees in the refs', async () => {
    const repo = fs.realpathSync(initRepo())
    commitFile(repo, 'a.txt', 'a\n', 'first')
    const ctx = testContext()
    const refsOps = createRefsOps(ctx)
    expect((await refsOps.getRefs(repo)).worktreeHeads).toBeUndefined()

    const parent = fs.realpathSync(tmpDir('adar-wt-'))
    const pre = path.join(parent, 'repo-pre')
    git(repo, ['worktree', 'add', '--detach', pre, 'main'])
    commitFile(pre, 'b.txt', 'b\n', 'only in the worktree')
    const sha = git(pre, ['rev-parse', 'HEAD']).trim()

    // From the main folder: the worktree's HEAD, on a commit no branch holds (and git log --all shows).
    expect((await refsOps.getRefs(repo)).worktreeHeads).toEqual([{ path: pre, name: 'repo-pre', sha, missing: false }])
    expect(git(repo, ['log', '--all', '--format=%H'])).toContain(sha)
    // From the worktree itself, its HEAD is its own (head.detached), not another worktree's.
    const own = await refsOps.getRefs(pre)
    expect(own.head).toMatchObject({ sha, detached: true })
    expect(own.worktreeHeads).toBeUndefined()

    // Its folder gone: still named (git keeps its HEAD until the worktree is pruned).
    fs.rmSync(pre, { recursive: true, force: true })
    expect((await refsOps.getRefs(repo)).worktreeHeads).toEqual([{ path: pre, name: 'repo-pre', sha, missing: true }])
  })
})

describe('the commits only a worktree keeps', () => {
  it('counts what no branch, tag or other worktree has', async () => {
    const repo = fs.realpathSync(initRepo())
    commitFile(repo, 'a.txt', 'a\n', 'first')
    const ctx = testContext()
    const dir = path.join(fs.realpathSync(tmpDir('adar-wt-')), 'loose')
    git(repo, ['worktree', 'add', '-q', '--detach', dir])
    const read = createWorktreeReadOps(ctx)
    expect(await read.getWorktreeOwnCommits(repo, dir)).toBe(0)
    commitFile(dir, 'b.txt', 'b\n', 'second')
    commitFile(dir, 'c.txt', 'c\n', 'third')
    expect(await read.getWorktreeOwnCommits(repo, dir)).toBe(2)
    git(dir, ['tag', 'kept', 'HEAD~1'])
    expect(await read.getWorktreeOwnCommits(repo, dir)).toBe(1)
    git(dir, ['checkout', '-q', '-b', 'named'])
    expect(await read.getWorktreeOwnCommits(repo, dir)).toBe(0)
    await expect(read.getWorktreeOwnCommits(repo, `${dir}-gone`)).rejects.toThrow(/no longer there/)
  })
})
