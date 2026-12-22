import { expect, it } from 'vitest'
import { AGENTS_VIEW, useApp, type RepoTab } from '@renderer/store/appStore'
import { getCommand } from '@renderer/commands'
import { buildSnapshot } from './CommandPalette'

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
