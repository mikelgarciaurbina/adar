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
import { fileQuery, saveBuffer, serialization } from './saving'

export { fileQuery, saveBuffer }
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

// The confirmation names the path. The text is the one kept at that moment.
export async function restoreFile(p:Project,b:BufferState) {
  const page=here()
  if (b.merge) { notify('Termina o abandona antes la combinación de versiones.'); return }
  if (!await confirm('Volver a guardar',projectLabel(p)+'\n'+b.path+'\nEl archivo se creará de nuevo en el Mac con tu texto.','Guardar')) return
  const latest=useBuffers.getState().all[b.key]
  if (latest && here()===page) await saveBuffer(latest,true)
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
