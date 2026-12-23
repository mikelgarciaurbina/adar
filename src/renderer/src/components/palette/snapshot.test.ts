import { expect, it } from 'vitest'
import { AGENTS_VIEW, useApp, type RepoTab } from '@renderer/store/appStore'
import { getCommand } from '@renderer/commands'
import { useTerminals } from '@renderer/components/terminal/terminalStore'
import type { TerminalInfo } from '@shared/terminal'
import { buildSnapshot, waitingAgents } from './CommandPalette'

const branch = (name: string) => ({ name, fullName: `refs/heads/${name}`, type: 'branch', sha: 'a' })
const tab = {
  path: '/r',
  name: 'r',
  commits: [],
  search: { open: false, query: '', results: [], index: 0 },
  undoStack: [],
  redoStack: [],
  multiSelect: [],
  selection: { kind: 'none' },
  center: { kind: 'graph' },
  status: { staged: [], unstaged: [{ path: 'a', status: 'modified' }], conflicted: [], ahead: 1, behind: 0 },
  refs: { head: { sha: 'a', branch: 'main' }, branches: [branch('main'), branch('x')], remotes: [], tags: [], stashes: [], submodules: [] }
} as unknown as RepoTab

it('leaves out what another command or Settings already says', () => {
  useApp.setState({ tabs: [tab], activePath: '/r', groupView: null })
  const ids = buildSnapshot().entries.map((e) => e.id)
  expect(ids).toContain('cmd:pull')
  for (const id of ['pull-ff', 'show-files', 'show-reflog', 'kept-branches', 'install-cli']) {
    expect(getCommand(id), id).toBeDefined()
    expect(ids).not.toContain(`cmd:${id}`)
  }
})

it('offers nothing that would act on a repository out of sight', () => {
  const ids = () => {
    const { entries, now } = buildSnapshot()
    return [...now, ...entries].map((e) => e.id)
  }
  useApp.setState({ tabs: [tab], activePath: '/r', groupView: null })
  expect(ids()).toEqual(expect.arrayContaining(['branch:refs/heads/x', 'unstaged:a', 'cmd:push', 'cmd:close-tab']))
  expect(ids()).not.toContain('tab:/r')
  useApp.setState({ groupView: AGENTS_VIEW })
  expect(ids()).toContain('tab:/r')
  expect(ids().filter((id) => /^(branch|unstaged|step):|^cmd:(push|close-tab|undo)$/.test(id))).toEqual([])
})

it('puts first the agents that need the user somewhere else', () => {
  const agent = (id: string, state: TerminalInfo['state']) => ({ id, owner: '/other', cwd: '/other', name: 'Claude Code', process: 'claude', title: '', command: '', busy: true, state, message: '', reminders: [], startedAt: 1 }) as unknown as TerminalInfo
  useApp.setState({ tabs: [tab, { ...tab, path: '/other', name: 'other' }], activePath: '/r', groupView: null })
  useTerminals.setState({ infos: { a: agent('a', 'needs-you'), b: agent('b', 'working') }, told: [] })
  const now = () => buildSnapshot().now.map((e) => [e.id, e.detail])
  expect(now()[0]).toEqual(['agent:a', 'other'])
  expect(now().filter(([id]) => id?.startsWith('agent:'))).toHaveLength(1)
  expect(now().length).toBeGreaterThan(1)
  const opened = waitingAgents()
  useTerminals.setState({ told: ['a'] })
  expect(buildSnapshot(opened).now[0].id).toBe('agent:a')
  expect(now().some(([id]) => id?.startsWith('agent:'))).toBe(false)
  useTerminals.setState({ infos: {}, told: [] })
})
