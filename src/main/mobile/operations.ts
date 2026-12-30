import { randomUUID } from 'node:crypto'
import { promises as fs, closeSync, openSync, fsyncSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { AdarError } from '@shared/errors'
import {
  actionStamp, actRequest, checked, digest, needs, opaqueId, operationLookup, permissions, readRequest, result,
  type ActRequest, type Grant, type MobileTerminal, type Result
} from '@shared/mobile'
import type { AdarEvent, AdarErrorCode } from '@shared/types'
import { allows, forbidden, hash, invalid, RemoteError, stale, type Paired } from './access'
import type { Catalog } from './catalog'
import { git, ModuleFailure, type Outcome, type WriteContext } from './git'
import { LocalActions } from './local'
import { FileError, Reader } from './read'
import { pushProof, verifyPush } from './publication'
import { publishReview } from './reviews'
import type { Route } from './server'
import type { DesktopTabs } from './tabs'
import type { Streams } from './streams'

const reasons: Record<AdarErrorCode, string> = {
  AUTH_FAILED: 'Completa el acceso en Adar en tu Mac.',
  CANCELLED: 'Operación cancelada en el Mac.',
  CONFLICT: 'Cambió en el Mac. Compara las versiones antes de guardar.',
  DIRTY_WORKTREE: 'Revisa o guarda los cambios en un stash antes de continuar.',
  GIT_FAILED: 'Git no pudo completar la operación. Revisa el repositorio en el Mac.',
  GIT_NOT_INSTALLED: 'Instala Git en el Mac.',
  HEAD_MOVED: 'La referencia cambió en el Mac. Vuelve a revisar el destino.',
  INVALID_ARGUMENT: 'No se puede usar este valor o tipo de archivo. Revísalo en el Mac.',
  NETWORK: 'No se pudo contactar con el proveedor desde el Mac.',
  NOT_A_REPO: 'Esta carpeta ya no contiene el repositorio.',
  NOT_FOUND: 'Ya no está disponible en el Mac.',
  UNKNOWN: 'No se pudo completar la operación en el Mac.',
  UNTRUSTED_REPO: 'Abre la carpeta en el Mac para revisar su configuración y decidir si confías en ella.'
}
function sanitize(error: unknown) {
  if (error instanceof RemoteError) return error
  const code = error instanceof AdarError ? error.code : 'UNKNOWN'
  return new RemoteError(code, reasons[code], code === 'CONFLICT' || code === 'HEAD_MOVED' ? 409 : 400)
}
const unknown = (id: string): Result => ({
  id, status: 'unknown', message: 'Sin confirmar. Comprueba el resultado en el Mac o en el proveedor antes de repetir.'
})

const record = z.object({
  device: opaqueId, project: opaqueId, fingerprint: digest, required: permissions,
  value: result, created: z.number(), publishing:z.literal(true).optional(), push:pushProof.optional()
})
// `brief` says in the file what the message says with the names of files.
type RecordEntry = z.infer<typeof record> & { brief?:string }
interface Running { device: Paired; job: RecordEntry; cancel?: AbortController }
type Guard = (current?: Paired) => void
const keyOf = (device: string, id: string) => device + ':' + id
const RETENTION = 7 * 86_400_000

/** Write a receipt before starting work. No request bodies, tokens, file names,
 * input or terminal output go to disk. A crash leaves a receipt with unknown
 * outcome, never an invitation to run the operation again. */
class Receipts {
  readonly all = new Map<string, RecordEntry>()
  private root: string
  constructor(dir: string) {
    this.root = join(dir, 'receipts')
    void this.prune()
  }

  private async prune(device?: string) {
    // Limit cleanup to our own UUID-named receipts. A corrupt file is kept
    // until expiry: it still prevents a duplicate with that operation id.
    const files = await fs.readdir(this.root).catch(() => [])
    for (const file of files) {
      if (!/^[\da-f-]{36}\.[\da-f-]{36}\.json$/.test(file)) continue
      if (device && !file.startsWith(device + '.')) continue
      const path = join(this.root, file)
      const st = await fs.lstat(path).catch(() => undefined)
      if (st?.isFile() && (device || st.mtimeMs < Date.now() - RETENTION)) await fs.unlink(path).catch(() => {})
    }
  }

  private path(device: string, id: string) { return join(this.root, device + '.' + id + '.json') }

  get(device: string, id: string, lookup = false) {
    const cached = this.all.get(keyOf(device, id))
    if (cached) return cached
    try {
      const row = record.parse(JSON.parse(readFileSync(this.path(device, id), 'utf8')))
      if (row.device !== device || row.value.id !== id) throw invalid()
      if (row.value.status === 'running') row.value = unknown(id)
      return row
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      if (lookup) return null
      throw new RemoteError('RECEIPT', 'Sin confirmar. El Mac no puede leer el resultado anterior. No repitas esta operación.', 409)
    }
  }

  private write(row: RecordEntry, first: boolean) {
    const { brief, ...saved } = row
    const { path, conflicts, modules, ...value } = row.value
    if (brief) value.message = brief
    const file = this.path(row.device, row.value.id)
    const tmp = first ? file : file + '.' + randomUUID()
    mkdirSync(this.root, { mode: 0o700, recursive: true })
    writeFileSync(tmp, JSON.stringify({ ...saved, value }), { mode: 0o600, flag: 'wx', flush: true })
    if (!first) renameSync(tmp, file)
    if (process.platform !== 'win32') {
      const directory = openSync(this.root, 'r')
      try { fsyncSync(directory) } finally { closeSync(directory) }
    }
  }
  // Record an explicit human check without any request payload. A late
  // duplicate can only see the recorded decision, never start a second job.
  checked(job: RecordEntry, missing:boolean) {
    this.write(job,missing)
    this.all.set(keyOf(job.device,job.value.id),job)
  }
  begin(job: RecordEntry) {
    this.write(job, true)
    this.all.set(keyOf(job.device, job.value.id), job)
  }
  finish(job: RecordEntry) {
    if (!this.all.has(keyOf(job.device, job.value.id))) return
    try { this.write(job, false) } catch { /* The pre-execution receipt is still on disk. */ }
    if (this.all.size > 256) {
      for (const [k, item] of this.all) {
        if (item.value.status !== 'running') this.all.delete(k)
        if (this.all.size <= 200) break
      }
    }
  }
  revoke(device: string) {
    for (const [k, row] of this.all) if (row.device === device) this.all.delete(k)
    void this.prune(device)
  }
}

// Only translate the project on a receipt already owned by this device.
// Incoming reads and mutations still require a current project and grants.
function receiptProject(d: Paired, project: string) {
  return d.migrations?.find(m => m.from === project)?.to ?? project
}

export class Operations {
  readonly reader: Reader
  private running = new Map<string, Running>()
  private checking = new Set<string>()
  private jobs: Receipts
  private local: LocalActions
  constructor(private catalog: Catalog, private streams: Streams, private tabs:DesktopTabs, private current: (d: Paired) => boolean,
              private emit: (e: AdarEvent) => void, dir: string) {
    this.reader = new Reader(catalog, tabs)
    this.jobs = new Receipts(dir)
    this.local = new LocalActions(dir, streams, emit)
  }

  stop() { this.local.clear() }
  dispose() { this.local.clear(true) }
  pendingImages(d:Paired,t:MobileTerminal) { return this.local.pendingImages(d,t) }

  invalidate(id: string, revoke: boolean, current?: Paired) {
    void this.local.clean(a => a.device === id &&
      (revoke || !current || !allows(current,a.project,'files','edit','agents','output')))
    // A grant edit always closes the old connection. An unrelated change
    // should not interrupt an authorized commit, merge or fresh clone.
    for (const active of this.running.values()) {
      if (active.device.id !== id || !active.cancel || active.cancel.signal.aborted) continue
      if (revoke || !current || !allows(current,active.job.project,...active.job.required)) active.cancel.abort()
      else active.device = current
    }
    if (!revoke) return
    this.jobs.revoke(id)
  }

  event(event: AdarEvent) {
    if (event.type === 'terminal-exit') void this.local.clean(item => item.session === event.id)
    if (event.type === 'terminal-info') {
      const {id,startedAt,agentRun}=event.info
      void this.local.clean(item => item.session===id && (item.startedAt!==startedAt || item.agentRun!==agentRun))
    }
    if (event.type !== 'progress') return
    const active = this.running.get(event.opId)
    if (!active || !this.current(active.device)) return
    this.streams.direct(active.device, { type: 'progress', id: active.job.value.id, percent: event.percent, done: event.done })
  }

  async handle(d: Paired, route: Exclude<Route, 'snapshot'>, body: unknown, guard: Guard) {
    guard()
    try {
      if (route === 'read') {
        const data = readRequest.safeParse(body)
        if (!data.success) throw invalid()
        const value = await this.reader.read(d, data.data.project, data.data.query)
        guard()
        return value
      }
      if (route === 'act') {
        const data = actRequest.safeParse(body)
        if (!data.success) throw invalid()
        return this.start(d, data.data, guard)
      }
      if (route === 'checked') {
        const input=checked.safeParse(body)
        if (!input.success) throw invalid()
        const {id,project,outcome}=input.data
        if (!allows(d,project)) throw forbidden()
        const old=this.jobs.get(d.id,id,true)
        if (old && (receiptProject(d,old.project)!==project || !allows(d,project,...old.required))) throw forbidden()
        if (old && old.value.status!=='unknown') return old.value
        const key=keyOf(d.id,id)
        if (this.checking.has(key)) throw new RemoteError('BUSY','Ya se está comprobando este resultado.',409)
        if (outcome==='verifyPush') {
          if (!allows(d,project,'publish')) throw forbidden()
          if (!old?.push) {
            // No /act can run ahead of its durable receipt, and a push
            // cannot be sent before its proof. A damaged or expired record
            // cannot establish absence. Keep the explicit check in that case.
            const now=Date.now()
            const at=old?.created??input.data.lastSnapshot
            if (old===null || (old && !old.publishing) || !at || at>now || at<=now-RETENTION)
              return {...unknown(id),code:'PUSH_MANUAL'}
            const value:Result={id,status:'failed',code:'PUSH_NOT_SENT',
              message:'El Mac no llegó a enviar el cambio al remoto. Puedes revisar el destino de nuevo.'}
            this.jobs.checked({device:d.id,project,created:now,required:['publish'],
              fingerprint:old?.fingerprint??hash('checked:'+id),value},old===undefined)
            return value
          }
          if (this.checking.size>=6) throw new RemoteError('BUSY','Espera a que termine la comprobación.',429)
          this.checking.add(key)
          try {
            const folder=this.catalog.require(d,project,'publish')
            const check=()=>{ guard(); this.catalog.verify(folder) }
            const value=await verifyPush(this.catalog.backend,folder.path,id,old.push,check)
            check()
            this.jobs.checked({...old,project,value},false)
            return value
          } finally { this.checking.delete(key) }
        }
        if (old?.push && old.value.code!=='PUSH_MANUAL') throw new RemoteError('VERIFY_PUSH','Comprueba el destino en el remoto desde el Mac.',409)
        const value: Result={id,status:outcome==='none'?'failed':'done',code:outcome==='partial'?'PARTIAL':'CHECKED',
          message:outcome==='partial'?'Comprobado por ti · publicación parcial.':
            outcome==='done'?'Comprobado por ti · completado.':'Comprobado por ti · sin ejecutar.'}
        this.jobs.checked({device:d.id,project,created:Date.now(),required:old?.required ?? [],
          fingerprint:old?.fingerprint ?? hash('checked:'+id),value},old===undefined)
        return value
      }
      const lookup = operationLookup.safeParse(body)
      if (!lookup.success) throw invalid()
      const { id, project } = lookup.data
      if (!allows(d, project)) throw forbidden()
      const key = keyOf(d.id, id)
      const row = this.jobs.get(d.id, id, true)
      if (!row || receiptProject(d, row.project) !== project) return unknown(id)
      if (!allows(d, project, ...row.required)) throw forbidden()
      if (route === 'cancel') {
        const active = this.running.get(key)
        if (active?.device === d && active.cancel) {
          active.cancel.abort()
          return { ...row.value, code:'CANCEL_REQUESTED', message: 'Cancelación solicitada. Esperando a Git.' }
        }
      }
      return row.value
    } catch (e) { throw sanitize(e) }
  }

  private start(device: Paired, req: ActRequest, guard: Guard) {
    const { project, id, action } = req
    const required: Grant[] = needs(action)
    if (!allows(device, project, ...required)) throw forbidden()
    const opId = keyOf(device.id, id)
    const fingerprint = hash(JSON.stringify(req))
    const previous = this.jobs.get(device.id, id)
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw stale()
      return previous.value
    }
    const folder = this.catalog.require(device, project, ...required)
    if (this.running.size >= 24 || [...this.running.values()].filter(r => r.device === device).length >= 6) {
      throw new RemoteError('BUSY', 'El Mac está ocupado. Espera un momento.', 429)
    }
    const job: RecordEntry = { device: device.id, project, fingerprint, required, created: Date.now(),
      ...(['push','pushTag','deleteRemoteTag','deleteRemoteBranch'].includes(action.kind)?{publishing:true}:{}),
      value: { id, status: 'running', message: 'En curso en el Mac.' } }
    this.jobs.begin(job)
    // A group of submodules stops between gitlinks only. Never pass an
    // abort signal to Git while it may be changing an existing checkout. A
    // merge does: only the commit which ends one can be stopped.
    const cancel = action.kind === 'commit' || action.kind === 'clone' ||
      (action.kind==='submodules' && !action.path) ? new AbortController() : undefined
    const active = { device, job, cancel }
    this.running.set(opId, active)
    let sending = false
    const check = (at?: 'initialized') => {
      guard(active.device)
      if (!allows(active.device,project,...required)) throw forbidden()
      this.catalog.verify(folder, action.kind === 'init' && at === 'initialized')
      if (cancel?.signal.aborted) throw new RemoteError('CANCELLED', reasons.CANCELLED)
    }
    const c: WriteContext = { device, folder, catalog: this.catalog, opId, check, signal:cancel?.signal,
      workspace:()=>this.reader.workspace(device,folder),
      checkRemoval:async other=>{
        const tab=await this.tabs.preview(device,other)
        if (tab.open || tab.sessions.length || tab.busy || tab.edited || tab.commitDraft) {
          throw new RemoteError('IN_USE','Guarda tu trabajo y cierra las sesiones y la pestaña de este worktree en el Mac antes de retirarlo.',409)
        }
      },
      sending: push => {
        check()
        if (push) {
          job.push=push
          // A crash after starting Git must still allow verification. If
          // persistence fails there is no publication to reconcile.
          this.jobs.checked(job,false)
        }
        sending = true
      }
    }
    const perform = async () => {
      check()
      if (action.kind==='desktopTab') return this.tabs.withOwner(folder.owner,()=>this.tabs.change(c,action))
      if (action.kind==='openTerminal' || action.kind==='closeTerminal') {
        return this.tabs.withOwner(folder.owner,async()=> {
          const value=await this.local.run(c,action)
          if (!value) throw invalid()
          return value
        })
      }
      const local = await this.local.run(c, action)
      if (local) return local
      if (folder.plain) throw stale()
      if (action.kind === 'review' || action.kind === 'mergePull' || action.kind === 'pullBranch') return publishReview(c, action)
      if (!req.stamp) throw stale()
      const w = await this.reader.workspace(device, folder)
      if (w.stamp !== req.stamp && actionStamp(w,action) !== req.stamp) throw stale()
      check()
      if (action.kind==='removeWorktree') {
        const other=this.catalog.require(device,action.project,'git','edit')
        return this.tabs.withOwner(other.owner,()=>git(c,action,w))
      }
      return git(c, action, w)
    }
    // Return a stable receipt immediately, including while hooks are running.
    // Terminal input never travels through this queue.
    const session = ['openTerminal','closeTerminal','agentDraft','agentDecision','attach','removeAttachment'].includes(action.kind)
    // Network-only actions are guarded by their own exact ref/PR. Do not
    // hold the repository lock while a remote service is responding.
    const network = ['desktopTab','review','mergePull','pullBranch','createPull','push','fetch','pull','deleteRemoteBranch','deleteRemoteTag','pushTag'].includes(action.kind)
    const locked=async()=>{
      const other=action.kind==='addWorktree'?this.catalog.require(device,action.location,'edit','git')
        :action.kind==='lockWorktree'||action.kind==='removeWorktree'?this.catalog.require(device,action.project,'git'):undefined
      // Check the merge outside both repository locks. The authorized
      // worktree, branch and full tip must still match under the locks.
      if (action.kind==='removeWorktree' && action.finish) {
        check()
        this.catalog.require(device,action.project,'git','edit')
        if (!req.stamp) throw stale()
        c.mergedPulls=await this.catalog.backend.withProvider(folder.path,()=>this.catalog.backend.getPullRequests(folder.path))
        if (!c.mergedPulls) throw stale()
        check()
      }
      return this.catalog.backend.inRepository(other?[folder.path,other.path]:folder.path,perform,cancel?.signal)
    }
    const task = session || network ? perform() : locked()
    void task.then(({brief,...value}:Outcome) => {
      job.brief = brief
      job.value = { id, status: 'code' in value && value.code==='PAUSED' ? 'paused' : 'done', message: 'Listo en el Mac.', ...value }
    }, err => {
      if (err instanceof FileError) job.brief = err.brief
      const { code, message: detail } = sanitize(err)
      const message = sending && job.publishing && code==='HEAD_MOVED'
        ? 'El remoto rechazó el cambio porque la referencia es distinta. Haz Fetch y revisa el destino.'
        : sending && job.publishing && code==='INVALID_ARGUMENT'
        ? 'El remoto rechazó el cambio. Comprueba los permisos y las reglas de protección.'
        : sending && action.kind==='createPull' && code==='INVALID_ARGUMENT'
        ? 'El proveedor rechazó la solicitud. Comprueba las ramas, los permisos y las opciones de publicación.'
        : sending && action.kind==='mergePull' && (code==='INVALID_ARGUMENT' || code==='HEAD_MOVED')
        ? 'El proveedor rechazó la integración. Revisa la versión, el método y las políticas de la rama.'
        : action.kind==='submodules' && code==='CANCELLED'
        ? 'Actualización detenida. Las carpetas ya actualizadas se conservan. Revisa cuáles quedan pendientes.'
        : action.kind === 'clone' && code === 'CANCELLED'
        ? 'Clonación cancelada. Revisa si quedó una carpeta parcial en el Mac.' : detail
      // A provider can publish comments one by one. Even a rejection (e.g.
      // invalid third line) doesn't prove the first two were rolled back.
      // Some providers poll the status of an accepted merge. A rejection
      // of that subsequent read is not proof the merge itself was rejected.
      const ambiguous = action.kind==='review' || (action.kind==='mergePull' && code==='INVALID_ARGUMENT' &&
        (action.provider==='bitbucket-cloud' || action.provider==='azure'))
      job.value = code==='CHECK_COMMIT' ? {id,status:'unknown',code,message}
        : sending && action.kind==='mergePull' && code==='PENDING_MERGE'
        ? {...unknown(id),code,message,number:action.number}
        : sending && (ambiguous || !['HEAD_MOVED','INVALID_ARGUMENT','STALE','FORBIDDEN'].includes(code))
        ? { ...unknown(id), ...(action.kind==='review'||action.kind==='mergePull'?{number:action.number}:{}),
            ...(code==='AUTH_FAILED' ? {code,message:reasons.AUTH_FAILED+' '+unknown(id).message} : {}) }
        : { id, status: 'failed', code, message, ...(err instanceof ModuleFailure?{path:err.modules[0].path,modules:err.modules}:{}) }
    }).finally(() => {
      this.running.delete(opId)
      this.jobs.finish(job)
      if (this.current(active.device)) this.streams.direct(active.device, { type: 'progress', id, done: true })
      if (action.kind==='removeWorktree' || action.kind==='pruneWorktrees') this.streams.refresh()
      if (action.kind==='desktopTab') { this.streams.refresh();this.streams.refresh(project,'terminals') }
      else if (session) this.streams.refresh(project, 'terminals')
      else this.emit({ type: 'repo-changed', repoPath: folder.path, scopes: ['worktree','index','refs'] })
    })
    return job.value
  }
}
