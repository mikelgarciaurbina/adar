import { join } from 'node:path'
import { adminRequest, result, snapshot, type AdminState, type Power } from '@shared/mobile'
import type { AdarEvent, AppSettings, RepoInfo } from '@shared/types'
import type { Backend } from '../backend'
import { withoutGitPrompts } from '../git/runner'
import { Turns } from './turns'
import { ClaudeRequests } from './claude'
import { allows, forbidden, Pairing, type Paired } from './access'
import { Catalog } from './catalog'
import { MobileServer, type Route, type Service } from './server'
import { Streams } from './streams'
import { Tailscale, type Network,type Host } from './tailscale'
import { desktopIdentity, IdentityError, type Identity } from './identity'
import type { SecretBox } from '../hosting/auth'
import { DesktopTabs, type TabWindow } from './tabs'
import { Operations } from './operations'

const identityChanged = 'The Tailscale address or identity changed. Check this Mac before linking again.'

export interface MobileDeps {
  backend: Backend
  dataDir: string
  network?: Network
  secrets?: SecretBox
  identity?:(ip:string)=>Identity
  window?: TabWindow
  battery(): boolean
  preventSleep(): () => void
  emit(event: AdarEvent): void
}

/** Owned by Electron, independently of BrowserWindow. Losing Tailscale or going to
 * sleep destroys the socket, pairing challenge and keyboard leases together. */
export class Mobile implements Service {
  readonly pairing: Pairing
  readonly streams: Streams
  readonly catalog: Catalog
  readonly operations: Operations
  readonly tabs: DesktopTabs
  readonly turns: Turns
  readonly requests:ClaudeRequests
  private network: Network
  private release?: () => void
  private server?: MobileServer
  private retry?: NodeJS.Timeout
  private expiry?: NodeJS.Timeout
  private running = false
  private suspended = false
  private generation = 0
  private host?: Host
  private identityProblem=false
  private certificateExpires?:number
  private problem?: string

  constructor(private deps: MobileDeps) {
    this.network = deps.network ?? new Tailscale()
    this.pairing = new Pairing(join(deps.dataDir, 'mobile', 'devices.json'), (id, revoke) => {
      this.streams.invalidate(id, revoke, this.pairing.config.devices.find(d => d.id === id)?.access)
      this.operations.invalidate(id, revoke, this.pairing.config.devices.find(d => d.id === id))
      this.turns.restrict()
    })
    this.catalog = new Catalog(deps.backend, ids=>{this.streams.removed(ids);this.streams.refresh()}, this.pairing)
    this.streams = new Streams(this.catalog, d => this.current(d), () => this.broadcast())
    this.requests=this.streams.requests=new ClaudeRequests(this.catalog,
      ()=>this.running && this.pairing.config.claudeRequests?this.pairing.config.devices:[],
      d=>this.streams.connected(d),id=>this.streams.refresh(id,'terminals'),Date.now,
      ()=>this.pairing.config.enabled && this.pairing.config.claudeRequests?this.pairing.config.devices:[])
    this.turns=new Turns(this.catalog,project=>this.running && this.pairing.config.devices.some(d=>allows(d,project)),
      project=>this.streams.refresh(project,'terminals'))
    this.tabs=new DesktopTabs(this.catalog,deps.emit,deps.window)
    this.operations = new Operations(this.catalog, this.streams, this.tabs, d => this.current(d), deps.emit, join(deps.dataDir, 'mobile'))
  }

  private broadcast() {
    this.deps.emit({ type: 'mobile-status', online: this.streams.online.size, controlling: this.streams.controllers().length })
  }

  settingsChanged(settings:AppSettings, groups:boolean) {
    if (!this.running) return
    if (groups) this.catalog.groups(settings)
    this.streams.refresh()
  }
  event(event: AdarEvent) {
    if (event.type==='terminal-exit') this.requests.exit(event.id)
    // An agent that ends with the service down leaves its pictures too.
    this.operations.event(event)
    if (!this.running) return
    if (event.type==='terminal-info') this.requests.state(event.info)
    if (event.type==='repo-changed') this.catalog.invalidate(event.repoPath)
    this.turns.event(event)
    this.streams.event(event)
  }
  admit(info: RepoInfo) {
    const folder = this.catalog.admit(info)
    if (folder && this.running) this.streams.refresh(folder.id)
  }
  current(d: Paired) { return this.running && this.pairing.current(d) }

  powerChanged() {
    const { awake, acOnly } = this.pairing.config
    const prevent = this.running && awake && !(acOnly && this.deps.battery())
    if (prevent && !this.release) this.release = this.deps.preventSleep()
    if (!prevent && this.release) { this.release(); this.release = undefined }
    if (this.running) this.streams.refresh()
  }
  private power(): Power {
    const { awake, acOnly } = this.pairing.config
    return { awake, acOnly, preventingSleep: !!this.release, onBattery: this.deps.battery() }
  }

  /** A cancelled quit leaves the service alone. A real quit calls suspend. */
  suspend() { this.suspended = true; this.stop() }
  dispose() { this.suspend();this.operations.dispose();this.streams.dispose();this.requests.dispose() }
  resume() {
    this.suspended = false
    if (this.pairing.config.enabled) void this.start()
  }
  private stop() {
    this.generation++
    this.running = false
    clearTimeout(this.retry)
    clearInterval(this.expiry)
    this.pairing.cancel()
    this.server?.close()
    this.server = undefined
    this.network.stop()
    this.requests.stop()
    this.streams.stop()
    this.operations.stop()
    this.turns.stop()
    this.catalog.invalidate()
    this.tabs.stop()
    this.powerChanged()
  }
  private lost(problem: string) {
    this.stop()
    this.problem = problem
    if (this.pairing.config.enabled && !this.suspended) {
      this.retry = setTimeout(() => void this.start(), 30_000)
      this.retry.unref()
    }
  }

  private differentHost(host: Host) {
    const { devices, consent, node } = this.pairing.config
    return devices.length > 0 && (consent !== host.url || node !== host.node)
  }
  private identity(host: Host) {
    const ip = new URL(host.url).hostname
    return this.deps.identity?.(ip) ?? desktopIdentity(join(this.deps.dataDir,'mobile'),ip,this.deps.secrets,!!this.pairing.config.devices.length)
  }

  private async start() {
    this.stop()
    const { enabled, consent } = this.pairing.config
    if (!enabled || this.suspended) return
    const generation = this.generation
    try {
      const host = await this.network.inspect()
      if (generation !== this.generation) return
      this.host = host
      if (host.url!==consent || host.node!==this.pairing.config.node) {
        this.pairing.disable()
        this.identityProblem=this.differentHost(host)
        this.problem = identityChanged
        return
      }
      const identity=this.identity(host)
      this.identityProblem=false
      this.certificateExpires=identity.expires
      const server = this.server = new MobileServer(host, this,identity,this.network)
      const port = await server.listen()
      if (generation !== this.generation) return server.close()
      server.failed = () => {
        if (generation === this.generation) this.lost('Mobile access stopped unexpectedly. Adar will try again shortly.')
      }
      this.network.watch(host, port, reason => {
        if (generation === this.generation) this.lost(reason)
      })
      if (generation !== this.generation) return
      this.running = true
      this.problem = undefined
      // Devices refuse an expired certificate without saying why. Starting
      // again finds out here, and Settings tells the user what to do.
      this.expiry = setInterval(() => { if (identity.expires <= Date.now()) void this.start() }, 3_600_000)
      this.expiry.unref()
      this.streams.start()
      this.requests.resume()
      for (const t of this.deps.backend.terminals?.list() ?? []) this.turns.terminal(t,true)
      this.powerChanged()
      server.ready()
    } catch (e) {
      if (generation!==this.generation) return
      this.identityProblem=e instanceof IdentityError
      if (e instanceof IdentityError && !e.later) this.pairing.disable()
      this.lost((e as NodeJS.ErrnoException).code==='EADDRINUSE'?'Port 43871 is already in use on this Mac. Close the other service and try again.':
        e instanceof Error ? e.message : 'Check Tailscale and try again.')
    }
  }

  async admin(input: unknown): Promise<AdminState> {
    const a = adminRequest.parse(input)
    switch (a.action) {
      case 'probe': {
        if (this.pairing.config.enabled) {
          if (!this.running) await this.start()
        } else {
          const generation = this.generation
          try {
            const host = await this.network.inspect()
            if (generation !== this.generation) break
            this.host = host
            // A user returning to the original tailnet keeps the approved
            // devices. Check the existing key before offering to enable them.
            if (this.differentHost(host)) throw new IdentityError(identityChanged)
            if (this.pairing.config.devices.length) this.certificateExpires = this.identity(host).expires
            this.identityProblem = false
            this.problem = undefined
          } catch (e) {
            if (generation !== this.generation) break
            this.identityProblem = e instanceof IdentityError
            if (!this.identityProblem) this.host = undefined
            this.problem = e instanceof Error ? e.message : 'Check Tailscale.'
          }
        }
        break
      }
      case 'enable':
        if (!this.host || this.differentHost(this.host) || a.consent !== this.host.url) throw new Error('Review the Tailscale address again.')
        this.pairing.enable(a.consent,this.host.node)
        await this.start()
        break
      case 'resetIdentity': {
        const generation = this.generation
        const fresh=await this.network.inspect()
        if (generation !== this.generation || this.suspended) throw new Error('Mobile access changed. Check this Mac and try again.')
        desktopIdentity(join(this.deps.dataDir,'mobile'),new URL(fresh.url).hostname,this.deps.secrets,false,()=>{
          this.pairing.reset()
          this.stop()
          this.host=fresh
          this.certificateExpires=undefined
          this.identityProblem=true
          this.problem='Reset the mobile identity before linking a device.'
        })
        this.identityProblem=false
        this.problem=undefined
        break
      }
      case 'disable':
        this.stop()
        this.pairing.disable()
        this.problem = undefined
        break
      case 'power':
        this.pairing.setPower(a.awake, a.acOnly)
        this.powerChanged()
        break
      case 'invite':
        if (!this.running || !this.host || !this.server) throw new Error('Check Tailscale and try again.')
        this.pairing.invite(this.host.url,this.server.pin)
        break
      case 'cancel': this.pairing.cancel(); break
      case 'approve':
        this.catalog.validate(a.access)
        this.pairing.approve(a.request, a.access)
        break
      case 'change':
        this.catalog.validate(a.access)
        this.pairing.change(a.device, a.access)
        break
      case 'revoke': this.pairing.change(a.device); break
      case 'release': this.requests.input(a.id); this.streams.local(a.id); break
      case 'claudeRequests':
        this.pairing.setClaudeRequests(a.enabled)
        if (a.enabled) this.requests.resume()
        else this.requests.stop()
        break
      case 'inspect': break
    }
    const projects = await this.catalog.list()
    const { enabled, consent } = this.pairing.config
    return {
      enabled, running: this.running, host: this.host?.url, consentHost: consent, problem: this.problem,claudeRequests:this.pairing.config.claudeRequests,
      identityProblem:this.identityProblem, certificateExpires:this.certificateExpires,
      power: this.power(), projects, controllers: this.streams.controllers(),
      ...this.pairing.inspect(this.streams.online)
    }
  }

  handle(d: Paired, route: Route, body: unknown) {
    return withoutGitPrompts(() => this.dispatch(d, route, body))
  }

  private async dispatch(d: Paired, route: Route, body: unknown) {
    if (!this.current(d) || !this.host) throw forbidden()
    if (route === 'snapshot') {
      const mac = this.host.name
      const data=await this.catalog.snapshot(d, mac, this.power(), this.streams.controller, this.turns)
      const sessions=this.deps.backend.terminals?.list() ?? []
      for (const t of data.terminals) {
        const info=sessions.find(i=>i.id===t.id && i.startedAt===t.startedAt && i.agentRun===t.agentRun)
        if (info) t.pendingImages=this.operations.pendingImages(d,t)
        const request=info && this.requests.request(info,d)
        if (request) {
          t.request=request
          t.state='needs-you'
          t.known=true
        }
      }
      return snapshot.parse(data)
    }
    const generation = this.generation
    const answer = await this.operations.handle(d, route, body, (current = d) => {
      if (generation !== this.generation || current.id !== d.id || !this.current(current)) throw forbidden()
    })
    // Like the reads, nothing leaves the Mac that the protocol does not name.
    return route === 'read' ? answer : result.parse(answer)
  }
}
