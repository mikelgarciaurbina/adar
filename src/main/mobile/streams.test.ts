// The stream of a terminal towards a phone with a slow link. The socket and
// the terminal are stand-ins whose queue the test empties by hand.
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WebSocket } from 'ws'
import { decode, frame, outbound, type Inbound, type Outbound } from '@shared/mobile'
import type { TerminalInfo } from '@shared/terminal'
import type { TerminalManager } from '../terminal/manager'
import type { Paired } from './access'
import type { Catalog } from './catalog'
import { Streams } from './streams'

class Socket extends EventEmitter {
  readyState = 1
  queue: { bytes: number; sent?: () => void }[] = []
  events: Outbound[] = []
  text = ''
  next = 0
  channel = 0
  most = 0
  closed?: number
  get bufferedAmount() { return this.queue.reduce((n, q) => n + q.bytes, 0) }
  send(data: string | ArrayBuffer, sent?: () => void) {
    if (typeof data === 'string') {
      const e = outbound.parse(JSON.parse(data))
      this.events.push(e)
      if (e.type === 'stream') {
        this.channel = e.channel
        this.next = e.from
        if (e.reset) this.text = ''
      }
    } else {
      const f = decode(data, 10_000_000)!
      expect(f.channel).toBe(this.channel)
      // What the phone checks: nothing missing, nothing twice.
      expect(f.seq).toBe(this.next)
      expect(f.data).not.toMatch(/[\ud800-\udbff]$/)
      this.next += f.data.length
      this.text += f.data
    }
    this.queue.push({ bytes: typeof data === 'string' ? data.length : data.byteLength, sent })
    this.most = Math.max(this.most, this.bufferedAmount)
  }
  /** The phone reads up to this many messages. */
  read(messages = Infinity) {
    for (; messages > 0 && this.queue.length; messages--) this.queue.shift()!.sent?.()
  }
  terminate() { this.readyState = 3 }
  close(code: number) { this.readyState = 3; this.closed = code }
  say(m: Inbound) { this.emit('message', Buffer.from(JSON.stringify(m)), false) }
  key(epoch: number, seq: number, data: string) { this.emit('message', Buffer.from(frame(this.channel, epoch, seq, data)), true) }
  last<T extends Outbound['type']>(type: T) { return this.events.filter(e => e.type === type).at(-1) as Extract<Outbound, { type: T }> | undefined }
}

const KEEP = 300_000
function setup() {
  let now = 1_000_000
  let output = '', offset = 0, cut = false
  const typed: string[] = []
  const folder = { id: 'project', path: '/repo', owner: '/repo' }
  const device = { id: 'phone', name: 'Phone', access: [{ project: 'project', grants: ['status', 'output', 'terminal'] }] } as unknown as Paired
  const info = { id: 't1', owner: '/repo', title: 'one', state: 'working', reminders: [] } as unknown as TerminalInfo
  let sessions = [info]
  const manager = {
    observe: vi.fn(), restoreDesktopGrid: vi.fn(), redraw: vi.fn(), list: () => sessions,
    snapshot: () => {
      if (!sessions.length) throw new Error('Terminal ended')
      return { cols: 80, rows: 24, owner: '/repo', startedAt: 5, offset, replay: output, initial: '', mouse: cut ? '\x1b[?1000h\x1b[?1006h' : '', cut, temporary: false }
    },
    writeRemote: vi.fn((_: string, data: string) => { typed.push(data) })
  }
  const catalog = {
    backend: { terminals: manager as unknown as TerminalManager }, byId: () => folder, byPath: (p: string) => p === '/repo' ? folder : undefined, require: () => folder
  } as unknown as Catalog
  let current = true
  const streams = new Streams(catalog, () => current, () => {}, () => now)
  const print = (data: string) => {
    output += data
    offset += data.length
    if (output.length > KEEP) output = output.slice(-KEEP)
    streams.data('t1', offset - data.length, data)
  }
  const connect = () => {
    const ws = new Socket()
    streams.accept(ws as unknown as WebSocket, device, () => true)
    return ws
  }
  return { streams, manager, typed, print, connect, info, all: () => output, offset: () => offset, fullScreen: () => { cut = true },
    end: () => { streams.exit('t1', manager.snapshot()); sessions = [] }, pass: (ms: number) => { now += ms }, revoke: () => { current = false } }
}
const watch: Inbound = { type: 'watch', id: 't1', project: 'project' }
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('a program that prints more than the phone can read', () => {
  it('waits in the replay, declares the gap and loses neither the connection nor the keyboard', () => {
    const f = setup()
    const ws = f.connect()
    f.print('$ ')
    ws.say(watch)
    ws.say({ type: 'take', id: 't1', request: 7, version: ws.last('control')!.version })
    const first = ws.last('control')!
    expect(first).toMatchObject({ request: 7 })
    ws.key(first.epoch, 1, 'yes\r')
    ws.read()
    for (let i = 0; i < 2000; i++) f.print('😀 line ' + i + ' of the output of a build\n'.repeat(60))
    expect(f.offset()).toBeGreaterThan(3_000_000)
    expect(ws.readyState).toBe(1)
    expect(ws.most).toBeLessThan(250_000)
    // Still in order what the phone types and what the Mac answers.
    ws.key(first.epoch, 2, 'a')
    ws.say({ type: 'heartbeat' })
    expect(ws.last('pong')).toBeDefined()
    ws.read(1)
    expect(ws.events.filter(e => e.type === 'stream')).toHaveLength(1)
    for (let i = 0; i < 200 && ws.queue.length; i++) ws.read(1)
    expect(ws.last('stream')).toMatchObject({ reset: true, gap: true, channel: ws.channel })
    expect(ws.next).toBe(f.offset())
    expect(ws.text.endsWith(f.all().slice(-200_000))).toBe(true)
    // The phone counts its keys anew from the gap on. The ones it had
    // already sent are still its own.
    const control = ws.last('control')!
    expect(control).toMatchObject({ request: 7, by: 'Phone' })
    expect(control.epoch).not.toBe(first.epoch)
    ws.key(first.epoch, 3, 'b')
    ws.key(control.epoch, 1, 'c')
    ws.key(control.epoch, 2, 'd')
    expect(f.typed).toEqual(['yes\r', 'a', 'b', 'c', 'd'])
    // But not after the new ones, and never the same one twice.
    ws.key(first.epoch, 4, 'e')
    expect(f.typed).toHaveLength(5)
    expect(ws.last('error')).toMatchObject({ op: 'input' })
    f.print('live again')
    expect(ws.text.endsWith('live again')).toBe(true)
  })

  it('queues the entire unread tail once before a fast exit', () => {
    const f = setup(), ws = f.connect()
    ws.say(watch)
    for (let i = 0; i < 40; i++) f.print('😀'.repeat(3000))
    expect(ws.next).toBeLessThan(f.offset())
    f.end()
    expect(ws.last('end')).toEqual({ type: 'end', id: 't1' })
    expect(ws.text).toBe(f.all())
    ws.read()
    expect(ws.text).toBe(f.all())
  })

  it('marks a lost tail and never flushes a revoked watch', () => {
    for (const revoke of [true, false]) {
      const f = setup(), ws = f.connect()
      ws.say(watch)
      for (let i = 0; i < (revoke ? 40 : 100); i++) f.print('x'.repeat(5000))
      const read = ws.next
      if (revoke) f.revoke()
      f.end()
      ws.read()
      expect(ws.next).toBe(read)
      if (revoke) expect(ws.last('end')).toBeUndefined()
      else expect(ws.last('end')?.gap).toBe(true)
    }
  })

  it('has a full-screen program drawn again instead of calling its old drawing a gap', () => {
    const f = setup()
    f.fullScreen()
    f.print('x'.repeat(KEEP + 10))
    const ws = f.connect()
    ws.say(watch)
    expect(ws.last('stream')).toMatchObject({ reset: true, gap: false, mouse: '\x1b[?1000h\x1b[?1006h' })
    expect(f.manager.redraw).toHaveBeenCalledTimes(1)
    // One that goes on where it was has its screen whole.
    ws.read()
    ws.say({ ...watch, from: ws.next, startedAt: 5 })
    expect(ws.last('stream')).toMatchObject({ reset: false })
    expect(ws.last('stream')).not.toHaveProperty('mouse')
    expect(f.manager.redraw).toHaveBeenCalledTimes(1)
  })

  it('goes on without a gap while the replay still has what is missing', () => {
    const f = setup()
    const ws = f.connect()
    ws.say(watch)
    for (let i = 0; i < 40; i++) f.print(String(i % 10).repeat(6000))
    expect(ws.next).toBeLessThan(f.offset())
    while (ws.queue.length) ws.read(1)
    expect(ws.text).toBe(f.all())
    expect(ws.events.filter(e => e.type === 'stream')).toHaveLength(1)
  })

  it('stops at once when the access is taken away', () => {
    const f = setup()
    const ws = f.connect()
    ws.say(watch)
    for (let i = 0; i < 100; i++) f.print('x'.repeat(5000))
    const had = ws.text.length
    f.revoke()
    while (ws.queue.length) ws.read(1)
    f.print('secret')
    expect(ws.text).toHaveLength(had)
  })

  it('only gives up a phone that has read nothing for a long time', () => {
    const f = setup()
    const slow = f.connect()
    slow.say(watch)
    for (let i = 0; i < 100; i++) f.print('x'.repeat(5000))
    for (let i = 0; i < 12; i++) {
      f.pass(10_000)
      slow.say({ type: 'heartbeat' })
      slow.read(1)
      f.streams.tick()
    }
    expect(slow.readyState).toBe(1)
    for (let i = 0; i < 7; i++) {
      f.pass(10_000)
      slow.say({ type: 'heartbeat' })
      f.streams.tick()
    }
    expect(slow.readyState).toBe(3)
  })
})

it('refuses a key sent as the agent ended, and keeps the connection', () => {
  const f = setup()
  const ws = f.connect()
  ws.say(watch)
  ws.say({ type: 'take', id: 't1', request: 1, version: ws.last('control')!.version })
  const { epoch } = ws.last('control')!
  f.manager.writeRemote.mockImplementationOnce(() => { throw new Error('Agent ended') })
  ws.key(epoch, 1, 'y')
  expect(ws.readyState).toBe(1)
  expect(ws.last('error')).toMatchObject({ id: 't1', op: 'input' })
  expect(ws.last('control')).toMatchObject({ epoch: 0, by: '' })
  // It is not typed later either: the keyboard has to be asked for again.
  ws.key(epoch, 2, 'y')
  expect(f.typed).toEqual([])
})

it('listens to the errors of a socket that it turns away', () => {
  const f = setup()
  f.revoke()
  const ws = f.connect()
  expect(ws.closed).toBe(4001)
  expect(() => ws.emit('error', new Error('reset'))).not.toThrow()
})

it('tells every phone the folder is shared with that a terminal opened or closed on the Mac', () => {
  const f = setup()
  const ws = f.connect()
  const refreshes = () => ws.events.filter(e => e.type === 'refresh')
  f.streams.opened('/repo')
  vi.advanceTimersByTime(400)
  expect(refreshes()).toEqual([{ type: 'refresh', project: 'project', topic: 'terminals' }])
  // This phone is not watching it.
  f.end()
  expect(refreshes()).toHaveLength(1)
  vi.advanceTimersByTime(400)
  expect(refreshes()).toHaveLength(2)
  f.streams.opened('/not shared')
  vi.advanceTimersByTime(400)
  expect(refreshes()).toHaveLength(2)
})

it('gathers the changes of a title and tells at once what an agent needs', () => {
  const f = setup()
  const ws = f.connect()
  const refreshes = () => ws.events.filter(e => e.type === 'refresh').length
  const say = (patch: Partial<TerminalInfo>) => f.streams.event({ type: 'terminal-info', info: Object.assign(f.info, patch) })
  say({})
  vi.advanceTimersByTime(400)
  expect(refreshes()).toBe(1)
  for (let i = 0; i < 20; i++) { say({ title: 'Working ' + i }); vi.advanceTimersByTime(90) }
  expect(refreshes()).toBe(1)
  say({ state: 'needs-you' })
  vi.advanceTimersByTime(360)
  expect(refreshes()).toBe(2)
  say({ title: 'last' })
  vi.advanceTimersByTime(2100)
  expect(refreshes()).toBe(3)
})
