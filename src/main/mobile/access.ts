import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { z } from 'zod'
import {
  access, claim, comparisonCode, comparisonText, digest, endpoint, migrations, opaqueId, PAIR_MS, VERSION,
  type AdminState, type Claim, type Grant, type Selection
} from '@shared/mobile'

export class RemoteError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message)
  }
}
export const forbidden = () => new RemoteError('FORBIDDEN', 'El Mac no permite esta acción.', 403)
export const stale = () => new RemoteError('STALE', 'Ha cambiado en el Mac. Actualiza la vista y vuelve a comprobarlo.', 409)
export const invalid = () => new RemoteError('INVALID', 'Petición no válida.')
export const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

const device = z.strictObject({
  peer:digest, migrations, withdrawUntil: z.number().optional(),
  id: opaqueId, name: claim.shape.name, kind: claim.shape.kind, proof: digest, access, lastSeen: z.number()
})
export type Paired = z.infer<typeof device>
const settings = z.strictObject({
  node:digest.optional(),
  claudeRequests:z.boolean().default(false),
  enabled: z.boolean(), consent: z.string(), awake: z.boolean(), acOnly: z.boolean(), devices: z.array(device).max(64)
})
// Up to Adar 0.43 an id carried the number macOS gave the disk in that boot.
// The ones that last are longer.
const earlierId = /^[0-9a-f]{32}$/
type State = z.infer<typeof settings>
type Invite = NonNullable<AdminState['invitation']>
type Pending = NonNullable<AdminState['pending']>
type Invalidate = (device: string, revoked: boolean) => void

function equal(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export function allows(device: Paired, project: string, ...needs: Grant[]): boolean {
  const p = device.access.find(a => a.project === project)
  return !!p && p.grants.includes('status') && needs.every(g => p.grants.includes(g))
}

function normalize(selections: Selection[]): Selection[] {
  const selected = access.parse(selections)
  if (new Set(selected.map(s => s.project)).size !== selected.length) throw invalid()
  return selected.map(s => ({ project: s.project, grants: [...new Set(s.grants)] })).filter(s => s.grants.includes('status'))
}

/** Only a digest of a random, mobile-generated 256-bit bearer is ever stored here.
 * No pending claims survive a restart, sleep, network change or service stop. */
export class Pairing {
  private state: State = { enabled: false, claudeRequests:false, consent: '', awake: false, acOnly: true, devices: [] }
  private offer?: Invite
  private waiting?: Pending & { proof: string; peer:string }
  private confirming?: { entry: Paired; expires: number }
  private attempts = 0

  constructor(private file: string, private invalidate: Invalidate, private now = Date.now) {
    try {
      const loaded = settings.parse(JSON.parse(readFileSync(file, 'utf8')))
      if (new Set(loaded.devices.map(d => d.proof)).size !== loaded.devices.length) return
      this.state = loaded
    } catch { /* Missing or damaged settings must leave access off. */ }
  }

  get config(): Readonly<State> { return this.state }

  // Local settings changes are rare. Commit synchronously so revoke cannot race
  // a grant queued on another turn, or an app quit just after the button press.
  private commit(patch: Partial<State>): void {
    const next = { ...this.state, ...patch }
    settings.parse(next)
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = this.file + '.' + randomUUID()
    writeFileSync(tmp, JSON.stringify(next), { mode: 0o600, flag: 'wx' })
    renameSync(tmp, this.file)
    this.state = next
  }

  setPower(awake: boolean, acOnly: boolean) { this.commit({ awake, acOnly }) }
  setClaudeRequests(enabled:boolean) { this.commit({claudeRequests:enabled}) }
  enable(url:string,node:string) {
    if (this.state.devices.length && node!==this.state.node) throw new Error('Reset the Mac identity to link a different Tailscale node.')
    this.commit({enabled:true,consent:endpoint.parse(url),node:digest.parse(node)})
  }
  reset() {
    const old=this.state.devices
    this.commit({enabled:false,claudeRequests:false,consent:'',node:undefined,devices:[]})
    this.cancel()
    for (const d of old) this.invalidate(d.id,true)
  }
  disable() { this.cancel(); this.commit({ enabled: false }) }
  cancel() { this.waiting = this.offer = this.confirming = undefined }
  private expire() {
    if ((this.waiting?.expires ?? this.offer?.expires ?? this.confirming?.expires ?? Infinity) <= this.now()) this.cancel()
  }

  invite(url: string,pin:string) {
    if (!this.config.enabled || this.config.consent !== url) throw forbidden()
    this.cancel()
    this.attempts = 0
    this.offer = {
      data: { v: VERSION, key: randomBytes(32).toString('hex'), url,pin:digest.parse(pin) },
      code: String(randomInt(100_000_000)).padStart(8, '0'), expires: this.now() + PAIR_MS
    }
  }

  inspect(online: Set<string>) {
    this.expire()
    const { proof: _secret,peer:_peer,...pending } = this.waiting ?? {}
    return {
      invitation: this.offer,
      pending: this.waiting ? pending as Pending : undefined,
      confirming: this.confirming && { name: this.confirming.entry.name, expires: this.confirming.expires },
      devices: this.state.devices.map(({ proof, peer, migrations, withdrawUntil, ...d }) => ({ ...d, online: online.has(d.id) }))
    }
  }

  request(input: Claim,peer:string): void {
    this.expire()
    const fail = () => new RemoteError('EXPIRED', 'Código caducado, incorrecto o ya utilizado. Genera otro en el Mac.', 409)
    const invitation = this.offer
    if (!invitation) throw fail()
    if (!equal(input.key, invitation.data.key) && !equal(input.key, invitation.code)) {
      if (++this.attempts >= 5) this.cancel()
      throw fail()
    }
    this.offer = undefined
    if (this.state.devices.some(d => d.proof === input.proof)) throw fail()
    this.waiting = {
      id: randomUUID(), name: input.name, kind: input.kind, proof: input.proof,peer:digest.parse(peer),
      compare: comparisonCode(hash(comparisonText(input.key, invitation.data.url, input.proof,invitation.data.pin))),
      expires: this.now() + 300_000
    }
  }

  approve(id: string, selections: Selection[]) {
    this.expire()
    const w = this.waiting
    if (!w || w.id !== id) throw new Error('This request has expired. Show a new code.')
    if (this.config.devices.length >= 64) throw new Error('Remove a device before linking another.')
    const entry: Paired = {
      id: randomUUID(), proof: w.proof,peer:w.peer, kind: w.kind, name: w.name,
      access: normalize(selections), lastSeen: this.now()
    }
    // An approval is useful only if the phone still has the matching token.
    // Keep it in memory until /link returns, so a cancelled or lost claim
    // can't leave an unused grant on disk.
    this.cancel()
    this.confirming = { entry, expires: w.expires }
  }

  withdraw(header: string | undefined, peer: string) {
    this.expire()
    const token = /^Bearer ([a-f0-9]{64})$/.exec(header ?? '')?.[1]
    if (!token) return false
    const mine = (d?: { peer?: string; proof: string }) => d?.peer === peer && equal(d.proof, hash(token))
    if (mine(this.waiting ?? this.confirming?.entry)) {
      this.cancel()
      return true
    }
    // Cancelled on the phone just as the Mac linked it, perhaps without the
    // answer getting there: nobody would use that access, so it is revoked.
    // Not later: a linked device is only removed on the Mac.
    const linked = this.state.devices.find(mine)
    if (!linked?.withdrawUntil || linked.withdrawUntil <= this.now()) return false
    this.change(linked.id)
    return true
  }

  change(id: string, selections?: Selection[]) {
    const devices = this.state.devices.filter(d => d.id !== id)
    const original = this.state.devices.find(d => d.id === id)
    if (!original) throw forbidden()
    if (selections) {
      const access = normalize(selections)
      const migrations = original.migrations?.filter(m => access.some(a => a.project === m.to))
      devices.push({ ...original, access, migrations })
    }
    this.commit({ devices })
    this.invalidate(id, !selections)
  }

  /** Folder ids saved by Adar 0.43 and before, which changed when the Mac restarted. */
  earlier(): ReadonlySet<string> {
    return new Set(this.state.devices.flatMap(d => d.access.map(a => a.project)).filter(id => earlierId.test(id)))
  }
  /** The same folder, now under an id that lasts. Nobody gains a grant, so the
   * device keeps its connection and what it was reading. */
  adopt(project: string, earlier: ReadonlySet<string>, latest: string) {
    const { devices } = this.state
    const moved = new Map<Paired, Pick<Paired, 'access' | 'migrations'>>()
    for (const d of devices) {
      const old = d.access.filter(a => earlier.has(a.project))
      if (!old.length) continue
      const rest = d.access.filter(a => !earlier.has(a.project))
      if (!rest.some(a => a.project === project)) {
        // Shared again after a restart: the latest choice counts. When it is
        // not known which one that is, only what all of them allowed.
        const last = old.find(a => a.project === latest)
        const grants = last?.grants ?? old[0].grants.filter(g => old.every(a => a.grants.includes(g)))
        rest.splice(d.access.indexOf(old[0]), 0, { project, grants })
      }
      // Commit the lookup for receipts and unsaved mobile work atomically
      // with the grant. Only this device's own former IDs are relevant.
      const migrations = [...(d.migrations ?? []), ...old.map(a => ({ from: a.project, to: project }))]
      moved.set(d, { access: rest, migrations })
    }
    if (!moved.size) return
    this.commit({ devices: devices.map(d => moved.has(d) ? { ...d, ...moved.get(d) } : d) })
    for (const [d, change] of moved) Object.assign(d, change)
    this.state = { ...this.state, devices }
  }

  // Identity, not just device id: replacing a grant invalidates every outstanding read.
  current(d: Paired): boolean {
    return this.state.enabled && this.state.devices.includes(d)
  }

  authenticate(header: string | undefined, peer:string,linking = false): Paired {
    this.expire()
    const token = /^Bearer ([a-f0-9]{64})$/.exec(header ?? '')?.[1]
    if (!this.state.enabled) throw new RemoteError('DISABLED', 'El acceso móvil está desactivado en el Mac.', 503)
    if (token) {
      const proof = hash(token)
      const approval = this.confirming?.entry
      if (linking && approval?.peer === peer && equal(approval.proof, proof)) {
        approval.lastSeen = this.now()
        // The grace period belongs to this device, even across a restart
        // or a second link. A retry of /link never extends it.
        approval.withdrawUntil = approval.lastSeen + 300_000
        this.commit({ devices: [...this.state.devices, approval] })
        this.cancel()
        return approval
      }
      const found = this.state.devices.find(d => d.peer===peer && equal(d.proof, proof))
      if (found) {
        const last = found.lastSeen
        found.lastSeen = this.now()
        if (found.lastSeen - last > 3_600_000) this.commit({})
        return found
      }
      if (linking && this.waiting?.peer===peer && equal(this.waiting.proof, proof)) {
        throw new RemoteError('PENDING', 'Compara el código y acepta en el Mac.', 409)
      }
    }
    throw new RemoteError(linking ? 'REJECTED' : 'REVOKED',
      linking ? 'El Mac ha rechazado la solicitud o el código ha caducado.' : 'Este dispositivo ya no tiene acceso.', 401)
  }
}
