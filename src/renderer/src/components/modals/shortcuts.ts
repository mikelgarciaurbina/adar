import { isElectron, isMac } from '@renderer/api/client'
import { COMMANDS, type Command } from '@renderer/commands'
import { BINDINGS } from '@renderer/hooks/useAppEffects'
import { FROM_ANY_APP } from '@shared/shortcuts'

export interface ShortcutRow {
  label: string
  keys: string[]
}

export interface ShortcutGroup {
  title: string
  rows: ShortcutRow[]
}

const FIRST = ['view-terminal', 'view-graph', 'view-files']
const place = (c: Command) => (FIRST.indexOf(c.id) + 1 || FIRST.length + 1)

const GROUPS: Array<{ title: string; of: Array<Command['group']>; more?: ShortcutRow[] }> = [
  { title: 'What the tab shows', of: ['View'] },
  { title: 'Git', of: ['Changes', 'Branch', 'Remote', 'Stash', 'Repository'], more: [{ label: 'Commit', keys: ['Mod+Enter'] }, { label: 'Commit and push', keys: ['Mod+Alt+Enter'] }] },
  { title: 'Projects and app', of: ['App'], more: [{ label: 'Go to a tab by its place', keys: ['Mod+1…9'] }] },
  {
    title: 'Terminal',
    of: ['Terminal'],
    more: isMac
      ? [{ label: 'Clear', keys: ['Mod+K'] }, { label: 'Pane on that side', keys: ['Mod+Alt+arrow'] }]
      : [{ label: 'Copy, paste', keys: ['Ctrl+Shift+C', 'Ctrl+Shift+V'] }, { label: 'Find', keys: ['Ctrl+Shift+F'] }, { label: 'Clear', keys: ['Ctrl+Shift+K'] }, { label: 'Close pane', keys: ['Ctrl+Shift+W'] }]
  },
  {
    title: 'In a diff',
    of: [],
    more: [
      { label: 'Next, previous change', keys: ['N', 'P'] },
      { label: 'The same, from outside the diff', keys: ['Alt+Down', 'Alt+Up'] },
      { label: 'Previous, next file', keys: ['[', ']'] },
      { label: 'Whole file, or only its changes', keys: ['F'] },
      { label: 'Mark as viewed, in a review', keys: ['V'] },
      { label: 'Go back', keys: ['Esc'] }
    ]
  },
  {
    title: 'In a conflict',
    of: [],
    more: [
      { label: 'Use the left side, the right one', keys: ['A', 'B'] },
      { label: 'Next, previous conflict', keys: ['N', 'P'] },
      { label: 'Mark resolved', keys: ['Mod+S'] }
    ]
  },
  {
    title: 'In a rebase',
    of: [],
    more: [
      { label: 'Pick, reword, edit', keys: ['P', 'R', 'E'] },
      { label: 'Squash, fixup, drop', keys: ['S', 'F', 'D'] },
      { label: 'Move the commit', keys: ['Alt+Up', 'Alt+Down'] },
      { label: 'Rebase', keys: ['Mod+Enter'] }
    ]
  }
]

/** From the commands themselves, so that a new one is listed without being written here. */
export function shortcutGroups(desktop = isElectron, fromAnyApp = false): ShortcutGroup[] {
  const works = (c: Command) => desktop || ['shortcuts', 'view-graph', 'view-files'].includes(c.id) || BINDINGS.some((b) => b.command === c.id)
  return GROUPS.filter((g) => desktop || g.title !== 'Terminal').map(({ title, of, more = [] }) => ({
    title,
    rows: [...of.flatMap((g) => COMMANDS.filter((c) => c.group === g && c.shortcut && works(c)).sort((a, b) => place(a) - place(b)).map((c) => ({ label: c.label, keys: [c.shortcut!] }))), ...more, ...(fromAnyApp && title === 'Projects and app' ? [{ label: 'Show or hide Adar, from any app', keys: [FROM_ANY_APP] }] : [])]
  })).filter((g) => g.rows.length)
}

const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function findShortcuts(groups: readonly ShortcutGroup[], query: string): ShortcutGroup[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => words.every((x) => fold(`${g.title}\n${r.label}`).includes(x))) })).filter((g) => g.rows.length)
}
