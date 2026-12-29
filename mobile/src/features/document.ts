import { useEffect } from 'react'
import { projectLabel, shortProject } from './projectModel'
import { checkNewPath, draftFileName, draftTitle } from '@adar/core'
import type { Data, Project } from '@adar/mobile-protocol'
import { ask, confirm } from '../components/dialogs'
import { cache, notify, read, readOptions, run, useLink, useOnline, useRead } from '../connection/session'
import { here } from '../stores/navigation'
import { Problem } from '../connection/transport'
import { bufferKey, pendingDestination, receiveFile, updateBuffer, useBuffers, type BufferState } from '../stores/buffers'
import { documentPage } from './files'
import { baseName, directory } from './git'

export const fileQuery=(path:string,draft?:string)=>draft ? {kind:'draft' as const,id:draft}:{kind:'text' as const,path}
const serialization = (b:BufferState) => (b.bom?'\ufeff':'')+b.text
export function useDocument(p:Project,path:string,draft?:string) {
  const online=useOnline()
  const key=bufferKey(p.id,path,draft)
  const file=useBuffers(s=>s.all[key])
  const result=useRead(p.id,fileQuery(path,draft))
  const version=result.data?.version
  const epoch=useLink(s=>s.epoch)
  useEffect(()=>{
    const old=useBuffers.getState().all[key]
    if (result.data && (!old || old.original!==old.text || old.merge)) receiveFile(p.id,path,draft,result.data)
  },[p.id,path,draft,result.data,key])
  useEffect(()=>{
    if (!online || !version) return
    const controller=new AbortController()
    const {signal}=controller
    const opts=readOptions(p.id,fileQuery(path,draft))
    let timer:ReturnType<typeof setTimeout>
    const poll=async ()=>{
      const active=()=>!signal.aborted && cache.getQueryData<Data['text']>(opts.queryKey)?.version===version
      if (!active()) return
      try {
        const updated=await read(p.id,{kind:'changedText',path:draft?'draft':path,id:draft,version},signal,epoch)
        if (updated && active()) cache.setQueryData(opts.queryKey,updated)
      } catch {
        if (active()) void cache.invalidateQueries({queryKey:opts.queryKey})
      } finally {
        if (active()) timer=setTimeout(poll,3200)
      }
    }
    timer=setTimeout(poll,2300)
    return ()=>{ clearTimeout(timer);controller.abort() }
  },[online,version,path,draft,p.id,epoch])
  return {file,result}
}

export async function saveBuffer(b:BufferState) {
  const {project,path,draft,version}=b
  const query=fileQuery(path,draft)
  const opts=readOptions(project,query)
  const current=await read(project,query)
  if (current.version!==version) {
    cache.setQueryData(opts.queryKey,current)
    throw new Problem('CONFLICT','El archivo cambió en el Mac. Compara las versiones antes de guardar.')
  }
  const text=serialization(b)
  if (new TextEncoder().encode(text).length>5_242_880) throw new Problem('TOO_LARGE','Reduce el archivo a 5 MB antes de guardar.')
  const active=useBuffers.getState().all[b.key]
  if (!active || active.version!==version || active.merge) return false
  updateBuffer(b.key,{submitted:{text:b.text,version}})
  const result=await run(project,draft?{kind:'saveDraft',id:draft,version,text}:{kind:'save',path,version,text})
    .catch(e=>{
      if (e instanceof Problem && e.code!=='UNKNOWN' && useBuffers.getState().all[b.key]?.submitted?.version===version)
        updateBuffer(b.key,{submitted:undefined})
      throw e
    })
  if (!result.version) throw new Problem('UNKNOWN','Comprueba la versión en el Mac.')
  const fresh=useBuffers.getState().all[b.key]
  if (!fresh || fresh.version!==version) return fresh?.version===result.version && fresh.original===b.text && fresh.text===b.text
  // Input can continue while the Mac writes. Only acknowledge the exact
  // submitted text. Newer edits remain dirty even when that save succeeds.
  updateBuffer(b.key,{version:result.version,original:b.text,submitted:undefined})
  const value:Data['text']={text:b.text,version:result.version,bom:b.bom,size:new TextEncoder().encode(text).length}
  void cache.cancelQueries({queryKey:opts.queryKey},{revert:false})
  cache.setQueryData(opts.queryKey,value)
  notify(draft?'Borrador guardado en Adar en el Mac.':'Guardado en el Mac.')
  return fresh.text===b.text
}
export async function saveCopy(p:Project,b:BufferState,text=b.text) {
  const page=here()
  const changed=()=>{
    const active=useBuffers.getState().all[b.key]
    if (active && active.text===b.text && active.merge===b.merge && active.version===b.version && active.bom===b.bom)
      return false
    notify('El documento cambió. Vuelve a revisar la copia.')
    return true
  }
  if (changed()) return
  const initial=b.draft?draftFileName(draftTitle(text)):directory(b.path)+'copia-'+baseName(b.path)
  const requested=await ask(b.draft?'Guardar como archivo':'Guardar una copia','Ruta en '+shortProject(p),initial,{mono:true,confirm:'Revisar'})
  if (!requested) return
  const path=requested.trim()
  if (checkNewPath(path) || path.endsWith('/') || path===b.path && !b.draft) {
    notify('Elige otra ruta válida dentro de '+shortProject(p)+'.'); return
  }
  const blocked=()=>{
    if (!pendingDestination(p.id,path)) return false
    notify('Ese archivo ya tiene cambios pendientes en el móvil. Elige otra ruta.')
    return true
  }
  if (blocked()) return
  let version:string|null=null
  try { version=(await read(p.id,{kind:'text',path})).version }
  catch(e) { if (!(e instanceof Problem) || e.code!=='NOT_FOUND') throw e }
  if (!await confirm(version?'Reemplazar archivo':'Guardar archivo',projectLabel(p)+'\n'+path+
    (version?'\nSe sustituirá todo el contenido actual en el Mac.':'')+(b.draft?'\nEl borrador seguirá disponible.':''),
    version?'Reemplazar':'Guardar',!!version)) return
  if (here()!==page || blocked() || changed()) return
  const content=serialization({...b,text})
  if (new TextEncoder().encode(content).length>5_242_880)
    throw new Problem('TOO_LARGE','Reduce la copia a 5 MB antes de guardar.')
  await run(p.id,{kind:'save',path,version,text:content})
  if (here()===page) documentPage(p,path,{replace:false})
  else notify('Copia guardada en el Mac.')
}
