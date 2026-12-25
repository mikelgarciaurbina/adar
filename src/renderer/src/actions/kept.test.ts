// What the user wrote or left running stays when something beside it goes.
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

import { loadDrafts } from '@renderer/components/editor/drafts'
import { useApp } from '@renderer/store/appStore'
import { groupOwner } from '@shared/terminal'
import { DEFAULT_SETTINGS } from '@shared/types'
import { tidyDraft } from './editor'
import { showTerminal } from './terminal'

const REPO = '/r'
const deleted = () => calls.filter(([m]) => m === 'deleteDraft').map(([, , path]) => path)

beforeEach(() => {
  calls.length = 0
  useApp.setState({ tabs: [], activePath: null, groupView: null, settings: { ...DEFAULT_SETTINGS, tabGroups: [] } })
})

it('a draft whose text could not be read yet is not one that says nothing', async () => {
  const [named, empty] = ['/drafts/named.txt', '/drafts/empty.txt']
  answers.listDrafts = () => [
    { path: named, title: 'Check the rounding', size: 0 },
    { path: empty, title: '', size: 0 }
  ]
  await loadDrafts(REPO, () => true)
  await tidyDraft(REPO, named)
  await tidyDraft(REPO, empty)
  expect(deleted()).toEqual([empty])
})

it('a terminal of a group that is gone shows no empty group', () => {
  showTerminal(groupOwner('g1'), 't1')
  expect(useApp.getState().groupView).toBeNull()
  useApp.setState((s) => ({ settings: { ...s.settings, tabGroups: [{ id: 'g1', name: 'Shop', color: 'fern', repos: [] }] as never } }))
  showTerminal(groupOwner('g1'), 't1')
  expect(useApp.getState().groupView).toBe(groupOwner('g1'))
})
