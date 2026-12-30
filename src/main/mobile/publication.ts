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
  if (urls.length!==1) throw new RemoteError('MULTIPLE','This remote pushes to several destinations. Review and push from the Mac.',409)
  if (urls[0]!==r.pushUrl) throw stale()
  return r
}

export async function verifyPush(b:Backend,p:string,id:string,proof:PushProof,guard:()=>void):Promise<Result> {
  const {sha,destination,endpoint,kind,lease}=proof
  const manual:Result={id,status:'unknown',code:'PUSH_MANUAL',
    message:'The destination changed or uses a different fetch address. Check the result on the service.'}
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
      'The remote does not show the tag. Check on the service whether it was pushed.':
      'The remote does not show the branch. Confirm on the service that it was deleted.'}
    if (kind==='pushTag' && tip===sha) return {id,status:'done',code:'TAG_FOUND',
      message:'The same tag is on the remote.'}
    if (tip!==sha) return {...manual,message:'The remote reference changed. Check its history on the service.'}
    return {id,status:'failed',code:'REF_PRESENT',message:tag?
      'The same tag is still on the remote. Review the destination before deleting it again.':
      'The branch is still at the same commit on the remote. Review the destination before deleting it again.'}
  }
  // A read-only identity may see fewer branches than the one used to write.
  // An absent advertisement does not prove that the branch was never created.
  if (!tip || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(tip))
    return {...manual,message:'The remote does not show the destination branch. Check on the service whether the commit arrived.'}
  // After going back, the old tip contains the commit too. Only the tip
  // itself can tell whether a forced push arrived.
  if (lease && tip!==sha) return tip===lease ? {id,status:'failed',code:'PUSH_MISSING',sha,
    message:'The force push did not arrive. The remote branch is as it was. Review the destination before pushing again.'} :
    {...manual,message:'The remote branch is at another commit. Check on the service whether the force push arrived.'}
  const present=tip===sha || await b.containsCommit(p,tip,sha)
  if (present && tip!==sha && lease===undefined) return {...manual,
    message:'The remote branch contains the commit, but maybe since before the push. Check its history on the service.'}
  if (present===undefined) return {id,status:'unknown',code:'PUSH_HISTORY',
    message:'The Mac does not know the full remote history yet. Fetch and check the push again.'}
  if (present) return {id,status:'done',code:'PUSH_FOUND',sha,message:'Confirmed by the Mac. The commit is in the remote branch.'}
  return {id,status:'failed',code:'PUSH_MISSING',sha,
    message:'The commit is not in the remote branch. Fetch and review the destination before pushing again.'}
}
