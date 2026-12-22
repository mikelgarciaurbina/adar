import { describe, expect, it } from 'vitest'
import { nextFocus } from './FileList'

describe('the focus when its row leaves the list', () => {
  const rows = ['dir', 'file', 'dir', 'file'].map((kind) => ({ kind: kind as 'dir' | 'file' }))
  it('goes from a file to the next file, past a folder, or back to the last one', () => {
    expect(nextFocus(rows, 2, true)).toBe(3)
    expect(nextFocus(rows, 9, true)).toBe(3)
    expect(nextFocus(rows.slice(0, 3), 2, true)).toBe(1)
  })
  it('stays where it was from a folder, or with no file in sight', () => {
    expect(nextFocus(rows, 2, false)).toBe(2)
    expect(nextFocus(rows.slice(0, 1), 5, true)).toBe(0)
  })
})
