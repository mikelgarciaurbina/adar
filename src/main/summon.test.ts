import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const el = vi.hoisted(() => ({ keys: new Map<string, () => void>(), hide: vi.fn(), taken: false, asked: 0 }))
vi.mock('electron', () => ({
  app: { hide: el.hide },
  globalShortcut: { register: (k: string, press: () => void) => (el.asked++, !el.taken && !!el.keys.set(k, press)), unregister: (k: string) => void el.keys.delete(k) }
}))

import { followSummon, type SummonDeps } from './summon'

const KEYS = 'Ctrl+Alt+Cmd+A'
const platform = process.platform
const on = (value: string) => Object.defineProperty(process, 'platform', { value })
const windowThat = (focused: boolean) => ({ isFocused: () => focused }) as unknown as ReturnType<SummonDeps['window']>

beforeEach(() => {
  el.keys.clear()
  el.hide.mockClear()
  Object.assign(el, { taken: false, asked: 0 })
  on('darwin')
})
afterEach(() => on(platform))

it('shows Adar from any app, with its window closed too, and hides it only while it has the keyboard', () => {
  const show = vi.fn()
  let window = windowThat(false)
  followSummon({ window: () => window, show })({ globalShortcut: true })
  const press = el.keys.get(KEYS)!
  press()
  window = null
  press()
  expect([show.mock.calls.length, el.hide.mock.calls.length]).toEqual([2, 0])
  window = windowThat(true)
  press()
  expect([show.mock.calls.length, el.hide.mock.calls.length]).toEqual([2, 1])
})

it('takes the keys while the setting is on, on macOS only', () => {
  const follow = followSummon({ window: () => null, show: () => undefined })
  follow({ globalShortcut: true })
  expect([...el.keys.keys()]).toEqual([KEYS])
  follow({ globalShortcut: false })
  expect(el.keys.size).toBe(0)
  on('win32')
  follow({ globalShortcut: true })
  expect(el.keys.size).toBe(0)
})

it('asks for the keys again after a refusal, and never twice once it has them', () => {
  const follow = followSummon({ window: () => null, show: () => undefined })
  el.taken = true
  follow({ globalShortcut: true })
  el.taken = false
  for (let i = 0; i < 3; i++) follow({ globalShortcut: true })
  expect([el.asked, el.keys.size]).toEqual([2, 1])
})
