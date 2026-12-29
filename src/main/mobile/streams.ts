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
}
interface Peer {
  authorized:()=>boolean
  ws: WebSocket
  device: Paired
  watches: Map<string, Watch>
  lastBeat: number
  limit: number
  reset: number
}
interface Lease { peer: Peer; epoch: number; sequence: number; request: number }

function send(peer: Peer, data: Outbound | ArrayBuffer) {
  if (peer.ws.readyState !== WebSocket.OPEN) return
  // A slow mobile reader catches up from the Mac's bounded replay buffer.
  // Never back-pressure Desktop, let alone pause the process running in the PTY.
  if (peer.ws.bufferedAmount > 2_000_000) return peer.ws.terminate()
  try { peer.ws.send(data instanceof ArrayBuffer ? data : JSON.stringify(data)) }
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
  private pending = new Map<string, NodeJS.Timeout>()
  private manager: TerminalManager | null
  constructor(private catalog: Catalog, private current: (d: Paired) => boolean, private changed: () => void, private now = Date.now) {
    this.manager = catalog.backend.terminals
  }

  start() {
    this.manager?.observe(this)
    this.interval = setInterval(() => this.tick(), 2500)
    this.interval.unref()
  }
  stop() {
    clearInterval(this.interval)
    this.manager?.observe()
    for (const id of this.leases.keys()) this.manager?.restoreDesktopGrid(id)
    for (const t of this.pending.values()) clearTimeout(t)
    this.pending.clear()
    this.leases.clear()
    this.versions.clear()
    for (const peer of this.peers) peer.ws.terminate()
    this.peers.clear()
    this.changed()
  }
  tick() {
    for (const peer of this.peers) {
      if (!this.current(peer.device) || !peer.authorized() || this.now() - peer.lastBeat > LEASE_MS) this.disconnect(peer)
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
        send(peer, revoked ? { type: 'revoked' } : { type: 'permission', access })
        this.disconnect(peer, revoked ? 4003 : 4001)
      }
    }
  }

  accept(ws: WebSocket, device: Paired,authorized:()=>boolean) {
    // A grant can be replaced while the HTTP upgrade completes. Only an
    // explicit revocation may tell the phone to delete its credentials.
    if (!this.current(device) || !authorized()) { ws.close(4001); return }
    if (this.peers.size >= 24 && !this.online.has(device.id)) { ws.close(1013); return }
    // A resumed client must not inherit input rights or leave a stale connection.
    const peer: Peer = { ws, device,authorized, lastBeat: this.now(), watches: new Map(), limit: 0, reset: 0 }
    this.peers.add(peer)
    this.requests?.connected(device)
    for (const other of this.peers) if (other!==peer && other.device.id === device.id) this.disconnect(other, 4009)
    ws.on('error', () => this.disconnect(peer))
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
            message:message.type==='width'?'El tamaño o el control de la terminal ha cambiado. Revisa la sesión.':'Esta sesión ya no está disponible o falta permiso en el Mac.' }) }
        }
      } catch { this.disconnect(peer) }
    })
    // Access might have changed after the client's HTTPS snapshot and
    // before this socket was authorized. The client must compare both.
    send(peer, { type: 'ready', v: VERSION, access: device.access })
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
      const channel = randomInt(1, 0x100000000)
      p.watches.set(id, { project: folder.id, channel, id, startedAt: s.startedAt })
      const first = s.offset - s.replay.length
      const resume = m.startedAt === s.startedAt && m.from !== undefined && m.from >= first && m.from <= s.offset
      const from = resume ? m.from! : first
      send(p, {
        type: 'stream', id, channel, cols: s.cols, rows: s.rows, from, reset: !resume,
        gap: !resume && first > 0, startedAt: s.startedAt, temporary: s.temporary,
        initial: !resume && s.initial ? s.initial : undefined
      })
      if (s.offset > from) send(p, frame(channel, 0, from, s.replay.slice(from - first)))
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
      send(p, { type: 'error', op: 'take', id, message: 'El control ha cambiado. Revisa quién tiene el teclado.' })
      return
    }
    if (this.leases.has(id)) this.manager.restoreDesktopGrid(id)
    this.leases.set(id, { peer: p, epoch: randomInt(1, 0x100000000), sequence: 0, request: m.request })
    this.updateControl(id)
  }

  private inputFrame(p: Peer, data: RawData) {
    const raw = Array.isArray(data) ? Buffer.concat(data) : data
    const input = decode(raw, MAX_INPUT)
    if (!input || !input.epoch) throw forbidden()
    const stream = [...p.watches.values()].find(w => w.channel === input.channel)
    if (!stream || !this.manager) return
    const { id, startedAt, project } = stream
    const lease = this.leases.get(id)
    if (!lease || lease.peer !== p || lease.epoch !== input.epoch || input.seq !== lease.sequence + 1) {
      if (lease?.peer === p && lease.epoch === input.epoch) this.release(p, id)
      else this.tellControl(p, id)
      // Never retain rejected keys or send them back to a later lease.
      send(p, { type: 'error', id, op: 'input', message: 'El Mac no aceptó la última entrada. Revisa la salida y el control antes de seguir.' })
      return
    }
    const f = this.catalog.require(p.device, project, 'output', 'terminal')
    const s = this.manager.snapshot(id)
    if (s.owner !== f.owner || s.startedAt !== startedAt) throw forbidden()
    lease.sequence++
    this.manager.writeRemote(id, input.data)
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
      if (w && this.current(p.device) && allows(p.device, w.project, 'output') && this.catalog.byId(w.project)) send(p, frame(w.channel, 0, from, data))
    }
  }
  resize(id: string, cols: number, rows: number, temporary=false) {
    for (const p of this.peers) {
      const w=p.watches.get(id)
      if (w && this.current(p.device) && allows(p.device,w.project,'output') && this.catalog.byId(w.project))
        send(p, { type: 'resize', id, cols, rows, temporary })
    }
  }
  exit(id: string) {
    this.requests?.exit(id)
    this.local(id)
    this.versions.delete(id)
    for (const p of this.peers) {
      const w = p.watches.get(id)
      if (w) this.refresh(w.project, 'terminals')
    }
    for (const p of this.peers) if (p.watches.delete(id)) send(p, { type: 'end', id })
  }

  direct(d: Paired, event: Outbound) {
    for (const p of this.peers) if (p.device === d && this.current(d)) send(p, event)
  }

  refresh(project?: string, topic: 'projects' | 'git' | 'terminals' = 'projects') {
    if (!this.peers.size) return
    const key = topic + ':' + project
    if (this.pending.has(key)) return
    this.pending.set(key, setTimeout(() => {
      this.pending.delete(key)
      for (const p of this.peers) {
        if (this.current(p.device) && (!project || allows(p.device, project))) {
          send(p, { type: 'refresh', project, topic })
        }
      }
    }, 350))
  }

  event(e: AdarEvent) {
    if (!this.peers.size) return
    if (e.type === 'repo-changed' || e.type === 'terminal-info') {
      const f = this.catalog.byPath(e.type === 'repo-changed' ? e.repoPath : e.info.owner)
      if (f) this.refresh(f.id, e.type === 'repo-changed' ? 'git' : 'terminals')
    }
  }
}
