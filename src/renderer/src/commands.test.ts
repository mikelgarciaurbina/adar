// ⌘W (Close Tab) among terminals: it is theirs — the pane in front goes and, with none left, their view does — and
// never the project's tab, which it closes from where the graph shows.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '@shared/terminal'
import { DEFAULT_SETTINGS } from '@shared/types'

const calls = vi.hoisted(() => ({
  terminalClose: vi.fn(async (_id: string) => undefined),
  terminalList: vi.fn(async (): Promise<unknown[]> => []),
  closeRepo: vi.fn(async (_path: string) => undefined)
}))
vi.mock('@renderer/api/client', async (original) => ({
  ...(await original<typeof import('@renderer/api/client')>()),
  // Terminals are the desktop app's.
  isElectron: true,
  platform: 'darwin',
  isMac: true,
  onAdarEvent: () => () => undefined,
  setZoom: () => undefined,
  api: new Proxy(calls, { get: (known, prop: string) => (known as Record<string, unknown>)[prop] ?? (async () => undefined) })
}))
// The question before a program is stopped: answered here.
const confirm = vi.hoisted(() => vi.fn(async (_opts: unknown) => true))
vi.mock('@renderer/components/common/dialogs', async (original) => ({ ...(await original<typeof import('@renderer/components/common/dialogs')>()), confirm }))
// xterm.js needs a page; a terminal here is only kept, never drawn.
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
    focus(): void {}
  }
}))

vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 0))
vi.stubGlobal('CSS', { escape: (s: string) => s })
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
let inPage = false
vi.stubGlobal('document', {
  documentElement: {},
  createElement: () => ({ className: '', addEventListener() {}, remove() {} }),
  querySelector: () => null,
  hasFocus: () => true,
  visibilityState: 'visible',
  get activeElement() {
    return { closest: (selector: string) => (inPage && selector.includes('.web-pane') ? {} : null) }
  }
})

const editorKey = vi.hoisted(() => vi.fn((_what: string, _anywhere?: boolean) => false))
vi.mock('@renderer/components/editor/editorStore', async (original) => ({ ...(await original<typeof import('@renderer/components/editor/editorStore')>()), editorKey }))
const { useEditor } = await import('@renderer/components/editor/editorStore')
const { AGENTS_VIEW, useApp } = await import('@renderer/store/appStore')
const { pane, panesOf, splitPane } = await import('@renderer/components/terminal/layout')
const { handleKey, useTerminals, workspaceOf } = await import('@renderer/components/terminal/terminalStore')
const { useWeb } = await import('@renderer/components/web/webStore')
const { runCommand } = await import('./commands')
type RepoTab = ReturnType<typeof useApp.getState>['tabs'][number]

const REPO = '/p/landing'
const OTHER = '/p/api'
const GROUP = 'group:g1'
const tab = (path: string) => ({ path, name: path.split('/').pop(), undoStack: [], redoStack: [], loading: {}, center: { kind: 'graph' } }) as unknown as RepoTab
const info = (id: string, owner: string, busy = false): TerminalInfo => ({ id, owner, cwd: owner, launcher: 'shell', name: '', process: busy ? 'vim' : 'zsh', title: '', command: '', busy, state: null, message: '', reminders: [], startedAt: 0 })
const one = (id: string) => ({ tabs: [{ id: `tab-${id}`, tree: pane(id), focused: id, zoomed: false, name: '' }], active: `tab-${id}` })

const view = () => useApp.getState().settings.terminalViews[REPO]
const open = () => useApp.getState().tabs.map((t) => t.path)
const panes = (owner = REPO) => workspaceOf(owner).tabs.map((t) => t.focused)
/** Everything a command started has settled. */
const settled = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

/** The project's tab in front, showing `shows`, with these terminals and the keyboard in `focus`. */
function given(shows: 'graph' | 'both' | 'terminal', workspace: ReturnType<typeof one> | null, focus: string | null = null): void {
  useApp.setState({ settings: { ...DEFAULT_SETTINGS, terminalViews: { [REPO]: shows, [OTHER]: 'graph' } } })
  useTerminals.setState({ infos: {}, workspaces: workspace ? { [REPO]: workspace } : {}, focus })
}

beforeEach(() => {
  calls.terminalClose.mockClear()
  calls.closeRepo.mockClear()
  calls.terminalList.mockReset().mockResolvedValue([])
  useApp.setState({ tabs: [tab(REPO), tab(OTHER)], activePath: REPO, groupView: null })
  confirm.mockReset().mockResolvedValue(true)
})

describe('⌘W among terminals', () => {
  it('closes the page that has the keyboard, not the terminal beside it', async () => {
    given('terminal', one('t1'), null)
    useWeb.setState({ shown: REPO, pages: { [REPO]: { url: 'https://x.dev', loading: false, back: false, error: null } } })
    inPage = true
    runCommand('close-tab')
    inPage = false
    await settled()
    expect(useWeb.getState().pages).toEqual({})
    expect(panes()).toEqual(['t1'])
    expect(calls.terminalClose).not.toHaveBeenCalled()
  })

  it('closes the pane with the keyboard, and the tab shows its graph again when that was the last one', async () => {
    given('terminal', { tabs: [{ id: 'tab1', tree: splitPane(pane('t1'), 't1', 't2', 'row'), focused: 't2', zoomed: false, name: '' }], active: 'tab1' }, 't2')
    runCommand('close-tab')
    await settled()
    expect(calls.terminalClose).toHaveBeenCalledWith('t2')
    expect(panes()).toEqual(['t1'])
    // One is left: its view stays.
    expect(view()).toBe('terminal')

    useTerminals.setState({ focus: 't1' })
    runCommand('close-tab')
    await settled()
    expect(panes()).toEqual([])
    expect(view()).toBe('graph')
    expect(open()).toEqual([REPO, OTHER])
    expect(calls.closeRepo).not.toHaveBeenCalled()

    // With the graph in front it is the tab's (the terminal that ended has the keyboard no more).
    useTerminals.setState({ focus: null })
    runCommand('close-tab')
    await settled()
    expect(open()).toEqual([OTHER])
  })

  it('is the terminals’ wherever the keyboard is while they are all the tab shows', async () => {
    // The tab was just come to: nothing has the keyboard.
    given('terminal', one('t1'))
    runCommand('close-tab')
    await settled()
    expect(calls.terminalClose).toHaveBeenCalledWith('t1')
    expect(view()).toBe('graph')
    expect(open()).toEqual([REPO, OTHER])
  })

  it('closes the view when no terminal is there', async () => {
    given('terminal', null)
    runCommand('close-tab')
    await settled()
    expect(view()).toBe('graph')
    expect(open()).toEqual([REPO, OTHER])
    expect(calls.terminalClose).not.toHaveBeenCalled()
  })

  it('beside the graph, is whose the keyboard is', async () => {
    // In the terminal: its pane, and with none left the graph has the tab to itself.
    given('both', one('t1'), 't1')
    runCommand('close-tab')
    await settled()
    expect(view()).toBe('graph')
    expect(open()).toEqual([REPO, OTHER])

    // In the graph: the tab, as ever.
    given('both', one('t1'))
    runCommand('close-tab')
    await settled()
    expect(open()).toEqual([OTHER])
  })

  it('keeps the terminal, and its view, when the user says no to stopping what runs there', async () => {
    given('terminal', one('t1'), 't1')
    calls.terminalList.mockResolvedValue([info('t1', REPO, true)])
    confirm.mockResolvedValue(false)
    runCommand('close-tab')
    await settled()
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(calls.terminalClose).not.toHaveBeenCalled()
    expect(panes()).toEqual(['t1'])
    expect(view()).toBe('terminal')
  })

  it('leaves a group’s view, and never closes the tab behind it', async () => {
    useTerminals.setState({ infos: {}, workspaces: { [GROUP]: { ...one('g1'), tabs: one('g1').tabs } }, focus: null })
    useApp.setState({ settings: { ...DEFAULT_SETTINGS }, groupView: GROUP })
    runCommand('close-tab')
    await settled()
    expect(calls.terminalClose).toHaveBeenCalledWith('g1')
    expect(panes(GROUP)).toEqual([])
    expect(useApp.getState().groupView).toBeNull()
    expect(open()).toEqual([REPO, OTHER])

    // With nothing in it either.
    useApp.setState({ groupView: GROUP })
    runCommand('close-tab')
    await settled()
    expect(useApp.getState().groupView).toBeNull()
    expect(open()).toEqual([REPO, OTHER])
  })

  it('leaves the agents, and shows the repository a command acts on', async () => {
    useApp.setState({ settings: { ...DEFAULT_SETTINGS }, groupView: AGENTS_VIEW })
    runCommand('close-tab')
    expect(useApp.getState().groupView).toBeNull()
    expect(open()).toEqual([REPO, OTHER])

    useApp.setState({ groupView: AGENTS_VIEW })
    runCommand('undo')
    expect(useApp.getState().groupView).toBeNull()
    useApp.setState({ groupView: AGENTS_VIEW })
    runCommand('close-tab', true)
    expect(open()).toEqual([REPO, OTHER])

    useApp.setState({ groupView: AGENTS_VIEW })
    runCommand('zoom-reset')
    expect(useApp.getState().groupView).toBe(AGENTS_VIEW)
    runCommand('view-graph')
    expect(useApp.getState().groupView).toBeNull()
  })

  it('leaves the agent its own control keys in the agents view, and keeps the tabs’ from it', () => {
    given('terminal', one('t1'))
    useApp.setState({ groupView: AGENTS_VIEW })
    const press = (key: string) => handleKey('t1', { type: 'keydown', key, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, preventDefault() {}, stopPropagation() {} } as never)
    expect(press('d')).toBe(true)
    expect(press('_')).toBe(false)
    expect(useTerminals.getState().workspaces[REPO].tabs).toHaveLength(1)
  })

  it('never acts on another project’s terminals from the one the agents view shows', async () => {
    given('terminal', one('t1'))
    useApp.setState({ groupView: AGENTS_VIEW })
    useTerminals.setState({ focus: 't1' })
    runCommand('toggle-right-panel')
    expect(useApp.getState().groupView).toBe(AGENTS_VIEW)
    vi.useFakeTimers()
    runCommand('terminal-split-right')
    await settled()
    vi.runAllTimers()
    vi.useRealTimers()
    expect(useApp.getState().groupView).toBeNull()
    expect(useTerminals.getState().workspaces[REPO].tabs).toHaveLength(1)
    expect(panesOf(useTerminals.getState().workspaces[REPO].tabs[0].tree)).toEqual(['t1'])
  })

  it('goes from the file to the folder’s files, and closes the tab from there, where there is no graph', async () => {
    given('graph', null)
    useApp.setState((s) => ({ tabs: s.tabs.map((t) => (t.path === REPO ? { ...t, info: { plain: true } as never, center: { kind: 'files', path: 'a.md' } } : t)) }))
    runCommand('close-tab')
    expect(useApp.getState().tabs[0].center).toEqual({ kind: 'files' })
    runCommand('push')
    runCommand('close-tab')
    await settled()
    expect(open()).toEqual([OTHER])
  })

  it('is the tab’s when Close Tab is picked by its name', async () => {
    given('terminal', one('t1'))
    runCommand('close-tab', true)
    await settled()
    expect(open()).toEqual([OTHER])
  })

  it('Close Terminal Pane does the same as ⌘W there', async () => {
    given('both', one('t1'), 't1')
    runCommand('terminal-close', true)
    await settled()
    expect(calls.terminalClose).toHaveBeenCalledWith('t1')
    expect(view()).toBe('graph')
  })
})

describe('⌘F', () => {
  const search = () => useApp.getState().tabs[0].search?.open
  const found = vi.fn()
  beforeEach(() => {
    found.mockClear()
    editorKey.mockReset().mockReturnValue(false)
    useEditor.setState({ sheet: null })
    vi.stubGlobal('window', { dispatchEvent: found })
    useApp.setState({ tabs: [{ ...tab(REPO), search: { open: false, query: '', mode: 'all', results: [], index: 0, loading: false } }, tab(OTHER)] })
  })

  it('finds in the terminals while they are all the tab shows, whatever has the keyboard', () => {
    given('terminal', one('t1'))
    runCommand('search-commits')
    expect(found).toHaveBeenCalledTimes(1)
    expect(search()).toBe(false)
  })

  it('finds in the file over the window, never behind it', () => {
    given('terminal', one('t1'))
    useEditor.setState({ sheet: '/x/notes.txt' } as never)
    runCommand('search-commits')
    expect(editorKey).toHaveBeenCalledWith('find', true)
    expect(found).not.toHaveBeenCalled()
  })

  it('finds in the open file of the Files view, whatever has the keyboard', () => {
    given('graph', null)
    editorKey.mockImplementation((_what, anywhere) => !!anywhere)
    useApp.getState().setCenter(REPO, { kind: 'files', path: 'a.ts' })
    runCommand('search-commits')
    expect(search()).toBe(false)
    expect(editorKey).toHaveBeenLastCalledWith('find', true)
  })

  it('does not leave a picture of the Files view for the graph', () => {
    given('graph', null)
    useApp.getState().setCenter(REPO, { kind: 'files', path: 'a.png' })
    runCommand('search-commits')
    expect(search()).toBe(false)
    expect(useApp.getState().tabs[0].center.kind).toBe('files')
  })

  it('finds in the graph beside a terminal that has no keyboard', () => {
    given('both', one('t1'))
    runCommand('search-commits')
    expect(found).not.toHaveBeenCalled()
    expect(search()).toBe(true)
  })

  it('finds in the graph without closing the changes under it', () => {
    given('graph', null)
    useApp.getState().setCenter(REPO, { kind: 'changes', files: [], targets: [], below: true })
    runCommand('search-commits')
    expect(search()).toBe(true)
    expect(useApp.getState().tabs[0].center.kind).toBe('changes')
  })

  it('shows the graph when Find Commit is picked by its name', () => {
    given('terminal', one('t1'))
    runCommand('search-commits', true)
    expect(view()).toBe('graph')
    expect(search()).toBe(true)
  })
})

it('Filter Branches opens the folded left panel of a narrow window and leaves a group’s list alone', async () => {
  vi.stubGlobal('window', { dispatchEvent: () => true })
  const repo = { ...tab(REPO), info: { state: 'none' } } as RepoTab
  useApp.setState({ tabs: [repo], activePath: REPO, groupView: GROUP, narrow: true, leftCollapsed: false, leftOverNarrow: false, modal: null })
  runCommand('focus-branch-filter')
  expect(useApp.getState()).toMatchObject({ groupView: null, leftCollapsed: false, leftOverNarrow: true })
  runCommand('focus-branch-filter')
  expect(useApp.getState()).toMatchObject({ leftCollapsed: false, leftOverNarrow: true })
  useApp.setState({ narrow: false, leftOverNarrow: false })
  await new Promise((done) => setTimeout(done, 0))
})
