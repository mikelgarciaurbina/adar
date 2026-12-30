import { z } from 'zod'
import { opaqueId, required, type Project, type Action, type Result } from '@adar/mobile-protocol'
import { Problem } from './transport'
import type { Page } from '../stores/navigation'

export const savedJob = z.object({
  id: z.uuid(), project: opaqueId, kind: z.string(), at: z.number(), lastSnapshot:z.number().optional()
})
export type Job = z.infer<typeof savedJob> & { result?: Result; percent?: number; destination?: string
  stopping?: boolean
  module?: string
  removed?: string
  push?:{remote:string;target:string;sha?:string;lease?:string}
  fetched?:string|null
}
// A rejected lease is not fresh evidence about a remote ref. Reopening
// the comparison must not let the user repeatedly submit the cached tip.
export function rejectedLease(jobs:Job[],project:string,remote:string,target:string,local?:string,tip?:string) {
  if (!local || !tip) return false
  for (const job of jobs) {
    if (job.project!==project) continue
    if (job.kind==='fetch' && job.result?.status==='done' && (job.fetched===remote || job.fetched===null)) return false
    const sent=job.push
    if (job.kind==='push' && sent?.remote===remote && sent.target===target) {
      return job.result?.code==='HEAD_MOVED' && sent.sha===local && sent.lease===tip
    }
  }
  return false
}
// A lost receipt may have no destination left after restarting. Until
// resolved it still prevents a duplicate action anywhere in this project.
export function syncJob(jobs:Job[],project:string,kind:'push'|'fetch'|'pull',remote:string,target:string) {
  const relevant=jobs.filter(j=>j.kind===kind && j.project===project)
  return relevant.find(unsettled) ?? relevant.find(j=>{
    if (kind==='push') return j.push?.remote===remote && j.push.target===target
    if (kind==='fetch') return j.fetched===(remote || null)
    return true
  })
}

export function pushMessage(result:Result|undefined,sha:string|undefined) {
  if (!result || result.status==='running') return 'Puedes salir de esta vista y consultar el resultado en Operaciones.'
  if (['PUSH_HISTORY','PUSH_MANUAL','AUTH_FAILED','UPSTREAM'].includes(result.code??'')) return result.message
  if (result.status==='unknown') return 'Comprueba el destino antes de volver a publicar. Adar no repetirá el envío.'
  return result.status==='done' && sha ? 'El commit está en la rama remota.' : result.message
}

// In-memory only. One successful retry does not erase the other failures.
export function moduleFailures(jobs:Job[]) {
  const result=new Map<string,string>()
  for (const j of [...jobs].reverse()) {
    if (j.kind!=='submodules' || !j.result || unsettled(j)) continue
    if (j.module) result.delete(j.module)
    else if (j.result.status==='done' || j.result.code==='SUBMODULE') result.clear()
    if (j.result.modules) for (const item of j.result.modules) result.set(item.path,item.message)
    else if (j.result.path) result.set(j.result.path,j.result.message)
  }
  return result
}
export const checkRemote = (j: Job) => ['push','pushTag','deleteRemoteBranch','deleteRemoteTag'].includes(j.kind)
export const unsettled = (j: Job) => !j.result || j.result.status === 'running' || j.result.status === 'unknown'

export function forgetWarning(count:number) {
  if (!count) return ''
  return (count===1 ? 'Queda 1 operación sin confirmar.' : 'Quedan '+count+' operaciones sin confirmar.')+
    ' Perderás la forma de comprobar el resultado desde este dispositivo. Revisa el Mac antes de repetir una acción. '
}
export function jobOnPage(j:Job,page:Page) {
  const d=page.detail
  if (d?.kind==='activityResult') return !d.receipt || d.receipt===j.id
  if (d?.kind==='newProject') return d.submitted===j.id
  if (page.project!==j.project) return false
  if (d?.kind==='newPull') return j.kind==='createPull'
  if (d?.kind==='commitForm') return j.kind==='commit'
  if (d?.kind==='sync') return (d.draft?.mode??d.mode)===j.kind
  return false
}
// Earlier failures stay in the history. Once the same commit was
// published on that same branch they must not invite another push.
export function publishedLater(earlier:Job,all:Job[]) {
  const {push,result}=earlier
  return earlier.kind==='push' && !!push && !!result?.sha && result.status==='failed' &&
    all.some(j=>j.kind==='push' && j.at>earlier.at && j.project===earlier.project &&
      j.push?.remote===push.remote && j.push.target===push.target &&
      j.result?.status==='done' && j.result.sha===result.sha)
}

// Keep the target in memory only. An unresolved answer for one request
// must not block other Claude requests with a different timeout.
export function destinationOf(action:Action) {
  switch(action.kind) {
    case 'save': return action.path
    case 'saveDraft': case 'removeAttachment': return action.id
    case 'agentDecision': return action.request
    case 'agentDraft': case 'attach': case 'closeTerminal':
      return action.session+'/'+action.startedAt+'/'+(action.agentRun ?? '-')
  }
}
export function matchesPending(j:Job,project:string,kind:Action['kind'],destination?:string) {
  return j.project===project && j.kind===kind && unsettled(j) &&
    (!destination || !j.destination || j.destination===destination)
}

// A permission loss hides pending operations. Keep only the minimum to
// reconcile them on restoration. Never save paths, contents or progress.
export function pendingJobs(jobs: Job[]) {
  return jobs.filter(unsettled).map(({project,kind,id,at,lastSnapshot}) => ({project,kind,id,at,
    ...(lastSnapshot ? {lastSnapshot} : {})}))
}
export function visibleJobs(jobs: Job[], projects?: Project[], initGrants?: string[]) {
  return jobs.filter(j => {
    const p = projects?.find(p => p.id === j.project)
    // git init changes the identity of the folder. Only the unnamed
    // initialization receipt survives with the old grant. After re-sharing,
    // a completed one can point to that exact, newly authorized repository.
    if (!p?.available) return j.kind === 'init' && !!projects && (initGrants?.includes(j.project) ||
      j.result?.status==='done' && projects.some(q=>q.available && q.id===j.result?.createdProject))
    return p.available && p.grants.includes('status') && Object.hasOwn(required,j.kind) &&
      required[j.kind as Action['kind']].every(g => p.grants.includes(g))
  })
}
// A 403 can come *after* the operation was started (access changed before
// the response). Once /act returned, only a receipt can establish failure.
export function rejected(sent: boolean, accepted: boolean, error: unknown) {
  return !sent || (!accepted && error instanceof Problem && error.status >= 400 && error.status < 500 &&
    ['INVALID','BUSY','VERSION','TOO_LARGE','REVOKED'].includes(error.code))
}

const names: Record<Action['kind'],string> = {
  desktopTab:'Pestaña del Mac',openTerminal:'Abrir terminal', closeTerminal:'Cerrar terminal',agentDecision:'Responder a Claude Code',agentDraft:'Preparar mensaje',
  newFile:'Crear archivo o carpeta', save:'Guardar archivo', newDraft:'Crear borrador',saveDraft:'Guardar borrador',
  deleteDraft:'Eliminar borrador', attach:'Adjuntar archivo',removeAttachment:'Quitar adjunto',
  stage:'Preparar cambios',unstage:'Sacar de preparados',discard:'Descartar cambios',partial:'Cambiar selección',
  ignore:'Ignorar',commit:'Commit',identity:'Identidad de Git',init:'Iniciar repositorio',clone:'Clonar',open:'Abrir proyecto',
  branch:'Crear rama',checkout:'Cambiar de rama',detach:'Separar HEAD',rename:'Renombrar rama',deleteBranch:'Eliminar rama',
  upstream:'Seguimiento',keep:'Proteger rama',advance:'Avanzar rama',move:'Mover rama',merge:'Merge',rebase:'Rebase',
  reword:'Editar mensaje',interactive:'Rebase interactivo',cherryPick:'Cherry-pick',revert:'Revertir',reset:'Reset',
  resolve:'Resolver conflicto',resolved:'Marcar como resuelto',continue:'Continuar',abort:'Abortar',skip:'Saltar commit',
  tag:'Crear etiqueta',deleteTag:'Eliminar etiqueta',pushTag:'Publicar etiqueta',deleteRemoteTag:'Eliminar etiqueta remota',
  stash:'Guardar stash',applyStash:'Aplicar stash',dropStash:'Eliminar stash',fetch:'Fetch',pull:'Pull',push:'Push',
  deleteRemoteBranch:'Eliminar rama remota',addRemote:'Añadir remoto',setRemote:'Editar remoto',renameRemote:'Renombrar remoto',
  removeRemote:'Eliminar remoto',submodules:'Actualizar submódulos',addWorktree:'Crear worktree',removeWorktree:'Eliminar worktree',
  lockWorktree:'Cambiar bloqueo de worktree',pruneWorktrees:'Limpiar worktrees',pullBranch:'Preparar rama local',
  review:'Revisión',createPull:'Crear solicitud',mergePull:'Fusionar solicitud'
}
export const jobName = (j:Job) => Object.hasOwn(names,j.kind) ? names[j.kind as Action['kind']] : 'Operación'
