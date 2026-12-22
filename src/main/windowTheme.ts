import type { BrowserWindow, NativeTheme } from 'electron'
import type { ThemeSetting } from '@shared/types'

/** `--chrome` of theme.css, which the main process cannot read: what shows behind the page as it opens or is resized. */
const CHROME = { dark: '#060606', light: '#dbdad8' }

export function windowBackground(dark: boolean): string {
  return dark ? CHROME.dark : CHROME.light
}

export function followTheme(
  native: Pick<NativeTheme, 'themeSource' | 'shouldUseDarkColors'> & { on(event: 'updated', listener: () => void): unknown },
  getWindow: () => Pick<BrowserWindow, 'isDestroyed' | 'setBackgroundColor'> | null
): (theme: ThemeSetting) => void {
  native.on('updated', () => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.setBackgroundColor(windowBackground(native.shouldUseDarkColors))
  })
  return (theme) => {
    native.themeSource = theme
  }
}
