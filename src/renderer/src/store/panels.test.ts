import { beforeEach, describe, expect, it, vi } from 'vitest'

const saved = vi.hoisted(() => [] as unknown[])
vi.mock('@renderer/api/client', () => ({
  api: { setSettings: async (patch: unknown) => (saved.push(patch), patch), updateSettings: async (patch: unknown) => (saved.push(patch), patch) },
  setZoom: () => undefined,
  onAdarEvent: () => () => undefined
}))

import { useApp, type CenterView, type RepoTab } from './appStore'
import { leftShown, rightShown } from './panels'

const at = (center: CenterView) => useApp.setState({ tabs: [{ path: '/r', center } as RepoTab], activePath: '/r' })
const shown = () => rightShown(useApp.getState(), useApp.getState().tabs[0].center.kind)

describe('the right panel', () => {
  beforeEach(() => useApp.setState((s) => ({ leftCollapsed: false, narrow: false, leftOverNarrow: false, groupView: null, rightCollapsed: false, asidePanel: false, focus: null, settings: { ...s.settings, filesPanel: false } })))

  it('folds in a history, a blame and the reflog, and is back on leaving them', () => {
    for (const view of [{ kind: 'history', path: 'a' }, { kind: 'blame', path: 'a' }, { kind: 'reflog', mode: 'lost' }] as CenterView[]) {
      at(view)
      expect(shown()).toBe(false)
    }
    at({ kind: 'graph' })
    expect(shown()).toBe(true)
  })

  it('starts closed in Files, where it is remembered apart', () => {
    at({ kind: 'files' })
    expect(shown()).toBe(false)
    useApp.getState().toggleRight()
    expect(shown()).toBe(true)
    expect(useApp.getState().settings.filesPanel).toBe(true)
    at({ kind: 'graph' })
    useApp.getState().toggleRight()
    at({ kind: 'files' })
    expect(shown()).toBe(true)
  })

  it('is shown on demand wherever the tab is, once', () => {
    at({ kind: 'history', path: 'a' })
    useApp.getState().showRight()
    useApp.getState().showRight()
    expect(shown()).toBe(true)
    expect(useApp.getState().rightCollapsed).toBe(false)
  })

  it('is not folded by asking for it from a view that has none', () => {
    at({ kind: 'inbox' } as CenterView)
    useApp.getState().showRight()
    at({ kind: 'graph' })
    expect(shown()).toBe(true)
  })

  it('stays away in focus mode, and is given back by it', () => {
    at({ kind: 'files' })
    useApp.getState().toggleRight()
    useApp.getState().toggleFocus()
    expect(shown()).toBe(false)
    useApp.getState().toggleRight()
    expect(shown()).toBe(true)
    expect(useApp.getState().focus).toBeNull()
  })
})

describe('the left panel', () => {
  const left = () => leftShown(useApp.getState(), useApp.getState().tabs[0].center.kind)
  beforeEach(() => {
    useApp.setState({ leftCollapsed: false, narrow: false, leftOverNarrow: false, rightCollapsed: false, focus: null, groupView: null })
    at({ kind: 'graph' })
  })

  it('folds in a narrow window and is back in a wide one', () => {
    expect(left()).toBe(true)
    useApp.getState().setNarrow(true)
    expect(left()).toBe(false)
    useApp.getState().setNarrow(false)
    expect(left()).toBe(true)
  })

  it('opens in a narrow window with one toggle, and folds again the next time', () => {
    useApp.getState().setNarrow(true)
    useApp.getState().toggleLeft()
    expect(left()).toBe(true)
    useApp.getState().setNarrow(false)
    useApp.getState().setNarrow(true)
    expect(left()).toBe(false)
  })

  it('is back in a wide window after being opened and folded again in a narrow one', () => {
    useApp.getState().setNarrow(true)
    useApp.getState().toggleLeft()
    useApp.getState().toggleLeft()
    expect(left()).toBe(false)
    useApp.getState().setNarrow(false)
    expect(left()).toBe(true)
  })

  it('stays folded on the graph after the tree of Files was hidden and shown', () => {
    useApp.getState().setNarrow(true)
    at({ kind: 'files' })
    useApp.getState().toggleLeft()
    useApp.getState().toggleLeft()
    at({ kind: 'graph' })
    expect(left()).toBe(false)
  })

  it('stays closed in a wide window when the user closed it', () => {
    useApp.getState().toggleLeft()
    useApp.getState().setNarrow(true)
    useApp.getState().setNarrow(false)
    expect(left()).toBe(false)
  })

  it('leaves the tree of Files where it is', () => {
    at({ kind: 'files' })
    useApp.getState().setNarrow(true)
    expect(useApp.getState().leftCollapsed).toBe(false)
    useApp.getState().toggleLeft()
    expect(useApp.getState().leftCollapsed).toBe(true)
  })

  it('leaves focus mode with one press when nothing else was hidden by it', () => {
    useApp.getState().setNarrow(true)
    useApp.setState({ rightCollapsed: true })
    useApp.getState().toggleFocus()
    expect(shown()).toBe(true)
  })
})
