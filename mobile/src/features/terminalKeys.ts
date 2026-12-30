export type Modifier = 'ctrl' | 'alt'
export type KeyStroke = { type: 'input'|'paste'; value: string } | { type: 'refused'; value?: never }
const refused = { type:'refused' } as const

// Only this local counter enters the WebView, never a connection credential
// or the server's control epoch. Retaking the same terminal starts a new turn.
export class InputGate {
  private counter = 0
  private lease?: number
  private next = 1
  private pasting?: object
  update(lease: number | undefined) {
    if (lease !== this.lease) {
      this.counter++
      this.next = 1
      this.pasting = undefined
    }
    this.lease = lease
    return lease ? this.counter : 0
  }
  matches(ticket: unknown, lease: number | undefined) {
    return !!lease && lease === this.lease && ticket === this.counter && this.next > 0
  }
  fromEarlierTurn(message: unknown) {
    return !!message && typeof message === 'object' && 'ticket' in message &&
      typeof message.ticket === 'number' && Number.isSafeInteger(message.ticket) &&
      message.ticket > 0 && message.ticket < this.counter
  }
  // The keyboard and native toolbar share a sequence from the WebView.
  // Ignore a previous ticket. A gap on this ticket stops input, including
  // a later Return that could otherwise execute an incomplete command.
  read(message: unknown, lease: number | undefined) {
    if (!message || typeof message !== 'object' || !('ticket' in message) || !this.matches(message.ticket, lease)) return
    if (this.pasting || !('seq' in message) || message.seq !== this.next ||
        !('text' in message) || typeof message.text !== 'string' || !message.text) {
      this.next = 0
      this.pasting = undefined
      return null
    }
    this.next++
    return message.text
  }
  // Clipboard access and the review dialog both yield to the event loop.
  // Never let another key pass either, or an old dialog paste on a new turn.
  beginPaste(lease: number) {
    if (this.pasting || !this.matches(this.counter, lease)) return
    const pending = this.pasting = {}
    return {
      current: () => this.pasting === pending,
      finish: () => { if (this.pasting === pending) this.pasting = undefined }
    }
  }
}

// A hardware key can cause both xterm.onKey and an input event (notably
// when accessibility is enabled). A soft keyboard can instead send several
// complete IME edits in the same frame. Consume the edits synchronously,
// never a later diff against the terminal's hidden textarea.
export class TerminalInput {
  // A space lets a soft keyboard emit Backspace even at an empty prompt
  // (e.g. to edit history recalled by ArrowUp). It never goes to the PTY.
  private tail = ''
  private sent = ''
  private composing = false
  private candidate?: string
  private committed = false

  get field() { return this.composing ? undefined : ' ' + this.tail }
  get choosing() { return this.composing }

  reset() {
    this.tail = ''
    this.composing = false
    this.candidate = undefined
    this.keyBoundary()
  }
  blur() {
    // Changing focus can drop the last candidate without compositionend.
    // Don't let a later Return submit just the prefix before it.
    const pending = this.pendingCandidate()
    this.reset()
    if (pending) return refused
  }
  keyBoundary(down?: string): KeyStroke | undefined {
    this.sent = ''
    this.committed = false
    if (down && this.composing) {
      if (['Control','Meta','Shift','Alt','AltGraph','CapsLock'].includes(down)) return
      // Some IMEs omit compositionend when the last candidate is erased.
      const pending = this.pendingCandidate()
      this.reset()
      if (pending && down === 'Backspace') this.sent = '\x7f'
      else if (pending && down !== 'Escape') return refused
    }
  }
  private pendingCandidate() {
    return !!this.candidate && this.candidate !== ' ' + this.tail
  }
  key(value: string) {
    if (this.sent || this.composing || !value) return
    this.reset()
    this.sent = value
    return { type: 'input', value } as const
  }
  start() {
    this.keyBoundary()
    this.composing = true
    this.candidate = undefined
  }
  end(value: string, trusted: boolean, field?: string): KeyStroke | undefined {
    // Android WebView can mark compositionend untrusted. In that case
    // verify its text against the last trusted edit, including deletions.
    if (!this.composing) return
    const verified = trusted || (field !== undefined
      ? this.candidate === field && field.endsWith(value) : this.candidate === value)
    this.composing = false
    this.candidate = undefined
    this.committed = true
    if (value && verified) return this.change(value,field)
    if (value) return refused
    // A keyboard recomposing the last word can remove it completely.
    // Reconcile only an observed deletion of a suffix, never an arbitrary
    // field value on a cancellation or an unverified compositionend.
    if (this.deletedSuffix(field)) return verified ? this.change('',field) : refused
  }
  private deletedSuffix(field?: string) {
    return !!field?.startsWith(' ') && field.length < this.tail.length + 1 && this.tail.startsWith(field.slice(1))
  }
  before(kind: string, data: string | null, composing: boolean): KeyStroke | undefined {
    // Chromium can split a single multi-line IME insertion into three
    // input events, discarding the newline between them. Review it whole.
    if (this.composing || composing) return
    if (kind !== 'insertText' && kind !== 'insertReplacementText') return
    const text = typedText(data)
    if (text?.type === 'paste') return text
  }
  edit(kind: string, data: string | null, composing: boolean, field?: string): KeyStroke | undefined {
    if (composing || kind === 'insertCompositionText' || kind === 'deleteCompositionText' ||
      (this.composing && kind === 'insertFromComposition')) {
      if (this.composing) this.candidate = field ?? data ?? ''
      return
    }
    const erase = kind === 'deleteContentBackward'
    const enter = kind === 'insertLineBreak' || kind === 'insertParagraph'
    if (this.composing) {
      if (erase && this.deletedSuffix(field)) {
        this.composing = false
        this.candidate = undefined
        return this.change('',field)
      }
      const pending = this.pendingCandidate()
      this.reset()
      if (pending) return erase ? undefined : refused
    }
    const sent = this.sent
    this.sent = ''
    if (sent && (sent === data || (sent === '\r' && enter) || (sent === '\x7f' && erase) ||
        (sent === '\x1b[3~' && kind === 'deleteContentForward'))) return
    if (kind === 'insertFromComposition' && this.committed) return
    this.committed = false
    // Dictation in WebKit has neither a kind nor its text, and a correction
    // can come without it too. Only the field says what they wrote.
    if (kind === '' || (!data && ['insertText','insertReplacementText','insertFromComposition'].includes(kind)))
      return sent && field === ' ' + sent ? undefined : this.recover(field)
    switch (kind) {
      case 'insertFromPaste':
      case 'insertFromDrop':
        this.reset()
        return data ? { type: 'paste', value: data } : undefined
      case 'insertText':
      case 'insertReplacementText':
      case 'insertFromComposition':
        return this.change(data!,field)
      case 'deleteContentBackward': case 'deleteWordBackward': case 'deleteSoftLineBackward':
        if (field?.startsWith(' ') && this.tail.length && this.tail.startsWith(field.slice(1))) return this.change('',field)
        this.reset()
        return { type: 'input', value: '\x7f' }
      case 'deleteContentForward': case 'insertLineBreak': case 'insertParagraph':
        this.reset()
        return { type: 'input', value: enter ? '\r' : '\x1b[3~' }
    }
  }

  private recover(field?: string): KeyStroke | undefined {
    const previous = this.tail, next = field?.slice(1)
    // Text that cannot be told apart from what was there would be lost, and
    // a later Return would run the rest without it.
    if (next === undefined || !field?.startsWith(' ')) { this.reset(); return refused }
    if (next === previous) return
    const added = next.startsWith(previous)
    if (typedText(next.slice(added ? previous.length : 0))?.type === 'paste') {
      this.tail = ''
      return added ? typedText(next.slice(previous.length)) : refused
    }
    const keys = this.change(next,field)
    // Dictation writes a sentence again as it understands it better. Keep all
    // of it, spaces too, or its next version would be typed a second time.
    this.tail = next.length <= 4096 ? next : ''
    return keys
  }
  private change(data: string, field?: string): KeyStroke | undefined {
    const key = typedText(data)
    // Only reconcile the current word when the keyboard edited the end of
    // the field. A hardware key, a shortcut or a paste invalidates this tail.
    if (!field?.startsWith(' ') || !field.endsWith(data) || key?.type === 'paste') {
      this.tail = ''
      return key
    }
    const previous = this.tail, next = field.slice(1)
    this.tail = next.length <= 128 && !/\s$/u.test(next) ? next : ''
    if (next === previous) return
    if (next.startsWith(previous)) return typedText(next.slice(previous.length))
    const a = Array.from(previous), b = Array.from(next)
    let i = 0
    while (i < a.length && a[i] === b[i]) i++
    const rest = typedText(b.slice(i).join(''))
    if (rest?.type === 'paste') { this.tail = ''; return rest }
    return { type: 'input', value: '\x7f'.repeat(a.length - i) + (rest?.value ?? '') }
  }
}
function typedText(value: string | null): KeyStroke | undefined {
  if (!value) return
  // Some keyboards send clipboard contents as one insertText edit.
  return { type: /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value) ? 'paste' : 'input', value }
}
// xterm also emits terminal replies via onData. A modified F3 has the
// same encoding as a cursor report and needs a real keyboard event.
export function isTerminalReply(text: string, key: string) {
  if (key === 'F3' && /^\x1b\[1;\d+R$/.test(text)) return false
  return /^\x1b(?:\[[?>=]?[\d;]*\$?[Rcnty]|\[\?\d+u|\[[IO]|\[<\d+;|[\]P][\s\S])/.test(text)
}
export function needsPasteReview(text: string) {
  return text.length > 1 && text !== NEW_LINE && /[\r\n]/.test(text)
}
export const shortcuts = [
  ['Esc','\x1b'],['Tab','\t'],['Ctrl','ctrl'],['Alt','alt'],['Ctrl+C','\x03'],
  ['←','\x1b[D'],['↑','\x1b[A'],['↓','\x1b[B'],['→','\x1b[C'],
  ['Enter','\r'],['Home','\x1b[H'],['End','\x1b[F'],['Del','\x1b[3~']
] as const
// On a phone the keyboard's Return is easy to touch halfway through a message.
// In an agent's prompt it starts a line, as Shift+Return does on the Mac, and
// only Send sends. A shell has no message to finish: there it runs the command.
export const NEW_LINE = '\x1b\r'
export const typedKey = (text: string, agent: boolean) => agent && text === '\r' ? NEW_LINE : text
// While an agent shows a menu, Return takes the option that is marked, even
// with a message typed before it: there it is no Send. A Mac that Claude Code
// does not tell its state, or an older Adar, hears any key as the answer, an
// arrow too: what was typed here says if the menu is still up.
export const inMenu = (s: { state: string | null; request?: object }, left: boolean) =>
  s.state === 'needs-you' || !!s.request || left && s.state === 'working'
export const closesMenu = (code: string) => /^[\r\x1b\d]$/.test(code)
// Unfolded, the arrows have a place of their own and the rest is a grid.
const named = (names: string[]) => names.map(name => name === 'Paste' ? ['Paste','paste'] as const : shortcuts.find(([title]) => title === name)!)
export const padKeys = [['Esc','Tab','Ctrl+C'],['Ctrl','Alt','Paste'],['Home','End','Del']].map(named)
export const arrows = named(['↑','←','→','↓'])
const spokenKeys: Record<string,string> = { '←':'Left arrow', '→':'Right arrow', '↑':'Up arrow', '↓':'Down arrow' }
export const spokenKey = (title: string) => spokenKeys[title] ?? title
// In one row an agent's questions, which the arrows answer, go first.
const first = ['Esc','↑','↓','Tab','Ctrl+C']
export function barKeys(agent: boolean) {
  const keys = [...shortcuts.filter(([,code]) => code !== '\r'), ...named(['Paste'])]
  return agent ? [...first.map(name => keys.find(([title]) => title === name)!), ...keys.filter(([title]) => !first.includes(title))] : keys
}
// The view only says how far a finger went and what the program listens to.
// Which keys that makes is decided here. Nobody typed them: to the Mac the
// wheel is no answer to an agent.
export function wheelKeys(value: unknown, agent: boolean) {
  if (!value || typeof value !== 'object') return
  const { up, count, x, y, hears } = value as Record<string, unknown>
  const within = (n: unknown, max: number): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) <= max
  if (typeof up !== 'boolean' || !within(count,1000) || !within(x,500) || !within(y,300)) return
  if (hears === 'wheel') return ('\x1b[<' + (up ? 64 : 65) + ';' + x + ';' + y + 'M').repeat(count)
  // In an agent an arrow picks another answer, or brings an earlier message.
  if (agent || hears !== 'arrows' && hears !== 'application') return
  return ((hears === 'arrows' ? '\x1b[' : '\x1bO') + (up ? 'A' : 'B')).repeat(count)
}
export function combine(text: string, modifier?: Modifier) {
  if (!modifier || !text) return text
  if (modifier === 'alt') return text.length === 1 || text.startsWith('\x1b') ? '\x1b' + text : text
  if (text === ' ') return '\x00'
  if (text === '?') return '\x7f'
  if (/^[A-Za-z@[\\\]^_]$/.test(text)) return String.fromCharCode(text.toUpperCase().charCodeAt(0) & 31)
  if (/^\x1b\[[A-DFH]$/.test(text)) return '\x1b[1;5' + text.at(-1)
  return text
}
export function pasteSummary(text: string) {
  const multiline = /[\r\n]/.test(text)
  const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text)
  const preview = text.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, c =>
    c === '\n' ? '↵\n' : c === '\r' ? '␍' : c === '\t' ? '⇥' : '⟨U+' + c.charCodeAt(0).toString(16).padStart(4,'0') + '⟩')
  return { multiline, controls, preview, trailing: /[\r\n]$/.test(text) }
}
export function pathLocation(value: string) {
  const match = /^(.*?):(\d+)(?::(\d+))?$/.exec(value)
  const path = (match?.[1] ?? value).replace(/^\.\//,'')
  if (!path || path.startsWith('/') || path.startsWith('~') || path.split('/').some(s => s === '..' || s === '.git' || !s)
    || /[:\\\p{Cc}]/u.test(path)) return null
  return { path, line: match ? Math.max(1,Number(match[2])) : undefined, column: match?.[3] ? Math.max(1,Number(match[3])) : undefined }
}
export function formatPaste(text: string, bracketed: boolean) {
  const clean = text.replace(/\r\n|\n/g, '\r')
  return bracketed ? '\x1b[200~' + clean + '\x1b[201~' : clean
}
