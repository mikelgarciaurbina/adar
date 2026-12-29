// Integration tests for repository lifecycle, settings, watchers and identity.
import { cleanupTempDirs, commitAll, fakePlatform, git, initTestRepo, isolateGitConfig, tempDir, waitFor, write } from './helpers'
import { makeBackend } from './backend'

const globalConfig = isolateGitConfig()

import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { API_METHODS } from '@shared/api'
import type { AdarEvent } from '@shared/types'
import { createBackend, type Backend } from '../../../backend'
import { WatcherManager } from '../../../system/watcher'
import { deriveCloneDirName } from '../repo'

let backend: Backend
let events: AdarEvent[]
let userDataDir: string

beforeAll(() => {
  ;({ backend, events, userDataDir } = makeBackend())
})

afterAll(async () => {
  await backend.dispose()
  cleanupTempDirs()
})

describe('createBackend', () => {
  it('exposes every AdarApi method plus dispose', () => {
    for (const m of API_METHODS) expect(typeof backend[m]).toBe('function')
    expect(typeof backend.dispose).toBe('function')
  })
})

describe('deriveCloneDirName', () => {
  it('derives folder names like git does', () => {
    expect(deriveCloneDirName('https://github.com/org/repo.git')).toBe('repo')
    expect(deriveCloneDirName('https://github.com/org/repo')).toBe('repo')
    expect(deriveCloneDirName('https://github.com/org/repo.git/')).toBe('repo')
    expect(deriveCloneDirName('git@github.com:org/my-repo.git')).toBe('my-repo')
    expect(deriveCloneDirName('git@host:repo.git')).toBe('repo')
    expect(deriveCloneDirName('ssh://git@host:2222/org/team/project.git')).toBe('project')
    expect(deriveCloneDirName('/srv/git/local.git')).toBe('local')
    expect(deriveCloneDirName('/srv/git/work/.git')).toBe('work')
    expect(deriveCloneDirName('file:///tmp/x/bare.git')).toBe('bare')
    expect(deriveCloneDirName('C:\\src\\winrepo')).toBe('winrepo')
    expect(() => deriveCloneDirName('https://')).toThrow()
  })
})

describe('openFolder', () => {
  const desktop = createBackend({ platform: { ...fakePlatform(tempDir('adar-userdata-')), isElectron: true }, emit: () => undefined, system: { fixShellPath: false } })
  afterAll(() => desktop.dispose())

  it('opens a folder with no repository, and never one that git has something to say of', async () => {
    const dir = realpathSync(tempDir())
    expect(await desktop.openFolder(dir)).toMatchObject({ path: dir, name: path.basename(dir), plain: true, remotes: [] })
    expect((await desktop.getRecentRepos()).map((r) => r.path)).toContain(dir)
    await expect(desktop.openFolder(path.join(dir, 'gone'))).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(desktop.openFolder(initTestRepo())).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
  })

  it('is the desktop app’s', async () => {
    await expect(backend.openFolder(tempDir())).rejects.toMatchObject({ code: 'NOT_A_REPO' })
  })
})

describe('openRepo / getRepoInfo', () => {
  it('opens a repo from a subdirectory or file and records it in recents', async () => {
    const repo = initTestRepo()
    write(repo, 'src/deep/file.ts', 'x\n')
    const sha = commitAll(repo, 'init')
    git(repo, ['remote', 'add', 'origin', 'git@github.com:me/private.git'])
    git(repo, ['config', '--add', 'adar.keepBranch', 'pre'])

    const info = await backend.openRepo(path.join(repo, 'src', 'deep'))
    expect(info).toEqual({
      path: repo,
      name: path.basename(repo),
      gitDir: path.join(repo, '.git'),
      isBare: false,
      head: { sha, branch: 'main', detached: false, unborn: false },
      state: 'none',
      remotes: [{ name: 'origin', fetchUrl: 'git@github.com:me/private.git', pushUrl: 'git@github.com:me/private.git' }],
      mainWorktree: null,
      keptBranches: ['pre']
    })
    const fromFile = await backend.openRepo(path.join(repo, 'src', 'deep', 'file.ts'))
    expect(fromFile.path).toBe(repo)

    const recents = await backend.getRecentRepos()
    expect(recents[0]).toMatchObject({ path: repo, name: path.basename(repo) })
    await backend.removeRecentRepo(repo)
    expect((await backend.getRecentRepos()).some((r) => r.path === repo)).toBe(false)
    await backend.closeRepo(repo)
  })

  it('finds the repositories directly inside a folder', async () => {
    const project = tempDir()
    for (const name of ['landing', 'api', 'App']) git(project, ['init', '-q', name])
    mkdirSync(path.join(project, 'docs'))
    mkdirSync(path.join(project, '.hidden'))
    git(project, ['init', '-q', '.hidden/repo'])
    writeFileSync(path.join(project, 'notes.txt'), 'x')
    mkdirSync(path.join(project, 'worktree'))
    writeFileSync(path.join(project, 'worktree', '.git'), 'gitdir: /elsewhere\n')
    expect(await backend.findRepositories(project)).toEqual(
      ['api', 'App', 'landing', 'worktree'].map((name) => ({ path: path.join(project, name), name }))
    )
    expect(await backend.findRepositories(path.join(project, 'docs'))).toEqual([])
    await expect(backend.findRepositories(path.join(project, 'missing'))).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(backend.findRepositories('relative/path')).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
  })

  it('reports detached HEAD', async () => {
    const repo = initTestRepo()
    const first = commitAll(repo, 'one')
    commitAll(repo, 'two')
    git(repo, ['checkout', '-q', first])
    const info = await backend.getRepoInfo(repo)
    expect(info.head).toEqual({ sha: first, branch: null, detached: true, unborn: false })
  })

  it('opens bare repositories', async () => {
    const base = tempDir()
    const bare = path.join(base, 'b.git')
    git(base, ['init', '-q', '--bare', bare])
    const info = await backend.openRepo(bare)
    expect(info.isBare).toBe(true)
    expect(info.path).toBe(bare)
    const st = await backend.getStatus(info.path)
    expect(st.staged).toEqual([])
    await backend.closeRepo(info.path)
  })

  it('rejects folders that are not repositories', async () => {
    await expect(backend.openRepo(tempDir())).rejects.toMatchObject({ code: 'NOT_A_REPO' })
    // A missing folder is NOT_FOUND (the UI must not offer to initialise it).
    await expect(backend.openRepo('/no/such/folder/anywhere')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(backend.getRepoInfo(tempDir())).rejects.toMatchObject({ code: 'NOT_A_REPO' })
    await expect(backend.getRepoInfo('relative/path')).rejects.toMatchObject({ code: 'NOT_A_REPO' })
  })

  it('reports a missing repository folder as NOT_FOUND on every path', async () => {
    const parent = tempDir()
    writeFileSync(path.join(parent, 'a-file'), 'x')
    for (const p of [path.join(parent, 'gone'), `${path.join(parent, 'gone')}/`, path.join(parent, 'a-file', 'sub'), '~/adar-definitely-missing-folder']) {
      await expect(backend.openRepo(p)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    }
    await expect(backend.getRepoInfo(path.join(parent, 'gone'))).rejects.toMatchObject({ code: 'NOT_FOUND' })

    // Opened, then moved/deleted while open: reads, writes, operation controls and file-based ops.
    const repo = initTestRepo()
    write(repo, 'a.txt', 'a\n')
    commitAll(repo, 'a')
    await backend.openRepo(repo)
    await backend.getStatus(repo)
    // Let background Git processes release their working directory on Windows.
    // The repository must stay open in Adar throughout this test.
    await rm(repo, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
    const calls: Array<[string, () => Promise<unknown>]> = [
      ['openRepo', () => backend.openRepo(repo)],
      ['getRepoInfo', () => backend.getRepoInfo(repo)],
      ['getStatus', () => backend.getStatus(repo)],
      ['getLog', () => backend.getLog(repo)],
      ['getRefs', () => backend.getRefs(repo)],
      ['stageAll', () => backend.stageAll(repo)],
      ['checkout', () => backend.checkout(repo, 'main')],
      ['stashApply', () => backend.stashApply(repo, 0)],
      ['continueOperation', () => backend.continueOperation(repo)],
      ['abortOperation', () => backend.abortOperation(repo)],
      ['skipOperation', () => backend.skipOperation(repo)],
      ['addToGitignore', () => backend.addToGitignore(repo, 'dist/')],
      ['getMergeMessage', () => backend.getMergeMessage(repo)]
    ]
    for (const [name, call] of calls) {
      const err = await call().then(
        () => null,
        (e: unknown) => e as { code: string; message: string }
      )
      expect({ name, code: err?.code }).toEqual({ name, code: 'NOT_FOUND' })
      expect(err?.message).toMatch(/not found/i)
    }
    await backend.closeRepo(repo)
  })
})

describe('initRepo', () => {
  it('creates nested folders and an unborn branch', async () => {
    const target = path.join(tempDir(), 'a', 'b', 'new-repo')
    const info = await backend.initRepo(target, { initialBranch: 'develop' })
    expect(info.path).toBe(target)
    expect(info.head).toEqual({ sha: null, branch: 'develop', detached: false, unborn: true })
    expect(await backend.getLog(info.path)).toEqual({ commits: [], hasMore: false })
    const st = await backend.getStatus(info.path)
    expect(st.branch).toBe('develop')
    await backend.closeRepo(info.path)
    const def = await backend.initRepo(path.join(tempDir(), 'default'))
    expect(def.head.branch).toBe('main')
    await backend.closeRepo(def.path)
    const config = process.env.GIT_CONFIG_GLOBAL
    try {
      process.env.GIT_CONFIG_GLOBAL = path.join(tempDir(), 'config')
      writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[init]\n\tdefaultBranch = trunk\n')
      const own = await backend.initRepo(path.join(tempDir(), 'own'))
      expect(own.head.branch).toBe('trunk')
      await backend.closeRepo(own.path)
      writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[init]\n\tdefaultBranch = my branch\n')
      const odd = await backend.initRepo(path.join(tempDir(), 'odd'))
      expect(odd.head.branch).toBe('main')
      await backend.closeRepo(odd.path)
    } finally {
      process.env.GIT_CONFIG_GLOBAL = config
    }
    await expect(backend.initRepo(path.join(tempDir(), 'bad'), { initialBranch: 'bad..name' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
  })
})

describe('cloneRepo', () => {
  it('clones a local bare repository with progress events', async () => {
    const base = tempDir()
    const src = initTestRepo(path.join(base, 'src'))
    write(src, 'readme.md', '# hi\n')
    commitAll(src, 'readme')
    const bare = path.join(base, 'project.git')
    git(base, ['clone', '-q', '--bare', src, bare])

    const parent = path.join(base, 'clones')
    const opId = 'clone-1'
    const info = await backend.cloneRepo(`file://${bare}`, parent, { opId })
    expect(info.path).toBe(path.join(parent, 'project'))
    expect(info.head.branch).toBe('main')
    expect(info.remotes[0]).toMatchObject({ name: 'origin', fetchUrl: `file://${bare}` })
    const progress = events.filter((e) => e.type === 'progress' && e.opId === opId)
    expect(progress.length).toBeGreaterThan(1)
    expect(progress.some((e) => e.type === 'progress' && !e.done && e.message.length > 0)).toBe(true)
    expect(progress[progress.length - 1]).toMatchObject({ done: true })
    await backend.closeRepo(info.path)

    const custom = await backend.cloneRepo(bare, parent, { dirName: 'custom', depth: 1 })
    expect(custom.path).toBe(path.join(parent, 'custom'))
    const log = await backend.getLog(custom.path)
    expect(log.commits).toHaveLength(1)
    await backend.closeRepo(custom.path)

    await expect(backend.cloneRepo(bare, parent)).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(backend.cloneRepo('--upload-pack=evil', parent)).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(backend.cloneRepo(bare, parent, { dirName: '../escape' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(backend.cloneRepo(path.join(base, 'missing.git'), parent)).rejects.toMatchObject({ code: expect.any(String) })
  })
})

describe('settings via the backend', () => {
  it('persists across backend instances', async () => {
    const merged = await backend.updateSettings({ theme: 'light', autoFetchMinutes: 15 })
    expect(merged.theme).toBe('light')
    expect(merged.autoFetchMinutes).toBe(15)
    expect(merged.zoom).toBe(1)
    const second = makeBackend(userDataDir)
    try {
      const s = await second.backend.getSettings()
      expect(s.theme).toBe('light')
      expect(s.autoFetchMinutes).toBe(15)
    } finally {
      await second.backend.dispose()
    }
  })

  it('reports app info with the git version', async () => {
    const info = await backend.getAppInfo()
    expect(info.gitVersion).toMatch(/^\d+\.\d+/)
    expect(info.isElectron).toBe(false)
    expect(info.version).toBe('0.0.0-test')
  })

  it('ignores unknown credential answers', async () => {
    await expect(backend.answerCredentialRequest('unknown-id', 'x')).resolves.toBeUndefined()
  })
})

describe('getIdentity', () => {
  it('reads local and global identities with their scope', async () => {
    const repo = initTestRepo()
    expect(await backend.getIdentity(repo)).toEqual({ name: 'Test User', email: 'test@example.com', scope: 'local' })
    expect(await backend.getIdentity(null)).toEqual({ name: '', email: '', scope: 'none' })
    writeFileSync(globalConfig, '[user]\n\tname = Global Person\n\temail = global@example.com\n')
    try {
      expect(await backend.getIdentity(null)).toEqual({ name: 'Global Person', email: 'global@example.com', scope: 'global' })
      const bare = initTestRepo()
      git(bare, ['config', '--unset', 'user.name'])
      git(bare, ['config', '--unset', 'user.email'])
      expect(await backend.getIdentity(bare)).toEqual({ name: 'Global Person', email: 'global@example.com', scope: 'global' })
    } finally {
      writeFileSync(globalConfig, '')
    }
  })
})

describe('watcher', () => {
  it('emits repo-changed for worktree edits and new branches', { timeout: 60_000 }, async ({ onTestFinished }) => {
    const repo = initTestRepo()
    write(repo, 'a.txt', 'a\n')
    commitAll(repo, 'init')
    const start = vi.spyOn(WatcherManager.prototype, 'start')
    onTestFinished(() => start.mockRestore())
    const info = await backend.openRepo(repo)
    const watcher = start.mock.contexts[0] as WatcherManager
    expect(watcher.isWatching(info.path)).toBe(true)
    const changed = () => events.filter((e): e is Extract<AdarEvent, { type: 'repo-changed' }> => e.type === 'repo-changed' && e.repoPath === info.path)
    const beforeEdit = changed().length

    // A polling-only host may include the first edit in its baseline. Keep editing until observed.
    let revision = 0
    const edit = () => write(repo, 'a.txt', `revision ${++revision}\n`)
    edit()
    const retry = setInterval(edit, 500)
    try {
      expect(await waitFor(() => changed().slice(beforeEdit).some((e) => e.scopes.includes('worktree')), 15_000)).toBe(true)
    } finally {
      clearInterval(retry)
    }

    const mark = changed().length
    git(repo, ['branch', 'feature/new'])
    expect(await waitFor(() => changed().slice(mark).some((e) => e.scopes.includes('refs')))).toBe(true)

    const mark2 = changed().length
    git(repo, ['add', 'a.txt'])
    expect(await waitFor(() => changed().slice(mark2).some((e) => e.scopes.includes('index')))).toBe(true)

    await backend.closeRepo(info.path)
    expect(watcher.isWatching(info.path)).toBe(false)
  })
})
