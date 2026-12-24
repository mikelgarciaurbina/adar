// The terminals of a project or a tab group, server-rendered.

import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { useApp } from '@renderer/store/appStore'
import type { TerminalInfo } from '@shared/terminal'
import { DEFAULT_SETTINGS } from '@shared/types'
import { useWeb } from '@renderer/components/web/webStore'
import { pane, splitPane } from './layout'
import { TerminalBar, TerminalWorkspace } from './TerminalView'
import { useTerminals } from './terminalStore'

/** Server rendering reads a store's initial state (useSyncExternalStore's server snapshot): set both. */
function app(patch: Partial<ReturnType<typeof useApp.getState>>): void {
  useApp.setState(patch)
  Object.assign(useApp.getInitialState(), patch)
}
function terminals(patch: Partial<ReturnType<typeof useTerminals.getState>>): void {
  useTerminals.setState(patch)
  Object.assign(useTerminals.getInitialState(), patch)
}

describe('the terminals of a project', () => {
  beforeEach(() => {
    app({ settings: { ...DEFAULT_SETTINGS } })
    terminals({ infos: {}, workspaces: {}, focus: null, ready: true, starting: {}, missing: null })
  })

  const info = (id: string, patch: Partial<TerminalInfo> = {}): TerminalInfo => ({
    id,
    owner: '/p/landing',
    cwd: '/p/landing',
    launcher: 'shell',
    name: '',
    process: 'zsh',
    title: '',
    command: '',
    busy: false,
    state: null,
    message: '',
    reminders: [],
    startedAt: 0,
    ...patch
  })
  const html = () => renderToStaticMarkup(<TerminalWorkspace owner="/p/landing" cwd="/p/landing" />)
  const one = { '/p/landing': { tabs: [{ id: 'tab1', tree: pane('t1'), focused: 't1', zoomed: false, name: '' }], active: 'tab1' } }

  it('shows only the terminal in front beside a page, with its name when there are more', () => {
    terminals({ infos: { t1: info('t1'), t2: info('t2') }, workspaces: { '/p/landing': { tabs: [{ id: 'tab1', tree: splitPane(pane('t1'), 't1', 't2', 'row'), focused: 't2', zoomed: false, name: '' }], active: 'tab1' } } })
    expect(html().match(/class="tm-pane[ "]/g)).toHaveLength(2)
    Object.assign(useWeb.getInitialState(), { pages: { '/p/landing': { url: 'http://localhost:5173/', loading: false, back: false, error: null } } })
    const beside = html()
    Object.assign(useWeb.getInitialState(), { pages: {} })
    expect(beside.match(/class="tm-pane[ "]/g)).toHaveLength(1)
    expect(beside).toContain('tm-pane-head')
    expect(beside).toContain('localhost:5173')
  })

  it('offers no choice of what to start: only a shell, when none could be started', () => {
    expect(html()).toContain('Start a shell')
    terminals({ starting: { '/p/landing': 1 } })
    expect(html()).not.toContain('Start a shell')
    terminals({ starting: {}, ready: false })
    expect(html()).not.toContain('Start a shell')
  })

  it('has a button for each launcher that is on this computer, with the agents’ own marks', () => {
    app({ settings: { ...DEFAULT_SETTINGS, terminalLaunchers: [...DEFAULT_SETTINGS.terminalLaunchers, { id: 'mine', name: 'Mine', command: 'mine --fast' }] } })
    terminals({ infos: { t1: info('t1') }, workspaces: one, missing: ['codex'] })
    expect(html()).toContain('data-tip="Run Claude Code here, or in a new tab when this terminal is not at its prompt"')
    expect(html()).toContain('tm-mark-claude')
    expect(html()).toContain('data-tip="Run Mine here, or in a new tab when this terminal is not at its prompt"')
    expect(html()).not.toContain('Codex')
    terminals({ infos: { t1: info('t1', { busy: true, process: 'node' }) }, missing: [] })
    expect(html()).toContain('data-tip="Run Claude Code in a new tab"')
    expect(html()).toContain('tm-mark-codex')
    terminals({ missing: null })
    expect(html()).not.toContain('Claude Code')
    expect(html()).toContain('Run Mine')
  })

  it('says the name of a launcher whose mark is also another one’s', () => {
    app({ settings: { ...DEFAULT_SETTINGS, terminalLaunchers: [{ id: 'claude', name: 'Claude Code', command: 'claude' }, { id: 'resume', name: 'resume', command: 'claude --resume' }] } })
    terminals({ infos: { t1: info('t1') }, workspaces: one, missing: [] })
    expect(html()).toMatch(/class="tm-launcher"[^>]*aria-label="Run Claude Code"/)
    expect(html()).toMatch(/class="tm-launcher tm-launcher-named"[^>]*aria-label="Run resume"/)
  })

  it('gives a pane a header of its own only beside another one', () => {
    terminals({ infos: { t1: info('t1', { reminders: [{ id: 'a1', schedule: '', recurring: false, since: 0 }] }), t2: info('t2') }, workspaces: one })
    expect(html()).not.toContain('tm-pane-head')
    const two = { ...one['/p/landing'].tabs[0], tree: { kind: 'split' as const, dir: 'row' as const, ratio: 0.5, a: pane('t1'), b: pane('t2') } }
    terminals({ workspaces: { '/p/landing': { tabs: [two], active: 'tab1' } } })
    expect(html().split('class="tm-pane-head"')).toHaveLength(3)
    expect(html()).not.toContain('/p/landing</span>')
    terminals({ infos: { t1: info('t1', { reminders: [{ id: 'a1', schedule: '', recurring: false, since: 0 }], state: 'working' }), t2: info('t2', { cwd: '/p/landing/docs', state: 'needs-you' }) } })
    const heads = html().split('class="tm-pane-head"').slice(1)
    expect(heads[0]).not.toContain('tm-dot')
    expect(heads[1]).toContain('/p/landing/docs</span>')
    expect(heads[1]).toContain('tm-dot-needs-you')
    expect(html()).toContain('<span class="tm-reminder-when">reminder</span>')
    terminals({ workspaces: { '/p/landing': { tabs: [{ ...two, zoomed: true }], active: 'tab1' } } })
    expect(html()).not.toContain('tm-pane-head')
  })

  it('keeps one button for a new terminal and one for the rest, splitting included', () => {
    terminals({ infos: { t1: info('t1') }, workspaces: one })
    expect(html().match(/class="tm-tool"/g)).toHaveLength(1)
    expect(html()).not.toContain('Split right')
    expect(html().match(/class="tm-add"/g)).toHaveLength(1)
  })

  it('has its tabs in the toolbar when the view is bare, with the launchers in sight whatever runs', () => {
    const bar = () => renderToStaticMarkup(<TerminalBar owner="/p/landing" cwd="/p/landing" />)
    terminals({ infos: { t1: info('t1', { busy: true, process: 'node' }) }, workspaces: one, missing: [] })
    expect(renderToStaticMarkup(<TerminalWorkspace owner="/p/landing" cwd="/p/landing" bare />)).not.toMatch(/tm-strip|role="tab"/)
    expect(html().match(/role="tab"/g)).toHaveLength(1)
    expect(bar().match(/role="tab"/g)).toHaveLength(1)
    expect(bar()).toContain('aria-label="Run Claude Code"')
    terminals({ infos: { t1: info('t1', { busy: true, name: 'Claude Code', process: 'claude' }) } })
    expect(bar()).toContain('aria-label="Run Claude Code"')
    expect(bar()).toContain('aria-label="More terminal actions"')
  })

  it('shows the mark of the agent that runs in a tab', () => {
    app({ settings: { ...DEFAULT_SETTINGS, terminalLaunchers: [] } })
    terminals({ infos: { t1: info('t1', { busy: true, name: 'Claude Code', process: 'claude' }) }, workspaces: one })
    expect(html()).toContain('tm-mark-claude')
    terminals({ infos: { t1: info('t1') } })
    expect(html()).not.toContain('tm-mark')
  })

  it('marks the terminal whose agent has something set for later, on its tab', () => {
    const info = (id: string, reminders: TerminalInfo['reminders']): TerminalInfo => ({
      id,
      owner: '/p/landing',
      cwd: '/p/landing',
      launcher: 'claude',
      name: 'Claude Code',
      process: 'claude',
      title: '',
      command: '',
      busy: true,
      state: null,
      message: '',
      reminders,
      startedAt: 0
    })
    const tab = (id: string, terminal: string) => ({ id, tree: pane(terminal), focused: terminal, zoomed: false, name: '' })
    terminals({
      // A time Adar could not read is said without one, whatever the day these tests run on.
      infos: { t1: info('t1', [{ id: 'a1', schedule: '', recurring: false, since: 0 }]), t2: info('t2', []) },
      workspaces: { '/p/landing': { tabs: [tab('tab1', 't1'), tab('tab2', 't2')], active: 'tab1' } }
    })
    const html = renderToStaticMarkup(<TerminalWorkspace owner="/p/landing" cwd="/p/landing" />)
    const title = 'A reminder, set by Claude Code. It only runs while this terminal stays open.'
    expect(html.split('class="tm-reminder"')).toHaveLength(2)
    expect(html).toContain(`<span class="tm-reminder" data-tip="${title}" role="img" aria-label="${title}">`)
    // The same terminals with nothing set: no mark.
    terminals({ infos: { t1: info('t1', []), t2: info('t2', []) } })
    expect(renderToStaticMarkup(<TerminalWorkspace owner="/p/landing" cwd="/p/landing" />)).not.toContain('tm-reminder')
  })
})
