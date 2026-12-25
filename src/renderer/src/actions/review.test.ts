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
const dialogs = vi.hoisted(() => ({ confirm: vi.fn(async (_o: { title: string; message?: unknown }) => true), choose: vi.fn(), form: vi.fn(), prompt: vi.fn(), validateRefName: () => null }))
vi.mock('@renderer/components/common/dialogs', () => dialogs)
const toasts = vi.hoisted(() => ({ success: vi.fn((_m: string) => 7), error: vi.fn(), info: vi.fn(), warning: vi.fn(), loading: vi.fn(() => 1), update: vi.fn(), dismiss: vi.fn() }))
vi.mock('@renderer/components/common/toast', () => ({ toast: toasts }))

import { usePulls } from '@renderer/components/pulls/pullStore'
import { entryKey, useReview } from '@renderer/components/review/reviewStore'
import { useApp } from '@renderer/store/appStore'
import { commentNow, headOf, keyOf, loadReview, submitReview } from './review'

const stored = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) })

const [V1, V2] = ['1', '2'].map((c) => c.repeat(40))
const REPO = '/r'
const shows = (head: string) => useReview.setState({ entries: { [entryKey(REPO, 3)]: { range: { head } } } as never })
const submitted = () => calls.filter(([m]) => m === 'pullReviewAction')

beforeEach(() => {
  vi.clearAllMocks()
  calls.length = 0
  useApp.setState({ tabs: [{ path: REPO, name: 'r', info: { remotes: [] }, center: { kind: 'graph' } }] as never })
  usePulls.setState({ repos: { [REPO]: { data: { provider: 'github', host: 'github.com', owner: 'o', name: 'r', remote: 'origin', pulls: [{ provider: 'github', number: 3, title: 't', state: 'open', headSha: V1 }] }, error: null, loading: false, at: Date.now() } } as never })
})

it('asks before comments written on another version go on lines that may have moved', async () => {
  shows(V1)
  useReview.getState().setDrafts(keyOf(REPO, 3)!, [{ path: 'src/a.ts', side: 'RIGHT', line: 10, body: 'this is wrong', commit: headOf(REPO, 3) }])
  shows(V2)
  dialogs.confirm.mockResolvedValueOnce(false)
  expect(await submitReview(REPO, 3, 'comment', '')).toBe(false)
  expect(dialogs.confirm.mock.calls[0][0].message).toMatch(/a\.ts/)
  expect(submitted()).toEqual([])
  expect(useReview.getState().drafts[keyOf(REPO, 3)!]).toHaveLength(1)
  await submitReview(REPO, 3, 'comment', '')
  expect(submitted()).toHaveLength(1)
})

it('asks nothing on the version they were written on', async () => {
  shows(V1)
  useReview.getState().setDrafts(keyOf(REPO, 3)!, [{ path: 'src/a.ts', side: 'RIGHT', line: 10, body: 'x', commit: V1 }])
  await submitReview(REPO, 3, 'comment', '')
  expect(dialogs.confirm).not.toHaveBeenCalled()
  expect(submitted()).toHaveLength(1)
})

it('says that a refresh failed where the review stays as it was', async () => {
  answers.getPullReview = () => {
    throw new Error('offline')
  }
  await loadReview(REPO, 3, { force: true })
  expect(toasts.error).not.toHaveBeenCalled()
  useReview.setState({ entries: { [entryKey(REPO, 3)]: { data: { title: 't' }, range: { head: V1 } } } as never })
  await loadReview(REPO, 3, { force: true })
  expect(toasts.error).toHaveBeenCalledTimes(1)
  expect(useReview.getState().entries[entryKey(REPO, 3)].data).toBeTruthy()
})

it('asks the same before a single comment, whose box was opened on another version', async () => {
  shows(V2)
  dialogs.confirm.mockResolvedValueOnce(false)
  expect(await commentNow(REPO, 3, { path: 'src/a.ts', side: 'RIGHT', line: 10, body: 'x', commit: V1 })).toBe(false)
  expect(submitted()).toEqual([])
})

it('keeps what is written for a review through a reload, until it is submitted', async () => {
  shows(V1)
  const pull = keyOf(REPO, 3)!
  useReview.getState().setText(pull, { event: 'approve', summary: 'Looks good' })
  useReview.getState().setText(pull, { comment: 'One more thing' })
  const saved = () => JSON.parse(stored.get('adar.reviewTexts.v1') ?? '{}')[pull]
  expect(saved()).toEqual({ event: 'approve', summary: 'Looks good', comment: 'One more thing' })
  await submitReview(REPO, 3, 'approve', 'Looks good')
  expect(saved()).toEqual({ event: 'comment', summary: '', comment: 'One more thing' })
  useReview.getState().setText(pull, { comment: '' })
  expect(saved()).toBeUndefined()
})
