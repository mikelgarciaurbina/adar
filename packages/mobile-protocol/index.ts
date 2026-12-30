// Public wire format. Never cast a mobile method name to an IPC method.
import { z } from 'zod'
import { digest, opaqueId, sha } from './fields'
export { digest, opaqueId, operationLookup, type Target } from './fields'

export const VERSION = 1
export const SERVICE_PORT = 43871
export const PAIR_MS = 120_000
export const LEASE_MS = 15_000
export const MAX_INPUT = 64 * 1024
export const MAX_REQUEST = 6 * 1024 * 1024
export const MAX_RESPONSE = 16 * 1024 * 1024
/** How long a request of this many bytes may take to reach the Mac: 20 KB/s
 * at worst, after the time any request has. The Mac hangs up later than that. */
export const uploadMs = (bytes: number) => 20_000 + Math.ceil(Math.min(bytes, MAX_REQUEST) / 20)
export const name = z.string().trim().min(1).max(80).regex(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u)
export const grant = z.enum(['status', 'files', 'output', 'edit', 'git', 'publish', 'agents', 'terminal'])
export type Grant = z.infer<typeof grant>
export const grants = grant.options
export const grantNames: Record<Grant, string> = {
  status: 'Status and history', files: 'Files and diffs', output: 'Terminal output',
  edit: 'Edit files', git: 'Use Git on the Mac', publish: 'Publish with the Mac’s account',
  agents: 'Direct agents', terminal: 'Control terminals'
}
// The phone refers to the actual switch in Settings → Mobile → Access.
export const desktopGrantNames: Record<Grant, string> = {
  status: 'Status and history', files: 'Files and diffs', output: 'Terminal output',
  edit: 'Edit files', git: 'Use Git on this Mac', publish: 'Publish as you',
  agents: 'Direct agents', terminal: 'Control terminals'
}
export const groupGrants: readonly Grant[] = ['status','output','agents','terminal']
export const permissions = z.array(grant).max(grants.length)
export const selection = z.strictObject({ project: opaqueId, grants: permissions })
export type Selection = z.infer<typeof selection>
export const MAX_SHARED_PROJECTS = 200
export const access = z.array(selection).max(MAX_SHARED_PROJECTS)
// Per-device continuity for already admitted folders. Never accepted as grants.
export const migrations = z.array(z.strictObject({
  from: z.string().regex(/^[0-9a-f]{32}$/), to: z.string().regex(/^[0-9a-f]{40}$/)
})).max(MAX_SHARED_PROJECTS).optional()
// The same grants as the phone hears them.
const sharedAccess = z.array(z.object(selection.shape)).max(MAX_SHARED_PROJECTS)

// Tailscale assigns IPv4 addresses from 100.64.0.0/10. Syntax alone
// never authenticates a device. Desktop also verifies the node with Tailscale.
export function isTailAddress(ip:string) {
  const parts=ip.split('.')
  return parts.length===4 && parts[0]==='100' && Number(parts[1])>=64 && Number(parts[1])<=127 &&
    parts.every(p=>/^(0|[1-9]\d{0,2})$/.test(p) && Number(p)<=255)
}
export const endpoint=z.string().max(40).refine(value=>
  value.startsWith('https://') && value.endsWith(':'+SERVICE_PORT) &&
  isTailAddress(value.slice(8,-String(SERVICE_PORT).length-1)))
// The QR contains the complete certificate fingerprint. For manual entry
// verify a 96-bit prefix on an anonymous ping first, then pin the full leaf.
export const PIN_PREFIX=24
export const invitation=z.strictObject({v:z.literal(VERSION),url:endpoint,pin:digest,key:digest})
export type Invitation = z.infer<typeof invitation>
export const claim = z.strictObject({
  name, kind: z.enum(['ios', 'android']), key: z.union([digest, z.string().regex(/^\d{8}$/)]), proof: digest
})
export type Claim = z.infer<typeof claim>
export const linkRequest = z.strictObject({ withdraw: z.literal(true).optional() })
export function comparisonText(key: string, url: string, proof: string, pin:string): string {
  return ['adar-mobile', VERSION, key, url, pin, proof].join('|')
}
export function comparisonCode(hash: string): string {
  return String(parseInt(hash.slice(0, 10), 16) % 1_000_000).padStart(6, '0')
}
export const manualUrl = (input: string) => {
  const clean = input.trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/$/, '')
  return endpoint.safeParse('https://' + clean + (clean.includes(':') ? '' : ':' + SERVICE_PORT))
}

// Local, main-window-only administrative calls. Project paths and the QR never go to another client.
export const adminRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('inspect') }),
  z.strictObject({ action: z.literal('probe') }),
  z.strictObject({ action: z.literal('enable'), consent: endpoint }),
  z.strictObject({ action: z.literal('disable') }),
  z.strictObject({ action: z.literal('resetIdentity') }),
  z.strictObject({ action: z.literal('invite') }),
  z.strictObject({ action: z.literal('cancel') }),
  z.strictObject({ action: z.literal('approve'), request: opaqueId, access }),
  z.strictObject({ action: z.literal('revoke'), device: opaqueId }),
  z.strictObject({ action: z.literal('change'), device: opaqueId, access }),
  z.strictObject({ action: z.literal('release'), id: opaqueId }),
  z.strictObject({ action: z.literal('claudeRequests'), enabled:z.boolean() }),
  z.strictObject({ action: z.literal('power'), awake: z.boolean(), acOnly: z.boolean() })
])
export type AdminRequest = z.infer<typeof adminRequest>
export interface LocalProject { id: string; path: string; name: string; group: string; groupId?: string; plain: boolean; groupSession?: boolean }
export interface Device {
  id: string
  name: string
  kind: 'ios' | 'android'
  access: Selection[]
  lastSeen: number
  online: boolean
}
export interface AdminState {
  enabled: boolean
  claudeRequests:boolean
  running: boolean
  problem?: string
  identityProblem?:boolean
  certificateExpires?:number
  host?: string
  consentHost?: string
  power: Power
  projects: LocalProject[]
  devices: Device[]
  invitation?: { data: Invitation; code: string; expires: number }
  pending?: { id: string; name: string; compare: string; kind: Claim['kind']; expires: number }
  confirming?: { name: string; expires: number }
  controllers: Array<{ id: string; name: string; title: string }>
}
export type MobileAdmin = { mobileAdmin(command: AdminRequest): Promise<AdminState> }

// What the phone reads. A later Mac may say more than this phone knows, and
// Desktop updates by itself: z.object ignores those fields. It also means that
// parsing on the Mac leaves out whatever is not listed here. Everything the
// Mac receives is a z.strictObject.
export const power = z.object({
  awake: z.boolean(), acOnly: z.boolean(), onBattery: z.boolean(), preventingSleep: z.boolean()
})
export type Power = z.infer<typeof power>
const reminder = z.object({
  id: z.string(), schedule: z.string(), recurring: z.boolean(), since: z.number(), next: z.number().nullable().optional()
})
export const turn=z.object({
  since:z.number(),until:z.number().optional(),partial:z.boolean(),worktree:z.boolean(),branch:z.string().nullable(),
  head:z.string().nullable(),moved:z.boolean(),paths:z.string().array(),truncated:z.boolean(),
  commits:z.object({sha:z.string(),subject:z.string(),at:z.number()}).array(),
  pushes:z.object({upstream:z.string(),count:z.number(),at:z.number()}).array()
})
export type Turn=z.infer<typeof turn>
// Only an outstanding, authenticated CLI hook can create a request. Its
// opaque id selects the one live reply channel. Never derive one from output.
export const agentRequest=z.object({
  id:z.uuid(),expires:z.number(),cwd:z.string().min(1).max(4096),
  tool:z.enum(['Bash','Read','Edit','Write','AskUserQuestion']),
  args:z.string().min(2).max(12000),
  question:z.object({
    text:z.string(),options:z.array(z.object({label:z.string(),description:z.string()}))
  }).optional()
})
export type AgentRequest=z.infer<typeof agentRequest>
// Only known integrations that can read a local image by its absolute path.
// The agent may still need the user to allow access to the image on the Mac.
export const acceptsImagePath=(agent:string|null)=>agent==='claude'||agent==='codex'
export const MAX_IMAGE_BYTES=4*1024*1024
const pendingImage=z.object({id:opaqueId,file:z.string().max(200),bytes:z.int().positive().max(MAX_IMAGE_BYTES),
  format:z.enum(['JPEG','PNG'])})
export const terminal = z.object({
  request:agentRequest.optional(),
  pendingImages:pendingImage.array().max(32).optional(),
  agentRun:z.uuid().optional(),
  id: opaqueId, project: opaqueId, name: z.string(), agent: z.string().nullable(), busy: z.boolean(),
  startedAt: z.number(), since: z.number(), state: z.enum(['working', 'finished', 'needs-you']).nullable(),
  reopened: z.enum(['shell','resume']).optional(), resumes: z.boolean(), turn:turn.optional(), known:z.boolean().optional(), title: z.string().optional(), message: z.string().optional(),
  process: z.string().optional(), reminders: z.array(reminder).optional(), controller: z.string().optional()
})
export type MobileTerminal = z.infer<typeof terminal>
export const project = z.object({
  id: opaqueId, name: z.string(), group: z.string(), groupId: z.string(), color: z.string(), grants: permissions,
  groupSession: z.boolean().optional(), groupIcon:z.string().optional(), location:z.string().optional(), parent:opaqueId.optional(), open:z.boolean().optional(),
  // The main repository of a linked worktree, by name. Empty when it is not shared with this device.
  worktreeOf:z.string().optional(),
  plain: z.boolean(), active: z.boolean(), available: z.boolean(), gitPending: z.boolean().optional(), branch: z.string().nullable(),
  sha: z.string().nullable(), operation: z.string(), ahead: z.number(), behind: z.number(),
  staged: z.number(), changes: z.number(), conflicts: z.number(), upstream: z.string().nullable(),
  launchers: z.array(z.object({ id: opaqueId, name: z.string(), agent: z.string().nullable().optional() }))
})
export type Project = z.infer<typeof project>
export const snapshot = z.object({
  v: z.literal(VERSION), mac: z.string(), device: z.string(), deviceId: opaqueId, power,
  projects: z.array(project), migrations, unopened: z.number().int().min(0).optional(), terminals: z.array(terminal), at: z.number()
})
export type Snapshot = z.infer<typeof snapshot>

export const checked = z.strictObject({
  id:z.uuid(),project:opaqueId,outcome:z.enum(['done','none','partial','verifyPush']),lastSnapshot:z.int().nonnegative().optional()
})
export type Checked = z.infer<typeof checked>
export const result = z.object({
  id: opaqueId, status: z.enum(['running', 'done', 'failed', 'unknown', 'paused']),
  message: z.string(), code: z.string().optional(), sha: z.string().nullable().optional(),
  // Only for a locally verified move. A returned SHA alone can name a tag,
  // another branch, or a middle commit whose message was rewritten.
  previous: sha.optional(), indexStamp:digest.optional(), branch: z.string().optional(), head: z.string().optional(), number: z.number().optional(), path: z.string().optional(),
  modules: z.array(z.object({path:z.string(),message:z.string()})).optional(),
  version: z.string().optional(), session: z.string().optional(), startedAt:z.int().positive().optional(), agentRun:z.uuid().optional(),
  createdProject:opaqueId.optional(), conflicts: z.array(z.string()).optional()
})
export type Result = z.infer<typeof result>
export const failure = z.object({ code: z.string(), message: z.string() })
export type Failure = z.infer<typeof failure>

export const subscription = z.strictObject({
  type: z.literal('watch'), id: opaqueId, project: opaqueId,
  from: z.int().nonnegative().optional(), startedAt: z.number().optional()
})
export const inbound = z.discriminatedUnion('type', [
  subscription,
  z.strictObject({ type: z.literal('unwatch'), id: opaqueId }),
  z.strictObject({ type: z.literal('take'), id: opaqueId, request: z.uint32().positive(), version: z.uint32() }),
  z.strictObject({ type: z.literal('width'), id: opaqueId, epoch: z.uint32().positive(),
    expected: z.int().min(2).max(500), cols: z.int().min(20).max(499).nullable() }),
  z.strictObject({ type: z.literal('release'), id: opaqueId }),
  z.strictObject({ type: z.literal('heartbeat') })
])
export type Inbound = z.infer<typeof inbound>
export const outbound = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), v: z.literal(VERSION), access: sharedAccess, migrations }),
  z.object({ type: z.literal('pong') }),
  z.object({ type: z.literal('refresh'), project: opaqueId.optional(), topic: z.enum(['git','terminals','operations','projects']) }),
  z.object({ type: z.literal('progress'), id: opaqueId, percent: z.number().optional(), done: z.boolean().optional() }),
  z.object({ type: z.literal('permission'), access: sharedAccess, migrations }),
  z.object({ type: z.literal('revoked') }),
  z.object({ type: z.literal('stream'), id: opaqueId, channel: z.uint32(), cols: z.number(), rows: z.number(),
    initial: z.string().max(80).regex(/^(?:\x1b\[\?(?:1|6|7|25|45|66|1049|2004)[hl]){1,8}$/).optional(),
    // Apart from the other modes, which an earlier phone checks one by one.
    mouse: z.string().max(40).regex(/^(?:\x1b\[\?100[0236]h){1,4}$/).optional(),
    from: z.int().nonnegative(), reset: z.boolean(), gap: z.boolean(), startedAt: z.number(), temporary:z.boolean().optional() }),
  z.object({ type: z.literal('end'), id: opaqueId, gap: z.boolean().optional() }),
  z.object({ type: z.literal('resize'), id: opaqueId, cols: z.number(), rows: z.number(), temporary:z.boolean().optional() }),
  z.object({ type: z.literal('control'), id: opaqueId, epoch: z.uint32(), by: z.string(), version: z.uint32(), request: z.uint32().optional() }),
  z.object({ type: z.literal('error'), id: opaqueId.optional(), message: z.string(), op: z.enum(['watch','take','width','input']).optional() })
])
export type Outbound = z.infer<typeof outbound>
export * from './frames'
export * from './queries'
export * from './actions'
