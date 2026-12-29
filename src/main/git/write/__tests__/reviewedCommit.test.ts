import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createDiffOps } from '../../read/diff'
import { createWorktreeOps } from '../worktree'
import { cleanupTmp, commitFile, git, head, initRepo, isolateGitConfig, read, testContext, write } from './helpers'

beforeAll(isolateGitConfig)
afterAll(cleanupTmp)

async function review(dir: string, paths: string[], staged: string[] = [], sha: string | null = head(dir)) {
  const { getDiff } = createDiffOps(testContext())
  const reviewed = await Promise.all(paths.map(async (path) => {
    const kind = staged.includes(path) ? 'staged' : 'unstaged'
    const { reviewVersion } = await getDiff(dir, { kind, path, forCommit: true })
    expect(reviewVersion).toBeTruthy()
    return { path, staged: kind === 'staged', version: reviewVersion! }
  }))
  return { paths, reviewed, message: 'Save the reviewed changes', expect: { sha, branch: 'main' } }
}

const commit = (dir: string, options: Awaited<ReturnType<typeof review>>) => createWorktreeOps(testContext()).commit(dir, options)
const changes = (dir: string) => git(dir, ['status', '--porcelain'])
const clean = (dir: string) => expect(fs.readdirSync(path.join(dir, '.git')).filter((p) => p.startsWith('adar-commit-') || p.includes('index.lock'))).toEqual([])

it('keeps the name of a branch with no commits, and can commit on that branch', async () => {
  const dir = initRepo()
  write(dir, 'first.txt', 'first\n')
  const options = await review(dir, ['first.txt'], [], null)
  git(dir, ['checkout', '-qb', 'other'])
  await expect(commit(dir, options)).rejects.toMatchObject({ code: 'HEAD_MOVED' })
  expect(git(dir, ['rev-list', '--all', '--count']).trim()).toBe('0')
  git(dir, ['checkout', '-qb', 'main'])
  const sha = await commit(dir, options)
  expect(head(dir)).toBe(sha)
  expect(changes(dir)).toBe('')
  clean(dir)
})

it.each([true, false])('refuses a concurrent edit without losing staging (staged %s)', async (staged) => {
  const dir = initRepo()
  const sha = commitFile(dir, 'a', 'before\n', 'Start')
  write(dir, 'a', 'reviewed\n')
  if (staged) git(dir, ['add', 'a'])
  const options = await review(dir, ['a'], staged ? ['a'] : [])
  write(dir, 'a', 'surprise\n')
  await expect(commit(dir, options)).rejects.toMatchObject({ code: 'CONFLICT' })
  expect(head(dir)).toBe(sha)
  expect(git(dir, ['show', ':a'])).toBe(staged ? 'reviewed\n' : 'before\n')
  expect(read(dir, 'a')).toBe('surprise\n')
  clean(dir)
})

it('preserves a concurrent staging change even if the working file is unchanged', async () => {
  const dir = initRepo()
  commitFile(dir, 'a', 'before\n', 'Start')
  write(dir, 'a', 'reviewed\n')
  const options = await review(dir, ['a'])
  write(dir, 'a', 'another\n')
  git(dir, ['add', 'a'])
  write(dir, 'a', 'reviewed\n')
  await expect(commit(dir, options)).rejects.toMatchObject({ code: 'CONFLICT' })
  expect(git(dir, ['show', ':a'])).toBe('another\n')
  clean(dir)
})

it('commits only the reviewed rename, deletion, edit and literal new name', async () => {
  const dir = initRepo()
  commitFile(dir, 'a', 'before\n', 'Start')
  commitFile(dir, 'old', 'rename\n', 'Old')
  commitFile(dir, 'gone', 'gone\n', 'Gone')
  git(dir, ['mv', 'old', 'new'])
  git(dir, ['rm', '-q', 'gone'])
  write(dir, 'a', 'after\n')
  write(dir, 'a[1]', 'a name\n')
  write(dir, 'a1', 'unrelated\n')
  git(dir, ['add', 'a1'])
  const renamed = ['old', 'new', 'gone']
  const options = await review(dir, [...renamed, 'a', 'a[1]'], renamed)
  const sha = await commit(dir, options)
  expect(head(dir)).toBe(sha)
  expect(git(dir, ['ls-tree', '--name-only', 'HEAD']).trim().split('\n')).toEqual(['a', 'a[1]', 'new'])
  expect(changes(dir).trim()).toBe('A  a1')
  clean(dir)
})

it('does not disturb a lock held by another Git process', async () => {
  const dir = initRepo()
  commitFile(dir, 'a', 'before\n', 'Start')
  write(dir, 'a', 'after\n')
  const options = await review(dir, ['a'])
  write(dir, '.git/index.lock', 'busy')
  await expect(commit(dir, options)).rejects.toBeDefined()
  expect(read(dir, '.git/index.lock')).toBe('busy')
})

it.skipIf(process.platform === 'win32')('runs hooks with just the reviewed content and rolls back a refusal', async () => {
  const dir = initRepo()
  const sha = commitFile(dir, 'a', 'before\n', 'Start')
  write(dir, 'a', 'reviewed\n')
  write(dir, 'other', 'unrelated\n')
  git(dir, ['add', 'other'])
  const options = await review(dir, ['a'])
  const hook = path.join(dir, '.git/hooks/pre-commit')
  fs.mkdirSync(path.dirname(hook), { recursive: true })
  fs.writeFileSync(hook, '#!/bin/sh\ngit diff --cached --name-only > .git/seen\nexit 1\n', { mode: 0o755 })
  await expect(commit(dir, options)).rejects.toThrow()
  expect(head(dir)).toBe(sha)
  expect(read(dir, '.git/seen')).toBe('a\n')
  expect(git(dir, ['diff', '--cached', '--name-only'])).toBe('other\n')
  clean(dir)
  fs.writeFileSync(hook, '#!/bin/sh\necho later > a\n')
  await commit(dir, options)
  expect(git(dir, ['show', 'HEAD:a'])).toBe('reviewed\n')
  expect(read(dir, 'a')).toBe('later\n')
  expect(git(dir, ['diff', '--cached', '--name-only'])).toBe('other\n')
  clean(dir)
})
