import { Terminal } from '@xterm/xterm'
import { describe, expect, it, vi } from 'vitest'
import { DesktopGrid } from './grid'

function start(scrollback = 10_000) {
  const term = new Terminal({ cols: 120, rows: 40, scrollback, allowProposedApi: true })
  const writes: [number, number][] = []
  const fit = vi.fn()
  const restored = vi.fn()
  const grid = new DesktopGrid(term, { fit, proposeDimensions: () => ({ cols: 100, rows: 30 }) },
    (cols, rows) => writes.push([cols, rows]), restored)
  const write = (value = '') => new Promise<void>(resolve => term.write(value, resolve))
  return { term, grid, write, fit, writes, restored }
}

describe('the grid shared with the mobile client', () => {
  it('lets the first local key restore a resized window without resizing the temporary grid', async () => {
    const { term, grid, write, fit, writes, restored } = start()
    grid.apply({ cols: 45, rows: 40, temporary: true })
    await write()
    grid.fit()
    grid.fit()
    expect(writes).toEqual([[100, 30]])
    expect(fit).not.toHaveBeenCalled()
    expect([term.cols, term.rows]).toEqual([45, 40])
    grid.apply({ cols: 100, rows: 30, temporary: false })
    await write()
    expect(restored).toHaveBeenCalledOnce()
    grid.fit()
    expect(fit).toHaveBeenCalledOnce()
    expect(writes).toHaveLength(1)
    term.resize(125, 50)
    expect(writes.at(-1)).toEqual([125, 50])
    term.dispose()
  })

  it('parses earlier output at its original width even across more than one queued resize', async () => {
    const { term, grid, write, restored, writes } = start()
    const seen: number[] = []
    const observe = () => seen.push(term.cols)
    term.write('a'.repeat(500_000), observe)
    grid.apply({ cols: 45, rows: 40, temporary: true })
    term.write('b', observe)
    grid.apply({ cols: 120, rows: 40, temporary: false })
    await write()
    expect(seen).toEqual([120, 45])
    expect(term.cols).toBe(120)
    expect(restored).toHaveBeenCalledOnce()
    expect(writes).toEqual([])
    term.dispose()
  })

  it('retains the beginning of a long scrollback across a temporary width change', async () => {
    const { term, grid, write } = start()
    await write('first\r\n' + ('x'.repeat(110) + '\r\n').repeat(9000))
    const b = term.buffer.normal
    const before = b.length
    grid.apply({ cols: 45, rows: 40, temporary: true })
    await write()
    expect(b.length).toBeGreaterThan(26_000)
    grid.apply({ cols: 120, rows: 40, temporary: false })
    await write()
    expect(b.getLine(0)?.translateToString(true)).toBe('first')
    expect(b.length).toBe(before)
    expect(term.options.scrollback).toBe(10_000)
    term.dispose()
  })
})
