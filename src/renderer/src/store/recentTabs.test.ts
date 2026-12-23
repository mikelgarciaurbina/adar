import { beforeEach, expect, it, vi } from 'vitest'

const listeners = vi.hoisted(() => new Map<string, (e: unknown) => void>())
vi.stubGlobal('window', { location: { hash: '' }, addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn), removeEventListener: () => undefined })
let dialog: object | null = null
vi.stubGlobal('document', { querySelector: () => dialog })
vi.mock('@renderer/api/client', async (original) => ({ ...(await original<typeof import('@renderer/api/client')>()), api: new Proxy({}, { get: () => async () => undefined }) }))

const { useApp } = await import('./appStore')
const { byUse, stepProject, switcherKeys, useSwitcher } = await import('./recentTabs')
type RepoTab = ReturnType<typeof useApp.getState>['tabs'][number]

const front = () => useApp.getState().activePath
const press = (key: string, held: { ctrlKey?: boolean; shiftKey?: boolean } = {}) => listeners.get('keydown')!({ key, ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, preventDefault() {}, stopPropagation() {}, ...held })
const release = () => listeners.get('keyup')!({ key: 'Control' })

switcherKeys()

beforeEach(() => {
  listeners.get('blur')!({})
  useApp.setState({ tabs: ['/a', '/b', '/c'].map((path) => ({ path, name: path }) as RepoTab), activePath: null, groupView: null })
  for (const p of ['/c', '/b', '/a']) useApp.setState({ activePath: p })
})

it('lists the projects used last first, and the ones never used after them in tab order', () => {
  expect(byUse(['/a', '/b', '/c', '/d'], ['/c', '/gone', '/a'])).toEqual(['/c', '/a', '/b', '/d'])
})

it('goes back and forth between two projects with one press', () => {
  press('Tab', { ctrlKey: true })
  release()
  expect(front()).toBe('/b')
  press('Tab', { ctrlKey: true })
  release()
  expect(front()).toBe('/a')
})

it('goes further while ⌃ is held, and moves only when it is let go', () => {
  press('Tab', { ctrlKey: true })
  press('Tab', { ctrlKey: true })
  expect(front()).toBe('/a')
  expect(useSwitcher.getState()).toEqual({ paths: ['/a', '/b', '/c'], index: 2 })
  release()
  expect(front()).toBe('/c')
  press('Tab', { ctrlKey: true, shiftKey: true })
  expect(useSwitcher.getState().index).toBe(2)
  press('Escape', { ctrlKey: true })
  release()
  expect(front()).toBe('/c')
})

it('switches at once when it is chosen in the menu, with no key held', () => {
  stepProject(1)
  expect(useSwitcher.getState().paths).toBeNull()
  expect(front()).toBe('/b')
})

it('shows the project behind the agents first', () => {
  useApp.setState({ groupView: 'agents' })
  stepProject(1)
  expect([front(), useApp.getState().groupView]).toEqual(['/a', null])
})

it('stays where it is behind a dialog, however it is asked', () => {
  dialog = {}
  press('Tab', { ctrlKey: true })
  stepProject(1)
  dialog = null
  expect(useSwitcher.getState().paths).toBeNull()
  release()
  expect(front()).toBe('/a')
})
