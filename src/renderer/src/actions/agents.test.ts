import { beforeEach, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '@shared/terminal'
import { DEFAULT_SETTINGS } from '@shared/types'

vi.mock('@renderer/api/client', async (original) => ({
  ...(await original<typeof import('@renderer/api/client')>()),
  isElectron: true,
  onAdarEvent: () => () => undefined,
  api: new Proxy({}, { get: () => async () => undefined })
}))
const said = vi.hoisted(() => vi.fn())
vi.mock('@renderer/components/common/toast', () => ({ toast: { info: said } }))

const { AGENTS_VIEW, useApp } = await import('@renderer/store/appStore')
const { useTerminals } = await import('@renderer/components/terminal/terminalStore')
const { nextAgent } = await import('./agents')
type RepoTab = ReturnType<typeof useApp.getState>['tabs'][number]

const agent = (id: string, owner: string, since: number, state: TerminalInfo['state'] = 'needs-you') => ({ id, owner, cwd: owner, name: 'Claude Code', process: 'claude', title: '', command: '', busy: true, state, message: '', reminders: [], startedAt: 1, since }) as unknown as TerminalInfo
const where = () => {
  const s = useApp.getState()
  return s.groupView ?? s.activePath
}

beforeEach(() => {
  said.mockClear()
  useApp.setState({
    tabs: ['/home', '/a', '/b'].map((path) => ({ path, name: path.slice(1), status: null, refs: null, center: { kind: 'graph' } }) as unknown as RepoTab),
    activePath: '/home',
    groupView: null,
    settings: { ...DEFAULT_SETTINGS, terminalViews: { '/home': 'graph', '/a': 'graph' } }
  })
  useTerminals.setState({ infos: { b: agent('b', '/b', 20), a: agent('a', '/a', 10), w: agent('w', '/home', 5, 'working') }, focus: null })
})

it('goes through the agents that wait, the oldest question first, and back', () => {
  nextAgent()
  expect(where()).toBe('/a')
  expect(useApp.getState().settings.terminalViews['/a']).toBe('terminal')
  nextAgent()
  expect(where()).toBe('/b')
  nextAgent()
  expect(where()).toBe('/home')
  expect(useApp.getState().settings.terminalViews['/home']).toBe('graph')
  nextAgent()
  expect(where()).toBe('/a')
  nextAgent()
  nextAgent()
})

it('comes back to the agents when it left from there, and starts again from anywhere else', () => {
  useApp.getState().setGroupView(AGENTS_VIEW)
  nextAgent()
  nextAgent()
  nextAgent()
  expect(where()).toBe(AGENTS_VIEW)
  nextAgent()
  useApp.getState().setActive('/home')
  nextAgent()
  expect(where()).toBe('/a')
  nextAgent()
  nextAgent()
  expect(where()).toBe('/home')
})

it('says so when nobody waits', () => {
  useTerminals.setState({ infos: {} })
  nextAgent()
  expect(where()).toBe('/home')
  expect(said).toHaveBeenCalledWith('No agent needs you')
})

it('does not say that nobody waits from the one that does', () => {
  useTerminals.setState({ infos: { a: agent('a', '/home', 10) }, focus: 'a' })
  nextAgent()
  expect(said).toHaveBeenCalledWith('No other agent needs you')
})

it('goes back to one it was at when that one asks again, and not to a question already seen', () => {
  nextAgent()
  const { b, w } = useTerminals.getState().infos
  useTerminals.setState({ infos: { b, w, a: agent('a', '/a', 30, 'working') } })
  useTerminals.setState({ infos: { b: agent('b', '/b', 20, 'working'), w, a: agent('a', '/a', 40) } })
  useApp.setState((s) => ({ settings: { ...s.settings, terminalViews: { '/home': 'graph', '/a': 'graph' } } }))
  nextAgent()
  expect(where()).toBe('/a')
  expect(useApp.getState().settings.terminalViews['/a']).toBe('terminal')
  nextAgent()
  expect(where()).toBe('/home')
})
