import { expect, it } from 'vitest'
import menu from '../../../../main/index.ts?raw'
import { COMMANDS, getCommand } from '@renderer/commands'
import { isMac } from '@renderer/api/client'
import { acceleratorFor, FROM_ANY_APP, pageKeyFor, shortcutFor, SHORTCUT_IDS } from '@shared/shortcuts'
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

it('takes every shortcut from one list: the commands, the native menu and the page', () => {
  const inMenu = new Set([...menu.matchAll(/item\((?:[^\n]*?), '([a-z][a-z-]+)'\)/g)].map((m) => m[1]))
  for (const id of SHORTCUT_IDS) {
    expect(getCommand(id), id).toBeDefined()
    if (acceleratorFor(id, true)) expect(inMenu, id).toContain(id)
  }
  expect(menu.match(/accelerator: '[^']+'/g)).toEqual(["accelerator: 'CmdOrCtrl+Plus'"])
  for (const c of COMMANDS) expect(c.shortcut, c.id).toBe(shortcutFor(c.id, isMac))
  expect(acceleratorFor('pull', true)).toBe('Cmd+Shift+Down')
  expect(acceleratorFor('pull', false)).toBe('Ctrl+Shift+Down')
  expect(acceleratorFor('undo', true)).toBeUndefined()
  expect(pageKeyFor('pull', true)).toEqual({ key: 'ArrowDown', mod: true, shift: true, alt: false })
})

it('gives no key two meanings, on a Mac or elsewhere', () => {
  for (const mac of [true, false]) {
    const byKeys = new Map<string, string[]>()
    for (const id of SHORTCUT_IDS) {
      const keys = shortcutFor(id, mac)?.replace('Mod', mac ? 'Cmd' : 'Ctrl')
      if (keys) byKeys.set(keys, [...(byKeys.get(keys) ?? []), id])
    }
    const twice = [...byKeys.values()].filter((ids) => ids.length > 1)
    // Those are the terminal's while it has the keyboard, and only then.
    expect(twice).toEqual(mac ? [] : [['pull', 'terminal-next-command'], ['push', 'terminal-prev-command']])
  }
})

it('lists the shortcut from any app only while it is on, and no command has its keys', () => {
  const listed = (on: boolean) => shortcutGroups(true, on).flatMap((g) => g.rows).filter((r) => r.keys.includes(FROM_ANY_APP)).length
  expect([listed(true), listed(false)]).toEqual([1, 0])
  expect(SHORTCUT_IDS.map((id) => shortcutFor(id, true))).not.toContain(FROM_ANY_APP)
})

it('finds a shortcut by any of its words, whatever their case or accents', () => {
  const found = (q: string) => findShortcuts(shortcutGroups(true), q).flatMap((g) => g.rows.map((r) => r.label))
  expect(found('the graph SHOW')).toContain('Show the Graph')
  expect(found('términal split')).toContain('Split Terminal Right')
  expect(found('nothing like it')).toEqual([])
})
