import { app, globalShortcut, type BrowserWindow } from 'electron'
import { FROM_ANY_APP } from '@shared/shortcuts'
import type { AppSettings } from '@shared/types'

export interface SummonDeps {
  window: () => BrowserWindow | null
  show: () => void
}

/** Hides Adar only while its window has the keyboard: in sight without it, it is being called. */
export function followSummon({ window, show }: SummonDeps): (settings: Pick<AppSettings, 'globalShortcut'>) => void {
  let on = false
  const press = () => {
    if (window()?.isFocused()) app.hide()
    else show()
  }
  return ({ globalShortcut: wanted }) => {
    if (process.platform !== 'darwin' || wanted === on) return
    if (wanted) on = globalShortcut.register(FROM_ANY_APP.replace('Mod', 'Cmd'), press)
    else {
      globalShortcut.unregister(FROM_ANY_APP.replace('Mod', 'Cmd'))
      on = false
    }
  }
}
