import { expect, it } from 'vitest'
import menu from '../../../../main/index.ts?raw'
import { COMMANDS, getCommand } from '@renderer/commands'
import { findShortcuts, shortcutGroups } from './shortcuts'

const rowsOf = (desktop: boolean) => shortcutGroups(desktop).flatMap((g) => g.rows)

it('lists every shortcut once, the three views of a tab first', () => {
  const listed = rowsOf(true).map((r) => r.label)
  for (const c of COMMANDS) if (c.shortcut) expect(listed.filter((l) => l === c.label), c.id).toHaveLength(1)
  expect(listed.slice(0, 3)).toEqual(['Show the Terminal', 'Show the Graph', 'Show the Files'])
  const keys = COMMANDS.flatMap((c) => c.shortcut ?? [])
  expect(new Set(keys).size).toBe(keys.length)
})

it('lists in a browser only what works there', () => {
  const listed = rowsOf(false).map((r) => r.label)
  expect(listed).toContain('Create Branch…')
  expect(listed).not.toContain('Show the Terminal')
  expect(listed).not.toContain('New Terminal')
})

it('knows every shortcut the native menu has', () => {
  const items = [...menu.matchAll(/item\([^\n]*?'([a-z][a-z-]+)', 'CmdOrCtrl\+([^']+)'\)/g)]
  expect(items.length).toBeGreaterThan(20)
  for (const [, id, keys] of items) expect(getCommand(id)?.shortcut, id).toBe(`Mod+${keys}`)
  const views = [...menu.matchAll(/'(view-\w+)', isMac \? 'Cmd\+(Alt\+\d)' : '(Alt\+\d)'/g)]
  expect(views).toHaveLength(3)
  for (const [, id, mac, other] of views) expect([`Mod+${mac}`, other], id).toContain(getCommand(id)?.shortcut)
})

it('finds a shortcut by any of its words, whatever their case or accents', () => {
  const found = (q: string) => findShortcuts(shortcutGroups(true), q).flatMap((g) => g.rows.map((r) => r.label))
  expect(found('the graph SHOW')).toContain('Show the Graph')
  expect(found('términal split')).toContain('Split Terminal Right')
  expect(found('nothing like it')).toEqual([])
})
