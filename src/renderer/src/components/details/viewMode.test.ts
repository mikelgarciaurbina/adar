import { afterEach, describe, expect, it, vi } from 'vitest'
import { FOLDERS_FROM, FOLDERS_UNTIL, forgetView, steadyViewMode, viewModeFor } from './viewMode'

describe('how changed files are listed', () => {
  it('is by folders once there are many, unless one was chosen', () => {
    expect(viewModeFor('auto', FOLDERS_FROM - 1)).toBe('path')
    expect(viewModeFor('auto', FOLDERS_FROM)).toBe('tree')
    expect(viewModeFor('path', 96)).toBe('path')
    expect(viewModeFor('tree', 1)).toBe('tree')
  })

  it('stays by folders until few are left, each repository on its own', () => {
    const modes = [10, 11, 10, FOLDERS_UNTIL + 1, FOLDERS_UNTIL, 10].map((n) => steadyViewMode('auto', '/a', n))
    expect(modes).toEqual(['path', 'tree', 'tree', 'tree', 'path', 'path'])
    steadyViewMode('auto', '/a', 11)
    expect(steadyViewMode('auto', '/b', 10)).toBe('path')
    expect(steadyViewMode('path', '/a', 11)).toBe('path')
    forgetView('/a')
    expect(steadyViewMode('auto', '/a', 10)).toBe('path')
  })
})

describe('the choice that was kept', () => {
  afterEach(() => vi.unstubAllGlobals())
  const started = async (stored: Record<string, string>) => {
    vi.resetModules()
    vi.stubGlobal('localStorage', { getItem: (k: string) => stored[k] ?? null, setItem: (k: string, v: string) => void (stored[k] = v) })
    return (await import('./viewMode')).useFileViewMode
  }

  it('forgets the Paths an old button wrote, not the Folders', async () => {
    expect((await started({ 'adar.details.fileView': 'path' })).getState().mode).toBe('auto')
    expect((await started({ 'adar.details.fileView': 'tree' })).getState().mode).toBe('tree')
  })

  it('keeps what is chosen from now on, over the old one', async () => {
    const stored: Record<string, string> = { 'adar.details.fileView': 'tree' }
    ;(await started(stored)).getState().setMode('auto')
    expect((await started(stored)).getState().mode).toBe('auto')
    ;(await started(stored)).getState().setMode('path')
    expect((await started(stored)).getState().mode).toBe('path')
  })
})
