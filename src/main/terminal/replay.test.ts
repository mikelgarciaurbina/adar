import { describe, expect, it } from 'vitest'
import { Terminal } from '@xterm/xterm'
import { outbound } from '@shared/mobile'
import { TerminalReplay } from './replay'

describe('restoring the bounded PTY stream', () => {
  it('restores modes before a replay on either platform without counting them as process output', async () => {
    const replay = new TerminalReplay()
    const begin = '\x1b[?1;1049;2004h'
    replay.append(begin + 'a'.repeat(450000))
    expect(replay.text).toBe('a'.repeat(300000))
    const stream = { type: 'stream', id: 'terminal', channel: 1, cols: 80, rows: 24,
      from: begin.length + 150000, reset: true, gap: true, startedAt: 1, initial: replay.initial }
    expect(outbound.safeParse(stream).success).toBe(true)
    expect(outbound.safeParse({ ...stream, initial: '\x1b]title\x07' }).success).toBe(false)
    const t = new Terminal()
    await new Promise<void>(resolve => t.write(replay.initial + replay.text, resolve))
    expect(t.buffer.active.type).toBe('alternate')
    expect(t.modes.bracketedPasteMode).toBe(true)
    expect(t.modes.applicationCursorKeysMode).toBe(true)
    t.dispose()
    replay.append('\x1b[?1;47;2004l' + 'x'.repeat(300001))
    expect(replay.initial).toBe('')
  })

  it('never promotes an argument from a cut escape sequence into visible output', () => {
    const r = new TerminalReplay()
    r.append('a'.repeat(110000) + '\x1b]title;' + 'b'.repeat(200000) + '\x07' + 'c'.repeat(100000))
    expect(r.text).toBe('c'.repeat(100000))
    r.append('\x1bP' + 'x'.repeat(450000))
    expect(r.text).toBe('')
    r.append('more discarded\x1b')
    r.append('\\visible\x1b[?1;2004h')
    expect(r.text).toBe('visible\x1b[?1;2004h')
    expect(r.initial).toBe('')
    r.append('\x1bc' + 'z'.repeat(430000))
    expect(r.initial).toBe('')
  })

  it('still says that a program hears the mouse, and that its first drawing is gone', () => {
    const r = new TerminalReplay()
    r.append('\x1b[?1049h\x1b[?1000h\x1b[?1002h\x1b[?1003h\x1b[?1006h' + 'a'.repeat(200000))
    // Whole, it needs no help: every mode and the drawing are in the text.
    expect([r.mouse, r.cut]).toEqual(['', false])
    r.append('b'.repeat(250000))
    expect([r.initial, r.cut]).toEqual(['\x1b[?1049h', true])
    const stream = { type: 'stream', id: 'terminal', channel: 1, cols: 80, rows: 24, from: 1, reset: true, gap: false, startedAt: 1, mouse: r.mouse }
    expect(outbound.safeParse(stream).success).toBe(true)
    expect(outbound.safeParse({ ...stream, mouse: '\x1b[?2004h' }).success).toBe(false)
    // It left the whole screen, and came back: that drawing is all there.
    r.append('\x1b[?1000l\x1b[?1049l$ \x1b[?1049h')
    expect(r.cut).toBe(false)
    r.append('c'.repeat(450000))
    expect([r.mouse, r.cut]).toEqual(['\x1b[?1002h\x1b[?1003h\x1b[?1006h', true])
  })

  it('keeps a safe UTF-16 boundary and never applies a mode still in the raw bytes ahead of time', () => {
    const r = new TerminalReplay()
    r.append('a'.repeat(120000) + '\x1b[?2004h' + 'x'.repeat(299999))
    expect(r.initial).toBe('\x1b[?2004h')
    expect(r.text).toBe('x'.repeat(299999))
    r.append('🦕' + 'y'.repeat(299999))
    expect(r.text).toBe('y'.repeat(299999))
    r.append('\x1b[?2004l')
    expect(r.initial).toBe('\x1b[?2004h')
    expect(r.text.endsWith('\x1b[?2004l')).toBe(true)
  })
})
