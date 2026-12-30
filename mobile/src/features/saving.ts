import type { Data } from '@adar/mobile-protocol'
import { cache, notify, read, readOptions, run } from '../connection/session'
import { Problem } from '../connection/transport'
import { updateBuffer, useBuffers, type BufferState } from '../stores/buffers'

export const fileQuery=(path:string,draft?:string)=>draft ? {kind:'draft' as const,id:draft}:{kind:'text' as const,path}
export const serialization = (b:BufferState) => (b.bom?'\ufeff':'')+b.text

// A file `deleted` on the Mac is created again, only while nothing is there:
// without a version the Mac refuses to write over whatever it finds.
export async function saveBuffer(b:BufferState,deleted=false) {
  const {project,path,draft,version}=b
  const query=fileQuery(path,draft)
  const opts=readOptions(project,query)
  const current=await read(project,query).catch(e=>{
    if (!deleted || !(e instanceof Problem) || e.code!=='NOT_FOUND') throw e
  })
  if (current && (deleted || current.version!==version)) {
    cache.setQueryData(opts.queryKey,current)
    throw new Problem('CONFLICT',deleted?'Vuelve a haber un archivo en esa ruta. Revísalo antes de guardar.':
      'El archivo cambió en el Mac. Compara las versiones antes de guardar.')
  }
  const text=serialization(b)
  if (new TextEncoder().encode(text).length>5_242_880) throw new Problem('TOO_LARGE','Reduce el archivo a 5 MB antes de guardar.')
  const active=useBuffers.getState().all[b.key]
  if (!active || active.version!==version || active.merge) return false
  updateBuffer(b.key,{submitted:{text:b.text,version}})
  const result=await run(project,draft?{kind:'saveDraft',id:draft,version,text}:{kind:'save',path,version:deleted?null:version,text})
    .catch(e=>{
      if (e instanceof Problem && e.code!=='UNKNOWN' && useBuffers.getState().all[b.key]?.submitted?.version===version)
        updateBuffer(b.key,{submitted:undefined})
      if (deleted && e instanceof Problem && e.code==='NOT_FOUND')
        throw new Problem(e.code,'Su carpeta tampoco existe en el Mac. Guarda una copia en otra ruta.')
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
