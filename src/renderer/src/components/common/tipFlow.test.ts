import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { tipFlow } from './tipFlow'

const seen: (string | null)[] = []
let there = true
const make = () =>
  tipFlow<string>({
    show: (el, _by, again) => {
      if (there && !again) seen.push(el)
      return there
    },
    hide: () => void seen.push(null)
  })

beforeEach(() => {
  vi.useFakeTimers()
  seen.length = 0
  there = true
})
afterEach(() => void vi.useRealTimers())

it('waits for the first and not for the next', () => {
  const f = make()
  f.move('a')
  vi.advanceTimersByTime(399)
  expect(seen).toEqual([])
  vi.advanceTimersByTime(1)
  f.move('b')
  expect(seen).toEqual(['a', null, 'b'])
  f.move(null)
  vi.advanceTimersByTime(301)
  f.move('c')
  expect(seen).toEqual(['a', null, 'b', null])
})

it('stays away after a click until the pointer goes elsewhere, though the focus moves', () => {
  const f = make()
  f.move('a')
  vi.advanceTimersByTime(500)
  f.dismiss()
  f.unfocus()
  f.move('a')
  vi.advanceTimersByTime(2000)
  expect(seen).toEqual(['a', null])
})

it('goes, or never comes, when what holds it scrolls', () => {
  const f = make()
  f.move('a')
  vi.advanceTimersByTime(100)
  f.scrolled(() => false)
  f.scrolled((el) => el === 'a')
  vi.advanceTimersByTime(2000)
  expect(seen).toEqual([])
})

it('shows on focus what the pointer rests on', () => {
  const f = make()
  f.move('a')
  f.dismiss()
  f.focus('a')
  vi.advanceTimersByTime(400)
  f.unfocus()
  expect(seen).toEqual(['a', null])
})

it('goes with its element, and after a while', () => {
  const f = make()
  f.move('a')
  vi.advanceTimersByTime(500)
  there = false
  vi.advanceTimersByTime(200)
  expect(seen).toEqual(['a', null])
  there = true
  f.move('b')
  vi.advanceTimersByTime(12_000)
  expect(seen).toEqual(['a', null, 'b', null])
})
