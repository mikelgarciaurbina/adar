import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { TerminalViewMode } from '@shared/terminal'
import { DEFAULT_SETTINGS } from '@shared/types'
import type { CenterView, RepoTab } from '@renderer/store/appStore'

vi.mock('@renderer/api/client', async (original) => ({ ...(await original<typeof import('@renderer/api/client')>()), isElectron: true }))
const focus = vi.fn()
vi.stubGlobal('document', { querySelector: () => ({ focus }), documentElement: {} })
const { useApp } = await import('@renderer/store/appStore')
const { sectionOf, showSection, toggleBelow, toggleFiles } = await import('./view')
const { backOf, showDiffOf } = await import('./editor')

const REPO = '/p/landing'
const given = (view: TerminalViewMode, center: CenterView) =>
  useApp.setState({ settings: { ...DEFAULT_SETTINGS, terminalViews: { [REPO]: view } }, tabs: [{ path: REPO, center } as RepoTab], activePath: REPO })
const view = () => useApp.getState().settings.terminalViews[REPO]
const center = () => useApp.getState().tabs[0].center.kind
const now = () => [sectionOf(view(), center()), view()]

describe('Terminal, Graph and Files', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined))

  it('shows one of them alone', () => {
    given('graph', { kind: 'graph' })
    showSection(REPO, 'files')
    expect(now()).toEqual(['files', 'graph'])
    showSection(REPO, 'terminal')
    expect(now()).toEqual(['terminal', 'terminal'])
    showSection(REPO, 'files')
    expect(now()).toEqual(['files', 'graph'])
    showSection(REPO, 'terminal')
    showSection(REPO, 'graph')
    expect(now()).toEqual(['graph', 'graph'])
    expect(center()).toBe('graph')
  })

  it('keeps the terminal below while what is above changes', () => {
    given('graph', { kind: 'files' })
    toggleBelow(REPO)
    expect(now()).toEqual(['files', 'both'])
    showSection(REPO, 'graph')
    expect(now()).toEqual(['graph', 'both'])
    showSection(REPO, 'files')
    expect(now()).toEqual(['files', 'both'])
    toggleBelow(REPO)
    expect(now()).toEqual(['files', 'graph'])
  })

  it('goes to the graph itself from what was opened over it, through the files too', () => {
    given('graph', { kind: 'inbox' })
    expect(now()[0]).toBe('graph')
    showSection(REPO, 'graph')
    expect(center()).toBe('graph')
    given('graph', { kind: 'files', back: { kind: 'inbox' } })
    showSection(REPO, 'graph')
    expect(center()).toBe('graph')
  })

  it('what shows in the graph’s panels goes there from a new project’s terminal, and from the inbox', async () => {
    const { focusCommit } = await import('./git')
    const { selectPull } = await import('./pulls')
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    for (const act of [() => focusCommit(REPO), () => selectPull(REPO, 7)]) {
      useApp.setState({ settings: { ...DEFAULT_SETTINGS, terminalViews: {} }, tabs: [{ path: REPO, center: { kind: 'graph' } } as RepoTab], activePath: REPO, rightCollapsed: true })
      act()
      expect(now()).toEqual(['graph', 'graph'])
      expect(useApp.getState().rightCollapsed).toBe(false)
      given('graph', { kind: 'inbox' })
      act()
      expect(center()).toBe('graph')
      expect(useApp.getState().rightCollapsed).toBe(false)
    }
    vi.runAllTimers()
    expect(focus).toHaveBeenCalledTimes(2)
  })

  it('the files’ shortcut shows them, from the terminal too, and goes back', () => {
    given('terminal', { kind: 'files', back: { kind: 'inbox' } })
    toggleFiles(REPO)
    expect(now()).toEqual(['files', 'graph'])
    toggleFiles(REPO)
    expect(center()).toBe('inbox')
  })
})

describe('the diff of the file being edited', () => {
  it('goes back to the file, and editing it again does not add a step', () => {
    const file: CenterView = { kind: 'files', path: 'src/a.ts', back: { kind: 'inbox' } }
    given('graph', file)
    showDiffOf(REPO, { kind: 'unstaged', path: 'src/a.ts' })
    const diff = useApp.getState().tabs[0].center
    expect(diff).toEqual({ kind: 'diff', target: { kind: 'unstaged', path: 'src/a.ts' }, siblings: undefined, back: file })
    expect(backOf(diff)).toEqual({ kind: 'inbox' })
    expect(backOf({ kind: 'diff', target: { kind: 'unstaged', path: 'src/a.ts' } })).toMatchObject({ kind: 'diff' })
  })
})
