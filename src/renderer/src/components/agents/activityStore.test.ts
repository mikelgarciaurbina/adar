import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentRunState, TerminalInfo } from '@shared/terminal'

const h = vi.hoisted(() => ({
  infos: {} as Record<string, unknown>,
  tabs: [] as unknown[],
  api: {
    getStatus: vi.fn(async () => ({ staged: [], unstaged: [{ path: 'late.ts', status: 'untracked' }], conflicted: [] })),
    getFileTimes: vi.fn(async () => ({ 'late.ts': Date.now() })),
    getIdentity: vi.fn(async () => ({ name: '', email: 'me@x.dev' }))
  },
  load: vi.fn(async (): Promise<unknown[]> => [])
}))
vi.mock('@renderer/api/client', () => ({ api: h.api }))
vi.mock('@renderer/actions/worktrees', () => ({ useWorktrees: { getState: () => ({ load: h.load }) } }))
vi.mock('@renderer/components/terminal/terminalStore', () => ({ useTerminals: { getState: () => ({ infos: h.infos, ready: true }) } }))
vi.mock('@renderer/store/appStore', () => ({ useApp: { getState: () => ({ tabs: h.tabs, settings: { terminalActivity: true } }) } }))

import { foldActivity, followAgents, useActivity, writeMessage } from './activityStore'

const says = (state: AgentRunState | null, since: number) => {
  h.infos = { t: { id: 't', owner: '/p', cwd: '/p', launcher: 'claude', name: 'Claude Code', process: 'claude', title: '', command: '', busy: true, state, since } as unknown as TerminalInfo }
  followAgents()
}
const turn = () => useActivity.getState().turns.t

beforeEach(() => {
  vi.useFakeTimers()
  h.tabs = [{ path: '/p', name: 'p', refs: { head: { branch: 'main', sha: 'c0' }, branches: [], remotes: [] }, status: { staged: [], unstaged: [], conflicted: [] }, commits: [], loading: {} }]
  says(null, 0)
})
afterEach(() => {
  h.infos = {}
  followAgents()
  vi.useRealTimers()
})

it('says a turn finished though the terminal on screen is seen at once', async () => {
  says('working', 10)
  says('finished', 20)
  says(null, 21)
  await vi.advanceTimersByTimeAsync(2000)
  expect(turn().state).toBe('finished')
})

it('is one turn through an answer, and another with a new prompt', async () => {
  says('working', 10)
  says('needs-you', 20)
  says('working', 30)
  expect(turn().start).toBe(10)
  says('finished', 40)
  says('working', 50)
  await vi.advanceTimersByTimeAsync(2000)
  expect([turn().start, turn().state]).toEqual([50, 'working'])
})

it('reads a new worktree once more before the turn ends', async () => {
  h.load.mockResolvedValueOnce([{ path: '/p', name: 'p' }])
  says('working', 10)
  h.load.mockResolvedValue([{ path: '/p', name: 'p' }, { path: '/w', name: 'w', branch: 'x' }])
  says('finished', 20)
  await vi.advanceTimersByTimeAsync(2000)
  expect([turn().state, turn().away?.files.map((f) => f.path)]).toEqual(['finished', ['late.ts']])
})

it('keeps what is not committed when the agent works again, and the message', async () => {
  const known = { status: 'modified' as const, first: 11, at: 11, committed: null }
  says('working', 10)
  useActivity.setState((s) => ({ turns: { t: { ...s.turns.t, files: [{ path: 'a.ts', ...known }, { path: 'back.ts', ...known }, { path: 'done.ts', ...known, committed: 'c1' }] } } }))
  writeMessage('t', 'Half a mess')
  says('finished', 20)
  await vi.advanceTimersByTimeAsync(2000)
  h.tabs = [{ ...(h.tabs[0] as object), status: { staged: [], unstaged: [{ path: 'a.ts', status: 'modified' }], conflicted: [] } }]
  says('working', 50)
  expect([turn().start, turn().files.map((f) => f.path)]).toEqual([50, ['a.ts']])
  expect(useActivity.getState().messages).toEqual({ t: 'Half a mess' })
})

it('keeps a card folded until its terminal is gone', () => {
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) })
  foldActivity('t', true)
  says('working', 10)
  expect(useActivity.getState().folded).toEqual({ t: true })
  expect([...stored.values()]).toEqual(['["t"]'])
  h.infos = {}
  followAgents()
  expect(useActivity.getState().folded).toEqual({})
  expect([...stored.values()]).toEqual(['[]'])
  vi.unstubAllGlobals()
})

it('keeps the changes in a worktree through another question, and drops them once committed there', async () => {
  h.load.mockResolvedValue([{ path: '/p', name: 'p' }, { path: '/w', name: 'w', branch: 'x' }])
  says('working', 10)
  const file = { path: 'late.ts', status: 'untracked' as const, first: 11, at: 11, committed: null }
  useActivity.setState((s) => ({ turns: { t: { ...s.turns.t, away: { path: '/w', name: 'w', branch: 'x', files: [file] } } } }))
  says('finished', 20)
  await vi.advanceTimersByTimeAsync(2000)
  h.load.mockResolvedValue([])
  says('working', 50)
  says('finished', 60)
  await vi.advanceTimersByTimeAsync(2000)
  expect(turn().away?.files.map((f) => f.path)).toEqual(['late.ts'])
  h.load.mockResolvedValue([{ path: '/p', name: 'p' }, { path: '/w', name: 'w', branch: 'x' }, { path: '/z', name: 'z', branch: 'z' }])
  says('working', 70)
  await vi.advanceTimersByTimeAsync(0)
  h.load.mockResolvedValue([{ path: '/p', name: 'p' }, { path: '/w', name: 'w', branch: 'x' }, { path: '/z', name: 'z', branch: 'z' }, { path: '/new', name: 'new', branch: 'n' }])
  h.api.getStatus.mockResolvedValueOnce({ staged: [], unstaged: [], conflicted: [] })
  says('finished', 80)
  await vi.advanceTimersByTimeAsync(2000)
  expect([turn().away?.path, turn().away?.files]).toEqual(['/w', []])
})
