import { describe, expect, it } from 'vitest'
import type { Commit, FileChange, WorkingStatus } from '@shared/types'
import { itemsOf, readTurn, reviewOf, startTurn, toCommit, turnWords, type Look, type Turn } from './turn'

const START = 1_000_000
const file = (path: string, status: FileChange['status'] = 'modified'): FileChange => ({ path, status })
const commit = (sha: string, parent: string, at: number, email = 'someone@x.dev'): Commit => ({ sha, parents: [parent], subject: `Do ${sha}`, committerDate: at / 1000, committerEmail: email }) as Commit
const base: Look = { branch: 'main', head: 'c0', branches: { main: 'c0', old: 'c0' }, remotes: ['origin/main'], upstream: { name: 'origin/main', sha: 'c0' }, files: [file('mine.ts')], commits: [commit('c0', '', START - 60_000)] }
const begin = () => startTurn('/p/adar', START, base)
const kinds = (t: Turn) => itemsOf(t).map((i) => i.kind)

describe('a turn', () => {
  it('leaves out what was changed before, until it is written again', () => {
    const files = [file('mine.ts'), file('a.ts'), file('new.ts', 'untracked')]
    const times = { 'mine.ts': START - 5, 'a.ts': START + 10, 'new.ts': START + 20 }
    const t = readTurn(begin(), { ...base, files }, times, START + 30)
    expect(itemsOf(t).map((i) => i.kind === 'file' && i.path)).toEqual(['new.ts', 'a.ts'])
    expect(readTurn(t, { ...base, files }, { ...times, 'mine.ts': START + 40 }, START + 50).files.map((f) => f.path)).toEqual(['mine.ts', 'a.ts', 'new.ts'])
  })

  it('puts a new file first, and leaves one written again where it was', () => {
    const files = [file('a.ts'), file('b.ts')]
    const one = readTurn(begin(), { ...base, files }, { 'a.ts': START + 10, 'b.ts': START + 20 }, START + 30)
    const two = readTurn(one, { ...base, files: [...files, file('c.ts')] }, { 'a.ts': START + 40, 'b.ts': START + 20, 'c.ts': START + 35 }, START + 50)
    expect(itemsOf(two).map((i) => i.kind === 'file' && [i.path, i.at - START])).toEqual([['c.ts', 35], ['b.ts', 20], ['a.ts', 40]])
  })

  it('takes in what the turn before wrote at its end, when asked again before it was read', () => {
    const files = [file('mine.ts'), file('late.ts')]
    const times = { 'mine.ts': START - 5, 'late.ts': START + 90 }
    const read = (was: Turn) => readTurn(startTurn('/p/adar', START + 100, { ...base, files }, was), { ...base, files }, times, START + 200).files.map((f) => f.path)
    expect(read(begin())).toEqual(['late.ts'])
    expect(read({ ...begin(), state: 'finished' })).toEqual([])
  })

  it('counts a deleted file, and one copied with its old date, only when new among the changes', () => {
    const t = readTurn(begin(), { ...base, files: [file('mine.ts', 'deleted'), file('gone.ts', 'deleted'), file('copied.ts', 'untracked')] }, { 'copied.ts': 5 }, START + 9)
    expect(t.files.map((f) => [f.path, f.at])).toEqual([['gone.ts', START + 9], ['copied.ts', START + 9]])
  })

  it('forgets a file put back as it was, and keeps one that was committed', () => {
    const t = readTurn(begin(), { ...base, files: [file('a.ts')] }, { 'a.ts': START + 1 }, START + 2)
    expect(readTurn(t, { ...base, files: [] }, {}, START + 3).files).toEqual([])
    const done = readTurn(t, { ...base, files: [], head: 'c1', commits: [commit('c1', 'c0', START + 5000), ...base.commits] }, {}, START + 6000)
    expect(done.files).toMatchObject([{ path: 'a.ts', committed: 'c1' }])
    expect(done.commits.map((c) => c.sha)).toEqual(['c1'])
  })

  it('tells a new branch from one there was', () => {
    const t = readTurn(begin(), { ...base, branch: 'fix', branches: { main: 'c0', old: 'c0', fix: 'c0' } }, {}, START + 1)
    expect(t.moves).toMatchObject([{ branch: 'fix', created: true }])
    expect(readTurn(begin(), { ...base, branch: 'old' }, {}, START + 1).moves).toMatchObject([{ branch: 'old', created: false }])
  })

  it('says it pushed only what this repository had', () => {
    const c1 = { head: 'c1', commits: [commit('c1', 'c0', START + 1000), ...base.commits] }
    const committed = readTurn(begin(), { ...base, ...c1 }, {}, START + 1000)
    expect(committed.push).toBeNull()
    expect(readTurn(committed, { ...base, ...c1, upstream: { name: 'origin/main', sha: 'c1' } }, {}, START + 2000).push?.to).toBe('origin/main')
    const pulled = { ...base, head: 'p1', upstream: { name: 'origin/main', sha: 'p1' }, commits: [commit('p1', 'c0', START - 9000), ...base.commits] }
    expect(readTurn(begin(), pulled, {}, START + 1).push).toBeNull()
  })

  it('leaves out what a pull brought, however new, and keeps its own pushed at once', () => {
    const at = (email: string) => ({ ...base, head: 'p1', upstream: { name: 'origin/main', sha: 'p1' }, commits: [commit('p1', 'c0', START + 3000, email), ...base.commits] })
    const pulled = readTurn({ ...begin(), me: 'me@x.dev' }, at('noreply@github.com'), {}, START + 4000)
    expect([pulled.commits, pulled.push]).toEqual([[], null])
    expect(readTurn(pulled, at('noreply@github.com'), {}, START + 5000).commits).toEqual([])
    const own = readTurn({ ...begin(), me: 'me@x.dev' }, at('me@x.dev'), {}, START + 4000)
    expect([own.commits.length, own.push?.to]).toEqual([1, 'origin/main'])
  })

  it('sees a branch made, committed and pushed at once, and keeps its commits after leaving it', () => {
    const made: Look = { ...base, branch: 'fix', head: 'c1', branches: { ...base.branches, fix: 'c1' }, remotes: ['origin/main', 'origin/fix'], upstream: { name: 'origin/fix', sha: 'c1' }, commits: [commit('c1', 'c0', START + 1000), ...base.commits] }
    const t = readTurn(begin(), made, {}, START + 2000)
    expect([t.commits.map((c) => c.sha), t.push?.to]).toEqual([['c1'], 'origin/fix'])
    const back = readTurn(t, { ...made, branch: 'main', head: 'c0', upstream: base.upstream }, {}, START + 3000)
    expect(back.commits.map((c) => c.sha)).toEqual(['c1'])
  })

  it('drops an amended commit, and a file made after the commit and deleted', () => {
    const one = readTurn(readTurn(begin(), { ...base, files: [file('a.ts')] }, { 'a.ts': START + 1 }, START + 2), { ...base, head: 'c1', commits: [commit('c1', 'c0', START + 1000), ...base.commits] }, {}, START + 1500)
    const amended = { ...base, head: 'c2', commits: [commit('c2', 'c0', START + 9000), ...base.commits] }
    const two = readTurn(one, { ...amended, files: [file('tmp', 'untracked')] }, { tmp: START + 20_000 }, START + 20_000)
    expect([two.commits.map((c) => c.sha), two.files.map((f) => [f.path, f.committed])]).toEqual([['c2'], [['tmp', null], ['a.ts', 'c2']]])
    expect(readTurn(two, amended, {}, START + 21_000).files.map((f) => f.path)).toEqual(['a.ts'])
  })

  it('does not take the end of a rebase for a switch, nor what was saved just before for its work', () => {
    const t = readTurn(readTurn(begin(), { ...base, branch: null, upstream: null }, {}, START + 1), base, {}, START + 2)
    expect(t.moves).toEqual([])
    expect(readTurn(begin(), { ...base, files: [file('saved.ts')] }, { 'saved.ts': START - 1 }, START + 1).files).toEqual([])
  })

  it('has the commits of its other worktree', () => {
    const away = { path: '/w', name: 'w', branch: 'x', files: [] }
    const t = readTurn({ ...begin(), away }, { ...base, branches: { ...base.branches, x: 'x1' }, commits: [commit('x1', 'c0', START + 1000), ...base.commits] }, {}, START + 2000)
    expect(t.commits).toMatchObject([{ sha: 'x1', away: true }])
  })

  it('takes in nothing the user does once it ended, only what is gone', () => {
    const t: Turn = { ...readTurn(begin(), { ...base, files: [file('a.ts'), file('b.ts')] }, { 'a.ts': START + 1, 'b.ts': START + 1 }, START + 2), state: 'finished' }
    const after = readTurn(t, { ...base, files: [file('a.ts'), file('user.ts')] }, { 'user.ts': START + 99 }, START + 100)
    expect(after.files.map((f) => f.path)).toEqual(['a.ts'])
  })

  it('found half way says only what was written since it began', () => {
    const t = readTurn(startTurn('/p/adar', START, null), { ...base, files: [file('mine.ts'), file('a.ts'), file('gone.ts', 'deleted')] }, { 'mine.ts': START - 1, 'a.ts': START + 1 }, START + 2)
    expect(t.files.map((f) => f.path)).toEqual(['a.ts'])
    expect(t.moves).toEqual([])
  })
})

it('takes in a file renamed, which keeps its date', () => {
  const t = readTurn(begin(), { ...base, files: [file('mine.ts'), { ...file('new.ts', 'renamed'), oldPath: 'old.ts' }] }, { 'mine.ts': START - 1, 'new.ts': START - 1 }, START + 2)
  expect(t.files.map((f) => f.path)).toEqual(['new.ts'])
})

describe('its words', () => {
  const full: Turn = {
    ...begin(),
    files: ['src/auth/a.ts', 'src/auth/deep/b.ts'].map((path, i) => ({ path, status: 'modified' as const, first: START + 20 + i, at: START + 20 + i, committed: null })),
    moves: [{ branch: 'fix', created: true, at: START + 10 }],
    commits: [{ sha: 'c1', subject: 'Fix', at: START + 30, away: false }],
    push: { to: 'origin/fix', at: START + 40 }
  }
  it('are the other worktree, the files not committed and then the rest, from the latest', () => {
    expect(kinds(full)).toEqual(['file', 'file', 'push', 'commit', 'branch'])
    expect(kinds({ ...full, files: full.files.map((f, i) => (i ? f : { ...f, committed: 'c1' })) })).toEqual(['file', 'push', 'commit', 'branch'])
    expect(kinds({ ...full, away: { path: '/w', name: 'w', branch: 'x', files: [] } })[0]).toBe('away')
  })
  it('keep each place apart, and review the work where it is', () => {
    const files = full.files.map((f) => ({ ...f, committed: 'c1' }))
    const there = { ...full, files, away: { path: '/w', name: 'w', branch: 'x', files: full.files } }
    expect(reviewOf(there)).toEqual({ path: '/w', commits: [] })
    expect(reviewOf(full)).toMatchObject({ path: '/p/adar', commits: [{ sha: 'c1' }] })
    expect(reviewOf({ ...full, commits: [] })).toEqual({ path: '/p/adar', commits: [] })
    expect(reviewOf({ ...full, commits: [], files: [] })).toBeNull()
  })
  it('say how far it got', () => {
    expect(turnWords(full)).toBe('2 files')
    expect(turnWords({ ...full, files: full.files.map((f) => ({ ...f, committed: 'c1' })) })).toBe('Pushed')
    expect(turnWords({ ...full, files: [], push: null })).toBe('1 commit')
    expect(turnWords({ ...full, files: [], push: null, commits: [] })).toBe('New branch')
    expect(turnWords(begin())).toBe('No changes yet')
  })
})

describe('what its Commit takes', () => {
  const t: Turn = { ...begin(), files: ['a.ts', 'new.ts', 'done.ts'].map((path) => ({ path, status: 'modified' as const, first: START, at: START, committed: path === 'done.ts' ? 'c1' : null })) }
  const status = (staged: FileChange[], unstaged: FileChange[]) => ({ staged, unstaged, conflicted: [] }) as unknown as WorkingStatus

  it('is its own files, with the old name of a renamed one', () => {
    expect(toCommit(t, status([file('theirs.ts'), { ...file('new.ts', 'renamed'), oldPath: 'old.ts' }], [file('a.ts'), file('mine.ts')]), 'none')).toEqual(['new.ts', 'a.ts', 'old.ts'])
    expect(toCommit(t, status([], [file('mine.ts')]), 'none')).toBeNull()
    expect(toCommit({ ...t, files: [] }, status([], [file('a.ts')]), 'none')).toBeNull()
  })

  it('is left to the user when part of a file is staged, or something is under way', () => {
    expect(toCommit(t, status([file('a.ts')], [file('a.ts')]), 'none')).toBe('choose')
    expect(toCommit(t, status([], [file('a.ts')]), 'merge')).toBe('choose')
  })
})
