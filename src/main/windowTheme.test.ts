import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { followTheme, windowBackground } from './windowTheme'

const css = readFileSync(join(__dirname, '../renderer/src/styles/theme.css'), 'utf8')
const backgroundOf = (theme: string) => new RegExp(`\\[data-theme='${theme}'\\][^}]*--bg-0: (#[0-9a-f]{6})`).exec(css)?.[1]

describe('windowBackground', () => {
  it('is the background of each theme', () => {
    expect(windowBackground(true)).toBe(backgroundOf('dark'))
    expect(windowBackground(false)).toBe(backgroundOf('light'))
  })
})

describe('followTheme', () => {
  const setup = (destroyed = false) => {
    let updated = () => {}
    const native = { themeSource: 'system' as 'system' | 'light' | 'dark', shouldUseDarkColors: true, on: (_: 'updated', listener: () => void) => (updated = listener) }
    const win = { isDestroyed: () => destroyed, setBackgroundColor: vi.fn() }
    return { native, win, setTheme: followTheme(native, () => win), fire: () => updated() }
  }

  it('hands the setting to the system and repaints the window when its colours change', () => {
    const { native, win, setTheme, fire } = setup()
    setTheme('light')
    expect(native.themeSource).toBe('light')
    native.shouldUseDarkColors = false
    fire()
    expect(win.setBackgroundColor).toHaveBeenCalledWith(windowBackground(false))
  })

  it('leaves a closed window alone', () => {
    const { win, fire } = setup(true)
    fire()
    expect(win.setBackgroundColor).not.toHaveBeenCalled()
  })
})
