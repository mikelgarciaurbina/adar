import type { BrowserWindow, NativeTheme } from 'electron'
import type { ThemeSetting } from '@shared/types'

/** `--bg-0` of theme.css, which the main process cannot read: what shows behind the page as it opens or is resized. */
const BACKGROUND = { dark: '#0c0c0c', light: '#fbfaf8' }

export function windowBackground(dark: boolean): string {
  return dark ? BACKGROUND.dark : BACKGROUND.light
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
