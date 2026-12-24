import type { MenuCommand } from './types'

type Keys = string | { mac?: string; other?: string }

/** The only place a command's keys are written: the native menu, the page and the shortcuts sheet all read them here. */
const KEYS = {
  'open-repo': 'Mod+O',
  'close-tab': 'Mod+W',
  // Elsewhere Ctrl+Shift+T opens a terminal.
  'reopen-tab': { mac: 'Mod+Shift+T' },
  'new-draft': 'Mod+N',
  'next-tab': 'Ctrl+Tab',
  'prev-tab': 'Ctrl+Shift+Tab',
  settings: 'Mod+,',
  shortcuts: '?',
  'command-palette': 'Mod+P',
  'search-commits': 'Mod+F',
  fetch: 'Mod+Shift+F',
  pull: 'Mod+Shift+Down',
  push: 'Mod+Shift+Up',
  'pull-requests': 'Mod+Shift+R',
  'create-branch': 'Mod+B',
  stash: 'Mod+Shift+S',
  'pop-stash': 'Mod+Alt+S',
  'stage-all': 'Mod+Shift+A',
  undo: 'Mod+Z',
  redo: 'Mod+Shift+Z',
  refresh: 'Mod+R',
  'focus-branch-filter': 'Mod+Alt+F',
  'show-files': 'Mod+Shift+E',
  'toggle-left-panel': 'Mod+J',
  'toggle-right-panel': 'Mod+K',
  'toggle-focus': 'Mod+.',
  'zoom-in': 'Mod+=',
  'zoom-out': 'Mod+-',
  'zoom-reset': 'Mod+0',
  'open-in-finder': 'Mod+Alt+R',
  'toggle-terminal': 'Mod+E',
  // Elsewhere Ctrl+Alt is AltGr, which types characters on many keyboards.
  'view-terminal': { mac: 'Mod+Alt+1', other: 'Alt+1' },
  'view-graph': { mac: 'Mod+Alt+2', other: 'Alt+2' },
  'view-files': { mac: 'Mod+Alt+3', other: 'Alt+3' },
  'show-agents': { mac: 'Mod+Alt+4', other: 'Alt+4' },
  'next-agent': 'Mod+Shift+J',
  'terminal-new': { mac: 'Mod+T', other: 'Ctrl+Shift+T' },
  'terminal-split-right': { mac: 'Mod+D', other: 'Ctrl+Shift+D' },
  'terminal-split-down': { mac: 'Mod+Shift+D' },
  'terminal-zoom': { mac: 'Mod+Shift+Enter', other: 'Ctrl+Shift+Enter' },
  'terminal-equalize': { mac: 'Ctrl+Mod+=' },
  'terminal-next-pane': { mac: 'Mod+]' },
  'terminal-prev-pane': { mac: 'Mod+[' },
  'terminal-next-tab': { mac: 'Mod+Shift+]' },
  'terminal-prev-tab': { mac: 'Mod+Shift+[' },
  // Elsewhere pull and push have the same keys: with the keyboard in a terminal they are the terminal's.
  'terminal-prev-command': { mac: 'Mod+Up', other: 'Ctrl+Shift+Up' },
  'terminal-next-command': { mac: 'Mod+Down', other: 'Ctrl+Shift+Down' }
} satisfies Partial<Record<MenuCommand | 'shortcuts' | 'terminal-prev-command' | 'terminal-next-command', Keys>>

/** macOS: it works in every app, so not ⌃⌘A, which is Mail's Archive and the Finder's Make Alias. */
export const FROM_ANY_APP = 'Ctrl+Alt+Mod+A'

/** Not the menu's: the system's own Edit items have undo and redo, and the page the others. */
const PAGE_ONLY = new Set(['undo', 'redo', 'shortcuts', 'terminal-prev-command', 'terminal-next-command'])

export const SHORTCUT_IDS = Object.keys(KEYS)

export function shortcutFor(id: string, mac: boolean): string | undefined {
  const keys = (KEYS as Record<string, Keys>)[id]
  return typeof keys === 'string' ? keys : keys?.[mac ? 'mac' : 'other']
}

export function acceleratorFor(id: string, mac: boolean): string | undefined {
  if (PAGE_ONLY.has(id)) return undefined
  return shortcutFor(id, mac)?.replace('Mod', mac ? 'Cmd' : 'Ctrl')
}

export interface PageKey {
  key: string
  mod: boolean
  shift: boolean
  alt: boolean
}

const PAGE_KEYS: Record<string, string> = { Down: 'ArrowDown', Up: 'ArrowUp' }

/** As a keydown says it (a letter in lower case). */
export function pageKeyFor(id: string, mac: boolean): PageKey | null {
  const parts = shortcutFor(id, mac)?.split('+')
  const last = parts?.pop()
  if (!parts || !last) return null
  return { key: PAGE_KEYS[last] ?? (last.length === 1 ? last.toLowerCase() : last), mod: parts.includes('Mod'), shift: parts.includes('Shift'), alt: parts.includes('Alt') }
}
