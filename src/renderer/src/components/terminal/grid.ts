import type { Terminal } from '@xterm/xterm'
import type { FitAddon } from '@xterm/addon-fit'
import { TerminalGrid, type GridSize, type SharedSize } from '../../../../../packages/core/terminalGrid'

export type { SharedSize }

export class DesktopGrid {
  private pending = 0
  private temporary = false
  private proposed?: GridSize
  private grid?: TerminalGrid

  constructor(
    private readonly term: Terminal,
    private readonly addon: Pick<FitAddon, 'fit' | 'proposeDimensions'>,
    private readonly send: (cols: number, rows: number) => void,
    private readonly restored: () => void
  ) {
    term.onResize(({ cols, rows }) => {
      if (!this.pending && !this.temporary) this.send(cols, rows)
    })
  }

  fit() {
    if (!this.temporary) {
      if (!this.pending) this.addon.fit()
      return
    }
    // While narrowed, the PTY remains at the requested width. The main
    // process needs the new desktop size *before* the first local key.
    const dims = this.addon.proposeDimensions()
    if (!dims || !Number.isInteger(dims.cols) || !Number.isInteger(dims.rows)) return
    if (this.proposed?.cols === dims.cols && this.proposed.rows === dims.rows) return
    this.proposed = dims
    this.send(dims.cols, dims.rows)
  }

  apply(size: SharedSize) {
    this.pending++
    this.temporary = size.temporary
    this.proposed = undefined
    // A grid event belongs between two batches of PTY output. xterm queues
    // writes but applies a resize immediately, so put it on the same queue.
    this.term.write('', () => {
      this.grid ??= new TerminalGrid(this.term, this.term.options.scrollback ?? 0)
      try { this.grid.resize(size) }
      finally { this.pending-- }
      if (!this.pending && !this.temporary) this.restored()
    })
  }
}
