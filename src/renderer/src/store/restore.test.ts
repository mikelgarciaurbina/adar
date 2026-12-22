import { expect, it, vi } from 'vitest'

vi.mock('@renderer/api/client', () => ({
  api: new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'getSettings') return async () => ({ openTabs: ['/a', '/b', '/a', '/link-to-b'], activeTab: '/b', tabGroups: [] })
        if (prop === 'openRepo') return async (p: string) => ({ path: p === '/link-to-b' ? '/b' : p, name: p.slice(1), head: {} })
        if (prop === 'getRecentRepos') return async () => []
        return async () => undefined
      }
    }
  ),
  setZoom: () => undefined,
  onAdarEvent: () => () => undefined
}))

import { useApp } from './appStore'

it('restores each repository once, also when init runs twice', async () => {
  await Promise.all([useApp.getState().init(), useApp.getState().init()])
  expect(useApp.getState().tabs.map((t) => t.path)).toEqual(['/a', '/b'])
  expect(useApp.getState().activePath).toBe('/b')
})
