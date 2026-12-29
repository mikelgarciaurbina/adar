// An explicit mobile width is temporary. xterm counts physical rows in its
// history, so reserve space for wrapping before shrinking a live grid.
type Grid = {
  cols: number
  rows: number
  buffer: { normal: { length: number } }
  options: { scrollback?: number }
  resize(cols: number, rows: number): void
}
export type GridSize = { cols: number; rows: number }
export type SharedSize = GridSize & { temporary: boolean }

export class TerminalGrid {
  private original?: number
  constructor(private readonly term: Grid, private readonly limit: number) {}

  private reserve(cols: number) {
    // A wide character can leave one empty cell at a wrap.
    if (!this.original || cols >= this.original || !this.limit) return this.limit
    return (this.limit + this.term.rows) * Math.ceil(this.original / (cols - 1))
  }

  resize({ cols, rows, temporary }: SharedSize) {
    const t = this.term
    if (temporary) this.original ??= Math.min(500, t.cols)
    const limit = this.reserve(cols)
    if ((t.options.scrollback ?? 0) < limit) t.options.scrollback = limit
    // Before joining wrapped lines xterm allocates the wider cells for
    // *every* physical row. Bound this peak for very large desktop grids.
    while (this.original && t.cols * 2 < cols && t.buffer.normal.length * cols > 12_000_000) {
      const before = t.cols
      t.resize(before * 2, t.rows)
      if (t.cols <= before) break
      t.options.scrollback = this.reserve(t.cols)
    }
    t.resize(cols, rows)
    if (!temporary) this.original = undefined
    const next = this.reserve(cols)
    if (t.options.scrollback !== next) t.options.scrollback = next
  }
}
