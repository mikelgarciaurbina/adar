import { api, isElectron, isMac } from '@renderer/api/client'
import { toast } from '@renderer/components/common/toast'
import { shortcutLabel } from '@renderer/lib/keys'
import { useApp } from '@renderer/store/appStore'
import { shortcutFor } from '@shared/shortcuts'
import type { PathKind } from '@shared/files'
import { openPath } from './editor'
import { openPlainFolder, openProjectAt, openRepoAt, openRepoDialog } from './git'
import { placeTab } from './groups'

const store = () => useApp.getState()
const REOPEN_MS = 6000

export function chooseFolder(): void {
  if (isElectron) void openRepoDialog()
  else store().openModal({ kind: 'open' })
}

export function openProjects(): void {
  if (store().paletteOpen !== 'projects') return store().setPaletteOpen('projects')
  store().setPaletteOpen(false)
  chooseFolder()
}

export async function closeProject(path: string): Promise<void> {
  const name = store().tabs.find((t) => t.path === path)?.name
  await store().closeTab(path)
  if (!name || store().tabs.some((t) => t.path === path)) return
  const keys = shortcutFor('reopen-tab', isMac)
  toast.info(`Closed ${name}`, { duration: REOPEN_MS, actions: [{ label: 'Reopen', hint: keys && shortcutLabel(keys), onClick: () => void reopenProject(path) }] })
}

export async function reopenProject(path = store().closed.at(-1)?.path): Promise<void> {
  const was = store().closed.find((c) => c.path === path)
  if (!was) return
  useApp.setState((s) => ({ closed: s.closed.filter((c) => c !== was) }))
  if (store().tabs.some((t) => t.path === was.path)) return store().setActive(was.path)
  const { [was.path]: _, ...views } = store().settings.terminalViews
  void store().updateSettings({ terminalViews: was.view ? { ...views, [was.path]: was.view } : views })
  if (await (was.plain ? openPlainFolder : openRepoAt)(was.path, was.index)) return
  useApp.setState((s) => ({ closed: [...s.closed.filter((c) => c.path !== was.path), was] }))
}

export async function openDropped(paths: readonly string[], groupId: string | null): Promise<void> {
  for (const path of paths) {
    const kind = await api.pathKind(path).catch((): PathKind => 'folder')
    if (kind !== 'folder') {
      await openPath(path)
      continue
    }
    const opened = await openProjectAt(path, undefined, !!groupId)
    if (typeof opened === 'string' && groupId) await placeTab(store().tabs.map((t) => t.path), opened, groupId)
  }
}
