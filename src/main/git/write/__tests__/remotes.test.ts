import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AdarEvent } from '@shared/types'
import { createGitContext } from '../../context'
import { createConfigOps, keptBranches } from '../config'
import { createConflictOps } from '../conflicts'
import { createOperationOps } from '../operations'
import { createRemoteOps } from '../remotes'
import { createTagOps } from '../tags'
import {
  cleanupTmp,
  cloneSetup,
  commitFile,
  expectCode,
  fakePlatform,
  git,
  head,
  initRepo,
  isolateGitConfig,
  testContext,
  read,
  subjects,
  tmpDir
} from './helpers'

beforeAll(isolateGitConfig)
afterAll(cleanupTmp)

const remoteHead = (origin: string, ref: string) => git(origin, ['rev-parse', ref]).trim()

describe('tags', () => {
  it('preserves a moved local tag, pushes the reviewed object and excludes automatic extra tags',async()=>{
    const {repo,origin}=cloneSetup()
    const ops=createTagOps(testContext())
    const first=head(repo)
    await ops.createTag(repo,'v1',first,{message:'Approved v1'})
    const approved=git(repo,['rev-parse','refs/tags/v1']).trim()
    const now=commitFile(repo,'new','a','including changes')
    git(repo,['tag','-f','v1',now])
    git(repo,['config','push.followTags','true'])
    await ops.createTag(repo,'v2',first,{message:'Not approved'})
    await expectCode(ops.deleteTag(repo,'v1',approved),'HEAD_MOVED')
    expect(git(repo,['rev-parse','refs/tags/v1']).trim()).toBe(now)
    await ops.pushTag(repo,'origin','v1',approved)
    expect(git(origin,['rev-parse','refs/tags/v1']).trim()).toBe(approved)
    expect(git(origin,['tag','--list','v2'])).toBe('')
  })

  it('brings a deleted annotated tag back whole, also where every tag is signed', async () => {
    const ops = createTagOps(testContext())
    const { repo } = cloneSetup()
    await ops.createTag(repo, 'v3.0', head(repo), { message: 'Release 3' })
    const object = git(repo, ['rev-parse', 'refs/tags/v3.0']).trim()
    await ops.deleteTag(repo, 'v3.0')
    git(repo, ['config', 'tag.gpgSign', 'true'])
    await ops.createTag(repo, 'v3.0', object)
    expect(git(repo, ['rev-parse', 'refs/tags/v3.0']).trim()).toBe(object)
  })

  it('creates lightweight and annotated tags, pushes and deletes them remotely', async () => {
    const ops = createTagOps(testContext())
    const { origin, repo } = cloneSetup()
    const sha = head(repo)
    await ops.createTag(repo, 'v1.0', sha)
    expect(git(repo, ['cat-file', '-t', 'v1.0']).trim()).toBe('commit')
    await ops.createTag(repo, 'v2.0', sha, { message: 'Release 2\n\n#notes' })
    expect(git(repo, ['cat-file', '-t', 'v2.0']).trim()).toBe('tag')
    expect(git(repo, ['tag', '-l', '--format=%(contents)', 'v2.0']).trim()).toBe('Release 2\n\n#notes')
    await expectCode(ops.createTag(repo, 'v1.0', sha), 'INVALID_ARGUMENT')
    await expectCode(ops.createTag(repo, '-bad', sha), 'INVALID_ARGUMENT')

    await ops.pushTag(repo, 'origin', 'v2.0')
    expect(git(origin, ['tag', '-l']).trim()).toBe('v2.0')
    await ops.deleteRemoteTag(repo, 'origin', 'v2.0')
    expect(git(origin, ['tag', '-l']).trim()).toBe('')

    await ops.deleteTag(repo, 'v1.0')
    expect(git(repo, ['tag', '-l']).trim()).toBe('v2.0')
  })
})

describe('what an operation moved', () => {
  it('says so for a pull, and not when someone committed meanwhile', async () => {
    const { repo, origin } = cloneSetup()
    const ctx = testContext()
    const ops = createRemoteOps(ctx)
    const before = head(repo)
    const other = path.join(tmpDir(), 'other')
    git(repo, ['clone', '-q', origin, other])
    const theirs = commitFile(other, 'theirs.txt', 'x\n', 'theirs')
    git(other, ['push', '-q'])
    expect((await ops.pull(repo, { mode: 'ff-only' })).moved).toEqual({ from: before, to: theirs, branch: 'main' })
    expect((await ops.pull(repo, { mode: 'ff-only' })).moved).toBeUndefined()

    const network = ctx.gitNetwork
    ctx.gitNetwork = async (...args) => {
      commitFile(repo, 'agent.txt', 'agent\n', 'an agent commits during the pull')
      return network(...args)
    }
    const during = await ops.pull(repo, { mode: 'merge' })
    expect(during).toMatchObject({ ok: true })
    expect(during.moved).toBeUndefined()
  })
})

describe('fetch / pull / push', () => {
  it('treats fetching a repository without remotes as a no-op', async () => {
    const ops = createRemoteOps(testContext())
    const local = initRepo()
    commitFile(local, 'a.txt', 'a\n', 'init')
    await ops.fetch(local, {})
    await ops.fetch(local, { all: true, prune: true })
    await expectCode(ops.fetch(local, { remote: 'origin' }), 'GIT_FAILED')
  })

  it('fetches with progress events and prunes', async () => {
    const events: AdarEvent[] = []
    const ctx = createGitContext(fakePlatform, (e) => events.push(e))
    const ops = createRemoteOps(ctx)
    const { repo, clone } = cloneSetup()
    const other = clone()
    git(other, ['checkout', '-q', '-b', 'gone'])
    commitFile(other, 'x.txt', 'x\n', 'x')
    git(other, ['push', '-q', 'origin', 'gone'])

    await ops.fetch(repo, { opId: 'f1' })
    expect(git(repo, ['branch', '-r'])).toContain('origin/gone')
    expect(events.some((e) => e.type === 'progress' && e.opId === 'f1' && e.done)).toBe(true)

    git(other, ['push', '-q', 'origin', '--delete', 'gone'])
    await ops.fetch(repo, { all: true, prune: true })
    expect(git(repo, ['branch', '-r'])).not.toContain('origin/gone')
    await ops.fetch(repo, { remote: 'origin' })
  })

  it('pulls fast-forward, reports divergence, and merges or rebases on request', async () => {
    const ops = createRemoteOps(testContext())
    const { repo, clone } = cloneSetup()
    const other = clone()
    commitFile(other, 'remote1.txt', '1\n', 'remote one')
    git(other, ['push', '-q', 'origin', 'main'])

    const ff = await ops.pull(repo, { mode: 'ff-only' })
    expect(ff).toMatchObject({ ok: true, state: 'none' })
    expect(subjects(repo)[0]).toBe('remote one')
    expect((await ops.pull(repo)).message).toMatch(/up to date/i)

    commitFile(other, 'remote2.txt', '2\n', 'remote two')
    git(other, ['push', '-q', 'origin', 'main'])
    commitFile(repo, 'local.txt', 'l\n', 'local one')

    const diverged = await ops.pull(repo, { mode: 'ff-only' })
    expect(diverged.ok).toBe(false)
    expect(diverged.conflicts).toEqual([])
    expect(diverged.message).toMatch(/not possible to fast-forward|diverg/i)

    const rebased = await ops.pull(repo, { mode: 'rebase' })
    expect(rebased).toMatchObject({ ok: true, state: 'none' })
    expect(subjects(repo).slice(0, 2)).toEqual(['local one', 'remote two'])

    commitFile(other, 'remote3.txt', '3\n', 'remote three')
    git(other, ['push', '-q', 'origin', 'main'])
    commitFile(repo, 'local2.txt', 'l\n', 'local two')
    const merged = await ops.pull(repo, { mode: 'merge' })
    expect(merged.ok).toBe(true)
    expect(git(repo, ['log', '-1', '--format=%P']).trim().split(' ')).toHaveLength(2)
  })

  it('returns conflicts from a pull', async () => {
    const ctx = testContext()
    const ops = createRemoteOps(ctx)
    const { repo, clone } = cloneSetup()
    const other = clone()
    commitFile(other, 'README.md', 'remote\n', 'remote edit')
    git(other, ['push', '-q', 'origin', 'main'])
    commitFile(repo, 'README.md', 'local\n', 'local edit')
    const res = await ops.pull(repo, { mode: 'merge' })
    expect(res).toMatchObject({ ok: false, conflicts: ['README.md'], state: 'merge' })
    const v = await createConflictOps(ctx).getConflictVersions(repo, 'README.md')
    expect(v).toMatchObject({ oursLabel: 'main', theirsLabel: 'origin/main', ours: 'local\n', theirs: 'remote\n' })
    await createOperationOps(ctx).abortOperation(repo)
  })

  it('requires an upstream and a branch to pull', async () => {
    const ops = createRemoteOps(testContext())
    const { repo } = cloneSetup()
    git(repo, ['checkout', '-q', '-b', 'no-upstream'])
    const err = await expectCode(ops.pull(repo), 'INVALID_ARGUMENT')
    expect(err.message).toBe('no-upstream has no upstream')
    git(repo, ['checkout', '-q', '--detach'])
    await expectCode(ops.pull(repo), 'INVALID_ARGUMENT')
  })

  it('pushes with upstream setup, rejects non-fast-forwards and force-pushes with lease', async () => {
    const ops = createRemoteOps(testContext())
    const { origin, repo, clone } = cloneSetup()

    git(repo, ['checkout', '-q', '-b', 'feature'])
    commitFile(repo, 'f.txt', 'f\n', 'feature')
    await ops.push(repo, { setUpstream: true, remoteBranch: 'feature-remote' })
    expect(remoteHead(origin, 'refs/heads/feature-remote')).toBe(head(repo))
    expect(git(repo, ['rev-parse', '--abbrev-ref', 'feature@{upstream}']).trim()).toBe('origin/feature-remote')

    // Subsequent pushes go to the upstream branch name.
    commitFile(repo, 'f2.txt', 'f\n', 'feature 2')
    await ops.push(repo)
    expect(remoteHead(origin, 'refs/heads/feature-remote')).toBe(head(repo))

    // Someone else pushes to main → our push of main is rejected.
    const other = clone()
    commitFile(other, 'o.txt', 'o\n', 'other main')
    git(other, ['push', '-q', 'origin', 'main'])
    git(repo, ['checkout', '-q', 'main'])
    commitFile(repo, 'mine.txt', 'm\n', 'my main')
    const err = await expectCode(ops.push(repo), 'GIT_FAILED')
    expect(err.stderr).toMatch(/rejected/)

    // The lease is stale until we fetch. Fetching alone does not satisfy it either: the fetched commit was
    // never part of our main (push.useForceIfIncludes), so it would be overwritten unseen.
    const theirs = remoteHead(origin, 'refs/heads/main')
    await expectCode(ops.push(repo, { force: 'with-lease' }), 'GIT_FAILED')
    git(repo, ['fetch', '-q'])
    await expectCode(ops.push(repo, { force: 'with-lease' }), 'GIT_FAILED')
    expect(remoteHead(origin, 'refs/heads/main')).toBe(theirs)
    // Once main has contained it (merged, then deliberately dropped again), the lease passes.
    git(repo, ['merge', '-q', '--no-edit', 'origin/main'])
    git(repo, ['reset', '-q', '--hard', 'HEAD~1'])
    await ops.push(repo, { force: 'with-lease' })
    expect(remoteHead(origin, 'refs/heads/main')).toBe(head(repo))
  })

  it('force-with-lease never overwrites commits that only a background fetch brought in', async () => {
    const ops = createRemoteOps(testContext())
    const { origin, repo, clone } = cloneSetup()
    commitFile(repo, 'mine.txt', 'm\n', 'mine')
    await ops.push(repo)

    // Rewriting our own pushed commit and force pushing it is the normal case.
    git(repo, ['commit', '-q', '--amend', '-m', 'mine (amended)'])
    await ops.push(repo, { force: 'with-lease' })
    expect(remoteHead(origin, 'refs/heads/main')).toBe(head(repo))

    // A coworker pushes; auto-fetch silently moves origin/main to their commit; we amend again.
    const other = clone()
    commitFile(other, 'o.txt', 'o\n', 'coworker')
    git(other, ['push', '-q', 'origin', 'main'])
    const coworker = head(other)
    git(repo, ['commit', '-q', '--amend', '-m', 'mine (amended twice)'])
    await ops.fetch(repo, { all: true, prune: true })
    expect(head(repo, 'origin/main')).toBe(coworker)

    const err = await expectCode(ops.push(repo, { force: 'with-lease' }), 'GIT_FAILED')
    expect(err.message).toMatch(/Force push refused: origin\/main has commits your local main has never contained/)
    expect(remoteHead(origin, 'refs/heads/main')).toBe(coworker)
  })

  it('force-with-lease works in a fresh clone, whose remote-tracking refs have no reflog yet', async () => {
    const ops = createRemoteOps(testContext())
    const { origin, repo, clone } = cloneSetup()
    expect(fs.existsSync(path.join(repo, '.git', 'logs', 'refs', 'remotes', 'origin', 'main'))).toBe(false)
    git(repo, ['commit', '-q', '--amend', '--only', '-m', 'Initial commit (reworded)'])
    await ops.push(repo, { force: 'with-lease' })
    expect(remoteHead(origin, 'refs/heads/main')).toBe(head(repo))

    // Without that reflog the check is done by hand, and still protects commits main never contained.
    const other = clone()
    commitFile(other, 'o.txt', 'o\n', 'coworker')
    git(other, ['push', '-q', 'origin', 'main'])
    const coworker = head(other)
    git(repo, ['fetch', '-q'])
    fs.rmSync(path.join(repo, '.git', 'logs', 'refs', 'remotes', 'origin', 'main'))
    git(repo, ['commit', '-q', '--amend', '--only', '-m', 'Initial commit (reworded twice)'])
    const err = await expectCode(ops.push(repo, { force: 'with-lease' }), 'GIT_FAILED')
    expect(err.message).toMatch(/Force push refused: origin\/main has commits your local main has never contained/)
    expect(remoteHead(origin, 'refs/heads/main')).toBe(coworker)
  })

  it('force-with-lease also works once gc has emptied the remote-tracking reflog, with signatures shown in logs', async () => {
    const ops = createRemoteOps(testContext())
    const { origin, repo } = cloneSetup()
    // Signed commits + log.showSignature: git log prints verification lines between the shas.
    const key = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'adar-wtest-key-')), 'id')
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key])
    for (const [k, v] of [['gpg.format', 'ssh'], ['user.signingkey', key], ['commit.gpgSign', 'true'], ['log.showSignature', 'true']]) git(repo, ['config', k, v])
    commitFile(repo, 'a.txt', 'a\n', 'A')
    await ops.push(repo)
    commitFile(repo, 'b.txt', 'b\n', 'B')
    expect(git(repo, ['log', '-g', '--format=%H', 'main'])).toMatch(/signature/i)
    git(repo, ['reflog', 'expire', '--expire=now', 'refs/remotes/origin/main']) // what gc does after 90 days
    expect(fs.statSync(path.join(repo, '.git', 'logs', 'refs', 'remotes', 'origin', 'main')).size).toBe(0)
    git(repo, ['rebase', '-q', '--force-rebase', 'HEAD~2']) // rewrites the pushed A
    await ops.push(repo, { force: 'with-lease' })
    expect(remoteHead(origin, 'refs/heads/main')).toBe(head(repo))
  })

  it('validates push arguments', async () => {
    const ops = createRemoteOps(testContext())
    const dir = initRepo()
    commitFile(dir, 'a.txt', 'a\n', 'a')
    await expectCode(ops.push(dir), 'INVALID_ARGUMENT') // no remotes
    git(dir, ['checkout', '-q', '--detach'])
    await expectCode(ops.push(dir), 'INVALID_ARGUMENT') // detached
    await expectCode(ops.push(dir, { branch: 'main', remote: '--exec=evil' }), 'INVALID_ARGUMENT')
  })

  it('pushes tags with followTags and deletes remote branches', async () => {
    const ops = createRemoteOps(testContext())
    const { origin, repo } = cloneSetup()
    commitFile(repo, 'a.txt', 'a\n', 'tagged')
    git(repo, ['tag', '-a', '-m', 'v', 'v3'])
    await ops.push(repo, { tags: true })
    expect(git(origin, ['tag', '-l']).trim()).toBe('v3')

    git(repo, ['push', '-q', 'origin', 'main:to-delete'])
    await ops.deleteRemoteBranch(repo, 'origin', 'to-delete')
    expect(git(origin, ['branch', '--list', 'to-delete']).trim()).toBe('')
  })
})

describe('remotes & config', () => {
  it('adds, renames, re-points and removes remotes', async () => {
    const ops = createRemoteOps(testContext())
    const dir = initRepo()
    const other = path.join(tmpDir(), 'other.git')
    await ops.addRemote(dir, 'upstream', 'https://example.com/a.git')
    expect(git(dir, ['remote', 'get-url', 'upstream']).trim()).toBe('https://example.com/a.git')
    await expectCode(ops.addRemote(dir, 'upstream', 'https://example.com/b.git'), 'INVALID_ARGUMENT')
    await expectCode(ops.addRemote(dir, 'x', '--upload-pack=touch /tmp/pwned'), 'INVALID_ARGUMENT')
    await expectCode(ops.addRemote(dir, 'bad name', 'https://example.com/b.git'), 'INVALID_ARGUMENT')

    await ops.renameRemote(dir, 'upstream', 'fork')
    await ops.setRemoteUrl(dir, 'fork', other)
    expect(git(dir, ['remote', '-v'])).toContain(`fork\t${other} (fetch)`)
    await ops.removeRemote(dir, 'fork')
    expect(git(dir, ['remote']).trim()).toBe('')
    await expectCode(ops.removeRemote(dir, 'fork'), 'INVALID_ARGUMENT')
  })

  it('sets the local identity', async () => {
    const ops = createConfigOps(testContext())
    const dir = initRepo()
    await ops.setIdentity(dir, '  Ada Lovelace ', 'ada@example.com')
    expect(git(dir, ['config', '--local', 'user.name']).trim()).toBe('Ada Lovelace')
    expect(git(dir, ['config', '--local', 'user.email']).trim()).toBe('ada@example.com')
    await expectCode(ops.setIdentity(dir, 'Bad <name>', 'a@b'), 'INVALID_ARGUMENT')
    await expectCode(ops.setIdentity(dir, 'Name', ''), 'INVALID_ARGUMENT')
  })

  it('keeps branches out of Clean up branches in the repository config, shared by its worktrees', async () => {
    const ctx = testContext()
    const ops = createConfigOps(ctx)
    const dir = initRepo()
    commitFile(dir, 'a.txt', 'a\n', 'a')
    git(dir, ['config', 'extensions.worktreeConfig', 'true'])
    const linked = path.join(tmpDir(), 'linked')
    git(dir, ['worktree', 'add', '-q', '-b', 'feat/x', linked])

    await ops.keepBranch(dir, 'pre', true)
    await ops.keepBranch(linked, 'env/*', true)
    await ops.keepBranch(dir, 'pre', true)
    await ops.keepBranch(dir, 'fix(1).a+b', true)
    expect(git(dir, ['config', '--local', '--get-all', 'adar.keepBranch']).trim().split('\n')).toEqual(['pre', 'env/*', 'fix(1).a+b'])
    expect(await keptBranches(ctx, linked)).toEqual(['pre', 'env/*', 'fix(1).a+b'])
    expect(fs.existsSync(path.join(dir, '.git', 'worktrees', 'linked', 'config.worktree'))).toBe(false)

    // Removing matches the exact value only (not as a regular expression).
    await ops.keepBranch(dir, 'fix(1)xa+b', false)
    await ops.keepBranch(dir, 'fix(1).a+b', false)
    await ops.keepBranch(linked, 'pre', false)
    expect(await keptBranches(ctx, dir)).toEqual(['env/*'])
    await ops.keepBranch(dir, 'env/*', false)
    expect(await keptBranches(ctx, dir)).toEqual([])

    await expectCode(ops.keepBranch(dir, '-pre', true), 'INVALID_ARGUMENT')
    await expectCode(ops.keepBranch(dir, 'a b', true), 'INVALID_ARGUMENT')
    await expectCode(ops.keepBranch(dir, 'a..b', true), 'INVALID_ARGUMENT')
    await expectCode(ops.keepBranch(dir, '', true), 'INVALID_ARGUMENT')
  })

  it('reads only valid kept names', async () => {
    const ctx = testContext()
    const dir = initRepo()
    git(dir, ['config', '--add', 'adar.keepBranch', 'qa'])
    git(dir, ['config', '--add', 'adar.keepBranch', '--force'])
    git(dir, ['config', '--add', 'adar.keepBranch', 'qa'])
    git(dir, ['config', '--add', 'adar.keepBranch', 'release/*'])
    expect(await keptBranches(ctx, dir)).toEqual(['qa', 'release/*'])
  })

  it('sets the global identity in the (isolated) global config', async () => {
    const ops = createConfigOps(testContext())
    await ops.setIdentity(null, 'Global Name', 'global@example.com')
    const file = process.env.GIT_CONFIG_GLOBAL as string
    expect(fs.readFileSync(file, 'utf8')).toContain('Global Name')
  })

  it('sets the global identity of the git that runs a repository', async () => {
    const ops = createConfigOps(testContext())
    const dir = initRepo()
    await ops.setIdentity(dir, 'Repo Global', 'repo-global@example.com', 'global')
    expect(fs.readFileSync(process.env.GIT_CONFIG_GLOBAL as string, 'utf8')).toContain('repo-global@example.com')
    expect(git(dir, ['config', '--local', '--list'])).not.toContain('repo-global@example.com')
    await expectCode(ops.setIdentity(dir, 'Name', 'a@b', 'system' as never), 'INVALID_ARGUMENT')
  })

  it('updates submodules', async () => {
    const ops = createConfigOps(testContext())
    const sub = initRepo()
    commitFile(sub, 's.txt', 's\n', 'sub')
    const dir = initRepo()
    commitFile(dir, 'a.txt', 'a\n', 'a')
    git(dir, ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'libs/sub'])
    git(dir, ['commit', '-q', '-m', 'add sub'])
    const parent = tmpDir()
    git(parent, ['clone', '-q', dir, 'clone'])
    const cloned = path.join(parent, 'clone')
    // Local-path submodule clones need this since git 2.38.1 (goes to the isolated global config).
    git(cloned, ['config', '--global', 'protocol.file.allow', 'always'])
    await ops.updateSubmodules(cloned, { init: true, recursive: true })
    expect(read(cloned, 'libs/sub/s.txt')).toBe('s\n')
  })
})

describe('remotes that changed, or do not answer', () => {
  it('deletes a remote branch only where the user saw it', async () => {
    const ops = createRemoteOps(testContext())
    const { origin, repo, clone } = cloneSetup()
    git(repo, ['push', '-q', 'origin', 'main:feat'])
    const seen = head(repo)
    const other = clone()
    git(other, ['checkout', '-q', 'feat'])
    const now = commitFile(other, 'late.txt', 'x\n', 'Someone else')
    git(other, ['push', '-q'])
    await expectCode(ops.deleteRemoteBranch(repo, 'origin', 'feat', { expect: seen }), 'HEAD_MOVED')
    expect(remoteHead(origin, 'refs/heads/feat')).toBe(now)
    await ops.deleteRemoteBranch(repo, 'origin', 'feat', { expect: now })
    expect(git(origin, ['branch', '--list', 'feat'])).toBe('')
    git(origin, ['branch', 'feat', seen])
    git(repo, ['fetch', '-q'])
    git(origin, ['branch', '-D', 'feat'])
    await ops.deleteRemoteBranch(repo, 'origin', 'feat', { expect: seen })
    expect(git(repo, ['branch', '-r', '--list', 'origin/feat'])).toBe('')
  })

  it('does not send a second delete if a missing remote branch was just recreated',async()=>{
    const {origin,repo}=cloneSetup()
    const seen=head(repo)
    git(repo,['push','-q','origin','main:old'])
    git(origin,['branch','-D','old'])
    const ctx=testContext()
    const run=ctx.gitNetwork
    const pushes:string[][]=[]
    ctx.gitNetwork=async(path,args,options)=>{
      if (args[0]==='push') pushes.push(args)
      const result=await run(path,args,options)
      if (args[0]==='ls-remote') git(origin,['branch','old',seen])
      return result
    }
    await createRemoteOps(ctx).deleteRemoteBranch(repo,'origin','old',{expect:seen})
    expect(pushes).toHaveLength(1)
    expect(git(origin,['rev-parse','refs/heads/old']).trim()).toBe(seen)
    expect(git(repo,['branch','-r','--list','origin/old'])).toBe('')
  })

  it('says that the branch pulled is no longer on the remote', async () => {
    const ops = createRemoteOps(testContext())
    const { origin, repo } = cloneSetup()
    git(repo, ['checkout', '-q', '-b', 'feat'])
    git(repo, ['push', '-q', '-u', 'origin', 'feat'])
    git(origin, ['branch', '-D', 'feat'])
    for (const mode of ['ff-only', 'merge', 'rebase'] as const) await expect(ops.pull(repo, { mode })).rejects.toThrow(/no longer|does not exist|deleted|not on/i)
  })

  it.each(['merge', 'rebase', 'ff-only'] as const)('makes the first pull into an empty clone with %s', async (mode) => {
    const ops = createRemoteOps(testContext())
    const { origin, repo } = cloneSetup()
    const empty = path.join(tmpDir(), 'empty')
    git(repo, ['init', '-q', '-b', 'main', empty])
    git(empty, ['remote', 'add', 'origin', origin])
    git(empty, ['config', 'branch.main.remote', 'origin'])
    git(empty, ['config', 'branch.main.merge', 'refs/heads/main'])
    await expect(ops.pull(empty, { mode })).resolves.toMatchObject({ ok: true })
    expect(head(empty)).toBe(head(repo))
  })

  it('brings submodules along with a rebase where the repository asks for it', async () => {
    const ctx = testContext()
    const { repo } = cloneSetup()
    const ran: string[][] = []
    const ops = createRemoteOps({ ...ctx, gitNetwork: async (r, a, o) => (ran.push(a), ctx.gitNetwork(r, a, o)) })
    git(repo, ['config', 'submodule.recurse', 'true'])
    await ops.pull(repo, { mode: 'rebase' })
    expect(ran.at(-1)).toEqual(['pull', '--progress', '--rebase', '--autostash'])
  })

  it('leaves the repository free while a pull waits for its remote', async () => {
    const ctx = testContext()
    const { repo } = cloneSetup()
    let answer = () => {}
    const waits = new Promise<void>((done) => (answer = done))
    const asked = vi.fn()
    const ops = createRemoteOps({ ...ctx, gitNetwork: async (...a) => (asked(), await waits, ctx.gitNetwork(...a)) })
    const pull = ops.pull(repo, { mode: 'ff-only' })
    await vi.waitFor(() => expect(asked).toHaveBeenCalled())
    await expect(Promise.race([ctx.exclusive(repo, async () => 'free'), new Promise((r) => setTimeout(() => r('held'), 1500))])).resolves.toBe('free')
    answer()
    await expect(pull).resolves.toMatchObject({ ok: true })
  })

  it.each(['merge', 'rebase', 'ff-only'] as const)('brings the new commits in with %s', async (mode) => {
    const ops = createRemoteOps(testContext())
    const { repo, clone } = cloneSetup()
    const other = clone()
    const theirs = commitFile(other, 'theirs.txt', 'x\n', 'Theirs')
    git(other, ['push', '-q'])
    if (mode !== 'ff-only') commitFile(repo, 'mine.txt', 'x\n', 'Mine')
    await expect(ops.pull(repo, { mode })).resolves.toMatchObject({ ok: true })
    expect(git(repo, ['merge-base', 'HEAD', theirs]).trim()).toBe(theirs)
    expect(git(repo, ['rev-list', '--merges', '--count', 'HEAD']).trim()).toBe(mode === 'merge' ? '1' : '0')
  })

  it('asks nobody for a password in a fetch of its own', async () => {
    const ctx = testContext()
    const { repo } = cloneSetup()
    const envs: unknown[] = []
    const ops = createRemoteOps({ ...ctx, gitNetwork: async (r, a, o) => (envs.push(o?.env), ctx.gitNetwork(r, a, o)) })
    await ops.fetch(repo, { background: true })
    await ops.fetch(repo, {})
    expect(Object.entries(envs[0] as object)).toContainEqual(['ADAR_ASKPASS_PORT', undefined])
    expect(envs[0]).not.toHaveProperty('SSH_ASKPASS_REQUIRE')
    expect(envs[1]).toBeUndefined()
  })
})
