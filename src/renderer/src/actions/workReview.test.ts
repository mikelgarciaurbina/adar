import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/types'
import type { Turn } from '@renderer/components/agents/turn'
import type { RepoTab } from '@renderer/store/appStore'

const REPO = '/p/landing'
const calls = { range: vi.fn(), files: vi.fn() }
vi.mock('@renderer/api/client', async (original) => ({
  ...(await original<typeof import('@renderer/api/client')>()),
  isElectron: true,
  api: new Proxy({}, { get: (_, name) => (name === 'prepareWorkReview' ? calls.range : name === 'getCompareFiles' ? calls.files : () => new Promise(() => undefined)) })
}))
vi.stubGlobal('document', { querySelector: () => null, documentElement: {} })
const { useApp } = await import('@renderer/store/appStore')
const { reviewTurn } = await import('./workReview')

const commit = (sha: string) => ({ sha, subject: sha, at: 1, away: false })
const turn = (shas: string[], files = 0): Turn => ({
  repo: REPO,
  start: 0,
  from: 0,
  me: '',
  state: 'finished',
  before: null,
  branches: new Set(),
  last: null,
  files: Array.from({ length: files }, (_, i) => ({ path: `${i}.ts`, status: 'modified' as const, first: 1, at: 1, committed: null })),
  moves: [],
  commits: shas.map(commit),
  push: null,
  away: null
})
const tab = () => useApp.getState().tabs[0]

describe('reviewing what an agent did', () => {
  beforeEach(() => {
    calls.range.mockReset()
    calls.files.mockReset().mockResolvedValue([{ path: 'a.ts', status: 'modified' }])
    useApp.setState({ settings: { ...DEFAULT_SETTINGS, terminalViews: { [REPO]: 'terminal' } }, tabs: [{ path: REPO, center: { kind: 'graph' }, selection: { kind: 'none' }, commits: [] } as unknown as RepoTab], activePath: REPO })
  })

  it('shows all the work of its branch, with the terminal kept below', async () => {
    calls.range.mockResolvedValue({ base: 'b', tip: 'c2', head: 'tree' })
    await reviewTurn(turn(['c2', 'c1'], 1))
    expect(tab().center).toMatchObject({ kind: 'work-review', tab: 'files' })
    expect(useApp.getState().settings.terminalViews[REPO]).toBe('both')
  })

  it('compares the commits already in the base branch with what was there before, with what is not committed', async () => {
    calls.range.mockResolvedValue({ base: 'c2', tip: 'c2', head: 'c2' })
    await reviewTurn(turn(['c2', 'c1']))
    expect(calls.files).toHaveBeenLastCalledWith(REPO, 'c1^', 'c2')
    expect(tab().center).toMatchObject({ kind: 'changes', targets: [{ kind: 'compare', from: 'c1^', to: 'c2', path: 'a.ts' }] })
    calls.range.mockResolvedValue({ base: 'c1', tip: 'c1', head: 'tree' })
    await reviewTurn(turn(['c1'], 1))
    expect(calls.files).toHaveBeenLastCalledWith(REPO, 'c1^', 'tree')
  })

  it('shows its one commit, or its changes, where there is nothing to compare', async () => {
    calls.range.mockResolvedValue({ base: 'c1', tip: 'c1', head: 'c1' })
    await reviewTurn(turn(['c1']))
    expect(tab().selection).toEqual({ kind: 'commit', sha: 'c1' })
    calls.range.mockRejectedValue(new Error('This worktree has no commits yet'))
    await reviewTurn(turn([], 1))
    expect(tab().selection).toEqual({ kind: 'wip' })
  })
})
