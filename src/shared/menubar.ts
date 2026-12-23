// macOS menu bar extra: the antlers in the menu bar and a small panel under them with the agents in Adar's terminals
// and the open projects with something to push or pull. Main side: src/main/menuBar.ts; panel renderer:
// src/renderer/menubar.html. The panel window may only call these methods plus PANEL_API_METHODS, and only on
// repositories Adar opened. It reads what the terminals say of themselves and never writes to one.

import type { AdarApiMethod } from './api'
import type { TerminalInfo } from './terminal'

export const MENUBAR_METHODS = ['menuBarState', 'menuBarOpenInAdar', 'menuBarOpenTerminal', 'menuBarHide', 'menuBarShowMenu', 'menuBarSetHeight'] as const
export type MenuBarMethod = (typeof MENUBAR_METHODS)[number]

/** Backend methods the panel window may call: a repository's status, plus fetch, pull and push. */
export const PANEL_API_METHODS: readonly AdarApiMethod[] = ['getSettings', 'getStatus', 'fetch', 'pull', 'push']

export interface MenuBarState {
  /** Repository path → when Adar last fetched it (ms since epoch), for fetches since the app started. */
  lastFetch: Record<string, number>
  terminals: TerminalInfo[]
}

export interface MenuBarApi {
  menuBarState(): Promise<MenuBarState>
  /** Bring Adar's window to the front (opening the window if needed) and switch to `repo` when given. */
  menuBarOpenInAdar(repo: string | null): Promise<void>
  /** The same, on one of its terminals. */
  menuBarOpenTerminal(id: string): Promise<void>
  menuBarHide(): Promise<void>
  /** The panel's "…" menu: notifications, Settings…, Quit. */
  menuBarShowMenu(): Promise<void>
  /** Fit the panel window to its content. */
  menuBarSetHeight(height: number): Promise<void>
}

export const PANEL_WIDTH = 380
export const PANEL_MIN_HEIGHT = 80
export const PANEL_MAX_HEIGHT = 640
