// The terminals of a project or a tab group, server-rendered: with nothing running there yet, the view offers what to
// start (the shell or a launcher) instead of starting a shell on its own.

import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { useApp } from '@renderer/store/appStore'
import type { TerminalInfo } from '@shared/terminal'
import { DEFAULT_SETTINGS } from '@shared/types'
import { pane } from './layout'
import { TerminalWorkspace } from './TerminalView'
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
    terminals({ infos: {}, workspaces: {}, focus: null, ready: true })
  })

  it('offers what to start when nothing runs there yet', () => {
    const html = renderToStaticMarkup(<TerminalWorkspace owner="/p/landing" cwd="/Users/ana/Projects/basoa/landing" />)
    expect(html).toContain('Start a terminal')
    expect(html).toContain('~/Projects/basoa/landing')
    expect(html).toContain('aria-label="Start a shell"')
    expect(html).toContain('aria-label="Start Claude Code"')
    expect(html).toContain('aria-label="Start Codex"')
    // What each launcher runs is shown as it is typed.
    expect(html).toContain('<code class="tm-empty-what">claude</code>')
    expect(html).toContain('<code class="tm-empty-what">codex</code>')
    // The view's own, for the keyboard to find it when the view opens.
    expect(html).toContain('data-owner="/p/landing"')
    expect(html).toContain('Edit launchers')
  })

  it('offers the launchers of the settings, and nothing before the terminals are known', () => {
    app({ settings: { ...DEFAULT_SETTINGS, terminalLaunchers: [{ id: 'aider', name: 'Aider', command: 'aider --model sonnet' }] } })
    const group = renderToStaticMarkup(<TerminalWorkspace owner="group:g1" cwd="/Users/ana/Projects/basoa" />)
    expect(group).toContain('aria-label="Start a shell"')
    expect(group).toContain('aria-label="Start Aider"')
    expect(group).toContain('aider --model sonnet')
    expect(group).not.toContain('Claude Code')
    // After a reload, until the main process has said which terminals run: no choice that would flash and go.
    terminals({ ready: false })
    expect(renderToStaticMarkup(<TerminalWorkspace owner="/p/landing" cwd="/p/landing" />)).not.toContain('Start a terminal')
  })

  it('offers what to start in the pane a split made, by number, and names the tab after its terminal', () => {
    const shell: TerminalInfo = {
      id: 't1',
      owner: '/p/landing',
      cwd: '/Users/ana/Projects/basoa/landing/site',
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
    }
    const choice = 'choice:7'
    terminals({
      infos: { t1: shell },
      choices: { [choice]: { cwd: shell.cwd, from: 't1' } },
      focus: choice,
      workspaces: { '/p/landing': { tabs: [{ id: 'tab1', tree: { kind: 'split', dir: 'row', ratio: 0.5, a: pane('t1'), b: pane(choice) }, focused: choice, zoomed: false, name: '' }], active: 'tab1' } }
    })
    const html = renderToStaticMarkup(<TerminalWorkspace owner="/p/landing" cwd="/Users/ana/Projects/basoa/landing" />)
    // The new pane, with the keyboard, in the folder of the pane it was split from.
    expect(html).toContain('aria-label="New pane: what to start here"')
    expect(html).toContain('tm-pane-choice tm-pane-focused tm-pane-keyboard')
    expect(html).toContain('<span class="tm-pane-cwd" title="/Users/ana/Projects/basoa/landing/site">~/Projects/basoa/landing/site</span>')
    expect(html).toContain(`data-choice="${choice}"`)
    expect(html).toContain('aria-label="Start a shell"')
    expect(html).toContain('aria-label="Start Claude Code"')
    expect(html).toContain('aria-label="Start Codex"')
    // Each option's number chooses it: the shell first.
    expect(html.match(/<kbd class="tm-empty-key">\d<\/kbd>/g)).toEqual(['1', '2', '3'].map((n) => `<kbd class="tm-empty-key">${n}</kbd>`))
    // Not the view's own choice: no title, and nothing the view's keyboard would find.
    expect(html).not.toContain('Start a terminal')
    expect(html).not.toContain('data-owner=')
    // The tab still says what runs in it.
    expect(html).toContain('<span class="tm-tab-name">site</span>')
    expect(html).toContain('2 panes')
    expect(html).toContain('title="Close pane (Esc)"')

    // Alone in a tab of its own (⌘T): the tab's, which goes with it.
    terminals({
      focus: 'choice:8',
      choices: { 'choice:8': { cwd: '/Users/ana/Projects/basoa/landing', from: 't1' } },
      workspaces: { '/p/landing': { tabs: [{ id: 'tab1', tree: pane('t1'), focused: 't1', zoomed: false, name: '' }, { id: 'tab2', tree: pane('choice:8'), focused: 'choice:8', zoomed: false, name: '' }], active: 'tab2' } }
    })
    const tab = renderToStaticMarkup(<TerminalWorkspace owner="/p/landing" cwd="/Users/ana/Projects/basoa/landing" />)
    expect(tab).toContain('aria-label="New tab: what to start here"')
    expect(tab).toContain('<span class="tm-pane-name">new tab</span>')
    expect(tab).toContain('title="Close tab (Esc)"')
    expect(tab).toContain('data-choice="choice:8"')
  })

  it('marks the terminal whose agent has something set for later, on its tab and in its header', () => {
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
    // The first tab, and the header of its pane (the one in front); the second tab has none.
    expect(html.split('class="tm-reminder"')).toHaveLength(3)
    expect(html).toContain(`<span class="tm-reminder" title="${title}" role="img" aria-label="${title}">`)
    expect(html).toContain('<span class="tm-reminder-when">reminder</span>')
    // The same terminals with nothing set: no mark.
    terminals({ infos: { t1: info('t1', []), t2: info('t2', []) } })
    expect(renderToStaticMarkup(<TerminalWorkspace owner="/p/landing" cwd="/p/landing" />)).not.toContain('tm-reminder')
  })
})
