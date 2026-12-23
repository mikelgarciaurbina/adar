import { beforeEach, expect, it, vi } from 'vitest'

vi.stubGlobal('window', globalThis)
vi.stubGlobal('self', globalThis)
vi.stubGlobal('location', { hash: '', search: '', origin: '' })
vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 0))
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
vi.stubGlobal('document', { querySelector: () => null, documentElement: {}, createElement: () => ({ className: '', addEventListener() {}, remove() {}, querySelector: () => null }), hasFocus: () => false, visibilityState: 'hidden' })

const api = vi.hoisted(() => ({
  terminalOpen: vi.fn(),
  terminalAttach: vi.fn(),
  terminalList: vi.fn(async () => []),
  terminalWrite: vi.fn(async () => undefined),
  terminalPut: vi.fn(async () => 'put'),
  terminalAck: vi.fn(async () => undefined),
  terminalSeen: vi.fn(async () => undefined),
  terminalResize: vi.fn(async () => undefined)
}))
vi.mock('@renderer/api/client', async (original) => ({ ...(await original<typeof import('@renderer/api/client')>()), api, isMac: true }))
const { handleKey, openTerminal, putInto, stepCommand, termOf, useTerminals } = await import('./terminalStore')

const OSC = (s: string) => `\x1b]7717;adar;${s}\x07`
const RUN = (c: string) => `$ ${c}\r\n${OSC(`command;${c}`)}out ${c}\r\n${OSC('prompt;0')}`
const say = (text: string) => new Promise<void>((done) => termOf('t1')!.write(text, done))
const press = (key: string, more = {}) => handleKey('t1', { type: 'keydown', key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault() {}, stopPropagation() {}, ...more } as unknown as KeyboardEvent)
const chosen = () => useTerminals.getState().command?.at.text

beforeEach(async () => {
  useTerminals.setState({ command: null })
  if (termOf('t1')) return
  const info = { id: 't1', owner: '/p', cwd: '/p', launcher: 'shell', name: '', process: 'zsh', title: '', command: '', busy: false, state: null, message: '', reminders: [], startedAt: 0 }
  api.terminalOpen.mockResolvedValue(info)
  api.terminalAttach.mockResolvedValue({ info, replay: '' })
  await openTerminal('/p', '/p')
  await say(OSC('prompt;0') + RUN('a') + RUN('b'))
})

it('goes from one command to another with ⌘ and the arrows, and Esc leaves it', () => {
  expect(press('ArrowUp', { metaKey: true })).toBe(true)
  expect(chosen()).toBe('b')
  press('ArrowUp', { metaKey: true })
  expect(chosen()).toBe('a')
  expect(press('Escape')).toBe(true)
  expect(chosen()).toBeUndefined()
  expect(press('Escape')).toBe(false)
})

it('takes neither key from a program that has the whole screen', async () => {
  stepCommand('t1', -1)
  await say('\x1b[?1049h')
  expect(press('Escape')).toBe(false)
  expect(press('ArrowUp', { metaKey: true })).toBe(false)
  await say('\x1b[?1049l')
})

it('leaves the command once something is typed', () => {
  stepCommand('t1', -1)
  expect(chosen()).toBe('b')
  termOf('t1')!.input('l')
  expect(chosen()).toBeUndefined()
})

it('says to the terminal whether its program takes a paste', async () => {
  await putInto('t1', 'x')
  await say('\x1b[?2004h')
  await putInto('t1', 'x')
  expect(api.terminalPut.mock.calls).toEqual([['t1', 'x', false], ['t1', 'x', true]])
})
