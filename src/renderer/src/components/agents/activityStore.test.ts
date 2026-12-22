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
vi.mock('@renderer/store/appStore', () => ({ useApp: { getState: () => ({ tabs: h.tabs }) } }))

import { followAgents, leaveTurn, openActivity, useActivity, writeMessage } from './activityStore'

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

it('closes its card when the turn is left or another begins, and keeps the message', async () => {
  says('working', 10)
  openActivity('t')
  writeMessage('t', 'Half a mess')
  says('finished', 20)
  await vi.advanceTimersByTimeAsync(2000)
  expect(useActivity.getState().open).toBe('t')
  leaveTurn('t')
  expect(useActivity.getState().open).toBeNull()
  openActivity('t')
  says('working', 50)
  expect(useActivity.getState()).toMatchObject({ open: null, messages: { t: 'Half a mess' } })
})
