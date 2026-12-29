import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DiffLine, DiffTarget, FileDiff, WorkingStatus } from '@shared/types'
import { commitChecked, reviewFiles, keyQuestion, mayHoldKey, sharedWith } from './reviewChecks'
import { startTurn, type Turn } from './turn'

const getDiff = vi.hoisted(() => vi.fn<(repo: string, target: DiffTarget) => Promise<FileDiff>>())
const { commit, headSeen, confirm } = vi.hoisted(() => ({ commit: vi.fn(), headSeen: vi.fn(), confirm: vi.fn() }))
vi.mock('@renderer/api/client', () => ({ api: { getDiff } }))
vi.mock('@renderer/actions/git', () => ({ commit, headSeen }))
vi.mock('@renderer/components/common/dialogs', () => ({ confirm }))
vi.mock('@renderer/components/common/toast', () => ({ toast: { error: vi.fn() } }))

const diff = (content: string, type: DiffLine['type'] = 'add') => ({ reviewVersion: 'patch', hunks: [{ lines: [{ type, content }] }] }) as FileDiff

function session(repo: string, ...paths: string[]): Turn {
  const files = paths.map((path) => ({ path, status: 'modified' as const, first: 20, at: 20, committed: null }))
  return { ...startTurn(repo, 10, null), files }
}

beforeEach(() => void getDiff.mockReset())

it('finds the files two agents changed in the same folder, a worktree of one of them too', () => {
  const a = session('/a', 'a.ts', 'mine.ts')
  const b = session('/b', 'a.ts')
  const c = session('/a', 'a.ts', 'theirs.ts')
  expect(sharedWith('a', { a, b, c })).toEqual({ files: 1, by: ['c'] })
  b.away = { path: '/a', name: 'a', branch: 'fix', files: a.files }
  expect(sharedWith('a', { a, b, c })).toEqual({ files: 2, by: ['b', 'c'] })
  expect(sharedWith('b', { a, b })).toEqual({ files: 2, by: ['a'] })
})

it('still tells of them once either is asked again, and no more once they are committed', () => {
  const a = session('/a', 'a.ts')
  const c = startTurn('/a', 30, null, session('/a', 'a.ts'))
  expect(sharedWith('a', { a, c }).files).toBe(1)
  c.files[0].committed = 'sha'
  expect(sharedWith('a', { a, c })).toEqual({ files: 0, by: [] })
  expect(sharedWith('gone', { a, c })).toEqual({ files: 0, by: [] })
})

const keyOf = (prefix: string, length: number) => prefix + 'aB3dE5gH7jK9mN1pQ'.repeat(5).slice(0, length)
const KEYS = [
  '-----BEGIN OPENSSH PRIVATE KEY-----',
  '-----BEGIN PGP PRIVATE KEY BLOCK-----',
  ...['ghp_', 'gho_', 'npm_'].map((p) => keyOf(p, 36)),
  keyOf('github_pat_', 60),
  ...['glpat-', 'ATATT', 'sk-ant-api03-', 'sk-proj-', 'sk-svcacct-', 'sk_live_', 'rk_live_', 'xoxb-', 'xapp-'].map((p) => keyOf(p, 20)),
  keyOf('sk-', 48),
  keyOf('AIza', 35),
  ...['AKIA', 'ASIA'].map((p) => keyOf(p, 16).toUpperCase())
]

const TOKEN = KEYS[2]

it('takes for a key only what looks like one in a line that is added', () => {
  for (const key of KEYS) {
    expect(mayHoldKey(diff(`TOKEN="${key}"`)), key).toBe(true)
    expect(mayHoldKey(diff(key, 'del'))).toBe(false)
    expect(mayHoldKey(diff(key, 'context'))).toBe(false)
  }
  const placeholders = ['ghp_' + 'x'.repeat(36), 'sk-ant-api03-your-key-goes-here-please', 'xoxb-your-bot-token', 'AKIAIOSFODNN7' + 'EXAMPLE']
  for (const plain of ['const token = process.env.TOKEN', '.sk-ant-design-loading-indicator {}', ...placeholders]) expect(mayHoldKey(diff(plain)), plain).toBe(false)
  expect(mayHoldKey(diff(`${placeholders[0]} ${KEYS[2]}`))).toBe(true)
})

it('reads every file that is to be committed, however many, and only a few at once', async () => {
  let now = 0
  let most = 0
  getDiff.mockImplementation(async (_repo, { kind, ...rest }) => {
    most = Math.max(most, ++now)
    await Promise.resolve()
    now--
    const { path } = rest as { path: string }
    if (path === 'broken.bin') throw new Error('unreadable')
    return diff(path === 'f38.ts' || (path === 'staged.env' && kind === 'staged') ? TOKEN : 'const a = 1')
  })
  const status = { staged: [{ path: 'staged.env' }], unstaged: [] } as unknown as WorkingStatus
  const paths = ['staged.env', 'broken.bin', ...Array.from({ length: 40 }, (_, i) => `f${i}.ts`)]
  const { found, reviewed } = await reviewFiles('/a', paths, status)
  expect(found).toEqual(['f38.ts', 'staged.env'])
  expect(reviewed).toHaveLength(paths.length - 1)
  expect(getDiff).toHaveBeenCalledTimes(paths.length)
  expect(most).toBeLessThanOrEqual(6)
})

it('names the first file and says how many more there are', () => {
  expect(keyQuestion(['.env']).message).toMatch(/^\.env adds what looks like a key/)
  expect(keyQuestion(['.env', 'a.ts']).message).toMatch(/^\.env and 1 more file add /)
  expect(keyQuestion(['.env', 'a.ts', 'b.ts']).message).toMatch(/^\.env and 2 more files add /)
})

describe('committing from the card', () => {
  const asked = { sha: 'a'.repeat(40), branch: 'main' }
  const press = () => commitChecked('/a', 'Fix', ['.env'], null)
  const reviewed = [{ path: '.env', staged: false, version: 'patch' }]
  beforeEach(() => {
    confirm.mockReset()
    commit.mockReset().mockResolvedValue('sha')
    headSeen.mockReset().mockReturnValueOnce(asked).mockReturnValue({ sha: 'b'.repeat(40), branch: 'other' })
  })

  it('stops if any file cannot be checked', async () => {
    getDiff.mockRejectedValue(new Error('unreadable'))
    expect(await press()).toBeNull()
    expect(commit).not.toHaveBeenCalled()
  })

  it('asks nothing when no file adds a key', async () => {
    getDiff.mockResolvedValue(diff('PORT=80'))
    expect(await press()).toBe('sha')
    expect(confirm).not.toHaveBeenCalled()
    expect(commit).toHaveBeenCalledExactlyOnceWith('/a', 'Fix', { paths: ['.env'], expect: asked, reviewed })
  })

  it('leaves everything as it is when the user would rather not', async () => {
    getDiff.mockResolvedValue(diff(TOKEN))
    confirm.mockResolvedValue(false)
    expect(await press()).toBeNull()
    expect(confirm).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ danger: true }))
    expect(commit).not.toHaveBeenCalled()
  })

  it('commits a key when told to, from the HEAD there was before the question', async () => {
    getDiff.mockResolvedValue(diff(TOKEN))
    confirm.mockResolvedValue(true)
    expect(await press()).toBe('sha')
    expect(commit).toHaveBeenCalledExactlyOnceWith('/a', 'Fix', { paths: ['.env'], expect: asked, reviewed })
  })
})
