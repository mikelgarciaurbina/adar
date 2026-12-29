import { expect, it } from 'vitest'
import type { DiffLine, FileDiff } from '@shared/types'
import { possibleSecret, protectedBranch, sharedChanges } from './reviewChecks'
import { startTurn, type Turn } from './turn'

function session(repo: string): Turn {
  const turn = startTurn(repo, 10, null)
  turn.files.push({ path: 'a.ts', status: 'modified', first: 20, at: 20, committed: null })
  return turn
}

it('matches observed changes by worktree and path across sessions', () => {
  const a = session('/a')
  const b = session('/b')
  const c = session('/a')
  expect([...sharedChanges('a', { a, b, c })]).toEqual([['a.ts', ['c']]])
  b.away = { path: '/a', name: 'a', branch: 'fix', files: a.files }
  expect([...sharedChanges('a', { a, b })]).toEqual([['a.ts', ['b']]])
  a.state = c.state = 'finished'
  expect(sharedChanges('a', { a, c }).size).toBe(1)
  c.start = 30
  expect(sharedChanges('a', { a, c }).size).toBe(0)
  c.start = 10
  c.files[0].committed = 'commit'
  expect(sharedChanges('a', { a, c }).size).toBe(0)
})

it('asks for review on long-lived branches and repository patterns', () => {
  expect(protectedBranch('main', [])).toBe(true)
  expect(protectedBranch('release/v1', ['release/*'])).toBe(true)
  expect(protectedBranch('fix', ['release/*'])).toBe(false)
})

it('only flags recognizable patterns on added lines', () => {
  const check = (type: DiffLine['type'], content: string) =>
    possibleSecret({ hunks: [{ lines: [{ type, content }] }] } as FileDiff)
  const marker = '-----BEGIN OPENSSH PRIVATE KEY-----'
  expect(check('add', marker)).toBe(true)
  expect(check('del', marker)).toBe(false)
  expect(check('context', marker)).toBe(false)
  expect(check('add', 'ghp_' + 'a'.repeat(36))).toBe(true)
  expect(check('add', 'const token = process.env.TOKEN')).toBe(false)
})
