// HTTPS and WSS share one listener on the Mac's private IP. There is no
// renderer, IPC, static file handler, CORS or GET API on this listener.
import type { IncomingMessage, ServerResponse } from 'node:http'
import {createServer,type Server} from 'node:https'
import type {Identity} from './identity'
import type {Network,Host} from './tailscale'
import type { AddressInfo } from 'node:net'
import { WebSocketServer } from 'ws'
import { claim, linkRequest, MAX_INPUT, MAX_REQUEST, MAX_RESPONSE, uploadMs, VERSION } from '@shared/mobile'
import { forbidden, invalid, RemoteError, type Paired, type Pairing } from './access'
import type { Streams } from './streams'

export type Route = 'snapshot' | 'read' | 'act' | 'result' | 'cancel' | 'checked'
export interface Service {
  pairing: Pairing
  streams: Streams
  current(device: Paired): boolean
  handle(device: Paired, route: Route, body: unknown): Promise<unknown>
}

const busy = () => new RemoteError('BUSY', 'El Mac está ocupado. Espera un momento.', 429)
const tooBig = () => new RemoteError('TOO_LARGE', 'Se supera el límite. Abre este contenido en el Mac.', 413)

function send(res: ServerResponse, status: number, body: unknown) {
  const json = JSON.stringify(body)
  if (Buffer.byteLength(json) > MAX_RESPONSE) throw tooBig()
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store',
    'Content-Length': Buffer.byteLength(json),
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
  })
  res.end(json)
}

// Node has one limit for every request, and it must let a photo through on a
// slow link. This is the one each request really has: short, unless a linked
// device is sending something large. It also ends the ones already refused.
const deadlines = new WeakMap<IncomingMessage, NodeJS.Timeout>()
function arriveIn(req: IncomingMessage, ms: number) {
  clearTimeout(deadlines.get(req))
  const timer = setTimeout(() => { if (!req.complete) req.socket.destroy() }, ms)
  deadlines.set(req, timer.unref())
}

async function parse(req: IncomingMessage, limit: number, allowed?: () => boolean) {
  if (req.method !== 'POST' || !/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? '')) throw invalid()
  if (Number(req.headers['content-length']) > limit) throw tooBig()
  let size = 0
  const parts: Buffer[] = []
  for await (const part of req) {
    size += part.length
    if (size > limit) throw tooBig()
    if (allowed && !allowed()) throw forbidden()
    parts.push(part)
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown }
  catch { throw invalid() }
}

export class MobileServer {
  private server:Server
  private address:string
  private port:number
  private byPeer=new Map<string,number>()
  private closed=false
  readonly pin:string
  private sockets = new WebSocketServer({ noServer: true, clientTracking: false, perMessageDeflate: false, maxPayload: MAX_INPUT + 16 })
  private enabled = false
  private inFlight = new Map<string, number>()
  private reset = 0
  private requests = 0
  private host: string
  /** It stopped listening by itself. */
  failed?: () => void

  constructor(private hostInfo:Host,private service:Service,identity:Identity,private network:Network) {
    this.host=new URL(hostInfo.url).host
    this.pin=identity.pin
    const {address,port}=network.bind(hostInfo)
    this.address=address
    this.port=port
    this.server=createServer({
      key:identity.key,cert:identity.cert,minVersion:'TLSv1.2',handshakeTimeout:5000,
      headersTimeout:8000,requestTimeout:uploadMs(MAX_REQUEST)+30_000,connectionsCheckingInterval:5000,
      maxHeaderSize:8192,keepAliveTimeout:20_000
    })
    this.server.on('connection',socket=>{
      const ip=socket.remoteAddress
      if (!ip || socket.localAddress!==address || (this.byPeer.get(ip) ?? 0)>=24) return socket.destroy()
      this.byPeer.set(ip,(this.byPeer.get(ip) ?? 0)+1)
      socket.once('close',()=>{
        const n=(this.byPeer.get(ip) ?? 1)-1
        if (n>0) this.byPeer.set(ip,n)
        else this.byPeer.delete(ip)
      })
    })
    this.server.maxConnections = 96
    this.server.on('error', () => { this.close(); this.failed?.() })
    this.server.on('request', (req, res) => {
      arriveIn(req, uploadMs(0))
      req.once('close', () => clearTimeout(deadlines.get(req)))
      void this.process(req, res).catch(err => {
        if (res.headersSent) { res.destroy(); return }
        const e = err instanceof RemoteError ? err : new RemoteError('MAC', 'No se pudo completar la petición en el Mac.', 500)
        send(res, e.status, { code: e.code, message: e.message })
      })
    })
    this.server.on('upgrade', (req, socket, head) => {
      socket.on('error', () => socket.destroy())
      void this.check(req).then(peer=>{
        if (req.url !== '/v1/events' || req.headers.upgrade?.toLowerCase() !== 'websocket') throw invalid()
        const device = this.service.pairing.authenticate(req.headers.authorization,peer)
        if (!this.service.current(device)) throw forbidden()
        this.sockets.handleUpgrade(req, socket, head, ws => this.service.streams.accept(ws,device,()=>this.enabled && this.network.current(req.socket.remoteAddress ?? '',peer)))
      }).catch(()=>{
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      })
    })
  }

  private async check(req: IncomingMessage) {
    const h=req.headers
    const ip=req.socket.remoteAddress
    // Network.framework can omit the non-default port in its WebSocket
    // Host header. Only this authenticated upgrade may name the bare IP.
    const appleUpgrade = req.method === 'GET' && req.url === '/v1/events' && h.upgrade?.toLowerCase() === 'websocket' &&
      h.host === new URL(this.hostInfo.url).hostname && req.socket.localPort === this.port
    if (!this.enabled || !ip || req.socket.localAddress!==this.address || (h.host!==this.host && !appleUpgrade) ||
        Object.keys(h).some(k=>k.startsWith('x-forwarded-') || k.startsWith('tailscale-') || k==='forwarded') ||
        (h.origin!==undefined && h.origin!==this.hostInfo.url)) throw forbidden()
    if (this.reset<Date.now()) {this.reset=Date.now()+1000;this.requests=0}
    if (++this.requests>240) throw busy()
    const peer=await this.network.peer(ip)
    if (!this.enabled || req.socket.destroyed || !this.network.current(ip,peer)) throw forbidden()
    return peer
  }

  private async process(req: IncomingMessage, res: ServerResponse) {
    const peer=await this.check(req)
    const current=()=>this.enabled && this.network.current(req.socket.remoteAddress ?? '',peer)
    const route = /^\/v1\/(ping|claim|link|snapshot|read|act|result|cancel|checked)$/.exec(req.url ?? '')?.[1]
    if (!route) throw new RemoteError('VERSION', 'Actualiza Adar en ambos equipos.', 426)
    const { pairing } = this.service
    if (route === 'claim' || route === 'ping') {
      const body = await parse(req, 2048)
      if (!current()) throw forbidden()
      if (route === 'claim') {
        const input = claim.safeParse(body)
        if (!input.success) throw invalid()
        pairing.request(input.data,peer)
      }
      return send(res, 200, route==='ping'?{v:VERSION,pin:this.pin}:{v:VERSION})
    }
    if (route === 'link') {
      const input = linkRequest.safeParse(await parse(req, 1024))
      if (!input.success) throw invalid()
      if (!current()) throw forbidden()
      if (input.data.withdraw) return send(res, 200, { v: VERSION, withdrawn: pairing.withdraw(req.headers.authorization, peer) })
      pairing.authenticate(req.headers.authorization, peer, true)
      return send(res, 200, { v: VERSION })
    }
    const device = pairing.authenticate(req.headers.authorization,peer)
    if (!this.service.current(device)) throw forbidden()
    const active = this.inFlight.get(device.id) ?? 0
    // A group of slow history requests must not block checking or cancelling
    // an operation. Bound the reserve too, independently on each device.
    if (active >= (route === 'cancel' || route === 'result' ? 16 : 12)) throw busy()
    this.inFlight.set(device.id, active + 1)
    try {
      const allowed = () => current() && this.service.current(device)
      if (route === 'act') arriveIn(req, uploadMs(Number(req.headers['content-length']) || 0))
      const body = await parse(req, route === 'act' ? MAX_REQUEST : 64 * 1024, allowed)
      if (!allowed()) throw forbidden()
      const response = await this.service.handle(device, route as Route, body)
      if (!current() || !this.service.current(device)) throw forbidden()
      send(res, 200, response)
    } finally {
      const n = this.inFlight.get(device.id)! - 1
      if (n) this.inFlight.set(device.id, n)
      else this.inFlight.delete(device.id)
    }
  }

  listen(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject)
      this.server.once('close', () => reject(forbidden()))
      this.server.listen(this.port,this.address,()=>{
        if (this.closed) {this.server.close();reject(forbidden());return}
        this.port=(this.server.address() as AddressInfo).port
        resolve(this.port)
      })
    })
  }
  ready() { this.enabled = true }
  close() {
    this.closed=true
    this.enabled = false
    this.server.close()
    this.server.closeAllConnections()
    this.sockets.close()
  }
}
