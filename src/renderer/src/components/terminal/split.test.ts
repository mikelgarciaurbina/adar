import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '@shared/terminal'
import { DEFAULT_SETTINGS } from '@shared/types'

const api = vi.hoisted(() => ({
  terminalOpen: vi.fn(),
  terminalRun: vi.fn(),
  terminalMissing: vi.fn(),
  terminalClose: vi.fn(async () => undefined),
  terminalList: vi.fn(async () => []),
  terminalSeen: vi.fn(async () => undefined),
  // Never answers: nothing here draws a terminal's output.
  terminalAttach: vi.fn(() => new Promise(() => undefined)),
  terminalWrite: vi.fn(async () => undefined),
  terminalResize: vi.fn(async () => undefined)
}))
vi.mock('@renderer/api/client', async (original) => ({ ...(await original<typeof import('@renderer/api/client')>()), api }))
// xterm.js needs a page; a terminal started here is only kept, never drawn.
const { terminalFocus } = vi.hoisted(() => ({ terminalFocus: vi.fn() }))
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    unicode = { activeVersion: '' }
    loadAddon(): void {}
    parser = { registerOscHandler() {}, registerCsiHandler() {}, registerEscHandler() {} }
    registerLinkProvider(): void {}
    onData(): void {}
    onBinary(): void {}
    onResize(): void {}
    onSelectionChange(): void {}
    attachCustomKeyEventHandler(): void {}
    focus = terminalFocus
    dispose(): void {}
  }
}))

vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 0))
vi.stubGlobal('CSS', { escape: (s: string) => s })
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
let dialog: object | null = null
let removed = (): void => undefined
vi.stubGlobal('document', {
  querySelector: () => dialog,
  documentElement: {},
  createElement: () => ({ className: '', addEventListener() {}, remove: () => removed() }),
  hasFocus: () => false,
  visibilityState: 'hidden'
})

const { useApp } = await import('@renderer/store/appStore')
const { pane } = await import('./layout')
const { closeTerminal, ensureTerminal, forget, lookUpLaunchers, openTerminal, runLauncher, splitFocused, termOf, useTerminals, workspaceOf } = await import('./terminalStore')

const OWNER = '/p/landing'
const info = (id: string, cwd: string): TerminalInfo => ({
  id,
  owner: OWNER,
  cwd,
  launcher: 'shell',
  name: '',
  process: 'zsh',
  title: '',
  command: '',
  busy: false,
  state: null,
  message: '',
  reminders: [],
  startedAt: 0
})
const tabs = () => workspaceOf(OWNER).tabs

describe('the keyboard', () => {
  it('goes to a new terminal, but never from an open dialog', async () => {
    api.terminalOpen.mockResolvedValue(info('t9', OWNER))
    terminalFocus.mockClear()
    dialog = {}
    await openTerminal(OWNER, OWNER)
    expect(terminalFocus).not.toHaveBeenCalled()
    dialog = null
    await openTerminal(OWNER, OWNER)
    expect(terminalFocus).toHaveBeenCalled()
  })
})

describe('splitting a terminal', () => {
  beforeEach(() => {
    api.terminalOpen.mockReset()
    api.terminalClose.mockClear()
    useApp.setState({ settings: { ...DEFAULT_SETTINGS } })
    // A shell that went into a folder of the repository, with the keyboard.
    useTerminals.setState({
      infos: { t1: info('t1', '/p/landing/site') },
      workspaces: { [OWNER]: { tabs: [{ id: 'tab1', tree: pane('t1'), focused: 't1', zoomed: false, name: '' }], active: 'tab1' } },
      focus: 't1',
      starting: {}
    })
  })

  it('starts a shell beside it, in the folder it is in', async () => {
    api.terminalOpen.mockResolvedValue(info('t2', '/p/landing/site'))
    expect(await splitFocused(OWNER, OWNER, 'column')).toBe('t2')
    expect(api.terminalOpen).toHaveBeenCalledWith({ owner: OWNER, cwd: '/p/landing/site', cols: 80, rows: 24, launcher: 'shell' })
    expect(tabs()).toHaveLength(1)
    expect(tabs()[0].tree).toEqual({ kind: 'split', dir: 'column', ratio: 0.5, a: pane('t1'), b: pane('t2') })
    expect(tabs()[0].focused).toBe('t2')
  })

  it('gives the shell a tab of its own when the pane was closed meanwhile', async () => {
    api.terminalOpen.mockImplementation(async () => {
      await closeTerminal('t1')
      return info('t2', '/p/landing/site')
    })
    await splitFocused(OWNER, OWNER, 'row')
    expect(tabs().map((t) => t.tree)).toEqual([pane('t2')])
  })
})

describe('closing the pane that has the keyboard', () => {
  it('gives it to the one that takes its place', async () => {
    api.terminalOpen.mockResolvedValueOnce(info('k1', OWNER)).mockResolvedValueOnce(info('k2', OWNER))
    useTerminals.setState({ infos: {}, workspaces: {}, focus: null, starting: {} })
    await openTerminal(OWNER, OWNER)
    await splitFocused(OWNER, OWNER, 'row')
    useTerminals.setState({ focus: 'k2' })
    terminalFocus.mockClear()
    await closeTerminal('k2')
    expect(tabs()[0].focused).toBe('k1')
    expect(terminalFocus).toHaveBeenCalledTimes(1)
    expect(terminalFocus.mock.contexts[0]).toBe(termOf('k1'))
  })

  it('gives it too when the shell itself ends, which takes the pane off the page first', async () => {
    api.terminalOpen.mockResolvedValueOnce(info('k5', OWNER)).mockResolvedValueOnce(info('k6', OWNER))
    useTerminals.setState({ infos: {}, workspaces: {}, focus: null, starting: {} })
    await openTerminal(OWNER, OWNER)
    await splitFocused(OWNER, OWNER, 'row')
    useTerminals.setState({ focus: 'k6' })
    removed = () => useTerminals.setState({ focus: null })
    terminalFocus.mockClear()
    forget('k6')
    removed = () => undefined
    expect(terminalFocus.mock.contexts[0]).toBe(termOf('k5'))
  })

  it('takes it from nowhere else', async () => {
    api.terminalOpen.mockResolvedValueOnce(info('k3', OWNER)).mockResolvedValueOnce(info('k4', OWNER))
    useTerminals.setState({ infos: {}, workspaces: {}, focus: null, starting: {} })
    await openTerminal(OWNER, OWNER)
    await splitFocused(OWNER, OWNER, 'row')
    useTerminals.setState({ focus: null })
    terminalFocus.mockClear()
    await closeTerminal('k4')
    expect(terminalFocus).not.toHaveBeenCalled()
  })
})

describe('a view with no terminal', () => {
  beforeEach(() => {
    api.terminalOpen.mockReset()
    useTerminals.setState({ infos: {}, workspaces: {}, focus: null, starting: {}, ready: true })
  })

  it('starts one shell, however often it is asked', async () => {
    api.terminalOpen.mockResolvedValue(info('t1', OWNER))
    await Promise.all([ensureTerminal(OWNER, OWNER), ensureTerminal(OWNER, OWNER)])
    await ensureTerminal(OWNER, OWNER)
    expect(api.terminalOpen).toHaveBeenCalledTimes(1)
    expect(tabs().map((t) => t.tree)).toEqual([pane('t1')])
    expect(useTerminals.getState().starting[OWNER]).toBe(0)
  })

  it('starts none beside a launcher on its way, nor before the running ones are known', async () => {
    api.terminalOpen.mockResolvedValue(info('t1', OWNER))
    const opening = openTerminal(OWNER, OWNER, { launcher: 'claude' })
    await ensureTerminal(OWNER, OWNER)
    await opening
    expect(api.terminalOpen).toHaveBeenCalledTimes(1)
    useTerminals.setState({ workspaces: {}, ready: false })
    await ensureTerminal(OWNER, OWNER)
    expect(api.terminalOpen).toHaveBeenCalledTimes(1)
  })

  it('is no longer starting one that could not start', async () => {
    api.terminalOpen.mockRejectedValue(new Error('no'))
    await ensureTerminal(OWNER, OWNER)
    expect(useTerminals.getState().starting[OWNER]).toBe(0)
    expect(tabs()).toEqual([])
  })
})

describe('a launcher’s button', () => {
  beforeEach(() => {
    api.terminalOpen.mockReset()
    api.terminalRun.mockReset()
    api.terminalClose.mockClear()
    useTerminals.setState({
      infos: { t1: info('t1', OWNER) },
      workspaces: { [OWNER]: { tabs: [{ id: 'tab1', tree: pane('t1'), focused: 't1', zoomed: false, name: '' }], active: 'tab1' } },
      focus: null,
      starting: {}
    })
  })

  it('turns the terminal in front into the launcher’s', async () => {
    api.terminalRun.mockResolvedValue('runs')
    await runLauncher(OWNER, OWNER, 'claude')
    expect(api.terminalRun).toHaveBeenCalledWith('t1', 'claude')
    expect(api.terminalOpen).not.toHaveBeenCalled()
  })

  it('starts one agent for two quick presses', async () => {
    api.terminalRun.mockResolvedValue('runs')
    await Promise.all([runLauncher(OWNER, OWNER, 'claude'), runLauncher(OWNER, OWNER, 'claude')])
    expect(api.terminalRun).toHaveBeenCalledTimes(1)
    expect(api.terminalOpen).not.toHaveBeenCalled()
  })

  it('opens a tab when that terminal is not free', async () => {
    api.terminalRun.mockResolvedValue('taken')
    api.terminalOpen.mockResolvedValue(info('t2', OWNER))
    await runLauncher(OWNER, OWNER, 'claude')
    expect(api.terminalOpen).toHaveBeenCalledWith(expect.objectContaining({ launcher: 'claude' }))
    expect(tabs().map((t) => t.tree)).toEqual([pane('t1'), pane('t2')])
    expect(api.terminalClose).not.toHaveBeenCalled()
  })

  it('takes the place of a shell nobody used that does not say when it is at its prompt', async () => {
    const both = { kind: 'split' as const, dir: 'row' as const, ratio: 0.3, a: pane('t1'), b: pane('t2') }
    useTerminals.setState({
      infos: { t1: info('t1', OWNER), t2: info('t2', '/p/landing/site') },
      workspaces: { [OWNER]: { tabs: [{ id: 'tab1', tree: both, focused: 't2', zoomed: false, name: 'Work' }], active: 'tab1' } }
    })
    api.terminalRun.mockResolvedValue('unused')
    api.terminalOpen.mockResolvedValue({ ...info('t3', '/p/landing/site'), launcher: 'claude' })
    await runLauncher(OWNER, OWNER, 'claude')
    expect(api.terminalRun).toHaveBeenCalledWith('t2', 'claude')
    expect(api.terminalOpen).toHaveBeenCalledWith(expect.objectContaining({ launcher: 'claude', cwd: '/p/landing/site' }))
    expect(tabs()).toEqual([{ id: 'tab1', tree: { ...both, b: pane('t3') }, focused: 't3', zoomed: false, name: 'Work' }])
    expect(api.terminalClose).toHaveBeenCalledWith('t2')
  })

  it('leaves that shell where it is when the launcher could not start', async () => {
    api.terminalRun.mockResolvedValue('unused')
    api.terminalOpen.mockRejectedValue(new Error('no'))
    await runLauncher(OWNER, OWNER, 'claude')
    expect(tabs().map((t) => t.tree)).toEqual([pane('t1')])
    expect(api.terminalClose).not.toHaveBeenCalled()
  })
})

it('looks the agents up once, and again only while one is missing', async () => {
  vi.useFakeTimers()
  try {
    useTerminals.setState({ missing: null })
    api.terminalMissing.mockResolvedValue(['codex'])
    await Promise.all([lookUpLaunchers(), lookUpLaunchers()])
    expect(api.terminalMissing).toHaveBeenCalledTimes(1)
    expect(useTerminals.getState().missing).toEqual(['codex'])
    vi.advanceTimersByTime(61_000)
    api.terminalMissing.mockResolvedValue([])
    await lookUpLaunchers()
    expect(useTerminals.getState().missing).toEqual([])
    vi.advanceTimersByTime(61_000)
    await lookUpLaunchers()
    expect(api.terminalMissing).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

it('keeps the answer to the last look for agents, whichever comes last', async () => {
  let first: (ids: string[]) => void = () => undefined
  useTerminals.setState({ missing: null })
  api.terminalMissing.mockImplementationOnce(() => new Promise((done) => (first = done))).mockResolvedValueOnce(['grok'])
  const old = lookUpLaunchers({ again: true })
  await lookUpLaunchers({ again: true })
  first(['codex'])
  await old
  expect(useTerminals.getState().missing).toEqual(['grok'])
})
