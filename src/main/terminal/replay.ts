// Output is indexed by UTF-16 offsets. At a trim, advance the parser only
// over the discarded text. Never prepend synthetic bytes to those offsets.
const MAX = 400_000
const KEEP = 300_000
type State = 'text' | 'escape' | 'intermediate' | 'csi' | 'osc' | 'string'
const TOGGLES = [1, 6, 7, 25, 45, 66, 1049, 2004] as const
// How a program asks to hear of the mouse. Whoever starts drawing it late has to know, or its wheel reaches nobody.
const MOUSE = [1000, 1002, 1003, 1006] as const

export class TerminalReplay {
  text = ''
  private state: State = 'text'
  private params = ''
  private modes = new Map<number, boolean>()

  /** Only fixed mode switches, never the text or arguments of an OSC/DCS. */
  get initial(): string {
    let result = ''
    for (const n of TOGGLES) {
      const on = this.modes.get(n)
      if (on !== undefined && on !== (n === 7 || n === 25)) result += '\x1b[?' + n + (on ? 'h' : 'l')
    }
    return result
  }

  get mouse(): string {
    return MOUSE.filter((n) => this.modes.get(n)).map((n) => '\x1b[?' + n + 'h').join('')
  }

  /** A program that draws the whole screen says once what does not change. That was cut: what is left has holes in it. */
  get cut(): boolean {
    return !!this.modes.get(1049) && !this.text.includes('\x1b[?1049')
  }

  append(value: string) {
    this.text += value
    if (this.state === 'text' && this.text.length <= MAX) return
    const cut = this.text.length > MAX ? this.text.length - KEEP : 0
    let i = 0
    while (i < this.text.length && (i < cut || this.state !== 'text')) {
      this.advance(this.text[i++])
    }
    if (i && /[\udc00-\udfff]/.test(this.text[i] ?? '')) i++
    this.text = this.text.slice(i)
  }

  private advance(c: string) {
    if (c === '\x1b') { this.state = 'escape'; return }
    if (c === '\x18' || c === '\x1a' || c === '\x9c') { this.state = 'text'; return }
    if (this.state === 'string') return
    if (this.state === 'osc') {
      if (c === '\x07') this.state = 'text'
      return
    }
    if (c < ' ') return
    const escaped = this.state === 'escape'
    if (c === '\x9b' || (escaped && c === '[')) {
      this.state = 'csi'
      this.params = ''
    } else if (c === '\x9d' || (escaped && c === ']')) this.state = 'osc'
    else if (c === '\x90' || c === '\x98' || c === '\x9e' || c === '\x9f' || (escaped && 'PX^_'.includes(c))) this.state = 'string'
    else if (escaped || this.state === 'intermediate') {
      if (escaped && c === 'c') this.modes.clear()
      if (escaped && (c === '=' || c === '>')) this.modes.set(66, c === '=')
      this.state = c >= ' ' && c <= '/' ? 'intermediate' : 'text'
    } else if (this.state === 'csi') {
      if (c < '@' || c > '~') {
        if (this.params.length <= 96) this.params += c
        return
      }
      if (c === 'p' && this.params === '!') {
        const alt = this.modes.get(1049)
        this.modes.clear()
        if (alt) this.modes.set(1049, true)
      }
      if ((c === 'h' || c === 'l') && this.params.length <= 96 && /^\?[\d;]+$/.test(this.params)) {
        for (const value of this.params.slice(1).split(';')) {
          const n = value === '47' || value === '1047' ? 1049 : Number(value)
          if ([...TOGGLES, ...MOUSE].some(mode => mode === n)) this.modes.set(n, c === 'h')
        }
      }
      this.state = 'text'
    }
  }
}
