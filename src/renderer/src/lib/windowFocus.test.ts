import { afterEach, expect, it, vi } from 'vitest'
import { setWindowFocus, userIsHere } from './windowFocus'

afterEach(() => vi.unstubAllGlobals())

it('counts a page inside the window as the window, only while the window is in front', () => {
  const at = (tagName: string, focused = false) => vi.stubGlobal('document', { hasFocus: () => focused, activeElement: { tagName } })
  at('TEXTAREA', true)
  expect(userIsHere()).toBe(true)
  at('TEXTAREA')
  expect(userIsHere()).toBe(false)
  at('WEBVIEW')
  expect(userIsHere()).toBe(true)
  setWindowFocus(false)
  expect(userIsHere()).toBe(false)
})
