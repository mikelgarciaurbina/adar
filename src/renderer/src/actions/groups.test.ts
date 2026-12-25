import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AdarError } from '@shared/errors'

/** openRepo(path) → the tab path git reports, or an error code. */
let repos: Record<string, string | 'NOT_A_REPO' | 'NOT_FOUND'> = {}
let folders: Record<string, { path: string; name: string }[]> = {}
let slowStatus: { path: string; whileLoading: () => void } | null = null

vi.mock('@renderer/api/client', () => ({
  api: new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'openRepo')
          return async (p: string) => {
            const r = repos[p]
            if (!r || r === 'NOT_A_REPO' || r === 'NOT_FOUND') throw new AdarError({ code: (r || 'NOT_FOUND') as 'NOT_A_REPO' | 'NOT_FOUND', message: `${p}: ${r}` })
            return { path: r, name: r.split('/').pop(), head: { sha: 'a', branch: 'main', detached: false, unborn: false }, state: 'none', remotes: [] }
          }
        if (prop === 'getStatus')
          return async (p: string) => {
            if (slowStatus?.path === p) slowStatus.whileLoading()
            return undefined
          }
        if (prop === 'findRepositories') return async (p: string) => folders[p] ?? []
        return async () => undefined
      }
    }
  ),
  updates: {},
  newOpId: () => 'op',
  isMac: true,
  isElectron: false,
  setZoom: () => undefined,
  onAdarEvent: () => () => undefined
}))

const chosen = vi.hoisted(() => vi.fn())
vi.mock('@renderer/components/common/dialogs', async (original) => ({ ...(await original<object>()), choose: chosen }))

const allowed = vi.hoisted(() => vi.fn(async (_owner: string) => true))
const ended = vi.hoisted(() => vi.fn())
vi.mock('@renderer/components/terminal/terminalStore', async (original) => ({ ...(await original<object>()), closeOwner: allowed, mayCloseOwner: async (owner: string) => (await allowed(owner)) && (() => ended(owner)) }))

const { useApp } = await import('@renderer/store/appStore')
const { clickGroup, moveToGroup, openGroup, placeTab, setTabColor, setTabIcon } = await import('./groups')
const { openRepoAt } = await import('./git')
type RepoTab = ReturnType<typeof useApp.getState>['tabs'][number]

const tab = (p: string) => ({ path: p, name: p.split('/').pop(), undoStack: [], redoStack: [], loading: {} }) as unknown as RepoTab
const groups = () => useApp.getState().settings.tabGroups.map((g) => ({ name: g.name, color: g.color, repos: g.repos }))
const paths = () => useApp.getState().tabs.map((t) => t.path)

beforeEach(() => {
  repos = {}
  folders = {}
  slowStatus = null
  useApp.setState({ tabs: [], activePath: null, settings: { ...useApp.getState().settings, tabGroups: [] } })
})

describe('openGroup', () => {
  it('keeps the group intact when another tab is clicked while a repository is loading', async () => {
    repos = { '/p/app': '/p/app', '/p/landing': '/p/landing' }
    useApp.setState({
      tabs: [tab('/p/api'), tab('/x')],
      activePath: '/p/api',
      settings: { ...useApp.getState().settings, tabGroups: [{ id: 'g', name: 'Proj', color: 'sea', repos: ['/p/api', '/p/app', '/p/landing'], collapsed: false }] }
    })
    slowStatus = { path: '/p/app', whileLoading: () => useApp.getState().setActive('/x') }
    await openGroup('g')
    expect(groups()).toEqual([{ name: 'Proj', color: 'sea', repos: ['/p/api', '/p/app', '/p/landing'] }])
    expect(paths()).toEqual(['/p/api', '/p/app', '/p/landing', '/x'])
  })

  it('reports members that are gone, or that git now resolves to an enclosing repository', async () => {
    repos = { '/mono/pkg': '/mono', '/gone': 'NOT_FOUND', '/ok': '/ok' }
    useApp.setState({
      settings: { ...useApp.getState().settings, tabGroups: [{ id: 'g', name: 'Libs', color: 'ember', repos: ['/mono/pkg', '/gone', '/ok'], collapsed: true }] }
    })
    await openGroup('g')
    expect(paths()).toEqual(['/ok']) // the enclosing /mono tab it opened is closed again
    expect(groups()).toEqual([{ name: 'Libs', color: 'ember', repos: ['/ok', '/mono/pkg', '/gone'] }])
    expect(useApp.getState().settings.tabGroups[0].collapsed).toBe(false)
  })
})

describe('opening a folder of repositories', () => {
  it('reopens the saved group of that folder when it is reached through another path', async () => {
    repos = { '/tmp/proj': 'NOT_A_REPO', '/private/tmp/proj/api': '/private/tmp/proj/api', '/private/tmp/proj/app': '/private/tmp/proj/app' }
    // findRepositories returns the folder's real path.
    folders = { '/tmp/proj': ['api', 'app'].map((n) => ({ path: `/private/tmp/proj/${n}`, name: n })) }
    useApp.setState({
      settings: {
        ...useApp.getState().settings,
        tabGroups: [{ id: 'saved', name: 'Proj (work)', color: 'heather', repos: ['/private/tmp/proj/api', '/private/tmp/proj/app'], collapsed: false }]
      }
    })
    // A dialog would never resolve here: reaching the end proves none was shown.
    await expect(openRepoAt('/tmp/proj')).resolves.toBe(true)
    expect(groups()).toEqual([{ name: 'Proj (work)', color: 'heather', repos: ['/private/tmp/proj/api', '/private/tmp/proj/app'] }])
    expect(paths()).toEqual(['/private/tmp/proj/api', '/private/tmp/proj/app'])
  })
})

it('asks before a group with terminals of its own gives way to the folder opened', async () => {
  repos = { '/w/shop': 'NOT_A_REPO', '/w/shop/api': '/w/shop/api', '/w/shop/libs/ui': '/w/shop/libs/ui', '/w/shop/tools/cli': '/w/shop/tools/cli' }
  folders = { '/w/shop': ['api', 'libs/ui', 'tools/cli'].map((n) => ({ path: `/w/shop/${n}`, name: n })) }
  const small = { id: 'one', name: 'Only the UI', color: 'fern' as const, repos: ['/w/shop/libs/ui'], collapsed: false }
  useApp.setState({ settings: { ...useApp.getState().settings, tabGroups: [small] } })
  chosen.mockResolvedValue('group')
  allowed.mockClear().mockResolvedValueOnce(false)
  await openRepoAt('/w/shop')
  expect(allowed.mock.calls[0][0]).toBe('group:one')
  expect(groups().map((g) => g.name)).toEqual(['Only the UI'])
  const other = { ...small, id: 'two', name: 'Only the tools', repos: ['/w/shop/tools/cli'] }
  useApp.setState({ settings: { ...useApp.getState().settings, tabGroups: [small, other] } })
  allowed.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
  await openRepoAt('/w/shop')
  expect(ended).not.toHaveBeenCalled()
  await openRepoAt('/w/shop')
  expect(ended.mock.calls.flat()).toEqual(['group:one', 'group:two'])
  expect(groups().map((g) => g.name)).toEqual(['shop'])
})

describe('setTabColor', () => {
  it('gives, replaces and takes away the colour of one tab only', () => {
    const colors = () => useApp.getState().settings.tabColors
    useApp.setState({ settings: { ...useApp.getState().settings, tabColors: { '/other': 'moss' }, recentGroupColors: [] } })
    setTabColor('/p', 'ember')
    setTabColor('/p', '#e8559a')
    expect(colors()).toEqual({ '/other': 'moss', '/p': '#e8559a' })
    expect(useApp.getState().settings.recentGroupColors).toEqual(['#e8559a'])
    setTabColor('/p', null)
    expect(colors()).toEqual({ '/other': 'moss' })
  })
})

describe('setTabIcon', () => {
  it('gives, replaces and takes away the icon of one project only', () => {
    const icons = () => useApp.getState().settings.tabIcons
    useApp.setState({ settings: { ...useApp.getState().settings, tabIcons: { '/other': 'leaf' } } })
    setTabIcon('/p', 'flag')
    setTabIcon('/p', 'rocket')
    expect(icons()).toEqual({ '/other': 'leaf', '/p': 'rocket' })
    setTabIcon('/p', null)
    expect(icons()).toEqual({ '/other': 'leaf' })
  })
})

describe('a click on a group’s name', () => {
  const folded = () => useApp.getState().settings.tabGroups[0].collapsed
  beforeEach(() => useApp.setState((s) => ({ groupView: 'agents', settings: { ...s.settings, tabGroups: [{ id: 'g', name: 'g', color: 'fern', repos: ['/p/a'], collapsed: false }] } })))

  it('opens it, by the keyboard too, and the second one of two folds it where it was', () => {
    clickGroup('g', 0)
    expect([useApp.getState().groupView, folded()]).toEqual(['group:g', false])
    useApp.setState({ groupView: 'agents' })
    clickGroup('g', 1)
    clickGroup('g', 2)
    clickGroup('g', 3)
    expect([useApp.getState().groupView, folded()]).toEqual(['agents', true])
  })
})

describe('placeTab', () => {
  it('asks before the last tab leaves a group, whose terminals end with it', async () => {
    const g = { id: 'g', name: 'Solo', color: 'sea' as const, repos: ['/a'], collapsed: false }
    useApp.setState({ tabs: [tab('/a'), tab('/b')], activePath: '/a', settings: { ...useApp.getState().settings, tabGroups: [g] } })
    allowed.mockResolvedValueOnce(false)
    await placeTab(['/b', '/a'], '/a', null)
    expect(allowed.mock.calls[0][0]).toBe('group:g')
    expect([groups().length, paths()]).toEqual([1, ['/a', '/b']])
    await placeTab(['/b', '/a'], '/a', null)
    expect([groups().length, paths()]).toEqual([0, ['/b', '/a']])
    await placeTab(['/a', '/b'], '/a', null)
    expect(allowed).toHaveBeenCalledTimes(2)
  })
})

describe('moveToGroup', () => {
  it('asks the same from a tab’s menu, and only when the group ends with it', async () => {
    const g = { id: 'g', name: 'Solo', color: 'sea' as const, repos: ['/a', '/b'], collapsed: false }
    const other = { ...g, id: 'o', name: 'Other', repos: ['/c'] }
    useApp.setState({ tabs: ['/a', '/b', '/c'].map(tab), activePath: '/a', settings: { ...useApp.getState().settings, tabGroups: [g, other] } })
    allowed.mockClear()
    await moveToGroup('/a', null)
    expect(allowed).not.toHaveBeenCalled()
    allowed.mockResolvedValueOnce(false)
    await moveToGroup('/b', 'o')
    expect(allowed.mock.calls.map((c) => c[0])).toEqual(['group:g'])
    expect(groups().map((x) => x.repos)).toEqual([['/b'], ['/c']])
    await moveToGroup('/b', 'o')
    expect(groups().map((x) => x.repos)).toEqual([['/b', '/c']])
  })
})
