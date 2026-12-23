import { beforeEach, expect, it, vi } from 'vitest'
import { AdarError } from '@shared/errors'
import { DEFAULT_SETTINGS, type RecentRepo, type TabGroup } from '@shared/types'

const calls = vi.hoisted(() => ({
  openRepo: vi.fn(async (path: string) => ({ path, name: path.slice(1), head: {}, remotes: [] })),
  pickDirectory: vi.fn(async () => null),
  findRepositories: vi.fn(async () => []),
  getRecentRepos: vi.fn(async () => []),
  pathKind: vi.fn(async () => 'folder')
}))
vi.mock('@renderer/api/client', async (original) => ({
  ...(await original<typeof import('@renderer/api/client')>()),
  isElectron: true,
  onAdarEvent: () => () => undefined,
  api: new Proxy(calls, { get: (known, prop: string) => (known as Record<string, unknown>)[prop] ?? (async () => undefined) })
}))
vi.stubGlobal('window', { location: { hash: '' }, addEventListener: () => undefined })
vi.stubGlobal('document', { querySelector: () => null })

const { useApp } = await import('@renderer/store/appStore')
const { closeProject, openDropped, openProjects, reopenProject } = await import('./projects')
const { toast } = await import('@renderer/components/common/toast')
const { findProjects, projectEntries } = await import('@renderer/components/palette/projects')
type RepoTab = ReturnType<typeof useApp.getState>['tabs'][number]

const group: TabGroup = { id: 'g', name: 'shop', color: 'ember', repos: ['/web', '/pay', '/old'], collapsed: false }
const recent = (name: string, lastOpened: number): RecentRepo => ({ path: `/${name}`, name, lastOpened })
const paths = () => useApp.getState().tabs.map((t) => t.path)

beforeEach(() => {
  calls.pickDirectory.mockClear()
  useApp.setState({
    settings: { ...DEFAULT_SETTINGS, tabGroups: [group], terminalViews: { '/pay': 'graph' } },
    recent: [recent('site', 1), recent('old', 2), recent('web', 3)],
    tabs: ['/web', '/pay', '/x'].map((path) => ({ path, name: path.slice(1), center: { kind: 'graph' }, commits: [], loading: {} }) as unknown as RepoTab),
    activePath: '/web',
    groupView: null,
    paletteOpen: false,
    closed: []
  })
})

it('opens a closed project again where it was, in its group and on the view it had', async () => {
  await closeProject('/pay')
  expect(paths()).toEqual(['/web', '/x'])
  void useApp.getState().updateSettings({ terminalViews: { '/pay': 'terminal' } })
  await reopenProject()
  expect(paths()).toEqual(['/web', '/pay', '/x'])
  expect(useApp.getState().activePath).toBe('/pay')
  expect(useApp.getState().settings.tabGroups[0].repos).toContain('/pay')
  expect(useApp.getState().settings.terminalViews['/pay']).toBe('graph')
  await reopenProject()
  expect(paths()).toEqual(['/web', '/pay', '/x'])
})

it('shows a reopened project in its place at once, and can try again when it does not open', async () => {
  await closeProject('/pay')
  let places: string[][] = []
  const off = useApp.subscribe((s, was) => void (s.tabs !== was.tabs && places.push(s.tabs.map((t) => t.path))))
  await reopenProject()
  off()
  expect(places.every((p) => p.join() === '/web,/pay,/x')).toBe(true)
  await closeProject('/pay')
  calls.openRepo.mockRejectedValueOnce(new Error('no disk'))
  await reopenProject()
  expect(paths()).toEqual(['/web', '/x'])
  await reopenProject()
  expect(paths()).toEqual(['/web', '/pay', '/x'])
})

it('opens Adar’s projects first and the system’s dialog when asked again', () => {
  openProjects()
  expect(useApp.getState().paletteOpen).toBe('projects')
  expect(calls.pickDirectory).not.toHaveBeenCalled()
  openProjects()
  expect(useApp.getState().paletteOpen).toBe(false)
  expect(calls.pickDirectory).toHaveBeenCalledOnce()
})

it('finds projects by their name or their group, with other folders always last', () => {
  const rows = (q: string) => findProjects(projectEntries(), q).map((r) => [r.item.group, r.item.label])
  const others = ['Open by path…', 'Choose in Finder…', 'Choose a folder…', 'Clone a repository…', 'Create a repository…']
  expect(rows('').filter(([, l]) => !others.includes(l))).toEqual([['Open', 'pay'], ['Open', 'x'], ['Recent', 'old'], ['Recent', 'site'], ['Groups', 'shop']])
  expect(rows('site')[0]).toEqual(['Recent', 'site'])
  expect(rows('shop').filter(([, l]) => !others.includes(l))).toEqual([['Groups', 'shop'], ['Open', 'pay'], ['Recent', 'old']])
  expect(rows('zzz')).toHaveLength(3)
})

it('puts a folder dropped on a group in it', async () => {
  await openDropped(['/new'], 'g')
  expect(useApp.getState().settings.tabGroups[0].repos).toContain('/new')
  await openDropped(['/alone'], null)
  expect(paths()).toContain('/alone')
  expect(useApp.getState().settings.tabGroups[0].repos).not.toContain('/alone')
})

it('does not offer to group a folder that was dropped on a group', async () => {
  const said = vi.spyOn(toast, 'info')
  useApp.setState((s) => ({ tabs: [...s.tabs, ...['/code/one', '/tools/one'].map((path) => ({ ...s.tabs[0], path }))] }))
  await openDropped(['/code/two'], 'g')
  await new Promise((r) => setTimeout(r))
  expect(said).not.toHaveBeenCalled()
  await openDropped(['/tools/two'], null)
  await new Promise((r) => setTimeout(r))
  expect(said).toHaveBeenCalledWith(expect.stringContaining('are in the same folder'), expect.anything())
})

it('leaves a dropped folder of repositories in the group it already has', async () => {
  const shop: TabGroup = { ...group, id: 's', name: 'all', repos: ['/all/a', '/all/b'], folder: '/all' }
  useApp.setState((s) => ({ settings: { ...s.settings, tabGroups: [group, shop] } }))
  calls.openRepo.mockRejectedValueOnce(new AdarError({ code: 'NOT_A_REPO', message: 'no' }))
  calls.findRepositories.mockResolvedValueOnce([{ path: '/all/a', name: 'a' }, { path: '/all/b', name: 'b' }] as never)
  await openDropped(['/all'], 'g')
  expect(paths()).toEqual(expect.arrayContaining(['/all/a', '/all/b']))
  expect(useApp.getState().settings.tabGroups.map((g) => g.repos)).toEqual([group.repos, shop.repos])
})
