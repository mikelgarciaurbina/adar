import { expect, it } from 'vitest'
import { placeTip, repeats, tipParts } from './tip'

it('tells a name from its shortcut and its detail', () => {
  expect(tipParts('Settings (⌘,)')).toEqual({ text: 'Settings', keys: '⌘,' })
  expect(tipParts('Close pane (Ctrl+Shift+W)')).toEqual({ text: 'Close pane', keys: 'Ctrl+Shift+W' })
  expect(tipParts('Pull (rebase) (⇧⌘↓)\n2 commits behind')).toEqual({ text: 'Pull (rebase)', keys: '⇧⌘↓', detail: '2 commits behind' })
  expect(tipParts('Close (Esc)')).toEqual({ text: 'Close', keys: 'Esc' })
  expect(tipParts('Fix the parser (A)')).toEqual({ text: 'Fix the parser (A)' })
  expect(tipParts('x'.repeat(9000)).text).toHaveLength(2000)
  expect(tipParts('Fetch (all remotes)')).toEqual({ text: 'Fetch (all remotes)' })
  expect(tipParts('A subject\n\nIts body\nin lines')).toEqual({ text: 'A subject', detail: 'Its body\nin lines' })
})

it('knows a tip that says nothing new', () => {
  expect(repeats('src/a.ts', 'M src/ a.ts +3')).toBe(true)
  expect(repeats('src/a.ts', 'M a.ts')).toBe(false)
  expect(repeats('Save (⌘S)', 'Save')).toBe(false)
})

it('stays inside the window', () => {
  const win = { width: 800, height: 600 }
  const tip = { width: 100, height: 30 }
  const at = (left: number, top: number) => ({ left, top, bottom: top + 20, width: 20 })
  expect(placeTip(at(400, 100), tip, win)).toEqual({ x: 360, y: 126 })
  expect(placeTip(at(780, 100), tip, win).x).toBe(692)
  expect(placeTip(at(0, 100), tip, win).x).toBe(8)
  expect(placeTip(at(400, 570), tip, win).y).toBe(534)
  expect(placeTip({ left: 0, top: 10, bottom: 590, width: 800 }, tip, win).y).toBe(562)
})
