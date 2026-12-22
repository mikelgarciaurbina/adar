import { expect, it, vi } from 'vitest'

vi.stubGlobal('window', globalThis)
vi.stubGlobal('self', globalThis)
const { Terminal } = await import('@xterm/xterm')
const { CommandMarks, failed, tookText } = await import('./commandMarks')

const PROMPT = (status = 0) => `\x1b]7717;adar;prompt;${status}\x07shop % `
const RUN = (command: string) => `${command}\r\n\x1b]7717;adar;command;${command}\x07`

function shell(live = true) {
  const term = new Terminal({ allowProposedApi: true, cols: 40, rows: 10, scrollback: 50 })
  let at = 0
  const marks = new CommandMarks(term, () => at)
  marks.live = live
  return { term, marks, pass: (ms: number) => (at += ms), say: (text: string) => new Promise<void>((done) => term.write(text, done)) }
}

it('knows each command, how it ended and what it printed', async () => {
  const s = shell()
  await s.say(PROMPT() + RUN('npm test') + '41 passed\r\n')
  s.pass(1234)
  await s.say(PROMPT(0) + RUN('npm run lint') + 'rates.ts:12\r\n1 problem\r\n' + PROMPT(1) + RUN('sleep 9') + PROMPT(130))
  const [test, lint, sleep] = s.marks.list()
  expect(s.marks.list().map((c) => c.text)).toEqual(['npm test', 'npm run lint', 'sleep 9'])
  expect([test, lint, sleep].map(failed)).toEqual([false, true, false])
  expect(test.ms).toBe(1234)
  expect([test, lint, sleep].map((c) => s.marks.outputOf(c))).toEqual(['41 passed', 'rates.ts:12\n1 problem', ''])
})

it('goes from one to another, and back to the prompt after the last', async () => {
  const s = shell()
  await s.say(PROMPT() + RUN('a') + 'x\r\n' + PROMPT() + RUN('b') + 'y\r\n' + PROMPT())
  const [a, b] = s.marks.list()
  expect(s.marks.step(null, -1)).toBe(b)
  expect(s.marks.step(b, -1)).toBe(a)
  expect(s.marks.step(a, -1)).toBe(a)
  expect(s.marks.step(a, 1)).toBe(b)
  expect(s.marks.step(b, 1)).toBeNull()
  expect(s.marks.step(null, 1)).toBeNull()
})

it('reads a long line whole, output still coming, and leaves out the mark of a missing line end', async () => {
  const s = shell()
  const long = 'word '.repeat(20).trim()
  await s.say(PROMPT() + RUN('cat a') + `${long}\r\n` + PROMPT() + RUN('printf hi') + `hi\x1b[7m%\x1b[27m${' '.repeat(39)}\r \r` + PROMPT() + RUN('dev') + 'ready')
  expect(s.marks.list().map((c) => s.marks.outputOf(c))).toEqual([long, 'hi', 'ready'])
})

it('forgets what was erased from the screen or scrolled out of memory', async () => {
  const s = shell()
  await s.say(PROMPT() + RUN('a') + 'x\r\n' + PROMPT() + RUN('clear') + '\x1b[H\x1b[2J' + PROMPT())
  expect(s.marks.list()).toEqual([])
  await s.say(RUN('b') + 'y\r\n' + PROMPT())
  expect(s.marks.list().map((c) => s.marks.outputOf(c))).toEqual(['y'])
  await s.say('\r\n'.repeat(80) + PROMPT())
  expect(s.marks.list()).toEqual([])
})

it('says no time for what was printed before this window drew it, and hears nobody else', async () => {
  const s = shell(false)
  await s.say(PROMPT() + RUN('a') + PROMPT() + '\x1b]7717;other;command;b\x07')
  expect(s.marks.list().map((c) => c.ms)).toEqual([null])
})

it('writes a time short', () => {
  expect([80, 9900, 42_300, 125_000, 3_780_000].map(tookText)).toEqual(['0.1 s', '9.9 s', '42 s', '2 min 5 s', '1 h 3 min'])
})

it('keeps what stays above the screen when the rest is erased, and no more', async () => {
  const s = shell()
  const nums = Array.from({ length: 15 }, (_, i) => i + 1)
  await s.say(PROMPT() + RUN('seq 15') + nums.join('\r\n') + '\r\n' + PROMPT() + '\x1b[H\x1b[2J' + 'shop % ')
  await s.say(RUN('echo hi') + 'hi\r\n' + PROMPT())
  const [seq, hi] = s.marks.list()
  expect(s.marks.outputOf(seq)).toBe([1, 2, 3, 4, 5, 6].join('\n'))
  expect(s.marks.outputOf(hi)).toBe('hi')
  await s.say('\x1b[H\x1b[2J')
  expect(s.marks.outputOf(seq)).toBe([1, 2, 3, 4, 5, 6].join('\n'))
})

it('starts again after a reset, and keeps no more than some hundreds', async () => {
  const s = shell()
  await s.say(PROMPT() + RUN('a') + 'x\r\n' + PROMPT() + RUN('reset') + '\x1bc' + PROMPT() + RUN('b') + 'y\r\n' + PROMPT())
  expect(s.marks.list().map((c) => [c.text, s.marks.outputOf(c)])).toEqual([['b', 'y']])
  const many = new Terminal({ allowProposedApi: true, cols: 40, rows: 10, scrollback: 5000 })
  const marks = new CommandMarks(many)
  await new Promise<void>((done) => many.write((PROMPT() + RUN('a')).repeat(400) + PROMPT(), done))
  expect(marks.list()).toHaveLength(300)
  expect(many.markers.length).toBeLessThanOrEqual(901)
})
