// Input is a parsed, finite Mobile action. Every argument is named. We never
// accept a patch, a git command, an arbitrary remote location or an IPC name.
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { overlapsRemote, remoteCaseClash, splitRemoteRef } from '../../../packages/core/references'
import { hasConflictMarkers } from '../../../packages/core/conflicts'
import { finishedWorktreePull } from '../../../packages/core/cleanup'
import { AdarError } from '@shared/errors'
import type { RepoPullRequests } from '@shared/hosting'
import { buildPartialPatch, patchApplyOptions } from '@shared/patch'
import type { Action, Result, Workspace } from '@shared/mobile'
import type { OperationResult } from '@shared/types'
import { forbidden, hash, invalid, RemoteError, stale, type Paired } from './access'
import type { Catalog, Folder } from './catalog'
import { unsafePrune, worktreeRows } from './worktrees'
import { KEPT_STAGING_NOTE, NO_INDEX_NOTE } from '../git/write/stash'
import { fileReview } from './fileReview'
import { changedFile, FileError, inside, macOnly, macOnlyError, quoted, rebasePlan } from './read'
import { singleDestination, type PushProof } from './publication'
import { publishReview } from './reviews'

// `brief` replaces a message with file names in the receipt on disk.
export type Outcome = Omit<Result, 'status' | 'id' | 'message'> & { message?: string; brief?: string }
export interface WriteContext {
  opId: string
  catalog: Catalog
  device: Paired
  folder: Folder
  signal?: AbortSignal
  mergedPulls?: RepoPullRequests | null
  check(at?: 'initialized'): void
  /** Mark the point at which a network failure can no longer prove non-delivery. */
  sending(push?:PushProof): void
  workspace(): Promise<Workspace>
  checkRemoval(other:Folder): Promise<void>
}
const markers = () => new RemoteError('MARKERS','Quedan marcadores de conflicto. Revisa el resultado antes de continuar.',409)
function moved(r:OperationResult):Outcome {
  const head=r.moved?{previous:r.moved.from,sha:r.moved.to,branch:r.moved.branch}:{}
  if (r.conflicts.length) return {...head,conflicts:r.conflicts,message:'Hay conflictos por resolver.'}
  if (r.state!=='none') return {...head,code:'PAUSED',message:
    /nothing left to commit|previous cherry-pick is now empty/i.test(r.message) ?
      'No quedan cambios que guardar en este paso. Revisa si quieres saltarlo.' :
      r.commitRefused ? 'Git no aceptó el commit. Revisa los hooks y la firma en el Mac. El paso sigue pendiente.' :
      'Git está en pausa. Revisa el paso y los cambios pendientes en el Mac.'}
  if (!r.ok) throw new RemoteError('NOT_APPLIED','Git no pudo aplicar el cambio. Revisa el estado del proyecto.',409)
  return head
}

/** Receipts keep a safe generic description on disk. A live, authorized
 * caller can also see which relative submodule needs attention. */
export class ModuleFailure extends RemoteError {
  constructor(readonly modules:NonNullable<Result['modules']>,done:number,total:number,code:string) {
    super(code, (total>1?'Actualizados '+done+' de '+total+'. ':'')+
      (modules.length===1?modules[0].message:'Hay '+modules.length+' carpetas por revisar.'),409)
  }
}
function moduleError(err:unknown) {
  const code=err instanceof AdarError||err instanceof RemoteError?err.code:'UNKNOWN'
  if (code==='STALE') return {code,message:'Cambió el origen, el índice o el commit. Revisa la actualización.'}
  if (code==='AUTH_FAILED'||code==='CANCELLED') return {code,message:'Revisa el acceso al remoto en el Mac.'}
  if (code==='NETWORK') return {code,message:'No se pudo contactar con el remoto desde el Mac.'}
  if (code==='FORBIDDEN') return {code,message:'La carpeta no está permitida. Revísala en el Mac.'}
  return {code:'SUBMODULE',message:'No se pudo actualizar. Revisa la carpeta y el acceso al remoto en el Mac.'}
}

export async function git(c: WriteContext, a: Action, w: Workspace): Promise<Outcome> {
  const { catalog, folder, device, opId } = c
  const p = folder.path
  const b = catalog.backend
  const expect = { sha: w.head.sha, branch: w.head.branch }
  const { staged, unstaged, conflicted } = w.status
  // A fresh stamp can also represent a paused operation. Only the explicit
  // conflict and continuation commands may resume or abandon its sequencer.
  if ((w.state !== 'none' || conflicted.length) && (
    ['checkout','detach','merge','rebase','interactive','reword','cherryPick','revert','reset','pull',
      'advance','move','deleteBranch','deleteRemoteBranch','rename','applyStash','stash','discard','submodules'].includes(a.kind) ||
    (a.kind === 'branch' && a.checkout) || (a.kind === 'partial' && a.mode === 'discard') ||
    (a.kind === 'removeWorktree' && a.finish) ||
    (a.kind === 'commit' && (w.state !== 'merge' || !!conflicted.length || a.amend || a.all || a.paths))
  )) throw new RemoteError('IN_PROGRESS','Hay una operación en curso. Revísala en Cambios.',409)
  if (a.kind==='stash' && a.staged && (a.paths || a.untracked || a.keepIndex)) throw invalid()
  const changed = new Set([...staged, ...unstaged, ...conflicted].map(x => x.path))
  const dirty = new Set(unstaged.map(x=>x.path))
  const prepared = new Set(staged.map(x=>x.path))
  const unresolved = new Set(conflicted.map(e=>e.path))
  if (a.kind==='stage' || a.kind==='unstage' || a.kind==='partial') {
    // git add and git reset can both remove unmerged index entries. Only
    // resolve/mark resolved may make that choice on behalf of the phone.
    const paths = a.kind==='partial' ? [a.path] : a.paths
    if (paths.some(path=>unresolved.has(path))) throw new RemoteError('IN_PROGRESS','Resuelve el conflicto antes de preparar este archivo.',409)
  }
  if ('remote' in a && a.remote && a.kind !== 'addRemote' && !w.remotes.some(r => r.name === a.remote)) throw stale()
  if (a.kind==='addRemote' || a.kind==='renameRemote') {
    const name=a.kind==='addRemote'?a.remote:a.name
    if ((a.kind==='renameRemote' && remoteCaseClash(name,a.remote)) ||
        w.remotes.some(r=>(a.kind==='addRemote' || r.name!==a.remote) && overlapsRemote(name,r.name)))
      throw new RemoteError('AMBIGUOUS_REMOTE','El nombre se solapa con otro remoto. Elige un nombre distinto.',409)
  }
  if (w.remotes.some(r=>r.caseConflict && (
    a.kind==='fetch' && !a.remote ||
    'remote' in a && r.name===a.remote ||
    a.kind==='upstream' && a.upstream?.startsWith(r.name+'/')
  ))) throw new RemoteError('AMBIGUOUS_REMOTE','Hay remotos cuyo nombre solo se distingue por mayúsculas. Revísalos en el Mac.',409)
  // A rename is one row in the review, two literal paths in Git. Copies
  // leave the source alone. Do not let a path naming an old file include
  // a replacement directory and every new file in it.
  const everything=a.kind==='commit' && a.all
  const left=everything ? await macOnly(folder,[...staged,...unstaged],w.refs.submodules) : new Map<string,never>()
  // With the rest prepared already, the index is all of it. Naming its files
  // would read them again, and bring back one it no longer has.
  const ready=everything && unstaged.every(f=>left.has(f.path)) && staged.length>0 && !staged.some(f=>left.has(f.path))
  const selected='paths' in a && a.paths ? new Set(a.paths) :
    everything && !ready ? new Set([...changed].filter(name=>!left.has(name))) : undefined
  if (selected && everything && !selected.size && left.size) throw macOnlyError(...[...left][0])
  let paths:string[]|undefined
  const fileOnly=async (name:string,removed=false)=>{
    await changedFile(folder,name,removed).catch(async error=>{
      // Say which one, by the reason its row shows. A folder which has
      // taken its place is a change since the review.
      const reason=(await macOnly(folder,[{path:name,status:'modified'}],w.refs.submodules)).get(name)
      throw reason && (reason!=='name' || error.code!=='STALE') ? macOnlyError(name,reason) : error
    })
  }
  if (selected && a.kind==='commit') for (const f of staged) {
    const old=f.status==='deleted' ? f.path : f.status==='renamed' ? f.oldPath : undefined
    if (!old || !selected.has(f.path) || dirty.has(old)) continue
    if (await fs.lstat(join(p,old)).then(s=>!s.isDirectory(),()=>false)) throw new FileError('STAGED_ONLY',
      quoted(old)+' ya no está en lo preparado, pero sigue en el disco. Prepara el resto y guarda solo lo preparado.',
      'Un archivo ya no está en lo preparado, pero sigue en el disco. Prepara el resto y guarda solo lo preparado.')
  }
  if (selected) {
    const available=a.kind==='unstage' ? prepared : a.kind==='stage' || a.kind==='discard' ? dirty : changed
    const expanded=new Set(selected)
    for (const name of selected) {
      if (!available.has(name)) throw stale()
      await fileOnly(name)
    }
    const side=a.kind==='unstage'?staged:a.kind==='stage'||a.kind==='discard'?unstaged:[...staged,...unstaged]
    for (const f of side) {
      if (f.status!=='renamed' || !f.oldPath || !selected.has(f.path)) continue
      await fileOnly(f.oldPath,a.kind!=='unstage' && !selected.has(f.oldPath))
      if (unresolved.has(f.oldPath)) throw stale()
      expanded.add(f.oldPath)
    }
    paths=[...expanded]
  }
  if ((a.kind==='stage' || a.kind==='unstage' || a.kind==='discard') && a.reviewed) {
    const {source,context,version}=a.reviewed
    if (a.paths.length!==1 || (a.kind==='unstage')!==(source==='staged')) throw invalid()
    const diff=await b.getDiff(p,{kind:source,path:a.paths[0]},{context})
    if (diff.path!==a.paths[0] || (await fileReview(b,p,source,diff)).version!==version) throw stale()
  }
  if ('branch' in a && !['addWorktree','deleteRemoteBranch','keep','checkout'].includes(a.kind)
      && !w.refs.branches.some(r => r.name === a.branch)) throw stale()
  const publication = a.kind==='push'||a.kind==='pushTag'||a.kind==='deleteRemoteBranch'||a.kind==='deleteRemoteTag'
  const endpoint=publication?w.remotes.find(r=>r.name===a.remote)?.endpoint:undefined
  if (a.kind==='push' || a.kind==='deleteRemoteBranch' || a.kind==='pull') {
    const target=a.kind==='pull' ? w.status.upstream : a.remote+'/'+(a.kind==='push'?a.target:a.branch)
    if (!target || (target===w.status.upstream && w.ambiguousUpstream) ||
        (a.kind!=='pull' && splitRemoteRef(target,w.remotes.map(r=>r.name))?.remote!==a.remote))
      throw new RemoteError('AMBIGUOUS_REMOTE','El nombre puede pertenecer a otra rama o remoto. Comprueba el seguimiento y el destino en el Mac.',409)
  }
  if (publication) {
    const remote=await singleDestination(b,p,a.remote,endpoint)
    if (a.kind==='push' && a.lease && remote.fetchUrl!==remote.pushUrl)
      throw new RemoteError('DIFFERENT_DESTINATION','El remoto usa otra dirección de escritura. Revisa el destino en el Mac antes de forzar el push.',409)
    if ((a.kind==='deleteRemoteTag'||a.kind==='deleteRemoteBranch') && remote.fetchUrl!==remote.pushUrl)
      throw new RemoteError('DIFFERENT_DESTINATION','El remoto usa otra dirección de escritura. Verifica el destino y borra la referencia desde el Mac.',409)
  }
  // Git's --no-overwrite-ignore flag alone doesn't cover a three-way
  // merge. Check the incoming tree before Git updates this checkout.
  const destination=a.kind==='merge' ? a.from : a.kind==='rebase' ? a.onto :
    a.kind==='interactive' ? a.base : a.kind==='branch' && a.checkout ? a.from :
    a.kind==='advance' && a.branch===w.head.branch ? a.to : undefined
  if (destination) await b.protectUntracked(p,destination,a.kind==='merge')
  c.check()
  switch (a.kind) {
    case 'stage': await b.stageFiles(p, paths!); break
    case 'unstage': await b.unstageFiles(p, paths!); break
    case 'discard': await b.discardFiles(p, paths!); break
    case 'partial': {
      if ((a.mode === 'unstage') !== (a.source === 'staged')) throw invalid()
      if (!(a.source==='staged'?prepared:dirty).has(a.path)) throw stale()
      await fileOnly(a.path)
      const diff = await b.getDiff(p, { kind: a.source, path: a.path }, { context: a.context })
      if (hash(JSON.stringify(diff)) !== a.version || diff.path !== a.path) throw stale()
      const patch = buildPartialPatch(diff, a.selection, a.mode)
      if (!patch) throw invalid()
      c.check()
      await b.applyPatch(p, patch, patchApplyOptions(a.mode))
      break
    }
    case 'ignore':
      await inside(folder, '.gitignore')
      c.check()
      await b.addToGitignore(p, a.pattern)
      break
    case 'commit': {
      if (!a.message.trim() || conflicted.length || (a.paths && (a.all || a.amend || w.state !== 'none'))) throw invalid()
      const partial=paths?.find(path => prepared.has(path) && dirty.has(path))
      if (partial!==undefined) throw new FileError('STALE',quoted(partial)+' está preparado solo en parte. Prepáralo entero o guarda solo lo preparado.',
        'Hay un archivo preparado solo en parte. Prepáralo entero o guarda solo lo preparado.')
      // --only uses exactly the reviewed paths, including new files, and
      // preserves unrelated index entries even if a hook fails or is cancelled.
      if (a.all && (w.state !== 'none' || a.amend || !changed.size)) throw stale()
      // Another program can have staged more since the review.
      if (!paths && await b.indexVersion(p)!==w.indexStamp) throw stale()
      c.check()
      const sha = await b.commit(p, { message: a.message, expect, amend: a.amend, paths, signoff: a.signoff })
      const names=paths ?? staged.flatMap(f=>f.status==='renamed' && f.oldPath ? [f.path,f.oldPath] : [f.path])
      if (!await b.confirmedCommit(p,expect.sha,expect.branch,sha,!!a.amend,{message:a.message,names}).catch(()=>false)) {
        throw new RemoteError('CHECK_COMMIT','Comprueba el grafo antes de repetir. No se pudo identificar con certeza el commit guardado.',409)
      }
      // Only a path-limited commit updates the index itself. If a separate
      // process staged more while a regular commit ran, keep the old proof.
      const indexStamp=paths ? await b.indexVersion(p).catch(()=>undefined) : w.indexStamp
      const saved='Commit guardado en el Mac.'
      const notes:string[]=[]
      if (left.size) {
        const [first]=left.keys()
        notes.push(left.size===1 ? 'Quedó fuera '+quoted(first)+', que solo se puede incluir desde el Mac.' :
          'Quedaron fuera '+left.size+' elementos que solo se pueden incluir desde el Mac. El primero es '+quoted(first)+'.')
      }
      // Git reads the index once more by itself, and a hook can change it.
      const reviewed=new Set(names)
      const extra=(await b.committedNames(p,expect.sha,sha).catch(()=>[])).filter(name=>!reviewed.has(name))
      if (extra.length) notes.push(extra.length===1 ? 'Incluye también '+quoted(extra[0])+', que se preparó mientras se guardaba.' :
        'Incluye también '+extra.length+' archivos que se prepararon mientras se guardaba. El primero es '+quoted(extra[0])+'.')
      return { sha, previous:expect.sha??undefined, branch: expect.branch ?? undefined, indexStamp,
        message:[saved,...notes].join(' '), brief:notes.length?saved+' Revisa en el grafo qué archivos contiene.':undefined }
    }
    case 'identity': await b.setIdentity(p, a.name, a.email, 'local'); break
    case 'branch': await b.createBranch(p, a.name, a.from, { checkout: a.checkout }); break
    case 'checkout': {
      const local=w.refs.branches.find(r=>r.name===a.branch)
      const ref=a.remote?w.refs.remotes.find(r=>!r.isSymbolic && r.remote===a.remote && r.name===a.remote+'/'+a.branch):local
      if (!ref || a.expected && ref.sha!==a.expected) throw stale()
      if (a.remote && local) throw new RemoteError('LOCAL_EXISTS','Ya hay una rama local con ese nombre. Compara los commits antes de cambiar.',409)
      if (ref.worktree) throw new RemoteError('IN_USE','La rama está en uso en otro worktree.',409)
      await b.checkoutKnown(p,{sha:ref.sha,branch:a.branch,remote:a.remote},c.check)
      return {sha:ref.sha,previous:expect.sha??undefined,branch:a.branch,message:'Rama cambiada.'}
    }
    case 'detach': await b.checkoutKnown(p,{sha:a.sha},c.check); break
    case 'rename': await b.renameBranch(p, a.branch, a.name); break
    case 'deleteBranch': await b.deleteBranch(p, a.branch, { expect: a.sha, force: a.force }); break
    case 'upstream': {
      const upstream=a.upstream && w.refs.remotes.find(r=>!r.isSymbolic && r.name===a.upstream)
      if (a.upstream && !upstream) throw stale()
      await b.setUpstream(p,a.branch,upstream?upstream.fullName:null)
      break
    }
    case 'keep': await b.keepBranch(p, a.branch, a.keep); break
    case 'advance': await b.fastForwardBranch(p, a.branch, a.to); break
    case 'move': await b.moveBranch(p, a.branch, a.to, a.from); break
    case 'merge': {
      const named=a.ref ? [...w.refs.branches,...w.refs.remotes,...w.refs.tags].find(r=>r.fullName===a.ref && !r.isSymbolic) : undefined
      if (a.ref && named?.sha!==a.from) throw stale()
      const message=a.message?.trim() ? a.message : a.ref && (a.mode==='normal' || a.mode==='no-ff') ? await b.mergeTitle(p,a.ref,a.from) : undefined
      c.check()
      return moved(await b.merge(p, a.from, { message, squash: a.mode === 'squash', noFf: a.mode === 'no-ff', ffOnly: a.mode === 'ff-only' }))
    }
    case 'rebase': {
      const plan=await rebasePlan(b,p,a.onto)
      if (plan.version!==a.plan) throw stale()
      c.check()
      return moved(await b.rebase(p, a.onto))
    }
    case 'reword': {
      const r = await b.checkedReword(async()=>{
        if ((await c.workspace()).remoteStamp!==w.remoteStamp) throw stale()
        c.check()
      })(p, a.sha, a.message)
      return { ...moved(r), sha: r.newSha, head: r.head?.sha ?? undefined, previous:r.previousHead??undefined, branch:r.head?.branch??undefined,indexStamp:w.indexStamp }
    }
    case 'interactive': {
      const {commits,merges,version}=await rebasePlan(b,p,a.base)
      if (version!==a.plan || (!!merges && !a.flatten)) throw stale()
      const original = new Map(commits.map(commit => [commit.sha, commit.subject]))
      if (original.size !== a.todo.length || new Set(a.todo.map(t => t.sha)).size !== original.size) throw stale()
      const todo = a.todo.map(t => {
        if (!original.has(t.sha)) throw stale()
        return { ...t, subject: original.get(t.sha)! }
      })
      c.check()
      return moved(await b.interactiveRebase(p, a.base, todo, { flattenMerges: a.flatten }))
    }
    case 'cherryPick': {
      if (new Set(a.shas).size !== a.shas.length || (a.mainline && a.shas.length !== 1)) throw invalid()
      const result=await b.cherryPick(p, a.shas, { noCommit: a.noCommit, selectionOrder: true, mainline: a.mainline })
      const status=moved(result)
      if (!result.ok || result.conflicts.length || result.state!=='none') return status
      if (a.noCommit) return await b.indexVersion(p)===w.indexStamp ? {...status,code:'NOTHING',message:'No había nada que aplicar. Esos cambios ya estaban en la rama.'} : status
      const {sha}=(await b.getRepoInfo(p)).head
      const made=sha!==w.head.sha ? (await b.getRebaseCommits(p,w.head.sha ?? 'ROOT')).length : 0
      if (!made) return {...status,code:'NOTHING',message:a.shas.length===1 ?
        'Ese cambio ya estaba en la rama. No se creó ningún commit.' : 'Esos cambios ya estaban en la rama. No se creó ningún commit.'}
      const already=a.shas.length-made
      return already>0 ? {...status,message:(made===1?'1 commit aplicado. ':made+' commits aplicados. ')+
        (already===1?'El otro ya estaba en la rama.':'Los otros '+already+' ya estaban en la rama.')} : status
    }
    case 'revert': return moved(await b.revert(p, a.sha, { noCommit: a.noCommit, mainline: a.mainline }))
    case 'reset': {
      // --keep can silently unstage files which are unrelated to the move.
      if (a.mode==='keep' && staged.length || a.reversal && (a.mode==='hard' ||
          a.mode!=='soft' && staged.length || a.reversal.indexStamp!==w.indexStamp)) throw stale()
      await b.checkedReset(async()=>{
        if (a.reversal?.unpublished && (!expect.sha || await b.publishedCommit(p,expect.sha)!==false)) throw stale()
        if (await b.indexVersion(p)!==w.indexStamp) throw stale()
        c.check()
      })(p, a.sha, a.mode, expect)
      const indexStamp=a.mode==='soft'?w.indexStamp:undefined
      return { sha:a.sha,previous:expect.sha??undefined,branch:expect.branch??undefined,indexStamp }
    }
    case 'resolve': {
      await inside(folder, a.path)
      const value = await b.getConflictVersions(p, a.path)
      if (hash(JSON.stringify(value)) !== a.version || value.symlink) throw stale()
      if (!unresolved.has(a.path)) throw stale()
      if (a.resolution === 'content' && (a.content === undefined || value.binary || value.nonUtf8 || value.merged===null)) throw invalid()
      if (a.resolution==='content' && hasConflictMarkers(a.content!,value.markerSize)) throw markers()
      c.check()
      await b.resolveConflict(p, a.path, a.resolution === 'content'
        ? { kind: 'content', content: a.content!, expected: value.merged } : { kind: a.resolution })
      break
    }
    case 'resolved': {
      for (const path of a.paths) {
        if (!unresolved.has(path)) throw stale()
        const value=await b.getConflictVersions(p,path)
        if (value.symlink || value.binary || value.nonUtf8 || value.merged===null) throw invalid()
        if (hasConflictMarkers(value.merged,value.markerSize)) throw markers()
      }
      c.check()
      await b.markResolved(p, a.paths)
      break
    }
    case 'continue':
      if (w.state==='none' || w.state==='bisect' || conflicted.length || (a.message!==undefined &&
        (w.state==='am' || !w.step?.message || !a.message.trim()))) throw invalid()
      if (w.step?.edit && unstaged.some(f=>f.status!=='untracked'))
        throw new RemoteError('UNSTAGED','Prepara los cambios pendientes en los archivos seguidos antes de continuar el rebase.',409)
      return moved(await b.continueOperation(p, { message: a.message }))
    case 'abort': await b.abortOperation(p); break
    case 'skip':
      if (!w.step?.skippable) throw invalid()
      return moved(await b.skipOperation(p))
    case 'tag': await b.createTag(p, a.name, a.sha, { message: a.message }); break
    case 'deleteTag': case 'pushTag': {
      const tag=w.refs.tags.find(t=>t.name===a.name)
      if (!tag) throw stale()
      const expected=tag.object ?? tag.sha
      if (a.kind==='deleteTag') await b.deleteTag(p,a.name,expected)
      else {
        c.sending({endpoint:endpoint!,sha:expected,destination:hash('refs/tags/'+a.name),kind:'pushTag'})
        await b.pushTag(p,a.remote,a.name,expected)
      }
      break
    }
    case 'deleteRemoteTag':
      c.sending({endpoint:endpoint!,sha:a.expected,destination:hash('refs/tags/'+a.name),kind:a.kind})
      await b.deleteRemoteTag(p, a.remote, a.name, a.expected)
      break
    case 'stash': {
      if (!w.head.sha) throw new RemoteError('UNBORN','Crea el primer commit antes de guardar en stash.',409)
      if (paths) {
        const subset=paths
        const untracked=unstaged.filter(f=>f.status==='untracked' && selected?.has(f.path)).map(f=>f.path)
        if (untracked.length && !a.untracked || untracked.some(path=>prepared.has(path))) throw invalid()
        const result=await b.stashSelection(p,{head:w.head.sha,branch:w.head.branch,paths:subset,untracked,
          message:a.message,keepIndex:a.keepIndex,verify:async stored=>{
            c.check()
            if (!stored && (await c.workspace()).stamp!==w.stamp) throw stale()
            for (const name of subset) await fileOnly(name)
            c.check()
          }})
        if (!result.cleaned) return {code:'STASH_KEPT',
          message:'Se guardó el stash. Revisa los archivos y el índice en el Mac, porque la limpieza no terminó.'}
      } else {
        await b.stashSave(p, { includeUntracked: a.untracked, keepIndex: a.keepIndex, staged: a.staged, message: a.message })
      }
      return {message:'Cambios guardados en stash.'}
    }
    case 'applyStash': {
      const current=w.refs.stashes.find(s=>s.sha===a.sha)
      if (!current) throw stale()
      const details=await b.getStashDetails(p,a.index,a.sha)
      const extra=details.files.filter(f=>f.status==='untracked')
      const occupied=async()=>{
        for (const f of extra) {
          const file=await inside(folder,f.path)
          if (await fs.lstat(file).then(()=>true,e=>e.code!=='ENOENT')) return true
        }
        return false
      }
      if (extra.length && (await occupied() || details.files.some(f=>dirty.has(f.path) || f.oldPath && dirty.has(f.oldPath))))
        throw new RemoteError('DIRTY_WORKTREE','Hay cambios o archivos nuevos en las mismas rutas. Revísalos antes de aplicar el stash.',409)
      // A plain apply restores the working version, but it can strand an
      // earlier, staged version. Keep its only copy when falling back.
      let separate=false
      if (a.pop) {
        const [base,index]=details.commit.parents
        if (!base || !index) throw invalid()
        const pathsOf=async(from:string,to:string)=>new Set((await b.getCompareFiles(p,from,to))
          .flatMap(file=>file.oldPath?[file.path,file.oldPath]:[file.path]))
        const stagedPaths=await pathsOf(base,index)
        separate=stagedPaths.size>0 && [...await pathsOf(index,a.sha)].some(name=>stagedPaths.has(name))
      }
      c.check()
      const applied=await b.stashApply(p,a.index,{pop:false,restoreIndex:a.restoreIndex,sha:a.sha}).catch(async error=>{
        if (extra.length && await occupied()) throw new RemoteError('STASH_PARTIAL',
          'El stash se conserva. Git no terminó y hay archivos nuevos en esas rutas. Revísalos en Cambios.',409)
        throw error
      })
      const status=moved(applied)
      if (!applied.ok || applied.conflicts.length || applied.state!=='none') return status
      const kept=applied.message.startsWith(KEPT_STAGING_NOTE)
      const fallback=kept||applied.message.startsWith(NO_INDEX_NOTE)
      if (a.pop) {
        if (separate && (!a.restoreIndex || fallback)) return {code:'STASH_KEPT',
          message:'Cambios aplicados sin preparar. Conservamos el stash porque también contiene otra versión preparada.'}
        try {
          c.check()
          await b.stashDrop(p,a.index,a.sha)
        } catch {
          return {code:'STASH_KEPT',message:'Cambios aplicados. Comprueba en el Mac si se retiró la entrada antes de continuar.'}
        }
      }
      if (fallback) return {code:'STASH_PLAIN',message:kept?
        'Conservamos lo que ya estaba preparado. Los cambios se aplicaron sin preparar.':
        'Git no pudo recuperar el índice por separado. Los cambios se aplicaron sin preparar.'}
      return {message:a.pop?'Stash aplicado y retirado.':'Stash aplicado.'}
    }
    case 'dropStash': await b.stashDrop(p, a.index, a.sha); break
    case 'fetch': await b.fetch(p, { all: !a.remote, remote: a.remote, prune: a.prune, opId }); break
    case 'pull': {
      const current=w.refs.branches.find(r=>r.isHead)
      const upstream=w.refs.remotes.find(r=>r.name===w.status.upstream && !r.isSymbolic)
      if (!current || !upstream?.remote || current.upstream!==upstream.name || current.rewritten) throw stale()
      // Fetch may have just moved the target the phone compared. Stop
      // before integration, then let the user review the new history.
      await b.fetch(p,{remote:upstream.remote,opId})
      return b.inRepository(p,async()=>{
        c.check()
        const fresh=await c.workspace()
        // Only what this pull uses. Other branches move with every fetch.
        const used=(s:Workspace)=>JSON.stringify([s.head,s.state,s.operation,s.step?.version,s.status.upstream,s.ambiguousUpstream,
          s.refs.branches.find(r=>r.fullName===current.fullName),s.refs.remotes.find(r=>r.fullName===upstream.fullName)?.sha,
          s.remotes.find(r=>r.name===upstream.remote)?.endpoint])
        if (used(fresh)!==used(w)) throw new RemoteError('STALE',
          'Las referencias cambiaron. Compara los nuevos commits antes de hacer pull.',409)
        if (a.mode==='rebase' && fresh.filesStamp!==w.filesStamp) throw new RemoteError('STALE',
          'Han cambiado los archivos durante el fetch. Revísalos antes de reescribir los commits.',409)
        c.check()
        if (a.mode==='ff-only' && fresh.status.ahead && fresh.status.behind) throw new RemoteError('DIVERGED',
          'Las ramas han divergido. Revisa si prefieres merge o rebase.',409)
        if (!fresh.status.behind) return {message:'La rama ya está al día.'}
        await b.protectUntracked(p,upstream.sha,a.mode!=='rebase')
        const message=a.mode==='merge' ? await b.mergeTitle(p,upstream.fullName,upstream.sha) : undefined
        c.check()
        return moved(a.mode==='rebase' ? await b.rebase(p,upstream.sha) : await b.merge(p,upstream.sha,{message,ffOnly:a.mode==='ff-only'}))
      })
    }
    case 'push': {
      if (!endpoint || a.branch!==w.head.branch || !w.head.sha || w.state!=='none' || a.target.startsWith('refs/')) throw stale()
      if (a.lease && !w.refs.remotes.some(r => !r.isSymbolic && r.remote===a.remote && r.name === a.remote + '/' + a.target && r.sha === a.lease)) throw stale()
      c.sending({endpoint,sha:w.head.sha,destination:hash('refs/heads/'+a.target),lease:a.lease??null})
      await b.push(p, { remote: a.remote, branch: a.branch, remoteBranch: a.target, force: a.lease ? 'with-lease' : false,
        expectedRemote: a.lease, expectedSource: w.head.sha, setUpstream: a.upstream, opId })
      if (a.upstream) {
        const [tracking,configured]=await Promise.all([
          b.getRefs(p).then(refs=>refs.branches.find(r=>r.name===a.branch)?.upstream).catch(()=>undefined),
          b.trackedBranch(p,a.branch).catch(()=>null)
        ])
        if (tracking!==a.remote+'/'+a.target || configured?.remote!==a.remote || configured.merge!=='refs/heads/'+a.target) return {sha:w.head.sha, branch:a.target, code:'UPSTREAM',
          message:'Push confirmado. Comprueba el seguimiento de la rama en el Mac.'}
      }
      return { sha: w.head.sha, branch: a.target, message: 'Push confirmado.' }
    }
    case 'deleteRemoteBranch':
      c.sending({endpoint:endpoint!,sha:a.expected,destination:hash('refs/heads/'+a.branch),kind:a.kind})
      await b.deleteRemoteBranch(p, a.remote, a.branch, { expect: a.expected })
      break
    case 'addRemote': await b.addRemote(p, a.remote, a.url); break
    case 'setRemote': await b.setRemoteUrl(p, a.remote, a.url); break
    case 'renameRemote': await b.renameRemote(p, a.remote, a.name); break
    case 'removeRemote': await b.removeRemote(p, a.remote); break
    case 'submodules': {
      const selected=w.refs.submodules.filter(m=>a.path===undefined || m.path===a.path)
      if (!selected.length || a.path && selected.length!==1) throw stale()
      const failures:NonNullable<Result['modules']>=[]
      let done=0
      for (const [i,m] of selected.entries()) {
        c.check()
        try {
          await inside(folder,m.path,true)
          // Previous checkouts can change unrelated worktree rows. The
          // gitlink, effective source and index must still match the review.
          const next=i?await c.workspace():w
          const url=(await b.moduleUrls(p)).get(m.path)
          if (next.stagedStamp!==w.stagedStamp || !url || hash(url)!==m.source ||
              !next.refs.submodules.some(t=>t.path===m.path && t.status===m.status && t.sha===m.sha)) throw stale()
          await b.updateSubmodule(p,m.path,a.recursive,opId,c.check)
          done++
        } catch (error) {
          c.check()
          const {code,message}=moduleError(error)
          failures.push({path:m.path,message})
          if (code!=='SUBMODULE') throw new ModuleFailure(failures,done,selected.length,code)
        }
      }
      if (failures.length) throw new ModuleFailure(failures,done,selected.length,'SUBMODULE')
      return {message:selected.length===1?'Submódulo actualizado.':selected.length+' submódulos actualizados.'}
    }
    case 'addWorktree': {
      const target = catalog.require(device, a.location, 'edit','git')
      if (!target.plain || target.groupId) throw forbidden()
      const dir = await inside(target, a.folder)
      const verify = () => {
        c.check()
        if (catalog.require(device, a.location, 'edit', 'git') !== target) throw forbidden()
      }
      verify()
      try {
        await b.checkedWorktrees(verify).addWorktree(p,{path:dir,branch:a.branch,from:a.from,track:a.track})
      } catch (error) {
        if (error instanceof RemoteError) throw error
        verify()
        if (await fs.lstat(dir).catch(()=>undefined) ||
          a.from && (await b.getRefs(p)).branches.some(r=>r.name===a.branch)) {
          throw new RemoteError('WORKTREE_CHECK','Comprueba en el Mac la carpeta y la rama antes de repetir. Git pudo completar parte de la creación.',409)
        }
        throw error
      }
      const admitted = await b.openExactRepo(dir, verify).then(info => {
        verify()
        return catalog.admit(info)
      }).catch(() => undefined)
      return { createdProject:admitted?.id, message: admitted ? 'Worktree creado. Comparte la nueva carpeta en Settings → Mobile en el Mac.' :
        'Worktree creado. Abre la nueva carpeta en Adar en el Mac para compartirla.' }
    }
    case 'lockWorktree': case 'removeWorktree': {
      const other = catalog.require(device, a.project, ...a.kind === 'removeWorktree' ? ['git','edit'] as const : ['git'] as const)
      if (a.kind==='removeWorktree') {
        await c.checkRemoval(other)
        c.check()
        catalog.verify(other)
        const info=await b.getRepoInfo(other.path)
        if (info.state!=='none') throw new RemoteError('IN_PROGRESS','Hay una operación de Git en curso en ese worktree.',409)
      }
      const tree=(await worktreeRows(catalog,device,folder,other.id)).find(t=>t.project===other.id)
      if (!tree || tree.isCurrent || tree.isMain || tree.missing) throw forbidden()
      if ((a.kind==='lockWorktree'?tree.lockReview:tree.review)!==a.review) throw stale()
      const ops=b.checkedWorktrees(([entry])=>{
        c.check()
        catalog.verify(other)
        if (entry?.path!==other.path || entry.locked!==tree.locked || entry.branch!==tree.branch || entry.prunable) throw stale()
        if (a.kind==='removeWorktree' && (entry.sha!==a.sha || catalog.containsProject(other) ||
          b.terminals?.list().some(t=>t.owner===other.owner))) throw stale()
      })
      if (a.kind==='lockWorktree') {
        if (tree.locked===a.locked) throw stale()
        await ops.setWorktreeLocked(p,other.path,a.locked)
      } else {
        if (tree.locked || tree.nested || tree.sha!==a.sha || tree.changes!==0) throw stale()
        const finish=a.finish
        const branch=w.refs.branches.find(r=>r.name===tree.branch)
        if (finish) {
          const repo=c.mergedPulls
          if (!repo || repo.host!==finish.host || repo.owner!==finish.owner || repo.name!==finish.repo ||
              repo.provider!==finish.provider || repo.viewer!==finish.viewer || repo.remote!==finish.remote ||
              tree.detached || !branch || branch.worktree!==other.id || branch.isHead ||
              branch.name!==finish.branch || branch.sha!==a.sha) throw stale()
          const pr=finishedWorktreePull(repo,branch,w.keptBranches)
          if (!pr || pr.number!==finish.number || pr.baseRef!==finish.base) throw stale()
        }
        try {
          await ops.removeWorktree(p,other.path)
        } catch (error) {
          if (error instanceof RemoteError) throw error
          c.check()
          const still=await b.scopedWorktrees(p,()=>false)
          if (still.length && !still.some(t=>t.path===other.path)) {
            catalog.retired(other)
            return {code:'PARTIAL',message:'Git retiró el registro. Comprueba en el Mac si quedaron archivos en la carpeta.'}
          }
          throw error
        }
        catalog.retired(other)
        if (finish) {
          // Once git worktree remove succeeds, no failure of the second
          // step can truthfully be reported as a failed removal.
          try {
            c.check()
            const current=await c.workspace()
            const ref=current.refs.branches.find(r=>r.name===finish.branch)
            if (!ref || ref.worktree || ref.isHead || ref.sha!==a.sha || ref.upstream!==branch?.upstream ||
                current.state!=='none' || current.status.conflicted.length ||
                finishedWorktreePull(c.mergedPulls ?? null,ref,current.keptBranches)?.number!==finish.number) throw stale()
            c.check()
            await b.deleteBranch(p,ref.name,{expect:a.sha,force:true})
            return {message:'Worktree retirado y rama local eliminada.'}
          } catch {
            return {code:'PARTIAL',message:'Worktree retirado. No se pudo confirmar el borrado de la rama local. Revísala en Ramas.'}
          }
        }
      }
      break
    }
    case 'pruneWorktrees': {
      const expected=new Map(a.entries.map(r=>[r.project,r]))
      const missing=await worktreeRows(catalog,device,folder,'prune')
      if (expected.size!==missing.length || expected.size!==a.entries.length) throw stale()
      const targets=new Map<string,Folder>()
      for (const tree of missing) {
        const match=expected.get(tree.project)
        const other=catalog.byId(tree.project)
        if (!other || !match || match.sha!==tree.sha || match.review!==tree.review) throw stale()
        targets.set(other.path,other)
      }
      await b.checkedWorktrees(entries=>{
        c.check()
        const prunable=entries.filter(entry=>entry.prunable && !entry.locked)
        if (prunable.length!==targets.size) throw unsafePrune()
        for (const row of prunable) {
          const other=targets.get(row.path)
          if (!other || !catalog.missing(other) || row.sha!==expected.get(other.id)?.sha) throw unsafePrune()
        }
      }).pruneWorktrees(p)
      const records=await b.scopedWorktrees(p,()=>false)
      if (!records.length) throw stale()
      for (const other of targets.values()) if (!records.some(t=>t.path===other.path)) catalog.retired(other)
      if (records.some(t=>targets.has(t.path))) throw unsafePrune()
      break
    }
    case 'pullBranch': case 'createPull': case 'mergePull': case 'review': return publishReview(c, a)
    default: throw new RemoteError('INVALID', 'Acción desconocida.')
  }
  return {}
}
