import { describe, expect, it } from 'vitest'
import { FOLDERS_FROM, FOLDERS_UNTIL, steadyViewMode, viewModeFor } from './viewMode'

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
  })
})
