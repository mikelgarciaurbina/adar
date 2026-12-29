import { create } from 'zustand'
import { currentSession, permitted, projectOf, read, run, useLink } from './session'
import { message, Problem } from './transport'
import { unsettled } from './receipts'

type Status = 'waiting' | 'reading' | 'running' | 'done' | 'failed' | 'skipped' | 'unknown' | 'empty'
export interface FetchRow { project:string; status:Status; note:string; job?:string }
export interface FetchBatch { id:number; device:string; busy:boolean; rows:FetchRow[] }
export const useFetches = create<{ batches:Map<string,FetchBatch> }>(()=>({batches:new Map()}))
const batch=(group:string)=>useFetches.getState().batches.get(group)
let sequence=0

function save(group:string, next:FetchBatch) {
  const batches=new Map(useFetches.getState().batches)
  batches.set(group,next)
  useFetches.setState({batches})
}
export const retryable=(row:FetchRow)=>row.status==='failed' || row.status==='skipped'
const waiting=(project:string):FetchRow=>({project,status:'waiting',note:'En espera'})
export function retryProjects(summary:FetchBatch, members:string[], only?:string) {
  return summary.rows.filter(row=>retryable(row) && members.includes(row.project) && (!only || row.project===only))
    .map(row=>row.project)
}

// Keep no project names or paths here. Remove results as soon as the Mac
// stops sharing a folder, and reconcile uncertain rows with the same receipt.
// A reconnect may trigger a receipt lookup, never a new fetch.
useLink.subscribe((state,previous)=>{
  const old=useFetches.getState().batches
  if (!old.size) return
  if (!state.data || state.data.deviceId!==previous.data?.deviceId) {
    useFetches.setState({batches:new Map()})
    return
  }
  if (state.jobs===previous.jobs && state.epoch===previous.epoch && state.status===previous.status) return
  const next=new Map<string,FetchBatch>()
  let changed=false
  for (const [group,entry] of old) {
    const interrupted=entry.busy && (state.status!=='online' || state.epoch!==previous.epoch)
    const rows:FetchRow[]=[]
    for (let row of entry.rows) {
      const project=state.data.projects.find(p=>p.id===row.project)
      if (!project?.grants.includes('status')) {
        changed=true
        continue
      }
      if (!permitted(project,'git')) {
        // Keep the reason in the original total. Discard details that
        // require Git permission and retain only the identifier if pending.
        rows.push(row.job && (row.status==='running' || row.status==='unknown') ?
          {project:row.project,job:row.job,status:'unknown',note:'Recupera el acceso para comprobar el resultado.'} :
          {project:row.project,status:'skipped',note:project.available?'Falta acceso a Git en el Mac.':'Carpeta no disponible.'})
        changed=true
        continue
      }
      const result=row.job && state.jobs.find(j=>j.id===row.job && j.project===row.project)?.result
      if (result && (row.status==='unknown' || row.status==='running') && result.status!=='running') {
        const status=result.status==='done'?'done':result.status==='failed'?'failed':'unknown'
        if (row.status!==status || row.note!==result.message) {
          row={...row,status,note:result.message}
          changed=true
        }
      }
      if (interrupted) {
        changed=true
        if (row.status==='running') row={...row,status:'unknown',note:'Sin confirmar. Comprueba el resultado.'}
        else if (row.status==='waiting' || row.status==='reading')
          row={...row,status:'skipped',note:'Sin intentar. Se interrumpió la conexión.'}
      }
      rows.push(row)
    }
    if (rows.length) next.set(group,{...entry,busy:entry.busy && !interrupted,rows})
  }
  if (changed) useFetches.setState({batches:next})
})

interface FetchDriver {
  inspect(project:string): Promise<string | null>
  fetch(project:string,stamp:string,started:(id:string)=>void): Promise<{message:string}>
}
const driver:FetchDriver={
  async inspect(project) {
    const w=await read(project,{kind:'workspace'})
    return w.remotes.length ? w.remoteStamp : null
  },
  fetch:(project,stamp,started)=>run(project,{kind:'fetch',prune:false},stamp,started)
}

// The user confirms this exact set before we begin. The batch outlives the
// page. Only its original live connection may start the next repository.
export async function fetchGroup(device:string,group:string,projects:string[],retry=false,api=driver) {
  const live=currentSession(device)
  const before=batch(group)
  if (!live() || before?.busy) return
  const selected=new Set(retry ? before ? retryProjects(before,projects) : [] : projects)
  if (!selected.size) return
  const id=++sequence
  const rows=retry && before ? before.rows.map(r=>selected.has(r.project)?waiting(r.project):r) : [...selected].map(waiting)
  save(group,{device,id,busy:true,rows})
  const active=()=>live() && batch(group)?.id===id && batch(group)?.busy
  function report(row:FetchRow) {
    const current=batch(group)
    if (!current || current.id!==id || !current.busy) return
    save(group,{...current,rows:current.rows.map(r=>r.project===row.project?row:r)})
  }
  try {
    for (const project of selected) {
      if (!active()) break
      const folder=projectOf(project)
      if (!permitted(folder,'status','git')) {
        report({project,status:'skipped',note:folder?.available?'Falta acceso a Git en el Mac.':'Carpeta no disponible.'})
        continue
      }
      const pending=useLink.getState().jobs.find(j=>j.project===project && j.kind==='fetch' && unsettled(j))
      if (pending) {
        report({project,status:'unknown',note:'Ya hay un fetch pendiente. Comprueba el resultado.',job:pending.id})
        continue
      }
      let job:string|undefined
      report({project,status:'reading',note:'Comprobando remotos…'})
      try {
        const stamp=await api.inspect(project)
        if (!active()) break
        if (!stamp) {
          report({project,status:'empty',note:'Sin remotos configurados en el Mac.'})
          continue
        }
        const result=await api.fetch(project,stamp,value=>{
          job=value
          report({project,job,status:'running',note:'Trayendo referencias…'})
        })
        report({project,job,status:'done',note:result.message})
      } catch (e) {
        // UNKNOWN can also be the error code of a confirmed failure. Only
        // the receipt establishes uncertainty once an action was submitted.
        const receipt=job && useLink.getState().jobs.find(j=>j.id===job && j.project===project)
        const offline=e instanceof Problem && e.code==='OFFLINE'
        const status=receipt ? unsettled(receipt) ? 'unknown' : receipt.result?.status==='done' ? 'done' : 'failed'
          : offline ? job?'unknown':'skipped' : 'failed'
        report({project,job,status,note:receipt && receipt.result?.message || message(e)})
        if (offline || !active()) break
      }
    }
  } finally {
    const current=batch(group)
    if (current?.id===id && current.busy) save(group,{...current,busy:false,rows:current.rows.map(r=>
      r.status==='waiting'||r.status==='reading'?{...r,status:'skipped',note:'Sin intentar. Se interrumpió la conexión.'}:r)})
  }
}
