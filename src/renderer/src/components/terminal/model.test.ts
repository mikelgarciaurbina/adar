// Terminals in the UI: the words for one, what an owner's terminals add up to, and their notifications.

import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type WorkingStatus } from '@shared/types'
import type { TerminalInfo } from '@shared/terminal'
import { changesText, closeQuestion, labelText, noticeFor, ownerCount, ownerNews, toldAfter, shortFolder, shouldNotify, tabLabel, tabLabels, taskOf, terminalLabel, whereOf, reaches } from './model'

const info = (over: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id: 't1',
  owner: '/p/landing',
  cwd: '/Users/ana/Projects/basoa/landing',
  launcher: 'claude',
  name: 'Claude Code',
  process: 'claude',
  title: '',
  command: '',
  busy: true,
  state: null,
  message: '',
  reminders: [],
  startedAt: 0,
  ...over
})
const status = (unstaged: string[], staged: string[] = []): WorkingStatus =>
  ({ staged: staged.map((path) => ({ path })), unstaged: unstaged.map((path) => ({ path })), conflicted: [], branch: 'main', upstream: null, ahead: 0, behind: 0 }) as unknown as WorkingStatus
const groups = [{ id: 'g1', name: 'Basoa', color: 'fern' as const, repos: ['/p/landing'], collapsed: false }]
const tabs = [{ path: '/p/landing', name: 'landing', status: status(['a.css', 'b.css'], ['a.css']) }]

describe('terminals in the UI', () => {
  it('names a terminal by its launcher while that runs, else by the program in front', () => {
    expect(terminalLabel(info())).toBe('Claude Code')
    expect(terminalLabel(info({ busy: false, process: 'zsh' }))).toBe('zsh')
    expect(terminalLabel(info({ launcher: 'shell', name: '', process: 'node' }))).toBe('node')
    expect(terminalLabel(undefined)).toBe('terminal')
    // The command the shell says it runs tells more than the program in front.
    expect(terminalLabel(info({ launcher: 'shell', name: '', process: 'node', command: 'npm run dev' }))).toBe('npm run dev')
    expect(terminalLabel(info({ launcher: 'shell', name: '', process: 'zsh', command: 'npm run dev', busy: false }))).toBe('zsh')
    expect(shortFolder('/Users/ana/Projects/landing')).toBe('~/Projects/landing')
    expect(shortFolder('/home/ana')).toBe('~')
    expect(shortFolder('/opt/code/landing')).toBe('/opt/code/landing')
  })

  it('takes an agent’s task from the title it gives its terminal', () => {
    // Claude Code's own titles: its name at first, then the task behind a mark that turns while it works.
    expect(taskOf(info({ title: '✳ Claude Code' }))).toBe('')
    expect(taskOf(info({ title: '◐ Claude Code' }))).toBe('')
    expect(taskOf(info({ title: '◐ Pricing section heading rename' }))).toBe('Pricing section heading rename')
    expect(taskOf(info({ title: '◑ Pricing section heading rename' }))).toBe('Pricing section heading rename')
    expect(taskOf(info({ title: '✳ Pricing section heading rename' }))).toBe('Pricing section heading rename')
    expect(taskOf(info({ title: '' }))).toBe('')
    // Only a mark and a space are taken off the front: the rest is the agent's.
    expect(taskOf(info({ title: '[WIP] ~/landing: fix #12' }))).toBe('[WIP] ~/landing: fix #12')
    // A title that only says what runs is no task: the launcher, the program, or the command a shell put there.
    expect(taskOf(info({ name: 'Claude (fast)', title: 'Claude (fast)' }))).toBe('')
    expect(taskOf(info({ title: 'CLAUDE' }))).toBe('')
    const gemini = (title: string) => taskOf(info({ name: 'Gemini CLI', process: 'node', busy: true, title }))
    expect(['◇  Ready (web)', '✦  Working… (web)', '✋  Action Required (web)', '✦  Reading the form (web)'].map(gemini)).toEqual(['', '', '', 'Reading the form'])
    const grok = (title: string) => taskOf(info({ name: 'Grok', process: 'grok', busy: true, title }))
    expect(['grok', '⠙ - Thinking - grok', '⚠ Action Required - ⠙ - Waiting - Fix it - grok', 'Fix it - grok'].map(grok)).toEqual(['', '', 'Fix it', 'Fix it'])
    expect(taskOf(info({ name: 'Codex', process: 'codex', title: 'codex' }))).toBe('')
    expect(taskOf(info({ command: 'claude --resume --model opus', title: 'claude --resume' }))).toBe('')
    expect(taskOf(info({ command: 'claude --resume --model opus', title: 'claude --resume --mo…' }))).toBe('')
  })

  it('takes Codex’s task from its title, without its folder', () => {
    const codex = (title: string) => info({ launcher: 'codex', name: 'Codex', process: 'node', title })
    // Its titles as it runs: the folder alone, then a spinner and the task, "Action Required" while it waits.
    expect(taskOf(codex('landing'))).toBe('')
    expect(taskOf(codex('⠦ Fix the login form | landing'))).toBe('Fix the login form')
    expect(taskOf(codex('[ ! ] Action Required | Fix the login form | landing'))).toBe('Fix the login form')
    expect(taskOf(codex('[ . ] Action Required | Fix the login form | landing'))).toBe('Fix the login form')
    expect(taskOf(codex('Fix the login form | landing'))).toBe('Fix the login form')
    expect(tabLabel(codex('⠦ Fix the login form | landing'), '/Users/ana/Projects/basoa/landing')).toEqual({ text: 'Codex', detail: 'Fix the login form' })
  })

  it('says on a tab what goes on in it', () => {
    const at = '/Users/ana/Projects/basoa/landing'
    const shell = (over: Partial<TerminalInfo> = {}) => info({ launcher: 'shell', name: '', process: 'zsh', busy: false, ...over })
    // An agent: its name and, once it has one, its task.
    expect(tabLabel(info(), at)).toEqual({ text: 'Claude Code', detail: '' })
    expect(tabLabel(info({ title: '◐ Pricing section heading rename' }), at)).toEqual({ text: 'Claude Code', detail: 'Pricing section heading rename' })
    expect(labelText(tabLabel(info({ title: '◐ Pricing section heading rename' }), at))).toBe('Claude Code · Pricing section heading rename')
    // A command: what was typed; whatever title that program sets is its own business.
    expect(tabLabel(shell({ busy: true, process: 'node', command: 'npm run dev', title: 'vite' }), at)).toEqual({ text: 'npm run dev', detail: '' })
    expect(tabLabel(shell({ busy: true, process: 'node' }), at)).toEqual({ text: 'node', detail: '' })
    // A shell at its prompt: the folder it went to, or its own name where its terminals start.
    expect(tabLabel(shell(), at)).toEqual({ text: 'zsh', detail: '' })
    expect(tabLabel(shell({ cwd: `${at}/` }), at).text).toBe('zsh')
    expect(tabLabel(shell({ cwd: `${at}/site` }), at).text).toBe('site')
    expect(tabLabel(shell({ cwd: `${at}/site/src/pages` }), at).text).toBe('pages')
    expect(tabLabel(shell({ cwd: '/Users/ana' }), at).text).toBe('~')
    expect(tabLabel(shell({ cwd: '/' }), at).text).toBe('/')
    expect(tabLabel(shell({ cwd: 'C:\\Users\\ana\\code\\api', process: 'powershell' }), 'C:\\Users\\ana\\code').text).toBe('api')
    // The title an earlier program left behind is not the shell's.
    expect(tabLabel(shell({ title: '✳ Pricing section heading rename' }), at)).toEqual({ text: 'zsh', detail: '' })
    expect(tabLabel(undefined, at)).toEqual({ text: 'terminal', detail: '' })
  })

  it('numbers the tabs that would read the same, and leaves the user’s names alone', () => {
    const at = '/Users/ana/Projects/basoa/landing'
    const shell = (over: Partial<TerminalInfo> = {}) => info({ launcher: 'shell', name: '', process: 'zsh', busy: false, ...over })
    const labels = tabLabels(
      [
        { name: '', panes: [shell()] },
        { name: '', panes: [info({ title: '◐ Fix the login form' })] },
        { name: '', panes: [shell()] },
        { name: 'zsh', panes: [shell()] },
        { name: '', panes: [shell({ cwd: `${at}/site` })] },
        { name: '', panes: [info({ title: '✳ Fix the login form' })] },
        { name: '', panes: [shell()] },
        { name: 'server', panes: [shell({ busy: true, process: 'node', command: 'npm run dev' })] }
      ],
      at
    )
    expect(labels.map(labelText)).toEqual(['zsh', 'Claude Code · Fix the login form', 'zsh 2', 'zsh', 'site', 'Claude Code 2 · Fix the login form', 'zsh 3', 'server'])
  })

  it('names every pane of a split tab, whichever has the keyboard', () => {
    const agent = info({ title: '◐ Fix the login form' })
    const zsh = info({ launcher: '', name: '', process: 'zsh', busy: false })
    const read = (...panes: TerminalInfo[]) => labelText(tabLabels([{ name: '', panes }], zsh.cwd)[0])
    expect(read(agent, zsh)).toBe('Claude Code + zsh')
    expect(read(zsh, agent, zsh)).toBe('zsh + Claude Code')
    expect(read(agent)).toBe('Claude Code · Fix the login form')
    expect(labelText(tabLabels([{ name: 'work', panes: [agent, zsh] }], zsh.cwd)[0])).toBe('work')
  })

  it('tells the most urgent news of an owner’s terminals: not an agent at work, nor what is in sight', () => {
    const infos = { a: info({ id: 'a', state: 'working' }), b: info({ id: 'b', state: 'finished' }), c: info({ id: 'c', owner: 'group:g1', state: 'needs-you' }) }
    expect(ownerNews(infos, '/p/landing')).toBe('finished')
    expect(ownerNews(infos, '/p/landing', ['b'])).toBeNull()
    expect(ownerNews(infos, 'group:g1')).toBe('needs-you')
    expect(ownerNews(infos, 'group:g1', ['c'])).toBeNull()
    expect(ownerNews(infos, '/p/api')).toBeNull()
    expect(ownerCount(infos, '/p/landing')).toBe(2)
  })

  it('does not tell again what finished in sight, but does what still needs the user', () => {
    const now = (state: 'working' | 'finished' | 'needs-you') => ({ a: info({ id: 'a', state }) })
    const seen = toldAfter([], now('finished'), () => true)
    expect(toldAfter(seen, now('finished'), () => false)).toEqual(['a'])
    expect(toldAfter([], now('finished'), () => false)).toEqual([])
    expect(toldAfter(seen, now('needs-you'), () => false)).toEqual([])
    expect(toldAfter(toldAfter(seen, now('working'), () => false), now('finished'), () => false)).toEqual([])
  })

  it('says where a terminal is and what changed there', () => {
    expect(whereOf('/p/landing', tabs, groups)).toBe('Basoa › landing')
    expect(whereOf('/p/api', tabs, groups)).toBe('api')
    expect(whereOf('group:g1', tabs, groups)).toBe('Basoa · group')
    expect(changesText(tabs[0].status)).toBe('2 files changed, not committed yet')
    expect(changesText(status([]))).toBe('No changes left to commit')
    expect(changesText(null)).toBe('')
  })

  it('notifies when an agent needs the user or finished, as the settings say', () => {
    expect(noticeFor(info({ state: 'needs-you', message: 'Claude needs your permission to use Bash' }), tabs, groups)).toEqual({
      title: 'Claude Code needs you',
      subtitle: 'Basoa › landing',
      body: 'Claude needs your permission to use Bash',
      open: { owner: '/p/landing', id: 't1' }
    })
    expect(noticeFor(info({ state: 'finished' }), tabs, groups)).toMatchObject({ title: 'Claude Code finished', body: '2 files changed, not committed yet' })
    expect(noticeFor(info({ state: 'needs-you', launcher: 'shell', name: '', process: 'zsh' }), tabs, groups)).toMatchObject({
      title: 'zsh needs you',
      body: 'It asked something and waits for your answer.'
    })
    expect(noticeFor(info({ state: 'working' }), tabs, groups)).toBeNull()

    expect(shouldNotify(info({ state: 'needs-you' }), DEFAULT_SETTINGS)).toBe(true)
    expect(shouldNotify(info({ state: 'needs-you' }), { ...DEFAULT_SETTINGS, notifyTerminalNeedsYou: false })).toBe(false)
    expect(shouldNotify(info({ state: 'finished' }), { ...DEFAULT_SETTINGS, notifyTerminalFinished: false })).toBe(false)
    expect(shouldNotify(info({ state: 'working' }), DEFAULT_SETTINGS)).toBe(false)
  })

  it('asks before closing what an agent left set for later, whatever the setting says about programs', () => {
    // Monday 30 November 2026, 18:31.
    const now = new Date(2026, 10, 30, 18, 31).getTime()
    const running = (busy: TerminalInfo[]) => `${busy.length} running.`
    const waits = info({ reminders: [{ id: 'a1', schedule: '0 9 1 12 *', recurring: false, since: now }] })
    const shell = info({ id: 't2', launcher: 'shell', name: '', process: 'zsh', busy: false })
    expect(closeQuestion([info()], true, running, now, 'en-GB')).toBe('1 running.')
    const lost = 'A reminder for tomorrow at 9:00 will be lost with it, unless that session is resumed before then (claude --resume).'
    expect(closeQuestion([waits, info({ id: 't3' }), shell], true, running, now, 'en-GB')).toBe(`2 running. ${lost}`)
    // Not asked about programs: only what would go unseen.
    expect(closeQuestion([waits, shell], false, running, now, 'en-GB')).toBe(lost)
    expect(closeQuestion([info(), shell], false, running, now, 'en-GB')).toBe('')
    expect(closeQuestion([shell], true, running, now, 'en-GB')).toBe('')
    expect(closeQuestion([], true, running, now, 'en-GB')).toBe('')
  })
})

it('tells text that reaches the corner from what a prompt draws there', () => {
  const pad = (left: string, right: string) => left.padEnd(100 - right.length) + right
  expect(reaches('short', 60)).toBe(false)
  expect(reaches(pad('demo (main) claude', '★ ✱'), 60)).toBe(false)
  expect(reaches(pad('demo', '12:30:11'), 60)).toBe(false)
  expect(reaches('x'.repeat(80), 60)).toBe(true)
  expect(reaches(pad('demo', 'a whole sentence there'), 60)).toBe(true)
})
