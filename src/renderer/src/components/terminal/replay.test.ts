// With the real xterm.js: it answers what programs ask it, also when their output is only drawn again.
import { beforeEach, expect, it, vi } from 'vitest'
import type { TerminalInfo } from '@shared/terminal'
import { DEFAULT_SETTINGS } from '@shared/types'

const api = vi.hoisted(() => ({ terminalOpen: vi.fn(), terminalAttach: vi.fn(), terminalWrite: vi.fn(async () => undefined), terminalSeen: vi.fn(async () => undefined), terminalAck: vi.fn(async () => undefined) }))
vi.mock('@renderer/api/client', () => ({ api, isMac: true, isElectron: true, platform: 'darwin', newOpId: () => 'op', setZoom: () => undefined, onAdarEvent: () => () => undefined }))
vi.stubGlobal('window', globalThis)
vi.stubGlobal('self', globalThis)
vi.stubGlobal('requestAnimationFrame', () => 0)
vi.stubGlobal('CSS', { escape: (s: string) => s })
vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
vi.stubGlobal('document', { querySelector: () => null, documentElement: {}, createElement: () => ({ className: '', addEventListener() {}, remove() {} }), hasFocus: () => false, visibilityState: 'hidden' })

const { useApp } = await import('@renderer/store/appStore')
const { openTerminal, termOf } = await import('./terminalStore')

const OWNER = '/p/landing'
const info = (id: string) => ({ id, owner: OWNER, cwd: OWNER, launcher: 'shell', name: '', process: 'zsh', title: '', command: '', busy: false, state: null, message: '', reminders: [], startedAt: 0 }) as unknown as TerminalInfo
const asked = 'tui\r\n\x1b[c\x1b[6n\x1b[?2026$pbye\r\n'
const drawn = async (id: string, again: boolean) => {
  api.terminalOpen.mockResolvedValue(info(id))
  api.terminalAttach.mockResolvedValue({ info: info(id), replay: asked, again })
  await openTerminal(OWNER, OWNER)
  await vi.waitFor(() => expect(termOf(id)!.buffer.active.getLine(1)?.translateToString(true)).toBe('bye'))
}

beforeEach(() => {
  api.terminalWrite.mockClear()
  useApp.setState({ settings: { ...DEFAULT_SETTINGS } })
})

it('answers a program the first time its output is drawn', async () => {
  await drawn('t1', false)
  expect(api.terminalWrite.mock.calls.length).toBeGreaterThan(0)
})

it('types nothing at the prompt when old output is drawn again, and answers what comes after', async () => {
  await drawn('t2', true)
  expect(api.terminalWrite).not.toHaveBeenCalled()
  termOf('t2')!.write('\x1b[c')
  await vi.waitFor(() => expect(api.terminalWrite).toHaveBeenCalledWith('t2', expect.stringMatching(/c$/)))
})
