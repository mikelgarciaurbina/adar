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
  if (b.merge) { notify('Finish or abandon combining the versions first.'); return }
  if (!await confirm('Save again',projectLabel(p)+'\n'+b.path+'\nThe file will be created again on the Mac with your text.','Save')) return
  const latest=useBuffers.getState().all[b.key]
  if (latest && here()===page) await saveBuffer(latest,true)
}
export async function saveCopy(p:Project,b:BufferState,text=b.text) {
  const page=here()
  const changed=()=>{
    const active=useBuffers.getState().all[b.key]
    if (active && active.text===b.text && active.merge===b.merge && active.version===b.version && active.bom===b.bom)
      return false
    notify('The document changed. Review the copy again.')
    return true
  }
  if (changed()) return
  const initial=b.draft?draftFileName(draftTitle(text)):directory(b.path)+'copia-'+baseName(b.path)
  const requested=await ask(b.draft?'Save as file':'Save a copy','Path in '+shortProject(p),initial,{mono:true,confirm:'Review'})
  if (!requested) return
  const path=requested.trim()
  if (checkNewPath(path) || path.endsWith('/') || path===b.path && !b.draft) {
    notify('Choose another valid path inside '+shortProject(p)+'.'); return
  }
  const blocked=()=>{
    if (!pendingDestination(p.id,path)) return false
    notify('That file already has pending changes on this device. Choose another path.')
    return true
  }
  if (blocked()) return
  let version:string|null=null
  try { version=(await read(p.id,{kind:'text',path})).version }
  catch(e) { if (!(e instanceof Problem) || e.code!=='NOT_FOUND') throw e }
  if (!await confirm(version?'Replace file':'Save file',projectLabel(p)+'\n'+path+
    (version?'\nAll of its current content on the Mac will be replaced.':'')+(b.draft?'\nThe draft stays available.':''),
    version?'Replace':'Save',!!version)) return
  if (here()!==page || blocked() || changed()) return
  const content=serialization({...b,text})
  if (new TextEncoder().encode(content).length>5_242_880)
    throw new Problem('TOO_LARGE','Reduce the copy to 5 MB before saving.')
  await run(p.id,{kind:'save',path,version,text:content})
  if (here()===page) documentPage(p,path,{replace:false})
  else notify('Copy saved on the Mac.')
}
