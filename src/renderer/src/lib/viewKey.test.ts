import { expect, it } from 'vitest'
import { viewKey } from './keys'

const press = (code: string, mac: boolean, mods: Partial<KeyboardEvent> = {}) => viewKey({ code, altKey: true, ctrlKey: false, shiftKey: false, metaKey: mac, ...mods }, mac)

it.each([true, false])('shows a view of the tab with its key (macOS: %s)', (mac) => {
  expect(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyB'].map((c) => press(c, mac))).toEqual(['view-terminal', 'view-graph', 'view-files', null, null])
})

it('leaves AltGr, plain digits and a bare Option to what has the keyboard', () => {
  expect(press('Digit1', false, { ctrlKey: true })).toBeNull()
  expect(press('Digit1', false, { altKey: false })).toBeNull()
  expect(press('Digit1', true, { metaKey: false })).toBeNull()
})
