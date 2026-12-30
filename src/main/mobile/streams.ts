import { randomInt } from 'node:crypto'
import { WebSocket, type RawData } from 'ws'
import { decode, frame, inbound, LEASE_MS, MAX_INPUT, VERSION, type Inbound, type Outbound } from '@shared/mobile'
import type { AdarEvent } from '@shared/types'
import type { TerminalManager, TerminalObserver } from '../terminal/manager'
import { allows, forbidden, type Paired } from './access'
import type { Catalog } from './catalog'
import type { ClaudeRequests } from './claude'

interface Watch {
  project: string
  channel: number
  id: string
  startedAt: number
  /** Where the phone's output goes on. Behind the Mac's while the link is slower than the program. */
  next: number
}
interface Peer {
  authorized:()=>boolean
  ws: WebSocket
  device: Paired
  watches: Map<string, Watch>
  lastBeat: number
  limit: number
  reset: number
  /** When the phone last took something of what waits for it. */
  read: number
}
interface Count { epoch: number; sequence: number }
interface Lease extends Count {
  peer: Peer
  request: number
  /** The same lease before each gap in the output: keys typed until the phone hears of one still count. */
  before: Count[]
}

// Output waits in the terminal's own bounded replay, not in the socket: with
// little ahead of them, keys, control and heartbeats keep working however
// much a program prints. Never back-pressure Desktop, let alone pause the PTY.
const FULL = 128_000
const CHUNK = 32_000
// Everything else is small. This much waiting, or nothing read for this long,
// is a phone that does not read at all.
const STUCK = 2_000_000
const STUCK_MS = 60_000

function send(peer: Peer, data: Outbound | ArrayBuffer, sent?: () => void) {
  if (peer.ws.readyState !== WebSocket.OPEN) return
  if (peer.ws.bufferedAmount > STUCK) return peer.ws.terminate()
  try { peer.ws.send(data instanceof ArrayBuffer ? data : JSON.stringify(data), sent) }
  catch { peer.ws.terminate() }
}

export class Streams implements TerminalObserver {
  requests?:ClaudeRequests
  claudeSettings(id:string,owner:string) {return this.requests?.settings(id,owner)}
  input(id:string) {this.requests?.input(id)}
  connected(d:Paired) {
    return this.current(d) && [...this.peers].some(p=>p.device===d && p.ws.readyState===WebSocket.OPEN && p.authorized() && this.now()-p.lastBeat<=LEASE_MS)
  }
  private peers = new Set<Peer>()
  private leases = new Map<string, Lease>()
  private versions = new Map<string, number>()
  private interval?: NodeJS.Timeout
  private pending = new Map<string, { timer: NodeJS.Timeout; at: number }>()
  private told = new Map<string, string>()
  private manager: TerminalManager | null
  constructor(private catalog: Catalog, private current: (d: Paired) => boolean, private changed: () => void, private now = Date.now) {
    this.manager = catalog.backend.terminals
    // Also while the service is down, so that a Claude started then can ask
    // the phone later. With no peer and no lease the rest does nothing.
    this.manager?.observe(this)
  }

  start() {
    this.interval = setInterval(() => this.tick(), 2500)
    this.interval.unref()
  }
  stop() {
    clearInterval(this.interval)
    for (const id of this.leases.keys()) this.manager?.restoreDesktopGrid(id)
    for (const { timer } of this.pending.values()) clearTimeout(timer)
    this.pending.clear()
    this.told.clear()
    this.leases.clear()
    this.versions.clear()
    for (const peer of this.peers) peer.ws.terminate()
    this.peers.clear()
    this.changed()
  }
  dispose() {
    this.stop()
    this.manager?.observe()
  }
  tick() {
    for (const peer of this.peers) {
      if (!peer.ws.bufferedAmount) peer.read = this.now()
      if (!this.current(peer.device) || !peer.authorized() || this.now() - peer.lastBeat > LEASE_MS ||
          this.now() - peer.read > STUCK_MS) this.disconnect(peer)
      else this.pump(peer)
    }
  }
  get online() { return new Set([...this.peers].map(p => p.device.id)) }
  removed(projects: string[]) {
    for (const p of this.peers) for (const [id,w] of p.watches) {
      if (!projects.includes(w.project)) continue
      this.release(p,id)
      p.watches.delete(id)
      send(p,{type:'end',id})
    }
  }
  controls(d: Paired, id: string, epoch: number) {
    const lease = this.leases.get(id)
    if (!lease || lease.epoch !== epoch) return false
    const p = lease.peer
    return p.device === d && this.current(d) && p.authorized() && this.now() - p.lastBeat <= LEASE_MS
  }
  controller = (id: string) => this.leases.get(id)?.peer.device.name
  controllers() {
    const terms = this.manager?.list() ?? []
    return Array.from(this.leases, ([id, lease]) => ({
      id, name: lease.peer.device.name, title: terms.find(t => t.id === id)?.name || 'Terminal'
    }))
  }
  invalidate(id: string, revoked: boolean, access: Paired['access'] = []) {
    this.requests?.withdraw(id)
    for (const peer of this.peers) {
      if (peer.device.id === id) {
        send(peer, revoked ? { type: 'revoked' } : { type: 'permission', access, migrations: peer.device.migrations?.filter(m => access.some(a => a.project === m.to)) })
        this.disconnect(peer, revoked ? 4003 : 4001)
      }
    }
  }

  accept(ws: WebSocket, device: Paired,authorized:()=>boolean) {
    // First of all: an error nobody listens to would end Adar, also in the
    // sockets that are turned away below.
    ws.on('error', () => ws.terminate())
    // A grant can be replaced while the HTTP upgrade completes. Only an
    // explicit revocation may tell the phone to delete its credentials.
    if (!this.current(device) || !authorized()) { ws.close(4001); return }
    if (this.peers.size >= 24 && !this.online.has(device.id)) { ws.close(1013); return }
    // A resumed client must not inherit input rights or leave a stale connection.
    const peer: Peer = { ws, device,authorized, lastBeat: this.now(), watches: new Map(), limit: 0, reset: 0, read: this.now() }
    this.peers.add(peer)
    this.requests?.connected(device)
    for (const other of this.peers) if (other!==peer && other.device.id === device.id) this.disconnect(other, 4009)
    ws.once('close', () => this.disconnect(peer))
    ws.on('message', (data, binary) => {
      if (!this.peers.has(peer) || !this.current(device) || this.now() - peer.lastBeat > LEASE_MS) return this.disconnect(peer)
      if (peer.reset < this.now()) { peer.reset = this.now() + 1000; peer.limit = 0 }
      if (++peer.limit > 400) return this.disconnect(peer)
      try {
        if (!peer.authorized()) return this.disconnect(peer)
        if (binary) this.inputFrame(peer, data)
        else {
          const message = inbound.parse(JSON.parse(data.toString()))
          try { this.command(peer, message) }
          catch { send(peer, { type: 'error', ...('id' in message ? { id: message.id } : {}),
            op: message.type === 'take' || message.type === 'watch' || message.type === 'width' ? message.type : undefined,
            message:message.type==='width'?'The terminal changed on the Mac. Check the session.':'This session is no longer available or permission is missing on the Mac.' }) }
        }
      } catch { this.disconnect(peer) }
    })
    // Access might have changed after the client's HTTPS snapshot and
    // before this socket was authorized. The client must compare both.
    send(peer, { type: 'ready', v: VERSION, access: device.access, migrations: device.migrations })
    this.changed()
  }

  private disconnect(p: Peer, code?: number) {
    if (!this.peers.delete(p)) return
    this.requests?.disconnected(p.device)
    for (const id of p.watches.keys()) this.release(p, id)
    p.watches.clear()
    if (code) p.ws.close(code)
    else p.ws.terminate()
    this.changed()
  }

  private command(p: Peer, m: Inbound) {
    if (m.type === 'heartbeat') {
      p.lastBeat = this.now()
      send(p, { type: 'pong' })
      return
    }
    const id = m.id
    if (m.type === 'release' || m.type === 'unwatch') {
      this.release(p, id)
      if (m.type === 'unwatch') p.watches.delete(id)
      return
    }
    if (m.type === 'watch') {
      const folder = this.catalog.require(p.device, m.project, 'output')
      let s = this.manager?.snapshot(id)
      if (!s || s.owner !== folder.owner || (m.startedAt!==undefined && m.startedAt!==s.startedAt) || (!p.watches.has(id) && p.watches.size >= 6)) throw forbidden()
      if (this.leases.get(id)?.peer === p) {
        this.release(p, id)
        s = this.manager!.snapshot(id)
      }
      const w: Watch = { project: folder.id, channel: randomInt(1, 0x100000000), id, startedAt: s.startedAt, next: 0 }
      p.watches.set(id, w)
      const first = s.offset - s.replay.length
      this.tellStream(p, w, s, m.startedAt === s.startedAt && m.from !== undefined && m.from >= first && m.from <= s.offset ? m.from : undefined)
      this.pump(p)
      this.tellControl(p, id)
      return
    }
    const w = p.watches.get(id)
    if (!w || !this.manager) throw forbidden()
    const folder=this.catalog.require(p.device, w.project, 'output', 'terminal')
    const current=this.manager.snapshot(id)
    if (current.startedAt !== w.startedAt || current.owner!==folder.owner) throw forbidden()
    if (m.type==='width') {
      if (this.leases.get(id)?.peer!==p || !this.controls(p.device,id,m.epoch) || current.cols!==m.expected) throw forbidden()
      if (m.cols==null) this.manager.restoreDesktopGrid(id)
      else this.manager.narrowForMobile(id,m.expected,m.cols)
      return
    }
    if (m.version !== (this.versions.get(id) ?? 0)) {
      this.tellControl(p,id)
      send(p, { type: 'error', op: 'take', id, message: 'Someone else started typing here. Try again.' })
      return
    }
    if (this.leases.has(id)) this.manager.restoreDesktopGrid(id)
    this.leases.set(id, { peer: p, epoch: randomInt(1, 0x100000000), sequence: 0, request: m.request, before: [] })
    this.updateControl(id)
  }

  /** Where the output goes on: at `from`, or anew from the oldest the Mac keeps. */
  private tellStream(p: Peer, w: Watch, s: ReturnType<TerminalManager['snapshot']>, from?: number) {
    const reset = from === undefined
    const first = s.offset - s.replay.length
    w.next = from ?? first
    send(p, {
      type: 'stream', id: w.id, channel: w.channel, cols: s.cols, rows: s.rows, from: w.next, reset,
      // What a program drew on the whole screen is not lost: it draws it again.
      gap: reset && first > 0 && !s.cut, startedAt: s.startedAt, temporary: s.temporary,
      initial: reset && s.initial ? s.initial : undefined, mouse: reset && s.mouse ? s.mouse : undefined
    })
    if (reset && s.cut) this.manager?.redraw(w.id)
  }

  private reads(p: Peer, w: Watch) {
    return this.current(p.device) && allows(p.device, w.project, 'output') && !!this.catalog.byId(w.project)
  }

  /** Send what this phone has not had yet, a piece of each terminal at a
   * time, and no more than it reads. What the replay no longer holds is a gap
   * the phone is told about. */
  private pump(p: Peer) {
    let more = true
    while (more) {
      more = false
      for (const w of p.watches.values()) {
        if (p.ws.readyState !== WebSocket.OPEN || p.ws.bufferedAmount > FULL) return
        if (!this.reads(p, w)) continue
        let s: ReturnType<TerminalManager['snapshot']>
        try { s = this.manager!.snapshot(w.id) } catch { continue /* It ended: exit() says so. */ }
        if (s.startedAt !== w.startedAt || w.next >= s.offset) continue
        if (w.next < s.offset - s.replay.length) {
          this.tellStream(p, w, s)
          // The phone starts counting its keys again. Whatever it typed before
          // it reads this was typed with the same keyboard, still its own.
          const lease = this.leases.get(w.id)
          if (lease?.peer === p) {
            lease.before = [...lease.before, { epoch: lease.epoch, sequence: lease.sequence }].slice(-32)
            lease.epoch = randomInt(1, 0x100000000)
            lease.sequence = 0
          }
          this.tellControl(p, w.id)
        }
        const start = w.next - (s.offset - s.replay.length)
        let end = Math.min(s.replay.length, start + CHUNK)
        // Never half of a character of two units.
        if (end < s.replay.length && /[\ud800-\udbff]/.test(s.replay[end - 1])) end--
        this.output(p, w, s.replay.slice(start, end))
        more = true
      }
    }
  }
  private output(p: Peer, w: Watch, data: string) {
    const from = w.next
    w.next += data.length
    send(p, frame(w.channel, 0, from, data), () => {
      p.read = this.now()
      if (this.peers.has(p) && p.ws.bufferedAmount < FULL / 2) this.pump(p)
    })
  }

  private inputFrame(p: Peer, data: RawData) {
    const raw = Array.isArray(data) ? Buffer.concat(data) : data
    const input = decode(raw, MAX_INPUT)
    if (!input || !input.epoch) throw forbidden()
    const stream = [...p.watches.values()].find(w => w.channel === input.channel)
    if (!stream || !this.manager) return
    const { id, startedAt, project } = stream
    // Never retain rejected keys or send them back to a later lease.
    const refuse = () => send(p, { type: 'error', id, op: 'input',
      message: 'The Mac did not accept the last input. Check the output before going on.' })
    const lease = this.leases.get(id)
    const count = lease?.epoch === input.epoch ? lease : lease?.before.find(c => c.epoch === input.epoch)
    if (!lease || !count || lease.peer !== p || input.seq !== count.sequence + 1) {
      if (lease?.peer === p && count) this.release(p, id)
      else this.tellControl(p, id)
      return refuse()
    }
    try {
      const f = this.catalog.require(p.device, project, 'output', 'terminal')
      const s = this.manager.snapshot(id)
      if (s.owner !== f.owner || s.startedAt !== startedAt) throw forbidden()
      count.sequence++
      // Keys arrive in order: none of an earlier count can come after this one.
      lease.before = count === lease ? [] : lease.before.slice(lease.before.indexOf(count))
      this.manager.writeRemote(id, input.data)
    } catch {
      // The agent or its terminal ended as this key was on its way. It was
      // not typed anywhere, and the keyboard has to be asked for again.
      this.release(p, id)
      refuse()
    }
  }

  private tellControl(p: Peer, id: string) {
    const lease = this.leases.get(id)
    send(p, { type: 'control', id, by: lease?.peer.device.name ?? '', version: this.versions.get(id) ?? 0,
      epoch: lease?.peer === p ? lease.epoch : 0, request: lease?.peer === p ? lease.request : undefined })
  }
  private updateControl(id: string) {
    this.versions.set(id, randomInt(1, 0x100000000))
    for (const p of this.peers) if (p.watches.has(id)) this.tellControl(p, id)
    this.changed()
  }
  private release(p: Peer, id: string) {
    if (this.leases.get(id)?.peer === p) this.local(id)
  }
  local(id: string) {
    if (this.leases.delete(id)) {
      this.manager?.restoreDesktopGrid(id)
      this.updateControl(id)
    }
  }
  data(id: string, from: number, data: string) {
    if (!data) return
    for (const p of this.peers) {
      const w = p.watches.get(id)
      // One that is behind gets it from the replay when it has read the rest.
      if (w && w.next === from && p.ws.bufferedAmount <= FULL && this.reads(p, w)) this.output(p, w, data)
    }
  }
  resize(id: string, cols: number, rows: number, temporary=false) {
    for (const p of this.peers) {
      const w=p.watches.get(id)
      if (w && this.reads(p, w))
        send(p, { type: 'resize', id, cols, rows, temporary })
    }
  }
  exit(id: string, final?: Parameters<TerminalObserver['exit']>[1]) {
    this.requests?.exit(id)
    this.local(id)
    this.versions.delete(id)
    this.told.delete(id)
    // It is still listed at this point, which is how its folder is known. The
    // refresh goes out later, when the list no longer has it.
    const owner = this.peers.size ? this.manager?.list().find(t => t.id === id)?.owner : undefined
    if (owner) this.opened(owner)
    for (const p of this.peers) {
      const w = p.watches.get(id)
      if (!w) continue
      p.watches.delete(id)
      if (!p.authorized() || !this.reads(p, w)) continue
      // The next drain callback can no longer read this PTY. Queue its last
      // bounded tail before 'end', without keeping dead sessions around.
      if (final?.startedAt === w.startedAt && w.next < final.offset) {
        const missing = final.offset - w.next
        if (missing <= final.replay.length) {
          const tail = final.replay.slice(-missing)
          if (p.ws.bufferedAmount + Buffer.byteLength(tail) + 128 <= STUCK) this.output(p, w, tail)
        }
      }
      const gap = final && (final.startedAt !== w.startedAt || w.next !== final.offset)
      send(p, { type: 'end', id, gap: gap || undefined })
    }
  }

  direct(d: Paired, event: Outbound) {
    for (const p of this.peers) if (p.device === d && this.current(d)) send(p, event)
  }

  /** A terminal opened or closed, on the Mac or from a phone. */
  opened(owner: string) {
    const f = this.catalog.byPath(owner)
    if (f) this.refresh(f.id, 'terminals')
  }

  refresh(project?: string, topic: 'projects' | 'git' | 'terminals' = 'projects', wait = 350) {
    if (!this.peers.size) return
    const key = topic + ':' + project
    const at = this.now() + wait
    const pending = this.pending.get(key)
    if (pending && pending.at <= at) return
    clearTimeout(pending?.timer)
    this.pending.set(key, { at, timer: setTimeout(() => {
      this.pending.delete(key)
      for (const p of this.peers) {
        if (this.current(p.device) && (!project || allows(p.device, project))) {
          send(p, { type: 'refresh', project, topic })
        }
      }
    }, wait) })
  }

  event(e: AdarEvent) {
    if (!this.peers.size) return
    if (e.type === 'repo-changed' || e.type === 'terminal-info') {
      const f = this.catalog.byPath(e.type === 'repo-changed' ? e.repoPath : e.info.owner)
      if (!f) return
      if (e.type === 'repo-changed') return this.refresh(f.id, 'git')
      // Some programs change their title several times a second. What an
      // agent needs is told at once, the words on a tab can wait.
      const { title: _title, command: _command, cwd: _cwd, ...rest } = e.info
      const state = JSON.stringify(rest)
      const words = this.told.get(e.info.id) === state
      this.told.set(e.info.id, state)
      this.refresh(f.id, 'terminals', words ? 2000 : undefined)
    }
  }
}
