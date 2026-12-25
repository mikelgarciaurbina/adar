// Tabs that open, close and are saved: nothing is lost on the way, whatever happens meanwhile.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AdarError } from '@shared/errors'

const calls = vi.hoisted(() => [] as unknown[][])
const answers = vi.hoisted(() => ({}) as Record<string, (...a: never[]) => unknown>)
vi.mock('@renderer/api/client', () => ({
  api: new Proxy({}, { get: (_t, method: string) => async (...args: never[]) => (calls.push([method, ...args]), answers[method]?.(...args)) }),
  isMac: true,
  isElectron: true,
  platform: 'darwin',
  newOpId: () => 'op',
  setZoom: () => undefined,
  onAdarEvent: () => () => undefined
}))

import { addCloseGuard, useApp } from './appStore'

const saved = () => calls.filter(([m, p]) => m === 'updateSettings' && (p as { openTabs?: string[] }).openTabs).map(([, p]) => (p as { openTabs: string[] }).openTabs)
const info = (path: string) => ({ path, name: path.slice(1), head: { sha: null, branch: 'main' }, remotes: [], state: 'none' })
const refs = { head: { sha: null, branch: 'main' }, branches: [{ name: 'main', fullName: 'refs/heads/main', type: 'branch' }], remotes: [], tags: [], stashes: [] }

beforeEach(() => {
  calls.length = 0
  Object.assign(answers, {
    getSettings: () => ({ openTabs: ['/a', '/Volumes/Work/away', '/deleted', '/c'], activeTab: '/c', tabGroups: [], terminalViews: {} }),
    getRecentRepos: () => [],
    pathKind: (p: string) => (p === '/Volumes/Work' ? 'missing' : 'folder'),
    getRepoInfo: info,
    getRefs: () => refs,
    getStatus: () => ({ staged: [], unstaged: [], conflicted: [] }),
    getLog: (_p: string, o: { revisions?: string[] }) => {
      if (o.revisions?.includes('refs/heads/gone')) throw new Error("bad revision 'refs/heads/gone'")
      return { commits: [], hasMore: false }
    }
  })
})

it('restores tabs without saving half of them, losing one whose disk is away, or taking the user off the one chosen', async () => {
  let arrives = (): void => undefined
  const waits = new Promise<void>((done) => (arrives = done))
  answers.openRepo = async (p: string) => {
    if (p === '/Volumes/Work/away' || p === '/deleted') throw new AdarError({ code: 'NOT_FOUND', message: 'not there' })
    if (p === '/c') await waits
    return info(p)
  }
  const starting = useApp.getState().init()
  await vi.waitFor(() => expect(useApp.getState().tabs.map((t) => t.path)).toContain('/a'))
  useApp.getState().setActive('/a')
  expect(saved()).toEqual([])
  arrives()
  await starting
  expect(useApp.getState().activePath).toBe('/a')
  await vi.waitFor(() => expect(saved()).toEqual([['/a', '/c', '/Volumes/Work/away']]))
  answers.openRepo = info
  await useApp.getState().openRepo('/Volumes/Work/away')
  await useApp.getState().closeTab('/Volumes/Work/away')
  await vi.waitFor(() => expect(saved().at(-1)).toEqual(['/a', '/c']))
})

describe('with a tab open', () => {
  beforeEach(async () => {
    answers.openRepo = info
    useApp.setState({ tabs: [], activePath: null, ready: true })
    await useApp.getState().openRepo('/a')
  })

  it('lets go of nothing until everyone agrees that it closes', async () => {
    const gone = vi.fn()
    let agrees = false
    const off = [addCloseGuard(async () => gone), addCloseGuard(async () => agrees && gone)]
    await useApp.getState().closeTab('/a')
    expect(gone).not.toHaveBeenCalled()
    expect(useApp.getState().tabs).toHaveLength(1)
    agrees = true
    await useApp.getState().closeTab('/a')
    expect(gone).toHaveBeenCalledTimes(2)
    expect(useApp.getState().tabs).toHaveLength(0)
    for (const undo of off) if (typeof undo === 'function') (undo as () => void)()
  })

  it('shows the whole graph when the only branch it showed is gone', async () => {
    useApp.setState((s) => ({ tabs: s.tabs.map((t) => ({ ...t, refs: null, soloRef: 'refs/heads/gone' })) }))
    await useApp.getState().refresh('/a')
    await useApp.getState().refresh('/a')
    expect(useApp.getState().tabs[0]).toMatchObject({ error: null, soloRef: null })
  })
})
