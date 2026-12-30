import { decode, frame, MAX_INPUT, type Inbound, type Outbound } from '@adar/mobile-protocol'

export interface TerminalSink {
  reset(cols: number, rows: number, gap: boolean, from:number, temporary?:boolean, initial?:string): void
  resize(cols: number, rows: number, temporary?:boolean): void
  data(value: string, end:number): void
  /** `taken`: the Mac gave the keyboard to someone else, this phone did not let go of it. */
  control(active: boolean, by: string, taken?: boolean): void
  error(reason: string, operation?: 'watch'|'take'|'width'|'input'): void
}
interface Subscription {
  project: string
  session: string
  sink: TerminalSink
  channel: number
  epoch: number
  seq: number
  next?: number
  expected?: number
  started?: number
  requested: number
  version?: number
  waiting?: { version?: number; timer: ReturnType<typeof setTimeout>; answers: ((epoch?: number) => void)[] }
}
// What was about to be typed is dropped after this long without an answer. It
// must not reach the terminal when the user has moved on to something else.
const ANSWER_MS = 4000

export class Terminals {
  private watchers = new Map<string, Subscription>()
  private connected = false
  private focused?: string
  private requestID = 0
  constructor(private send: (msg: Inbound | ArrayBuffer) => boolean) {}

  open() {
    this.connected = true
    for (const w of this.watchers.values()) this.request(w)
  }
  lost() {
    this.connected = false
    this.focused = undefined
    for (const w of this.watchers.values()) {
      w.channel = w.epoch = w.seq = 0
      w.requested = 0
      w.version = undefined
      w.sink.control(false, '')
      this.answer(w)
    }
  }
  clear() {
    this.lost()
    for (const w of this.watchers.values()) w.sink.reset(80, 24, false, 0)
    this.watchers.clear()
  }
  watch(project: string, session: string, sink: TerminalSink, expected?:number): () => void {
    this.unwatch(session)
    const w = { project, session, sink, expected, channel: 0, epoch: 0, seq: 0, requested: 0 }
    this.watchers.set(session, w)
    if (this.connected) this.request(w)
    return () => { if (this.watchers.get(session) === w) this.unwatch(session) }
  }
  private request(w: Subscription) {
    this.send({ type: 'watch', id: w.session, project: w.project, from: w.next, startedAt: w.started ?? w.expected })
  }
  private unwatch(id: string) {
    const w = this.watchers.get(id)
    if (!w) return
    this.release(id)
    if (this.connected) this.send({ type: 'unwatch', id })
    this.watchers.delete(id)
  }
  lease(id: string) {
    return this.connected && this.focused === id ? this.watchers.get(id)?.epoch : undefined
  }
  owns(id: string) { return !!this.lease(id) }
  width(id:string,epoch:number,expected:number,cols:number|null) {
    if (!epoch || this.lease(id)!==epoch) return false
    return this.send({type:'width',id,epoch,expected,cols})
  }
  version(id: string) { return this.watchers.get(id)?.version }
  take(id: string, version: number | undefined) {
    const w = this.watchers.get(id)
    if (!this.connected || !w?.channel || version === undefined || version !== w.version || w.requested) return false
    if (this.focused && this.focused !== id) this.release(this.focused)
    w.requested = this.requestID = this.requestID % 0xffffffff + 1
    this.focused = id
    if (this.send({ type: 'take', id, request: w.requested, version })) return true
    w.requested = 0
    this.focused = undefined
    return false
  }
  // Only one keyboard types in a terminal at a time, so that two never mix
  // their letters. Ask for it when there is something to type: the user sees
  // no step in between. The caller types with the epoch it gets, or not at all.
  acquire(id: string): Promise<number | undefined> {
    const epoch = this.lease(id)
    const w = this.watchers.get(id)
    if (epoch || !w) return Promise.resolve(epoch)
    return new Promise(resolve => {
      if (w.waiting) { w.waiting.answers.push(resolve); return }
      w.waiting = { version: w.version, answers: [resolve], timer: setTimeout(() => this.release(id), ANSWER_MS) }
      if (!this.take(id, w.version)) this.answer(w)
    })
  }
  private answer(w: Subscription, epoch?: number) {
    const { waiting } = w
    if (!waiting) return
    w.waiting = undefined
    clearTimeout(waiting.timer)
    for (const resolve of waiting.answers) resolve(epoch)
  }
  release(id = this.focused) {
    if (!id) return
    const w = this.watchers.get(id)
    if (this.focused === id) this.focused = undefined
    if (!w) return
    const release = w.requested || !!w.epoch
    w.requested = 0
    w.epoch = w.seq = 0
    w.sink.control(false, '')
    if (release && this.connected) this.send({ type: 'release', id })
    this.answer(w)
  }
  type(id: string, data: string) {
    const w = this.watchers.get(id)
    if (!this.connected || !w?.epoch || this.focused !== id) return false
    const bytes = frame(w.channel, w.epoch, w.seq + 1, data)
    if (!data || bytes.byteLength > MAX_INPUT + 16 || !this.send(bytes)) {
      // The Mac never saw this sequence number. Do not reuse it for the
      // next key, which may be Return on a partially typed shell command.
      this.release(id)
      return false
    }
    w.seq++
    return true
  }
  binary(bytes: ArrayBuffer) {
    const f = decode(bytes, 2_000_000)
    if (!f || f.epoch !== 0) return false
    const w = [...this.watchers.values()].find(s => s.channel === f.channel)
    if (!w || !this.connected) return true
    if (w.next !== f.seq) {
      this.release(w.session)
      w.channel = 0
      this.request(w)
      return true
    }
    w.next += f.data.length
    w.sink.data(f.data,w.next)
    return true
  }
  event(e: Outbound) {
    if (!('id' in e) || !e.id || !this.connected) return
    const w = this.watchers.get(e.id)
    if (!w) return
    switch (e.type) {
      case 'stream':
        if (w.expected!==undefined && w.expected!==e.startedAt) {
          this.unwatch(w.session)
          w.sink.error('The process changed on the Mac. Open the current session again.','watch')
          return
        }
        if (e.reset) w.sink.reset(e.cols, e.rows, e.gap, e.from, e.temporary, (e.initial ?? '') + (e.mouse ?? ''))
        else w.sink.resize(e.cols, e.rows,e.temporary)
        w.channel = e.channel
        w.started = e.startedAt
        w.next = e.from
        w.epoch = w.seq = 0
        break
      case 'control': {
        w.version = e.version
        if (e.epoch && (e.request !== w.requested || this.focused !== e.id)) {
          if (w.requested) return
          this.send({ type: 'release', id: e.id })
          return
        }
        if (e.epoch !== w.epoch) w.seq = 0
        const taken = !e.epoch && !!w.epoch
        if (taken) w.requested = 0
        w.epoch = e.epoch
        w.sink.control(!!w.epoch, e.by, taken)
        if (w.epoch) this.answer(w, w.epoch)
        break
      }
      case 'resize': w.sink.resize(e.cols, e.rows,e.temporary); break
      case 'end': case 'error':
        if (e.type==='error' && (e.op==='width' || e.op==='input')) {
          if (e.op==='input' && w.epoch) this.release(e.id)
          w.sink.error(e.message,e.op)
          break
        }
        // Whoever had the keyboard left it as this was on its way.
        if (e.type==='error' && e.op==='take' && w.waiting && w.waiting.version!==w.version) {
          w.waiting.version = w.version
          w.requested = 0
          if (this.focused===e.id) this.focused = undefined
          if (this.take(e.id,w.version)) break
        }
        this.release(e.id)
        if (e.type === 'end' || e.op !== 'take') w.channel = 0
        if (e.type === 'error') w.sink.error(e.message, e.op)
        else w.sink.error(e.gap ? 'The session ended on the Mac. Part of the final output is missing.' : 'This session has ended on the Mac.')
        break
    }
  }
}
