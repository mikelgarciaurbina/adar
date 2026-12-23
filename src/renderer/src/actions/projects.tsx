import { isElectron } from '@renderer/api/client'
import { useApp } from '@renderer/store/appStore'
import { openRepoDialog } from './git'

const store = () => useApp.getState()

export function chooseFolder(): void {
  if (isElectron) void openRepoDialog()
  else store().openModal({ kind: 'open' })
}

export function openProjects(): void {
  if (store().paletteOpen !== 'projects') return store().setPaletteOpen('projects')
  store().setPaletteOpen(false)
  chooseFolder()
}
