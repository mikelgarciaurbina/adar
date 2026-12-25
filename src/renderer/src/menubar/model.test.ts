import { expect, it } from 'vitest'
import type { WorkingStatus } from '@shared/types'
import { fetchEach, fetchedLabel, toSync } from './model'

const status = (patch: Partial<WorkingStatus>): WorkingStatus => ({ staged: [], unstaged: [], conflicted: [], branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, ...patch })

it('offers only the projects with something to push or pull, and leaves a choice to Adar', () => {
  const statuses = {
    '/w/even': status({}),
    '/w/ahead': status({ ahead: 2 }),
    '/w/behind': status({ behind: 3 }),
    '/w/both': status({ ahead: 1, behind: 1 }),
    '/w/fix': status({ branch: 'my-fix', ahead: 1 }),
    '/w/other-name': status({ branch: 'my-fix', upstream: 'origin/next', ahead: 1 }),
    '/w/folder': status({ branch: 'feat/x', upstream: 'origin/feat/x', ahead: 1 }),
    '/w/local': status({ upstream: null, ahead: 4 }),
    '/w/detached': status({ branch: null, behind: 1 })
  }
  expect(toSync([...Object.keys(statuses), '/w/unread'], statuses).map((r) => [r.name, r.action, r.count])).toEqual([
    ['ahead', 'push', 2],
    ['behind', 'pull', 3],
    ['both', 'open', 1],
    ['fix', 'open', 1],
    ['other-name', 'open', 1],
    ['folder', 'push', 1]
  ])
})

it('tells apart two projects of one name', () => {
  const rows = toSync(['/a/api', '/b/api'], { '/a/api': status({ ahead: 1 }), '/b/api': status({ ahead: 1 }) })
  expect(rows.map((r) => r.name)).toEqual(['api — a', 'api — b'])
})

it('says when the project fetched longest ago was', () => {
  const now = 100 * 3_600_000
  expect(fetchedLabel([], now)).toBe('Not fetched yet')
  expect(fetchedLabel([now - 5_000], now)).toBe('Fetched just now')
  expect(fetchedLabel([now, now - 5 * 60_000], now)).toBe('Fetched 5 min ago')
  expect(fetchedLabel([now - 3 * 3_600_000], now)).toBe('Fetched 3 h ago')
  expect(fetchedLabel([now - 50 * 3_600_000], now)).toBe('Fetched 2 d ago')
})

it('fetches one project at a time and says which failed', async () => {
  let running = 0
  let most = 0
  const failed = await fetchEach(['/a', '/a-worktree', '/b'], async (p) => {
    most = Math.max(most, ++running)
    await Promise.resolve()
    running -= 1
    if (p === '/b') throw new Error('offline')
  })
  expect([most, failed]).toEqual([1, ['/b']])
})
