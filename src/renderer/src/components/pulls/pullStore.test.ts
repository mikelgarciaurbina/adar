import { beforeEach, expect, it, vi } from 'vitest'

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

import { useApp } from '@renderer/store/appStore'
import { DEFAULT_SETTINGS } from '@shared/types'
import { usePulls } from './pullStore'

const REPO = '/r'
const pulls = (title: string) => ({ provider: 'github', host: 'github.com', owner: 'o', name: 'r', remote: 'origin', pulls: [{ provider: 'github', number: 1, title, state: 'open' }] })
const shown = () => usePulls.getState().repos[REPO]?.data?.pulls.map((p) => p.title)
let waiting: ((v: unknown) => void)[] = []

beforeEach(() => {
  calls.length = 0
  waiting = []
  answers.getPullRequests = () => new Promise((done) => waiting.push(done))
  useApp.setState({ settings: { ...DEFAULT_SETTINGS, githubAuth: 'token' }, tabs: [{ path: REPO, name: 'r', info: { path: REPO, remotes: [{ name: 'origin', fetchUrl: 'git@github.com:o/r.git', pushUrl: 'git@github.com:o/r.git' }] } }] as never })
  usePulls.setState({ repos: {}, connection: { method: 'token', login: 'me', servers: [] } as never })
})

it('asks again after what was just done instead of taking an answer from before it', async () => {
  const before = usePulls.getState().load(REPO)
  await vi.waitFor(() => expect(waiting).toHaveLength(1))
  const after = [usePulls.getState().load(REPO, { force: true }), usePulls.getState().load(REPO, { force: true })]
  waiting[0](pulls('old'))
  await before
  await vi.waitFor(() => expect(waiting).toHaveLength(2))
  waiting[1](pulls('new'))
  await Promise.all(after)
  expect(shown()).toEqual(['new'])
  expect(waiting).toHaveLength(2)
})

it('shows nothing asked with a sign-in that is gone', async () => {
  const asked = usePulls.getState().load(REPO)
  await vi.waitFor(() => expect(waiting).toHaveLength(1))
  usePulls.getState().setConnection({ method: 'token', login: 'someone-else', servers: [] } as never)
  waiting[0](pulls('theirs'))
  await asked
  expect(shown()).toBeUndefined()
})
