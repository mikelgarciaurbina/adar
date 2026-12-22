import { beforeEach, expect, it, vi } from 'vitest'
import { AGENT_NAMES, type TerminalInfo } from '@shared/terminal'

const put = vi.hoisted(() => vi.fn(async () => 'put'))
const said = vi.hoisted(() => vi.fn())
vi.mock('@renderer/components/common/toast', () => ({ toast: { info: said } }))
vi.mock('@renderer/components/terminal/terminalStore', async () => {
  const { create } = await import('zustand')
  const useTerminals = create(() => ({ infos: {}, workspaces: {} as Record<string, unknown> }))
  return { useTerminals, putInto: put, workspaceOf: (o: string) => useTerminals.getState().workspaces[o] ?? { tabs: [], active: '' } }
})
const { useTerminals } = await import('@renderer/components/terminal/terminalStore')
const { useApp } = await import('@renderer/store/appStore')
const { agentFor, askAgent, askText, deliver, forgetQuestion, placeOf, useAsk } = await import('./ask')

const REPO = '/p/shop'
const agent = (id: string, more: Partial<TerminalInfo> = {}): TerminalInfo =>
  ({ id, owner: REPO, cwd: REPO, name: AGENT_NAMES.claude, process: 'claude', command: '', title: '', busy: true, state: null, startedAt: 0, ...more }) as TerminalInfo
const run = (...infos: TerminalInfo[]) => useTerminals.setState({ infos: Object.fromEntries(infos.map((i) => [i.id, i])) })
const place = { repo: REPO, path: 'src/rates.ts', line: 12 }

beforeEach(() => {
  put.mockClear()
  said.mockClear()
  useAsk.setState({ waiting: {} })
})

it('puts the place and the question on one line, never a line end', () => {
  expect(askText(REPO, place, ' And if the base\r\nhas it?\x1b[201~ ')).toBe('src/rates.ts:12 And if the base has it? [201~')
  expect(askText('/p', { ...place, removed: true }, 'why?')).toBe('shop/src/rates.ts:12 (removed) why?')
  expect(askText('/p/shop/src', place, 'why?')).toBe('/p/shop/src/rates.ts:12 why?')
  expect(askText('/p/sh', place, 'why?')).toBe('/p/shop/src/rates.ts:12 why?')
})

it('never starts with what an agent reads as a command', () => {
  for (const path of ['!rm -rf x', '/a', '@a', '#a', '-a', '?'])
    expect(askText(REPO, { ...place, path }, 'why?').startsWith('./')).toBe(true)
  expect(askText(REPO, { ...place, path: '.env' }, 'why?')).toBe('.env:12 why?')
})

it('waits for an agent that works or shows a choice, and then puts it once', () => {
  run(agent('a', { state: 'needs-you' }))
  expect(askAgent('a', place, 'one?')).toBe('waits')
  expect(askAgent('a', place, 'two?')).toBe('waits')
  expect(askAgent('a', place, 'three?')).toBe('waits')
  forgetQuestion('a', 1)
  run(agent('a', { state: 'working' }))
  deliver()
  expect(put).not.toHaveBeenCalled()
  run(agent('a', { state: 'finished' }))
  deliver()
  deliver()
  expect(put.mock.calls).toEqual([['a', 'src/rates.ts:12 one? src/rates.ts:12 three? ']])
})

it('types nothing in a shell whose agent ended, and gives the question back', () => {
  run(agent('a', { state: 'working' }))
  askAgent('a', place, 'why?')
  run(agent('a', { busy: false }))
  deliver()
  expect(askAgent('a', place, 'why?')).toBeNull()
  expect(put).not.toHaveBeenCalled()
  expect(said).toHaveBeenCalledOnce()
})

it('keeps a question the terminal would not take yet, and gives back one it never will', async () => {
  run(agent('a'))
  put.mockResolvedValueOnce('busy')
  expect(askAgent('a', place, 'why?')).toBe('put')
  await vi.waitFor(() => expect(useAsk.getState().waiting).toEqual({ a: ['src/rates.ts:12 why?'] }))
  put.mockResolvedValueOnce('gone')
  deliver()
  await vi.waitFor(() => expect(said).toHaveBeenCalledOnce())
  expect(useAsk.getState().waiting).toEqual({})
})

it('chooses the project’s agent in front, then its last one, then its group’s', () => {
  useApp.setState((s) => ({ settings: { ...s.settings, tabGroups: [{ id: 'g', name: '', color: 'fern', repos: [REPO], collapsed: false }] } }))
  const group = agent('g1', { owner: 'group:g' })
  run(group, agent('old'), agent('new', { startedAt: 5 }), agent('sh', { busy: false, startedAt: 9 }))
  expect(agentFor(REPO)).toBe('new')
  useTerminals.setState({ workspaces: { [REPO]: { active: 't', tabs: [{ id: 't', focused: 'old' }] } } as never })
  expect(agentFor(REPO)).toBe('old')
  run(group)
  expect(agentFor(REPO)).toBe('g1')
  expect(agentFor('/p/other')).toBeNull()
})

it('names a line where it is now, a removed one where it was, and says the commit', () => {
  const kept = { type: 'context', oldLine: 3, newLine: 5 } as const
  const removed = { type: 'del', oldLine: 3, newLine: null } as const
  expect(placeOf(REPO, { kind: 'unstaged', path: 'a' }, 'a', kept)).toMatchObject({ line: 5, removed: false })
  expect(placeOf(REPO, { kind: 'commit', sha: 'abcdef0123', path: 'a' }, 'a', removed)).toMatchObject({ line: 3, removed: true, commit: 'abcdef0123' })
  expect(placeOf(REPO, { kind: 'compare', from: 'x', to: 'y', path: 'a' }, 'a', kept)).toBeNull()
})
