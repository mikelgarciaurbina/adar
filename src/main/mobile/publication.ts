import { z } from 'zod'
import { digest, type Result } from '@shared/mobile'
import type { RemoteInfo } from '@shared/types'
import type { Backend } from '../backend'
import { hash, RemoteError, stale } from './access'

// Persist enough for a read-only check after a crash. Never persist URLs,
// credentials, command arguments or the name of the destination in the proof.
const object=z.string().regex(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/)
export const pushProof=z.object({endpoint:digest,destination:digest,
  kind:z.enum(['pushTag','deleteRemoteTag','deleteRemoteBranch']).optional(),
  sha:object,
  // The remote tip a forced push was to replace, or null for a normal one.
  // Receipts written before this was kept say neither.
  lease:object.nullable().optional()})
export type PushProof=z.infer<typeof pushProof>
export const endpointOf=(r:RemoteInfo)=>hash(JSON.stringify([r.name,r.fetchUrl,r.pushUrl]))

export async function singleDestination(b:Backend,p:string,name:string,endpoint?:string) {
  const r=(await b.getRepoInfo(p)).remotes.find(r=>r.name===name)
  if (!r || endpointOf(r)!==endpoint) throw stale()
  const urls=await b.pushUrls(p,name)
  if (urls.length!==1) throw new RemoteError('MULTIPLE','Este remoto publica en varios destinos. Revisa y publica desde el Mac.',409)
  if (urls[0]!==r.pushUrl) throw stale()
  return r
}

export async function verifyPush(b:Backend,p:string,id:string,proof:PushProof,guard:()=>void):Promise<Result> {
  const {sha,destination,endpoint,kind,lease}=proof
  const manual:Result={id,status:'unknown',code:'PUSH_MANUAL',
    message:'El destino ha cambiado o usa otra dirección de lectura. Comprueba el resultado en el proveedor.'}
  const r=(await b.getRepoInfo(p)).remotes.find(r=>endpointOf(r)===endpoint)
  if (!r || r.pushUrl!==r.fetchUrl) return manual
  await singleDestination(b,p,r.name,endpoint)
  guard()
  const refs=await b.advertisedRefs(p,r.name)
  guard()
  await singleDestination(b,p,r.name,endpoint)
  const tag=kind==='pushTag'||kind==='deleteRemoteTag'
  const prefix=tag?'refs/tags/':'refs/heads/'
  const target=refs.split('\n').map(l=>l.split('\t')).find(([,name])=>name?.startsWith(prefix) && hash(name)===destination)
  const tip=target?.[0]
  if (kind) {
    // Look at the exact annotated tag object, never the peeled commit. A
    // missing/hidden ref or one recreated elsewhere cannot prove a delete.
    if (!tip || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(tip)) return {...manual,message:tag?
      'El remoto no muestra el tag. Comprueba en el proveedor si está publicado.':
      'El remoto no muestra la rama. Confirma su eliminación en el proveedor.'}
    if (kind==='pushTag' && tip===sha) return {id,status:'done',code:'TAG_FOUND',
      message:'El mismo tag está publicado en el remoto.'}
    if (tip!==sha) return {...manual,message:'La referencia remota cambió. Comprueba su historial en el proveedor.'}
    return {id,status:'failed',code:'REF_PRESENT',message:tag?
      'El mismo tag sigue publicado. Revisa el destino antes de volver a borrarlo.':
      'La rama sigue en el mismo commit en el remoto. Revisa el destino antes de volver a borrarla.'}
  }
  // A read-only identity may see fewer branches than the one used to write.
  // An absent advertisement does not prove that the branch was never created.
  if (!tip || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(tip))
    return {...manual,message:'El remoto no muestra la rama de destino. Comprueba en el proveedor si llegó el commit.'}
  // After going back, the old tip contains the commit too. Only the tip
  // itself can tell whether a forced push arrived.
  if (lease && tip!==sha) return tip===lease ? {id,status:'failed',code:'PUSH_MISSING',sha,
    message:'El push forzado no llegó. La rama remota sigue como estaba. Revisa el destino antes de volver a publicar.'} :
    {...manual,message:'La rama remota está en otro commit. Comprueba en el proveedor si llegó el push forzado.'}
  const present=tip===sha || await b.containsCommit(p,tip,sha)
  if (present && tip!==sha && lease===undefined) return {...manual,
    message:'La rama remota contiene el commit, pero puede ser de antes del push. Comprueba su historial en el proveedor.'}
  if (present===undefined) return {id,status:'unknown',code:'PUSH_HISTORY',
    message:'El Mac aún no conoce el historial remoto completo. Haz Fetch y vuelve a comprobar el push.'}
  if (present) return {id,status:'done',code:'PUSH_FOUND',sha,message:'Confirmado por el Mac. El commit está en la rama remota.'}
  return {id,status:'failed',code:'PUSH_MISSING',sha,
    message:'El commit no figura en la rama remota. Haz Fetch y revisa el destino antes de volver a publicar.'}
}
