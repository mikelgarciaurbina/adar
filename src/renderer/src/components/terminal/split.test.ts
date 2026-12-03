// Splitting a terminal's pane, or a new terminal tab (⌘T): the new pane offers what to start there (the shell or a
// launcher) and nothing runs until the user says which; what is chosen takes the pane's place — in the folder of the
// pane it was split from, or the owner's for a tab — and a choice closed with nothing chosen gives the keyboard back to
// the pane it came from.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '@shared/terminal'
import { DEFAULT_SETTINGS } from '@shared/types'

const api = vi.hoisted(() => ({
  terminalOpen: vi.fn(),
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
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    unicode = { activeVersion: '' }
    loadAddon(): void {}
    registerLinkProvider(): void {}
    onData(): void {}
    onBinary(): void {}
    onResize(): void {}
    onSelectionChange(): void {}
    attachCustomKeyEventHandler(): void {}
    focus(): void {}
  }
}))

/** What took the keyboard, by the selector a choice's first option is found with. */
const focused: string[] = []
vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 0))
vi.stubGlobal('CSS', { escape: (s: string) => s })
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
vi.stubGlobal('document', {
  documentElement: {},
  createElement: () => ({ className: '', addEventListener() {}, remove() {} }),
  querySelector: (selector: string) => ({ focus: () => focused.push(selector) }),
  hasFocus: () => false,
  visibilityState: 'hidden'
})

const { useApp } = await import('@renderer/store/appStore')
const { isChoice, pane, panesOf } = await import('./layout')
const { closeTerminal, offerSplit, offerTab, openTerminal, useTerminals, workspaceOf } = await import('./terminalStore')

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

describe('splitting a terminal', () => {
  beforeEach(() => {
    focused.length = 0
    api.terminalOpen.mockReset()
    api.terminalClose.mockClear()
    useApp.setState({ settings: { ...DEFAULT_SETTINGS } })
    // A shell that went into a folder of the repository, with the keyboard.
    useTerminals.setState({
      infos: { t1: info('t1', '/p/landing/site') },
      workspaces: { [OWNER]: { tabs: [{ id: 'tab1', tree: pane('t1'), focused: 't1', zoomed: false, name: '' }], active: 'tab1' } },
      focus: 't1',
      choices: {}
    })
  })

  it('offers what to start in the new pane, and starts nothing', () => {
    const id = offerSplit(OWNER, OWNER, 'row')
    expect(id && isChoice(id)).toBe(true)
    expect(panesOf(tabs()[0].tree)).toEqual(['t1', id])
    expect(tabs()[0].focused).toBe(id)
    // What starts there starts where the shell beside it is.
    expect(useTerminals.getState().choices[id!]).toEqual({ cwd: '/p/landing/site', from: 't1' })
    expect(api.terminalOpen).not.toHaveBeenCalled()
    // Its first option, the shell, has the keyboard: Enter starts it.
    expect(focused).toEqual([`[data-choice="${id}"] .tm-empty-button`])
  })

  it('starts what was chosen in that pane', async () => {
    const id = offerSplit(OWNER, OWNER, 'column')!
    api.terminalOpen.mockResolvedValue(info('t2', '/p/landing/site'))
    expect(await openTerminal(OWNER, '/p/landing/site', { launcher: 'claude', into: id })).toBe('t2')
    expect(api.terminalOpen).toHaveBeenCalledWith({ owner: OWNER, cwd: '/p/landing/site', cols: 80, rows: 24, launcher: 'claude' })
    expect(tabs()).toHaveLength(1)
    expect(tabs()[0].tree).toEqual({ kind: 'split', dir: 'column', ratio: 0.5, a: pane('t1'), b: pane('t2') })
    expect(tabs()[0].focused).toBe('t2')
    expect(useTerminals.getState().choices).toEqual({})
  })

  it('closed with nothing chosen, gives the keyboard back to the pane it was split from', async () => {
    const id = offerSplit(OWNER, OWNER, 'row')!
    // Its options have the keyboard (Esc, ⌘W, its ×).
    useTerminals.setState({ focus: id })
    expect(await closeTerminal(id)).toBe(true)
    expect(tabs()[0].tree).toEqual(pane('t1'))
    expect(tabs()[0].focused).toBe('t1')
    expect(useTerminals.getState().choices).toEqual({})
    expect(useTerminals.getState().focus).toBeNull()
    // Nothing ran there: nothing to stop.
    expect(api.terminalClose).not.toHaveBeenCalled()
  })

  it('opens what was chosen in a tab of its own when the choice was closed meanwhile', async () => {
    const id = offerSplit(OWNER, OWNER, 'row')!
    api.terminalOpen.mockImplementation(async () => {
      await closeTerminal(id)
      return info('t2', '/p/landing/site')
    })
    await openTerminal(OWNER, OWNER, { into: id })
    expect(tabs().map((t) => t.tree)).toEqual([pane('t1'), pane('t2')])
  })

  it('splits nothing while there is no terminal: the view offers what to start', () => {
    useTerminals.setState({ workspaces: {}, focus: null })
    expect(offerSplit(OWNER, OWNER, 'row')).toBeNull()
    expect(offerTab(OWNER, OWNER)).toBeNull()
    expect(useTerminals.getState().workspaces).toEqual({})
  })
})

describe('a new terminal tab', () => {
  beforeEach(() => {
    focused.length = 0
    api.terminalOpen.mockReset()
    useApp.setState({ settings: { ...DEFAULT_SETTINGS } })
    useTerminals.setState({
      infos: { t1: info('t1', '/p/landing/site') },
      workspaces: { [OWNER]: { tabs: [{ id: 'tab1', tree: pane('t1'), focused: 't1', zoomed: false, name: '' }], active: 'tab1' } },
      focus: 't1',
      choices: {}
    })
  })

  it('offers what to start in it, in the folder of its owner, and starts nothing', () => {
    const id = offerTab(OWNER, OWNER)!
    expect(isChoice(id)).toBe(true)
    expect(tabs().map((t) => t.tree)).toEqual([pane('t1'), pane(id)])
    expect(workspaceOf(OWNER).active).toBe(tabs()[1].id)
    expect(tabs()[1].focused).toBe(id)
    expect(useTerminals.getState().choices[id]).toEqual({ cwd: OWNER, from: 't1' })
    expect(api.terminalOpen).not.toHaveBeenCalled()
    expect(focused).toEqual([`[data-choice="${id}"] .tm-empty-button`])
  })

  it('becomes the tab of what was chosen there', async () => {
    const id = offerTab(OWNER, OWNER)!
    api.terminalOpen.mockResolvedValue(info('t2', OWNER))
    await openTerminal(OWNER, OWNER, { launcher: 'codex', into: id })
    expect(api.terminalOpen).toHaveBeenCalledWith({ owner: OWNER, cwd: OWNER, cols: 80, rows: 24, launcher: 'codex' })
    expect(tabs().map((t) => t.tree)).toEqual([pane('t1'), pane('t2')])
    expect(workspaceOf(OWNER).active).toBe(tabs()[1].id)
    expect(useTerminals.getState().choices).toEqual({})
  })

  it('closed with nothing chosen, goes with its tab and gives the keyboard back to the tab it was opened from', async () => {
    // A second tab beside the first, the one in front when ⌘T was pressed.
    useTerminals.setState({ infos: { t1: info('t1', OWNER), t3: info('t3', OWNER) } })
    useTerminals.setState((s) => ({ workspaces: { [OWNER]: { tabs: [...s.workspaces[OWNER].tabs, { id: 'tab3', tree: pane('t3'), focused: 't3', zoomed: false, name: '' }], active: 'tab1' } } }))
    const id = offerTab(OWNER, OWNER)!
    useTerminals.setState({ focus: id })
    expect(await closeTerminal(id)).toBe(true)
    expect(tabs().map((t) => t.id)).toEqual(['tab1', 'tab3'])
    // Not the tab beside it: the one it came from.
    expect(workspaceOf(OWNER).active).toBe('tab1')
    expect(useTerminals.getState().choices).toEqual({})
    expect(api.terminalClose).not.toHaveBeenCalled()
  })
})
