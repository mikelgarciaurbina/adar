import type { IMarker, Terminal } from '@xterm/xterm'

export interface Command {
  text: string
  /** Where its prompt starts, where its output does, and the prompt after it (null while it runs). */
  from: IMarker
  output: IMarker
  end: IMarker | null
  /** Lines from `end` to that prompt: 1 where the prompt itself was erased. */
  past: 0 | 1
  status: number | null
  startedAt: number | null
  ms: number | null
}

const MAX = 300
const INTERRUPTED = 130

export const failed = (c: Command): boolean => !!c.status && c.status !== INTERRUPTED

const drop = (c: Command): void => [c.from, c.output, c.end].forEach((m) => m?.dispose())

export function tookText(ms: number): string {
  if (ms < 9950) return `${(ms / 1000).toFixed(1)} s`
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m} min ${s % 60} s` : `${Math.floor(m / 60)} h ${m % 60} min`
}

/** The commands a shell ran, from what Adar's start-up files make zsh print around each one (terminal/shell.ts). */
export class CommandMarks {
  private commands: Command[] = []
  private prompt: IMarker | null = null
  private running: Command | null = null
  /** False while what was printed before is drawn again: its times are gone. */
  live = false

  constructor(
    private readonly term: Terminal,
    private readonly now: () => number = Date.now
  ) {
    term.parser.registerOscHandler(7717, (data) => this.osc(data))
    term.parser.registerCsiHandler({ final: 'J' }, ([what]) => {
      const buf = term.buffer.active
      if (buf.type === 'normal' && (what === 2 || (!what && !buf.cursorX && !buf.cursorY))) this.erased(buf.baseY)
      return false
    })
    // A reset makes new buffers and leaves the markers of the old ones where they were.
    term.parser.registerEscHandler({ final: 'c' }, () => {
      this.prompt?.dispose()
      this.prompt = this.running = null
      this.commands.forEach(drop)
      this.commands = []
      return false
    })
  }

  private osc(data: string): boolean {
    const [who, what, ...rest] = data.split(';')
    if (who !== 'adar' || this.term.buffer.active.type !== 'normal') return false
    if (what === 'prompt') {
      const last = this.running
      this.running = null
      this.prompt?.dispose()
      this.prompt = this.term.registerMarker(0)
      if (last) {
        last.end = this.term.registerMarker(0)
        last.status = /^\d{1,3}$/.test(rest[0] ?? '') ? Number(rest[0]) : null
        last.ms = this.live && last.startedAt !== null ? this.now() - last.startedAt : null
      }
    } else if (what === 'command') {
      const from = this.prompt && !this.prompt.isDisposed ? this.prompt : this.term.registerMarker(-1)
      this.prompt = null
      this.running = { text: rest.join(';'), from, output: this.term.registerMarker(0), end: null, past: 0, status: null, startedAt: this.live ? this.now() : null, ms: null }
      this.commands = [...this.list(), this.running]
      this.commands.splice(0, this.commands.length - MAX).forEach(drop)
    }
    return false
  }

  private erased(top: number): void {
    const buf = this.term.buffer.active
    for (const c of this.list()) {
      if (c.output.line >= top || !c.end) drop(c)
      else if (c.end.line + c.past >= top) {
        c.end.dispose()
        c.end = this.term.registerMarker(top - 1 - buf.baseY - buf.cursorY)
        c.past = 1
      }
    }
    if (this.prompt && this.prompt.line >= top) this.prompt.dispose()
  }

  list(): Command[] {
    this.commands = this.commands.filter((c) => {
      const whole = !c.from.isDisposed && !c.output.isDisposed && !c.end?.isDisposed
      if (!whole) drop(c)
      return whole
    })
    return this.commands
  }

  /** The line after its last one. */
  endOf(c: Command): number {
    const buf = this.term.buffer.normal
    if (c.end) return c.end.line + c.past
    return buf.baseY + buf.cursorY + (buf.cursorX ? 1 : 0)
  }

  outputOf(c: Command): string {
    const buf = this.term.buffer.normal
    let text = ''
    const end = this.endOf(c)
    for (let y = c.output.line; y < end; y++) {
      const line = buf.getLine(y)
      if (!line) break
      const wraps = !!buf.getLine(y + 1)?.isWrapped && y + 1 < end
      text += line.translateToString(!wraps, 0, y === end - 1 && c.end ? this.widthOf(y) : undefined) + (wraps ? '' : '\n')
    }
    return text.replace(/\s+$/, '')
  }

  /** zsh marks output that ends with no line end with an inverse "%", which is not of the output. */
  private widthOf(y: number): number | undefined {
    const line = this.term.buffer.normal.getLine(y)!
    let x = line.length - 1
    while (x > 0 && !line.getCell(x)?.getChars().trim()) x--
    const cell = line.getCell(x)
    return cell?.isInverse() && /[%#]/.test(cell.getChars()) ? x : undefined
  }

  /** The command before or after `at`; with none chosen, the last one in sight or above it. */
  step(at: Command | null, dir: 1 | -1): Command | null {
    const list = this.list()
    const i = at ? list.indexOf(at) : -1
    if (i >= 0) return list[i + dir] ?? (dir < 0 ? at : null)
    if (dir > 0) return null
    const bottom = this.term.buffer.active.viewportY + this.term.rows
    return list.findLast((c) => c.from.line < bottom) ?? null
  }
}
