import { create } from 'zustand'
import { cleanupPlan, type CleanupItem } from '@adar/core/cleanup'
import { actionStamp, type Action, type Data, type Result, type Workspace } from '@adar/mobile-protocol'
import { currentSession, permitted, projectOf, read, retainsStatus, run, useLink } from './session'
import { message, Problem } from './transport'

type State='waiting'|'checking'|'running'|'deleted'|'restored'|'failed'|'unknown'|'skipped'
export type Removal = Pick<CleanupItem,'key'|'label'|'name'|'scope'|'sha'|'loses'>
export interface CleanupRow {
  item:Removal
  state:State
  note?:string
  receipt?:string
  restoring?:boolean
  reviewAgain?:boolean
}
export interface CleanupReview {
  base:string
  remote:string|null
  tips:string
  endpoint?:string
  destination?:string
  provider:string
  protection:boolean
}
export interface CleanupBatch {
  id:number
  busy:boolean
  review:CleanupReview
  rows:CleanupRow[]
}
export const useCleanups=create<{byProject:Map<string,CleanupBatch>}>(()=>({byProject:new Map()}))
const batch=(id:string)=>useCleanups.getState().byProject.get(id)
let serial=0

function save(project:string,next?:CleanupBatch) {
  const byProject=new Map(useCleanups.getState().byProject)
  if (next) byProject.set(project,next)
  else byProject.delete(project)
  useCleanups.setState({byProject})
}
export function clearCleanup(project:string) {
  if (!batch(project)?.busy) save(project)
}

// Never carry the full workspace, PRs or credentials across screens.
function baseTips(w:Workspace,info:Data['cleanup']) {
  const refs=[...w.refs.branches,...w.refs.remotes]
  const ids=info.baseRefs.map(name=>refs.find(b=>b.fullName===name)?.sha)
  return ids.length && ids.every(Boolean)?JSON.stringify([info.baseRefs,ids]):''
}
const account=(prs:Data['pulls'])=>prs?JSON.stringify([prs.provider,prs.host,prs.owner,prs.name,prs.viewer,prs.remote,prs.defaultBranch]):''
export function reviewCleanup(w:Workspace,info:Data['cleanup'],prs:Data['pulls']):CleanupReview {
  const remote=w.remotes.find(r=>r.name===info.remoteName)
  return {base:info.base,remote:info.remoteName,tips:baseTips(w,info),endpoint:remote?.endpoint,
    destination:remote?.pushUrl,provider:account(prs),protection:info.protected!=null}
}

export function pairedRemotes(items:CleanupItem[],chosen:Set<string>,w:Workspace) {
  return items.filter(row=>{
    if (row.scope!=='remote' || !row.ticked || row.environment || !chosen.has('local:'+row.name)) return false
    const branch=w.refs.branches.find(b=>b.name===row.name)
    return branch && !branch.isHead && !branch.worktree && branch.sha===row.sha &&
      (!branch.upstream || branch.upstream===row.label)
  })
}

export function cleanupCandidate(review:CleanupReview,item:Removal,w:Workspace,info:Data['cleanup'],prs:Data['pulls']) {
  const next=reviewCleanup(w,info,prs)
  if (review.protection && !next.protection || review.provider!==next.provider) {
    throw new Problem('PROTECTION','No se pueden confirmar la cuenta y las reglas de protección. Revisa la lista.')
  }
  if (item.scope==='remote' && w.remotes.find(r=>r.name===review.remote)?.sameDestination!==true)
    throw new Problem('DIFFERENT_DESTINATION','El remoto usa otra dirección de escritura. Revisa el destino en el Mac.')
  if (!review.tips || review.base!==next.base || review.tips!==next.tips || review.remote!==next.remote ||
    review.endpoint!==next.endpoint || item.scope==='remote' && !next.endpoint) {
    throw new Problem('BASE_CHANGED','La base o el destino ha cambiado. Calcula la limpieza de nuevo.')
  }
  const plan=cleanupPlan(info,prs,{mine:w.keptBranches,protected:info.protected??[]})
  const current=[...plan.inBase,...plan.gone,...plan.remote].find(c=>c.key===item.key)
  if (!current || current.isHead || current.sha!==item.sha || current.loses>item.loses ||
    item.scope==='remote' && w.refs.branches.some(b=>b.upstream===item.label)) {
    throw new Problem('BRANCH_CHANGED','La rama, sus dependencias o sus protecciones cambiaron. Vuelve a revisarla.')
  }
  return current
}

const recheck=(code?:string)=>!!code && ['STALE','BRANCH_CHANGED','BASE_CHANGED','PROTECTION','DIFFERENT_DESTINATION','AMBIGUOUS_REMOTE','HEAD_MOVED','MULTIPLE'].includes(code)
const perBranch=(code?:string)=>!!code && ['BRANCH_CHANGED','INVALID_ARGUMENT','HEAD_MOVED','REF_PRESENT','CHECKED'].includes(code)
const unknown='Sin confirmar. Comprueba el resultado en Operaciones.'
function settled(row:CleanupRow,result:Result|undefined):CleanupRow {
  if (result?.status==='done') return {...row,state:row.restoring?'restored':'deleted',note:undefined}
  if (result?.status==='failed') return {...row,state:'failed',note:result.message,reviewAgain:recheck(result.code)}
  return {...row,state:'unknown',note:unknown}
}
const skipped=(row:CleanupRow):CleanupRow=>({...row,state:'skipped',note:'Sin intentar.'})
const unresolved=(r:CleanupRow)=>r.state==='running' || r.state==='unknown'
const incomplete=(r:CleanupRow)=>r.state==='checking' || r.state==='waiting'
export const retryRemoval=(row:CleanupRow)=>!row.restoring && !row.reviewAgain && (row.state==='failed' || row.state==='skipped')
export const canRestore=(row:CleanupRow)=>row.item.scope==='local' && !row.reviewAgain && (row.state==='deleted' ||
  !!row.restoring && (row.state==='failed'||row.state==='skipped'))

// Navigation and resizing do not interrupt a confirmed batch. A lost
// connection stops it. Reconcile only the receipts already submitted.
useLink.subscribe((state,before)=>{
  if (!useCleanups.getState().byProject.size) return
  for (const [project,entry] of useCleanups.getState().byProject) {
    if (!state.data || state.data.deviceId!==before.data?.deviceId || !retainsStatus(project)) {
      save(project)
      continue
    }
    const interrupted=entry.busy && (state.status!=='online' || state.epoch!==before.epoch)
    if (!interrupted && before.jobs===state.jobs) continue
    const rows=entry.rows.map(r=>{
      if (interrupted && incomplete(r)) return skipped(r)
      if (!unresolved(r)) return r
      const result=state.jobs.find(j=>j.id===r.receipt && j.project===project)?.result
      if (result && result.status!=='running' || interrupted) return settled(r,result)
      return r
    })
    if (interrupted || rows.some((r,i)=>r!==entry.rows[i])) save(project,{...entry,busy:entry.busy&&!interrupted,rows})
  }
})

interface Driver {
  workspace(id:string):Promise<Workspace>
  inspect(id:string,base:string,remote:string|null):Promise<Data['cleanup']>
  pulls(id:string):Promise<Data['pulls']>
  submit(id:string,action:Action,stamp:string,started:(id:string)=>void):Promise<Result>
}
const driver:Driver={
  workspace:id=>read(id,{kind:'workspace'}),
  inspect:(id,base,remote)=>read(id,{kind:'cleanup',base,remote}),
  pulls:id=>read(id,{kind:'pulls'}),
  submit:run
}

export type CleanupTask={review:CleanupReview;selected:Removal[]} | {retry:string} | {restore:string} | {resume:string[]}
export async function executeCleanup(project:string,task:CleanupTask,api=driver) {
  const live=currentSession(useLink.getState().data?.deviceId??'')
  const old=batch(project)
  if (!live() || old?.busy || old?.rows.some(unresolved) || old && 'selected' in task) return
  const restore='restore' in task
  const review='review' in task?task.review:old?.review
  if (!review) return
  const key='retry' in task?task.retry:restore?task.restore:undefined
  const target=old?.rows.find(r=>r.item.key===key)
  const resume='resume' in task
  if (!('selected' in task) && !resume && (!target || !(restore?canRestore(target):retryRemoval(target)))) return
  const selected='selected' in task?task.selected:resume?
    old?.rows.filter(r=>r.state==='skipped' && !r.restoring && task.resume.includes(r.item.key)).map(r=>r.item)??[]:
    target?[target.item]:[]
  if (!selected.length || resume && selected.length!==task.resume.length ||
      selected.some(item=>!permitted(projectOf(project),item.scope==='local'?'git':'publish'))) return
  const waiting=({key,label,name,scope,sha,loses}:Removal):CleanupRow=>({
    item:{key,label,name,scope,sha,loses},state:'waiting',restoring:restore
  })
  const rows=old?old.rows.map(row=>selected.includes(row.item)?waiting(row.item):row):selected.map(waiting)
  const id=++serial
  save(project,{id,busy:true,review,rows})
  const active=()=>live() && batch(project)?.id===id && batch(project)?.busy
  function report(row:CleanupRow) {
    const current=batch(project)
    if (current?.id!==id || !current.busy) return
    save(project,{...current,rows:current.rows.map(r=>r.item.key===row.item.key?row:r)})
  }
  try {
    for (const item of selected) {
      if (!active()) break
      const row:CleanupRow={...waiting(item),state:'checking'}
      report(row)
      try {
        const prs=restore?null:await api.pulls(project)
        if (!active()) break
        const w=await api.workspace(project)
        if (!active()) break
        let action:Action
        if (restore) {
          if (w.refs.branches.some(b=>b.name===item.name)) throw new Problem('STALE','Ya existe una rama con este nombre. Revísala en Ramas.')
          action={kind:'branch',from:item.sha,name:item.name,checkout:false}
        } else {
          const info=await api.inspect(project,review.base,review.remote)
          if (!active()) break
          cleanupCandidate(review,item,w,info,prs)
          if (item.scope==='remote' && batch(project)?.rows.some(r=>r.item.key==='local:'+item.name && r.state!=='deleted')) {
            throw new Problem('BRANCH_CHANGED','Se mantiene la rama local. Revisa la copia remota por separado.')
          }
          action=item.scope==='local'?{kind:'deleteBranch',branch:item.name,sha:item.sha,force:true}:
            {kind:'deleteRemoteBranch',remote:review.remote!,branch:item.name,expected:item.sha}
        }
        if (!active() || !permitted(projectOf(project),item.scope==='local'?'git':'publish')) break
        const result=await api.submit(project,action,actionStamp(w,action),receipt=>{
          if (!active()) throw new Problem('OFFLINE','La limpieza se interrumpió.')
          row.receipt=receipt
          report({...row,state:'running'})
        })
        report(settled(row,result))
        if (result.status!=='done' && !(result.status==='failed' && perBranch(result.code))) break
      } catch(error) {
        const receipt=useLink.getState().jobs.find(j=>j.id===row.receipt && j.project===project)
        const code=receipt?.result?.code??(error instanceof Problem?error.code:undefined)
        const result:CleanupRow=row.receipt?settled(row,receipt?.result):
          {...row,state:'failed',note:message(error),reviewAgain:recheck(code)}
        report(result)
        if (result.state!=='failed' || !perBranch(code)) break
      }
    }
  } finally {
    const current=batch(project)
    if (current?.id===id && current.busy) save(project,{...current,busy:false,rows:current.rows.map(r=>incomplete(r)?skipped(r):r)})
  }
}
