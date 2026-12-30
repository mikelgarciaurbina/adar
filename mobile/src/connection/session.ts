import { QueryClient, useQuery } from '@tanstack/react-query'
import { randomUUID } from 'expo-crypto'
import { create } from 'zustand'
import { z } from 'zod'
import {
  actRequest, LEASE_MS, MAX_REQUEST, needs, opaqueId, outbound, type Action, type Data, type Grant,
  type Inbound, type MobileTerminal, type Project, type Query, type Result, type Selection, type Snapshot
} from '@adar/mobile-protocol'
import { Client, incompatible, message, offline, outdated, pinMismatch, Problem, type Channel, type Identity } from './transport'
import { native } from './native'
import * as vault from './vault'
import { destinationOf, jobOnPage, matchesPending, pendingJobs, rejected, savedJob, unsettled, visibleJobs, type Job } from './receipts'
import { Terminals } from './streams'
import { accessHelp } from './permissions'
import { namedSession, onReturn } from './activity'
import { accessOf, narrow, reductions, refreshQueue, retainedSnapshot, settle, type Scope } from './scope'
import { initializeGroups, clearGroups, migrateGroups } from '../stores/groups'
import { migrateBuffers, reconcileAgents, restrictBuffers } from '../stores/buffers'
import { finishAgentDraft, forgetEndedHandoffs } from '../stores/workMessages'
import { finishCommit, finishMove, finishPublication, here, home, migrateNavigation, resetNavigation, restrictNavigation, selectProject, show, useNavigation } from '../stores/navigation'
import { prefer, usePreferences } from '../stores/preferences'

export const cache = new QueryClient({ defaultOptions: {
  queries: { retry: false, staleTime: 8000, gcTime: 120_000, refetchOnWindowFocus: false, refetchOnReconnect: false },
  mutations: { retry: false, networkMode: 'always' }
} })

export type { Job } from './receipts'
interface Notice { title: string; summary?:boolean; project?: string; session?: string; startedAt?:number; agentRun?:string; pull?: number; scope?:string; at: number }
interface Link {
  identity?: Identity
  status: 'idle' | 'connecting' | 'online' | 'lost' | 'revoked' | 'incompatible' | 'unverified' | 'locked'
  data?: Snapshot
  sampledAt?: number
  openedAt?: number
  reason?: string
  notices: Notice[]
  jobs: Job[]
  initGrants?: string[]
  epoch: number
  contentEpoch: number
  feedback?: Notice
  lastVisit?: number
}
export const useLink = create<Link>(() => ({ status: 'idle', notices: [], jobs: [], epoch: 0, contentEpoch: 0 }))
const state = useLink.getState
const update = useLink.setState
const visit = z.object({
  at: z.number(), page: z.enum(['projects','agents','reviews']), project: opaqueId.optional(),
  section: z.enum(['terminal','graph','changes','files']).optional()
})
export function notify(title: string, dest: Omit<Notice,'title' | 'at'> = {}) {
  const notice = { ...dest, at: Date.now(), title }
  update({ feedback: notice })
  setTimeout(() => { if (state().feedback === notice) update({ feedback: undefined }) }, 5000)
}
export function activity(title: string, destination: Omit<Notice,'title' | 'at'>, silent = false) {
  const notice = { ...destination, at: Date.now(), title }
  update(s => ({ notices: [notice, ...s.notices.filter(n => n.session !== notice.session || n.pull !== notice.pull || n.project !== notice.project)].slice(0, 60) }))
  const prefs = usePreferences.getState()
  const detail = here().detail
  if (silent || !prefs.notices || (destination.pull && !prefs.alerts.reviews) || (destination.project && prefs.muted.includes(destination.project))) return
  if (detail && (('session' in detail && detail.session && detail.session === destination.session)
    || (detail.kind === 'review' && detail.number === destination.pull && here().project === destination.project))) return
  notify(title, destination)
}
export function openNotice(n: Notice) {
  update({ feedback: undefined })
  if (n.summary) show({kind:'activity'})
  else if (n.session) show({ kind: 'agent', session: n.session, startedAt:n.startedAt, agentRun:n.agentRun }, n.project)
  else if (n.pull) show({ kind: 'review', number: n.pull, scope:n.scope }, n.project)
  else if (n.project) selectProject(n.project)
}
export function permitted(p: Project | undefined, ...grants: Grant[]) {
  return !!p?.available && grants.every(g => p.grants.includes(g))
}
export function projectOf(id: string) { return state().data?.projects.find(p => p.id === id) }
export const useProject = (id?: string) => useLink(s => s.data?.projects.find(p => p.id === id))
export const useSession = (id?: string) => useLink(s => s.data?.terminals.find(t => t.id === id))
export const useOnline = () => useLink(s => s.status === 'online')

// Keep only the last verified scope while a reconnect is still pending.
// A hidden project is still subject to further permission changes. One the
// Mac grants but has not opened stays here as not available.
let authorized: Scope[] = []
let discardedDocuments=0
// Status-only summaries may survive an edit grant reduction while the updated
// project list is reloaded. Never infer permission from a cached project name.
export function retainsStatus(id:string) {
  return authorized.some(p=>p.id===id && p.available && p.grants.includes('status'))
}
/** Granted by the Mac, which has not opened it (again) yet. */
export function unopened(id:string) {
  return !projectOf(id) && authorized.some(p=>p.id===id && !p.available)
}
// git init gives the folder another identity and removing a worktree ends
// it. Neither old grant can be listed again, so there is nothing to keep.
function retired(id:string) {
  return state().jobs.some(j=>j.result?.status==='done' && (j.kind==='init' ? j.project===id : j.removed===id))
}
let returning=false
let client: Client | undefined
let channel: Channel | undefined
let generation = 0
// Bind a multi-step command to the live connection on which it was reviewed.
export function currentSession(device: string) {
  const serial = generation, epoch = state().epoch
  return () => serial === generation && epoch === state().epoch &&
    state().status === 'online' && state().data?.deviceId === device
}
// A newer Mac may tell more than this version knows about. Only a type of
// event it does not have is skipped: one it knows must still be well formed,
// and another protocol version is refused by the ready event and snapshot.
const events = new Set<string>(outbound.options.map(o => o.shape.type.value))
const named = z.looseObject({ type: z.string() })
function unheard(frame: unknown) {
  const event = named.safeParse(frame)
  return event.success && !events.has(event.data.type)
}
function initGrants(access:Selection[]) {
  return access.filter(row => row.grants.includes('status') && row.grants.includes('git') && row.grants.includes('edit'))
    .map(row => row.project)
}
let attempt = 0
let paused = false
let inBackground = false
// Android may return the device-credential result before onResume. Bind
// that single proof to this lock and consume it on the next active event.
let unlockUntil: number | undefined
let superseded = false
const displaced = 'Este vínculo se abrió en otra instancia. Reconecta aquí si quieres usarlo en esta ventana.'
let lastBeat = 0
let beat: ReturnType<typeof setInterval> | undefined
let retry: ReturnType<typeof setTimeout> | undefined
let refresh: ReturnType<typeof setTimeout> | undefined
let refreshData = refreshQueue(loadSnapshot)
let credentialController = new AbortController()

function send(msg: Inbound | ArrayBuffer) {
  if (!channel || paused || state().status !== 'online') return false
  if (Date.now() - lastBeat > LEASE_MS) { disconnected(); return false }
  try {
    channel.send(msg instanceof ArrayBuffer ? msg : JSON.stringify(msg))
    return true
  } catch { disconnected(); return false }
}
export const terminals = new Terminals(send)

function stop() {
  unlockUntil=undefined
  generation++
  credentialController.abort()
  credentialController = new AbortController()
  clearInterval(beat)
  clearTimeout(refresh)
  refresh = undefined
  clearTimeout(retry)
  const old = channel
  channel = undefined
  if (old) { old.onclose = old.onmessage = old.onerror = null; old.close() }
  terminals.lost()
  const previous=state().data
  if (previous?.terminals.some(t=>t.request)) update({data:{...previous,terminals:previous.terminals.map(t=>({...t,request:undefined}))}})
  refreshData = refreshQueue(loadSnapshot)
  void cache.cancelQueries()
}
// Fast Refresh may replace this module without unmounting the native app.
// Dispose the old retry loop before the new client can use the same device.
if (__DEV__) {
  const local = globalThis as typeof globalThis & { disposeAdarLink?: () => void }
  local.disposeAdarLink?.()
  local.disposeAdarLink = () => { paused = true; stop(); client = undefined }
}
function purge(reason: 'forget' | 'unverified' | 'permissions' = 'forget') {
  const retain = reason !== 'forget'
  if (!retain) { authorized = []; discardedDocuments=0 }
  terminals.clear()
  cache.clear()
  restrictBuffers(authorized)
  // Hide all pages after a protocol failure. Retain unsent work only in
  // memory, under the last verified scope. The next handshake narrows it
  // before making any workspace visible. Revocation clears everything.
  // A 4001 close can arrive without the permission frame. Preserve the
  // route in memory while hidden. restrictProjects prunes it before remount.
  if (reason === 'unverified') home('projects',true)
  if (!retain) resetNavigation()
  update(s => ({ data: undefined, initGrants: undefined, feedback: undefined, notices: [], epoch: s.epoch + 1,
    lastVisit: retain ? s.data?.at ?? s.lastVisit : undefined, contentEpoch:s.contentEpoch+1,
    jobs: retain ? pendingJobs(s.jobs) : [] }))
}
function revoked() {
  clearGroups()
  const id = state().identity?.id
  stop()
  purge()
  client = undefined
  update({ status: 'revoked', identity: undefined, reason: 'Se ha revocado el acceso en el Mac.' })
  if (id) void vault.forget(id).catch(() => undefined)
}
function disconnected(reason: unknown = offline()) {
  if (reason instanceof Problem && reason.code === 'REVOKED') return revoked()
  stop()
  if (reason instanceof Problem && (reason.code === 'VERSION' || reason.code === 'PIN')) {
    // Hide the workspace if identity or version checks fail. A fresh snapshot
    // must re-authorize every buffer before the workspace can be mounted.
    purge('unverified')
    update({ status: reason.code === 'PIN' ? 'unverified' : 'incompatible', reason: message(reason) })
    return
  }
  if (paused || !client) return
  update({ status: 'lost', reason: message(reason) })
  retry = setTimeout(() => void reconnect(), [1000, 2000, 5000, 10_000, 30_000][Math.min(4, attempt++)])
}

export function disconnect(erase = false) {
  clearGroups()
  const id = state().identity?.id
  if (id && !erase && state().data) void saveLocation(id)
  stop()
  purge()
  client = undefined
  update({ status: 'idle', identity: undefined, reason: undefined })
  return erase && id ? vault.forget(id) : vault.last(null)
}
export async function initialize(identity: Identity) {
  if (client && state().identity?.id === identity.id) return
  clearGroups()
  stop()
  purge()
  client = undefined
  attempt = 0
  superseded = false
  paused = false
  const serial = generation
  update({ status: 'connecting', identity, reason: undefined, lastVisit: undefined })
  try {
    const credential = await vault.secret(identity.id)
    if (generation !== serial) return
    if (!credential || credential.url !== identity.url) return revoked()
    const [jobs,last] = await Promise.all([
      vault.load('receipts.' + identity.id, z.array(savedJob), [], true),
      vault.load('visit.' + identity.id, visit.nullable(), null),
      initializeGroups(identity.id)
    ])
    if (generation !== serial) return
    returning = !!last
    update({ jobs, lastVisit: last?.at })
    client = new Client(native, credential)
  } catch {
    if (generation === serial) update({status:'lost',reason:'No se pudo leer el almacenamiento seguro. Desbloquea el dispositivo y vuelve a intentarlo.'})
    return
  }
  if (usePreferences.getState().lock || inBackground) {
    paused = true
    update({status:usePreferences.getState().lock?'locked':'lost'})
  } else await reconnect()
}

function navigationStart(data: Snapshot, previous: z.infer<typeof visit> | null) {
  if (data.terminals.some(t => !!t.agent && t.state === 'needs-you')) home('agents')
  else if (previous?.project && data.projects.some(p => p.id === previous.project && p.available)) {
    selectProject(previous.project, previous.section)
  } else home(previous?.page ?? 'projects')
}
function saveLocation(id: string) {
  const { home, project, section } = here()
  const at=state().data?.at
  if (at) return vault.keep('visit.' + id, { at, page: home, project, section }).catch(() => undefined)
}

export function background(lock: boolean) {
  inBackground = true
  unlockUntil=undefined
  if (!client || paused) return
  if (!lock && (state().status==='unverified' || state().status==='incompatible')) return
  terminals.release()
  const id = state().identity?.id
  if (id) void saveLocation(id)
  paused = true
  stop()
  returning=true
  update({ status: lock ? 'locked' : 'lost', lastVisit: state().data?.at ?? state().lastVisit,
    notices:[], feedback:undefined, reason: undefined })
}
export function foreground(unlocked = false) {
  if (unlocked && inBackground) {
    if (client && paused && state().status==='locked') unlockUntil=performance.now()+2000
    return
  }
  inBackground=false
  const proven = unlocked || (unlockUntil!==undefined && performance.now()<unlockUntil)
  unlockUntil=undefined
  if (!client || (state().status === 'locked' && !proven)) return
  if (!paused) return
  paused = false
  // The waits grew while nobody was looking. Someone is again.
  attempt = 0
  if (superseded) update({status:'lost',reason:displaced})
  else {
    update({status:'connecting'})
    void reconnect()
  }
}

export async function reconnect() {
  const device = state().identity
  if (!device || paused || inBackground || state().status==='locked') return
  if (!client) return initialize(device)
  superseded = false
  stop()
  const serial = generation
  update({ status: 'connecting', reason: undefined })
  try {
    const sampledAt=performance.now()
    const current = await client.snapshot(credentialController.signal)
    if (serial !== generation) return
    if (device.id !== current.deviceId) return revoked()
    const before = state().data
    // A hidden session still owns its in-memory route. A saved visit is
    // only a starting point for a new connection, never a permission update.
    const initial=!before && !authorized.length
    const location = initial ? await vault.load('visit.' + device.id, visit.nullable(), null) : null
    if (serial !== generation) return
    // The grants of what is not listed arrive with the ready event. Until
    // then those folders stay hidden and nothing of theirs is discarded.
    restrictProjects(settle(authorized,narrow(authorized,current.projects.map(p=>({project:p.id,grants:p.grants}))),undefined,retired))
    if (!before) {
      restrictBuffers(authorized)
      if (initial) {
        const project = current.migrations?.find(m => m.from === location?.project)?.to
        navigationStart(current, project && location ? {...location, project} : location)
      }
    }
    const ws = client.socket()
    channel = ws
    lastBeat = Date.now()
    beat = setInterval(() => {
      if (Date.now() - lastBeat > LEASE_MS) disconnected()
      else if (state().status === 'online') send({ type: 'heartbeat' })
    }, 3500)
    ws.onerror = () => { if (generation === serial) disconnected() }
    ws.onclose = e => {
      if (generation !== serial) return
      if (e.code === 4009) {
        stop()
        superseded = true
        update({status:'lost',reason:displaced})
      } else if (e.code === 4012) disconnected(pinMismatch())
      else if (e.code === 4013) disconnected(outdated())
      else if (e.code === 4003) revoked()
      else if (e.code === 4001) permissionsChanged()
      else disconnected()
    }
    ws.onmessage = e => {
      if (generation !== serial) return
      if (e.data instanceof ArrayBuffer) {
        if (!terminals.binary(e.data)) disconnected(incompatible())
        return
      }
      try {
        if (typeof e.data !== 'string') throw incompatible()
        const frame: unknown = JSON.parse(e.data)
        if (unheard(frame)) return
        const event = outbound.parse(frame)
        switch (event.type) {
          case 'ready': {
            if (state().status!=='connecting') throw incompatible()
            migrateProjects(event.migrations ?? current.migrations, event.access)
            const common = narrow(current.projects,event.access)
            if (reductions(current.projects,common).changed.size) {
              permissionsChanged(event.access)
              break
            }
            attempt = 0
            lastBeat = Date.now()
            restrictProjects(settle(authorized,current.projects,event.access,retired))
            reconcileAgents(current.terminals)
            forgetEndedHandoffs(current.terminals)
            update({ status: 'online', data: current, initGrants:initGrants(event.access), sampledAt, openedAt:Date.now(), reason: undefined })
            terminals.open()
            if (returning || before) {
              const preferences = usePreferences.getState()
              const detail = here().detail
              const shown = detail && 'session' in detail ? detail.session : undefined
              const rows = returning ? current.terminals : current.terminals.filter(t=>
                !before?.terminals.some(old=>old.id===t.id && old.startedAt===t.startedAt && old.agentRun===t.agentRun && old.since===t.since && old.state===t.state))
              const summary=onReturn(rows,returning?state().lastVisit:before?.at,preferences.muted,shown,preferences.alerts)
              if (summary && preferences.notices && detail?.kind!=='activity') notify(summary,{summary:true})
            }
            returning=false
            reportDiscarded()
            invalidate()
            checkAll()
            scheduleRefresh()
            break
          }
          case 'pong': lastBeat = Date.now(); break
          case 'revoked': revoked(); break
          case 'permission':
            migrateProjects(event.migrations, event.access)
            permissionsChanged(event.access)
            break
          case 'progress':
            update(s => ({ jobs: s.jobs.map(j => j.id === event.id ? { ...j, percent: event.percent } : j) }))
            if (event.done && !waiting.has(event.id)) checkAll()
            break
          case 'refresh':
            scheduleRefresh()
            if (event.topic !== 'terminals') invalidate(event.project,true)
            break
          default: terminals.event(event)
        }
      } catch { disconnected(incompatible()) }
    }
  } catch (e) { if (generation === serial) disconnected(e) }
}
// Do not let the notification expire while an interrupted grant check
// is hiding the workspace behind the reconnect screen.
function reportDiscarded() {
  if (!discardedDocuments || !state().data) return
  const count=discardedDocuments
  discardedDocuments=0
  notify(count===1?'Se retiró un documento sin guardar al perder el acceso.':
    'Se retiraron '+count+' documentos sin guardar al perder el acceso.')
}

// The Mac verified these folder identities for this pairing. Rename only
// local state, then run the usual grant reduction before exposing any data.
function migrateProjects(migrations: Snapshot['migrations'], access: Selection[]) {
  if (!migrations?.length) return false
  const allowed = new Set(access.filter(a => a.grants.includes('status')).map(a => a.project))
  const moves = new Map(migrations.filter(m => allowed.has(m.to)).map(m => [m.from, m.to]))
  const project = (id:string) => moves.get(id) ?? id
  migrateGroups(moves)
  const {muted} = usePreferences.getState()
  if (muted.some(id => moves.has(id))) void prefer({muted:[...new Set(muted.map(project))]}).catch(() => undefined)
  if (state().jobs.some(j => moves.has(j.project) || (j.removed && moves.has(j.removed)))) {
    update(s => ({jobs:s.jobs.map(j => ({...j, project:project(j.project), removed:j.removed && project(j.removed)}))}))
    void persistJobs().catch(() => undefined)
  }
  if (!authorized.some(p => moves.has(p.id))) return false
  const previous = authorized
  authorized = previous.map(p => ({...p, id:project(p.id)}))
  const delta = reductions(previous, authorized)
  migrateBuffers(moves)
  migrateNavigation(moves)
  terminals.clear()
  cache.clear()
  update(s => ({epoch:s.epoch+1, contentEpoch:s.contentEpoch+1, feedback:undefined,
    data:s.data && retainedSnapshot(s.data,authorized,delta),
    notices:s.notices.filter(n => !n.project || !moves.has(n.project))}))
  return true
}

// Re-granting a permission or adding a project never discards another
// project's state. Invalidate commands and dialogs on any reduction, and
// unmount content as well when the right to read it has been withdrawn.
function restrictProjects(projects: Scope[]) {
  const before=state().data
  const delta=reductions(authorized,projects)
  authorized=projects.map(accessOf)
  const {changed}=delta
  if (!changed.size) return false
  discardedDocuments+=restrictBuffers(projects)
  const {jobs,initGrants}=state()
  restrictNavigation(delta,new Set(jobs.filter(j=>j.kind==='init' && initGrants?.includes(j.project)).map(j=>j.id)))
  if (!before) return false
  const data=retainedSnapshot(before,projects,delta)
  const hide=data.projects.length<before.projects.length
  if (hide) terminals.clear()
  else terminals.lost()
  cache.clear()
  update(s=>({
    epoch:s.epoch+1, contentEpoch:s.contentEpoch+Number(hide), feedback:undefined,
    notices:s.notices.filter(n=>!!n.project && !changed.has(n.project)),
    jobs:s.jobs.flatMap(j=>changed.has(j.project) && !(j.kind==='init' && s.initGrants?.includes(j.project)) ? pendingJobs([j]) : [j]),
    data
  }))
  reportDiscarded()
  return true
}
function permissionsChanged(access?: Selection[]) {
  stop()
  // A close frame can overtake the permission event. In that case hide
  // every project, but wait for the fresh grants before discarding drafts.
  if (!access) purge('permissions')
  else {
    update({initGrants:initGrants(access)})
    restrictProjects(narrow(authorized,access))
  }
  void reconnect()
}
function noteChanges(before: Snapshot, next: Snapshot) {
  for (const t of next.terminals) {
    const old = before.terminals.find(o => o.id === t.id && o.startedAt === t.startedAt && o.agentRun===t.agentRun)
    if (t.agent && old?.state !== t.state && (t.state === 'needs-you' || t.state === 'finished')) {
      const alerts=usePreferences.getState().alerts
      const waiting=t.state==='needs-you'
      const name=namedSession(t,next.terminals,next.projects.find(p=>p.id===t.project)?.name)
      activity(name + (waiting ? ' necesita respuesta' : ' ha terminado'),
        { project:t.project, session:t.id, startedAt:t.startedAt, agentRun:t.agentRun },waiting ? !alerts.needs : !alerts.finished)
    }
  }
}
function scheduleRefresh() {
  // A continuous stream of file changes must not postpone a new question
  // or a revoked session indefinitely.
  if (refresh!==undefined) return
  refresh = setTimeout(() => {refresh=undefined;void sync()}, 550)
}
export function sync() { return refreshData() }
async function loadSnapshot() {
  if (!client || paused || state().status !== 'online') return
  const serial = generation
  try {
    const sampledAt=performance.now()
    const next = await client.snapshot(credentialController.signal)
    if (generation !== serial || !state().data) return
    const previous = state().data!
    if (next.deviceId !== previous.deviceId) return revoked()
    const moved=migrateProjects(next.migrations,next.projects.map(p=>({project:p.id,grants:p.grants})))
    const reset=restrictProjects(settle(authorized,next.projects,undefined,retired))
    reconcileAgents(next.terminals)
    forgetEndedHandoffs(next.terminals)
    noteChanges(previous, next)
    update({ data: next, sampledAt })
    if (reset || moved) terminals.open()
    if (next.projects.some(p=>p.available && !previous.projects.some(old=>old.id===p.id && old.available))) checkAll()
  } catch (e) {
    if (serial === generation) disconnected(e)
  }
}
const providerReads = new Set(['pulls','review','range','pullCommits','checks'])
export function invalidate(project?: string, localOnly=false) {
  void cache.invalidateQueries({ predicate: q => {
    if (q.queryKey[4]==='pinnedPages' || (project && q.queryKey[1]!==project)) return false
    const query=q.queryKey[3] as Query | undefined
    return !localOnly || !query || !providerReads.has(query.kind)
  } })
}
export function readOptions<Q extends Query>(project: string, query: Q, enabled = true) {
  const s = state()
  const epoch = s.epoch
  return {
    queryKey: [s.identity?.id, project, epoch, query] as const,
    enabled: enabled && !!project && !!projectOf(project)?.available && s.status === 'online',
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<Data[Q['kind']]> => read(project, query, signal, epoch)
  }
}
export function useRead<Q extends Query>(project: string, query: Q, enabled = true) {
  useOnline()
  useLink(s => s.epoch)
  return useQuery(readOptions(project, query, enabled))
}
export async function read<Q extends Query>(project: string, query: Q, signal?: AbortSignal, epoch = state().epoch): Promise<Data[Q['kind']]> {
  if (!client || state().status !== 'online' || state().epoch !== epoch || !projectOf(project)?.available) throw offline()
  const serial = generation
  try {
    const value = await client.read(project, query, signal ?? credentialController.signal)
    if (serial !== generation) throw offline()
    return value
  } catch (e) {
    if (e instanceof Problem && ['REVOKED','PIN','VERSION'].includes(e.code) && serial === generation) disconnected(e)
    throw e
  }
}

const waiting = new Set<string>()
function persistJobs() {
  const { identity, jobs } = state()
  if (!identity) return Promise.resolve()
  const pending = pendingJobs(jobs)
  return vault.keep('receipts.' + identity.id, pending)
}
function recorded(job: Job, outcome: Result) {
  if (outcome.id !== job.id) throw incompatible()
  update(s => ({ jobs: s.jobs.map(j => j.id === job.id ? { ...j, result: outcome } : j) }))
  if (outcome.status !== 'running') {
    void persistJobs().catch(() => undefined)
    invalidate(job.project,!["review","createPull","mergePull","pullBranch","push","addRemote","setRemote","removeRemote","renameRemote","removeWorktree"].includes(job.kind))
    scheduleRefresh()
    finishMove(job.project,outcome)
    if (job.kind==='commit') finishCommit(job.project,outcome)
    if (job.kind==='review' || job.kind==='createPull') finishPublication(job.project,outcome)
    if (job.kind==='agentDraft') finishAgentDraft(job.project,outcome)
  }
  return outcome
}
function checkAll() {
  for (const job of visibleJobs(state().jobs, state().data?.projects, state().initGrants)) {
    if (unsettled(job)) void check(job).catch(() => undefined)
  }
}

const uncertain = (id: string): Result => ({
  id, status: 'unknown', message: 'Sin confirmar. Comprueba el resultado en el Mac antes de repetir.'
})
async function poll(job: Job, serial: number): Promise<Result> {
  let n = 0
  let failures = 0
  while (client && serial === generation && state().status === 'online') {
    try {
      const value = await client.result(job.project, job.id, false, credentialController.signal)
      if (serial !== generation) break
      recorded(job, value)
      if (value.status !== 'running') return value
      failures = 0
    } catch (e) {
      // Only a read of the existing receipt may be retried. Never replay
      // the action, cancellation, resolution or a terminal keystroke.
      if (serial !== generation || !(e instanceof Problem) || e.code!=='OFFLINE' || ++failures>=3) throw e
    }
    await new Promise(resolve => setTimeout(resolve, Math.min(2500, 250 + 200 * n++)))
  }
  throw offline()
}
export async function check(job: Job) {
  if (waiting.has(job.id)) return
  const serial = generation
  waiting.add(job.id)
  try {
    const shown=jobOnPage(job,here())
    const result = await poll(job, serial)
    if (result.status !== 'unknown' && !shown && !jobOnPage(job,here())) notify(result.message, { project: job.project })
    return result
  } catch (e) {
    if (serial === generation && e instanceof Problem && ['REVOKED','PIN','VERSION','OFFLINE'].includes(e.code)) disconnected(e)
    else if (serial === generation) notify(message(e))
  } finally {
    waiting.delete(job.id)
    // The new connection's ready event can arrive during an old poll's
    // backoff. Its first check then skipped this still-waiting receipt.
    if (serial !== generation && state().status==='online') checkAll()
  }
}
// A Mac crash or an ambiguous provider reply may leave a receipt permanently
// incomplete. Only an explicit check by the user can resolve such a receipt.
export async function resolveChecked(job: Job, outcome: 'done'|'none'|'partial'|'verifyPush') {
  const receipt = state().jobs.find(j => j.id === job.id)
  if (!client || state().status !== 'online') throw offline()
  if (!receipt || receipt.project!==job.project) throw new Problem('NOT_FOUND','Esta operación ya no está disponible.')
  if (receipt.result && !unsettled(receipt)) return receipt.result
  const pending=()=>new Problem('UNKNOWN','No se pudo confirmar el resultado. Vuelve a comprobarlo en Operaciones.')
  if (receipt.result?.status!=='unknown') throw pending()
  const serial = generation
  const fresh = await check(receipt)
  if (!fresh || serial !== generation) throw pending()
  if (fresh.status !== 'unknown') return fresh
  try {
    const value = await client.checked(receipt.project, receipt.id, outcome, credentialController.signal, receipt.lastSnapshot)
    if (serial !== generation) throw pending()
    return recorded(receipt, value)
  } catch (e) {
    if (serial===generation && e instanceof Problem && ['REVOKED','PIN','VERSION','OFFLINE'].includes(e.code)) disconnected(e)
    if (e instanceof Problem && e.code!=='OFFLINE') throw e
    throw pending()
  }
}
export async function cancel(job: Job) {
  if (!client || state().status !== 'online') throw offline()
  if (job.stopping || job.result?.status!=='running') return
  const serial=generation
  const value = await client.result(job.project, job.id, true, credentialController.signal)
  if (serial!==generation) throw offline()
  if (value.id!==job.id) throw incompatible()
  if (value.code==='CANCEL_REQUESTED')
    update(s=>({jobs:s.jobs.map(j=>j.id===job.id && j.result?.status==='running'?{...j,stopping:true}:j)}))
  if (!waiting.has(job.id)) await check(job)
}

export function can(p: Project, action: Action) {
  const required = needs(action)
  if (!permitted(p,...required)) throw new Problem('FORBIDDEN', p.name + ' · ' + accessHelp(required,p))
}
export async function run(project: string, action: Action, stamp?: string, started?:(id:string)=>void, reviewedHead?:string) {
  const p = projectOf(project)
  if (!p || !client || state().status !== 'online') throw offline()
  can(p, action)
  const destination = destinationOf(action)
  const pending = state().jobs.some(j => matchesPending(j,project,action.kind,destination))
  if (pending) throw new Problem('BUSY', 'Ya hay una operación en curso o sin confirmar. Comprueba el resultado.')
  const id = randomUUID()
  const parsed = actRequest.safeParse({ id, project, action, stamp })
  if (!parsed.success) throw new Problem('INVALID', 'Revisa la selección, el nombre y los campos antes de continuar.')
  if (new TextEncoder().encode(JSON.stringify(parsed.data)).length>MAX_REQUEST)
    throw new Problem('TOO_LARGE','El contenido supera el límite de envío. Reduce el tamaño antes de continuar.')
  const serial = generation
  const epoch = state().epoch
  const job = { id, project, at: Date.now(), kind: action.kind, destination,
    ...(action.kind==='submodules' && action.path?{module:action.path}:{}),
    ...(action.kind==='removeWorktree'?{removed:action.project}:{}),
    ...(['push','pushTag','deleteRemoteBranch','deleteRemoteTag'].includes(action.kind)?{lastSnapshot:state().data?.at}:{}),
    ...(action.kind==='fetch'?{fetched:action.remote??null}:{}),
    ...(action.kind==='push'?{push:{remote:action.remote,target:action.target,sha:reviewedHead,lease:action.lease}}:{}) }
  const other = state().jobs
  const open = other.filter(unsettled)
  if (visibleJobs(open,state().data?.projects,state().initGrants).length >= 8) throw new Problem('BUSY', 'Comprueba las operaciones pendientes en Conexión.')
  update({ jobs: [job, ...open, ...other.filter(j => !open.includes(j)).slice(0, 20)] })
  waiting.add(id)
  let sent = false
  let accepted = false
  try {
    started?.(id)
    // Only the receipt goes into SecureStore. Reconnect calls /result, never /act.
    await persistJobs()
    if (serial !== generation || epoch !== state().epoch || state().status!=='online') throw offline()
    const current=projectOf(project)
    if (!current) throw offline()
    can(current,action)
    sent = true
    let response = await client.act(parsed.data, credentialController.signal).catch(e => {
      if (!(e instanceof Problem) || e.code!=='OFFLINE' || !client || serial!==generation) throw e
      // A photo that took too long loses its own request, not the session,
      // which has a heartbeat. The action is never sent again: ask for its
      // receipt, and only when that fails too has the Mac been lost.
      accepted = true
      return client.result(project, id, false, credentialController.signal)
    })
    accepted = true
    if (serial !== generation) throw offline()
    recorded(job, response)
    if (response.status === 'running') {
      await new Promise(resolve => setTimeout(resolve, 100))
      response = await poll(job, serial)
    }
    if (response.status === 'failed') throw new Problem(response.code ?? 'FAILED', response.message, 409)
    if (response.status === 'unknown') throw new Problem('UNKNOWN', response.message)
    return response
  } catch (e) {
    const currentJob = state().jobs.find(j => j.id === id)
    if (currentJob && (!currentJob.result || currentJob.result.status === 'running')) {
      const confirmed = rejected(sent, accepted, e)
      recorded(job, confirmed ? { id, status: 'failed', message: message(e) } : uncertain(id))
      if (sent && !confirmed) {
        if (serial === generation) disconnected(e)
        throw new Problem('UNKNOWN', uncertain(id).message)
      }
    }
    if (serial === generation && e instanceof Problem && e.code === 'REVOKED') revoked()
    throw e
  } finally {
    waiting.delete(id)
    if (generation !== serial && state().status === 'online') checkAll()
  }
}

export function sessionName(t: MobileTerminal) {
  const data=state().data
  return namedSession(t,data?.terminals ?? [],data?.projects.find(p=>p.id===t.project)?.name)
}
