import { afterEach, expect, it, vi } from 'vitest'
import { onClickOutside } from './hooks'

afterEach(() => vi.unstubAllGlobals())

it('closes a popover with a click elsewhere or in a web page, not when another app or a dialog comes to the front', () => {
  const heard = new Map<string, () => void>()
  const window = {
    addEventListener: (type: string, fn: (e: object) => void) => void heard.set(type, () => fn({ target: null })),
    removeEventListener: (type: string) => void heard.delete(type)
  }
  const document = { activeElement: { tagName: 'DIV' } }
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  const then = vi.fn()
  let inside = true
  const stop = onClickOutside(() => inside, then)
  heard.get('pointerdown')?.()
  heard.get('blur')?.()
  expect(then).not.toHaveBeenCalled()
  inside = false
  heard.get('pointerdown')?.()
  expect(then).toHaveBeenCalledTimes(1)
  document.activeElement.tagName = 'WEBVIEW'
  heard.get('blur')?.()
  expect(then).toHaveBeenCalledTimes(2)
  stop()
  expect(heard.size).toBe(0)
})
