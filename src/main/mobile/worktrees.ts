import { lstatSync } from 'node:fs'
import { sep } from 'node:path'
import type { Data } from '@shared/mobile'
import { allows, hash, RemoteError, stale, type Paired } from './access'
import type { Catalog, Folder } from './catalog'

/** Only a remembered, still-authorized worktree may be mentioned by name.
 * Losing a disk may make a row look missing. Pruning additionally requires
 * the original parent on that disk and permission for every affected row. */
export function sharedTree(catalog:Catalog, device:Paired, path:string, missing=false) {
  const f=catalog.byPath(path)
  if (!f || f.plain || !allows(device,f.id)) return
  try {
    if (!missing) { catalog.verify(f);return f }
    if (!lstatSync(path,{throwIfNoEntry:false})) return f
  } catch { /* No access to this identity. */ }
}

export const unsafePrune=()=>new RemoteError('PRUNE_BLOCKED',
  'Comprueba los discos y las carpetas sin compartir en Adar en el Mac. Git limpia todos los registros a la vez.',409)

export async function worktreeRows(catalog:Catalog, device:Paired, repo:Folder, target?:string):Promise<Data['worktrees']> {
  const b=catalog.backend
  // Capture the exact grant that allowed each status read. An authorization
  // for a replacement at this path cannot claim the old one's results.
  const read=new Map<string,Folder>()
  const rows=await b.scopedWorktrees(repo.path,path=>{
    const f=sharedTree(catalog,device,path)
    if (!f || target && f.id!==target) return false
    read.set(path,f)
    return true
  })
  const prunable=rows.every(tree=>{
    if (!tree.missing || tree.locked) return true
    const f=sharedTree(catalog,device,tree.path,true)
    return !tree.isMain && !tree.isCurrent && f && allows(device,f.id,'git') && catalog.missing(f)
  })
  if (target==='prune' && !prunable) throw unsafePrune()
  const results=await Promise.all(rows.map(async ({path,ignored,...tree})=>{
    if (target==='prune' && (!tree.missing || tree.locked)) return
    const other=sharedTree(catalog,device,path,tree.missing)
    if (!other || (!tree.missing && read.get(path)!==other)) return
    const own=tree.detached ? await b.getWorktreeOwnCommits(repo.path,path) : null
    if (sharedTree(catalog,device,path,tree.missing)!==other) throw stale()
    const files=allows(device,other.id,'files')
    const nested=rows.some(r=>r.path.startsWith(path+sep)) || catalog.containsProject(other)
    const review=hash(JSON.stringify([other.id,tree,own,nested,ignored?.sort()]))
    const lockReview=hash(JSON.stringify([other.id,tree.branch,tree.locked]))
    return {...tree,project:other.id,changedFiles:files?tree.changedFiles:[],ignored:ignored?.length ?? 0,
      ignoredFiles:files?ignored?.slice(0,5) ?? []:[],own,nested,prunable,review,lockReview}
  }))
  return results.filter(r=>r!==undefined)
}
