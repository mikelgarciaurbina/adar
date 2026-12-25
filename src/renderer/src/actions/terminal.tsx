// Terminals, user-level actions: what a project's tab shows (graph, both, terminal), the terminal commands of the
// menu and the palette (they act on the terminals of the tab in front), and showing the terminal a notification
// was about.

import type { TerminalViewMode } from '@shared/terminal'
import { groupOwner, isGroupOwner, terminalViewOf } from '@shared/terminal'
import { isElectron } from '@renderer/api/client'
import { toast } from '@renderer/components/common/toast'
import type { Direction } from '@renderer/components/terminal/layout'
import {
  clearTerminal,
  closeTerminal,
  currentTerminal,
  cwdOf,
  ensureTerminal,
  equalizeSplits,
  FIND_EVENT,
  focusTerminal,
  keyboardWhenOpen,
  moveFocus,
  openTerminal,
  resizeSplit,
  splitFocused,
  stepCommand,
  stepTermTab,
  toggleZoom,
  useTerminals,
  workspaceOf
} from '@renderer/components/terminal/terminalStore'
import { AGENTS_VIEW, useApp } from '@renderer/store/appStore'

/** Terminals exist in the desktop app only (a shell behind the browser bridge would be a remote shell). */
export const terminalsAvailable = isElectron

export function viewOf(path: string): TerminalViewMode {
  return terminalsAvailable ? terminalViewOf(useApp.getState().settings.terminalViews, path) : 'graph'
}

export function setTerminalView(path: string, view: TerminalViewMode): void {
  if (!terminalsAvailable) return
  const s = useApp.getState()
  if (viewOf(path) === view) return
  void s.updateSettings({ terminalViews: { ...s.settings.terminalViews, [path]: view } })
  if (view !== 'graph') focusTerminalSoon(path)
}

/** Give the keyboard to the owner's terminal once its view is on the page, or to the one that starts there. */
export function focusTerminalSoon(owner: string): void {
  setTimeout(() => {
    const id = currentTerminal(owner)
    if (id) focusTerminal(id)
    else keyboardWhenOpen(owner)
  }, 60)
}

/**
 * The owner whose terminals a command acts on: the group whose view is in front, else the active tab when its
 * terminals are showing (null while only the graph is).
 */
export function terminalOwner(): string | null {
  const s = useApp.getState()
  if (s.groupView === AGENTS_VIEW) return null
  if (s.groupView) return s.groupView
  const path = s.activePath
  return path && viewOf(path) !== 'graph' ? path : null
}

/** Is the keyboard in a terminal? Shortcuts shared with the git side then mean the terminal's. */
export function terminalHasKeyboard(): boolean {
  return !!useTerminals.getState().focus
}

/** Graph ↔ terminal, from anywhere (⌘E): the terminal alone, or back to what was there. */
export function toggleTerminal(): void {
  const path = useApp.getState().activePath
  if (!path) return
  setTerminalView(path, viewOf(path) === 'terminal' ? 'graph' : 'terminal')
}

/** A terminal command needs a terminal view: show the active tab's when only its graph is in front. */
function ownerOrShow(): string | null {
  const owner = terminalOwner()
  if (owner) return owner
  const path = useApp.getState().activePath
  if (!path || !terminalsAvailable) return null
  setTerminalView(path, 'both')
  return path
}

export function newTerminal(launcher?: string): void {
  const owner = ownerOrShow()
  if (owner) void openTerminal(owner, cwdOf(owner), { launcher })
}

export function splitTerminal(dir: 'row' | 'column'): void {
  const owner = ownerOrShow()
  if (!owner) return
  if (!workspaceOf(owner).tabs.length) return void ensureTerminal(owner, cwdOf(owner))
  void splitFocused(owner, cwdOf(owner), dir)
}

/** Among terminals (a tab's Terminal view, a group's view) ⌘W never closes the project, whatever has the keyboard. */
export function closeIsTerminals(): boolean {
  if (terminalHasKeyboard()) return true
  const owner = terminalOwner()
  if (!owner) return false
  return isGroupOwner(owner) || viewOf(owner) === 'terminal'
}

/** With no pane left or none there, their view closes instead: one more ⌘W is then the tab's. */
export async function closeFocusedTerminal(): Promise<void> {
  const owner = terminalOwner()
  const id = currentTerminal(owner)
  // Kept when the user said no to stopping what runs there.
  if (id && !(await closeTerminal(id))) return
  if (owner && !workspaceOf(owner).tabs.length) leaveTerminals(owner)
}

/** An owner's terminals are no longer what shows: its tab's graph is, or the tab behind a group's view. */
export function leaveTerminals(owner: string): void {
  if (!isGroupOwner(owner)) return setTerminalView(owner, 'graph')
  const s = useApp.getState()
  if (s.groupView === owner) s.setGroupView(null)
}

export function clearFocusedTerminal(): void {
  const id = currentTerminal(terminalOwner())
  if (id) clearTerminal(id)
}

export function stepFocusedCommand(dir: 1 | -1): void {
  const id = currentTerminal(terminalOwner())
  if (!id) return
  focusTerminal(id)
  if (!stepCommand(id, dir)) toast.info('Adar knows where each command starts in zsh, once one has run')
}

export function findInTerminal(): void {
  const owner = terminalOwner()
  if (owner) window.dispatchEvent(new CustomEvent(FIND_EVENT, { detail: owner }))
}

export function zoomTerminal(): void {
  const owner = terminalOwner()
  if (owner) toggleZoom(owner)
}

export function equalizeTerminals(): void {
  const owner = terminalOwner()
  if (owner) equalizeSplits(owner)
}

export function focusPane(to: Direction | 1 | -1): void {
  const owner = terminalOwner()
  if (owner) moveFocus(owner, to)
}

export function resizePane(dir: Direction): void {
  const owner = terminalOwner()
  if (owner) resizeSplit(owner, dir)
}

export function stepTerminalTab(step: 1 | -1): void {
  const owner = terminalOwner()
  if (owner) stepTermTab(owner, step)
}

/** A terminal notification was clicked: bring its owner's terminals to the front, with that terminal focused. */
export function showTerminal(owner: string, id: string): void {
  const s = useApp.getState()
  if (isGroupOwner(owner)) {
    if (!s.settings.tabGroups.some((g) => groupOwner(g.id) === owner)) return
    s.setGroupView(owner)
  } else {
    if (!s.tabs.some((t) => t.path === owner)) return
    s.setGroupView(null)
    s.setActive(owner)
    if (viewOf(owner) === 'graph') setTerminalView(owner, 'terminal')
  }
  setTimeout(() => focusTerminal(id), 80)
}
