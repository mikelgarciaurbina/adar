// getBranchCleanup on a clone: branches merged into main (locally or on origin), branches whose upstream
// was deleted (with and without commits of their own), and remote branches merged into main.
// getBranchOwnCommits: what deleting one branch would lose, whatever HEAD is.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { cleanupTmp, cloneSetup, commitFile, git, head, isolateGitConfig, testContext } from '../../write/__tests__/helpers'
import { createRefsOps } from '../refs'

beforeAll(() => isolateGitConfig())
afterAll(() => cleanupTmp())

describe('getBranchCleanup', () => {
  it('tells merged branches from gone ones, and counts the commits only a gone branch has', async () => {
    const { repo } = cloneSetup()
    const ctx = testContext()
    const ops = createRefsOps(ctx)

    // merged: in main and pushed; squashed: its work went in as another commit; gone-empty: deleted on origin, nothing of its own.
    git(repo, ['checkout', '-q', '-b', 'merged'])
    commitFile(repo, 'a.txt', 'a\n', 'Add a')
    git(repo, ['checkout', '-q', '-b', 'gone-empty'])
    git(repo, ['checkout', '-q', 'main'])
    git(repo, ['merge', '-q', '--ff-only', 'merged'])
    git(repo, ['push', '-q', 'origin', 'main', 'merged', 'gone-empty'])
    git(repo, ['checkout', '-q', '-b', 'squashed'])
    commitFile(repo, 'b.txt', 'b\n', 'Add b')
    commitFile(repo, 'c.txt', 'c\n', 'Add c')
    git(repo, ['push', '-q', '-u', 'origin', 'squashed'])
    git(repo, ['branch', '-q', '--set-upstream-to=origin/gone-empty', 'gone-empty'])
    // Origin deletes squashed and gone-empty after a squash merge on the web; a fetch with prune notices.
    git(repo, ['push', '-q', 'origin', '--delete', 'squashed', 'gone-empty'])
    git(repo, ['fetch', '-q', '--prune', 'origin'])
    git(repo, ['checkout', '-q', 'main'])

    const info = await ops.getBranchCleanup(repo, { base: 'main', remote: 'origin' })
    expect(info.base).toBe('main')
    expect(info.baseRefs).toEqual(['refs/heads/main', 'refs/remotes/origin/main'])
    const byName = Object.fromEntries(info.local.map((b) => [b.name, b]))
    expect(byName.main).toMatchObject({ merged: true, isHead: true, upstream: 'origin/main', upstreamGone: false })
    expect(byName.merged).toMatchObject({ merged: true, unique: 0, upstreamGone: false, subject: 'Add a' })
    expect(byName['gone-empty']).toMatchObject({ merged: true, upstreamGone: true, upstream: 'origin/gone-empty' })
    expect(byName.squashed).toMatchObject({ merged: false, upstreamGone: true, unique: 2, sha: head(repo, 'squashed'), subject: 'Add c' })
    expect(byName.squashed.date).toBeGreaterThan(0)
    expect(info.remote.map((b) => [b.name, b.merged]).sort()).toEqual([
      ['main', true],
      ['merged', true]
    ])

    await expect(ops.getBranchCleanup(repo, { base: '-x', remote: 'origin' })).rejects.toThrow(/Invalid base/)
    await expect(ops.getBranchCleanup(repo, { base: 'main', remote: '--upload-pack=x' })).rejects.toThrow(/Invalid remote/)
    expect((await ops.getBranchCleanup(repo, { base: 'nope', remote: null })).baseRefs).toEqual([])
  })
})

describe('getCommitsSince', () => {
  it('is what the branches gained, also when a tip was rewritten', async () => {
    const { repo } = cloneSetup()
    const ops = createRefsOps(testContext())
    git(repo, ['checkout', '-q', '-b', 'work'])
    commitFile(repo, 'a.txt', 'a\n', 'one')
    commitFile(repo, 'b.txt', 'b\n', 'two')
    const tip = head(repo)
    git(repo, ['commit', '-q', '--amend', '-m', 'two again'])
    expect(await ops.getCommitsSince(repo, [tip])).toEqual([head(repo)])
    expect(await ops.getCommitsSince(repo, [tip, '0'.repeat(40)])).toEqual([head(repo)])
    expect(await ops.getCommitsSince(repo, ['0'.repeat(40)])).toBeNull()
    expect(await ops.getCommitsSince(repo, [])).toBeNull()
    await expect(ops.getCommitsSince(repo, ['--all'])).rejects.toThrow(/Invalid/)
  })
})

describe('getBranchOwnCommits', () => {
  it('counts the commits of a branch that are in no other branch, here or on the remote', async () => {
    const { repo } = cloneSetup()
    const ctx = testContext()
    const ops = createRefsOps(ctx)
    const own = (name: string) => ops.getBranchOwnCommits(repo, name)

    // merged-there: merged into main on origin and deleted there, while the local main was never pulled.
    git(repo, ['checkout', '-q', '-b', 'merged-there'])
    commitFile(repo, 'a.txt', 'a\n', 'Add a')
    git(repo, ['push', '-q', '-u', 'origin', 'merged-there'])
    git(repo, ['push', '-q', 'origin', 'merged-there:main'])
    git(repo, ['push', '-q', 'origin', '--delete', 'merged-there'])
    git(repo, ['fetch', '-q', '--prune', 'origin'])
    git(repo, ['checkout', '-q', 'main'])
    // Git compares it with HEAD, a main that is behind, and refuses; yet origin/main has every commit of it.
    expect(() => git(repo, ['branch', '-d', 'merged-there'])).toThrow(/not fully merged/)
    expect(await own('merged-there')).toBe(0)

    // local-only: two commits nothing else has. pushed: the same on the remote, as its own upstream.
    git(repo, ['checkout', '-q', '-b', 'local-only'])
    commitFile(repo, 'b.txt', 'b\n', 'Add b')
    commitFile(repo, 'c.txt', 'c\n', 'Add c')
    git(repo, ['checkout', '-q', '-b', 'pushed', 'main'])
    commitFile(repo, 'd.txt', 'd\n', 'Add d')
    git(repo, ['push', '-q', '-u', 'origin', 'pushed'])
    git(repo, ['checkout', '-q', 'main'])
    expect(await own('local-only')).toBe(2)
    expect(await own('pushed')).toBe(0)

    // Another local branch at the same commits keeps them; a tag does not count as a branch.
    git(repo, ['branch', 'copy', 'local-only'])
    expect(await own('local-only')).toBe(0)
    git(repo, ['branch', '-D', 'copy'])
    git(repo, ['tag', 'v-local', 'local-only'])
    expect(await own('local-only')).toBe(2)

    await expect(own('-D')).rejects.toThrow(/Invalid branch name/)
    await expect(own('nope')).rejects.toThrow(/Could not count/)
  })
})

describe('a branch that is behind its upstream', () => {
  it('is told apart: rewritten here, or with commits of someone else’s', async () => {
    const { repo } = cloneSetup()
    const ops = createRefsOps(testContext())
    const current = async () => (await ops.getRefs(repo)).branches.find((b) => b.isHead)!
    git(repo, ['checkout', '-q', '-b', 'fix'])
    commitFile(repo, 'a.txt', 'a\n', 'one')
    git(repo, ['push', '-q', '-u', 'origin', 'fix'])
    expect((await current()).rewritten).toBeUndefined()

    git(repo, ['commit', '-q', '--amend', '-m', 'one, reworded'])
    expect(await current()).toMatchObject({ ahead: 1, behind: 1, rewritten: true })

    // Someone else pushes on top of what was there: a force push would lose that.
    const theirs = git(repo, ['commit-tree', '-p', 'origin/fix', '-m', 'theirs', 'origin/fix^{tree}']).trim()
    git(repo, ['push', '-q', 'origin', `${theirs}:refs/heads/fix`])
    git(repo, ['fetch', '-q'])
    const now = await current()
    expect(now).toMatchObject({ ahead: 1, behind: 2 })
    expect(now.rewritten).toBeUndefined()
  })
})
