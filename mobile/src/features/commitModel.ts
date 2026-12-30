import { pluralize } from '@adar/core/plural'
import { splitRemoteRef } from '@adar/core/references'
import type { Data, Workspace } from '@adar/mobile-protocol'
import type { SyncKind } from '../stores/navigation'

// Desktop 0.43.1 only accepts the reviewed SHA. Never probe for support
// by retrying a mutation after it has already been sent.
export function mergeSource(w:Pick<Workspace,'mergeRef'>,from:string,ref?:string) {
  return ref && w.mergeRef ? {from,ref} : {from}
}

export function commitKey(project:string,w:Workspace,amend=false) {
  const branch=w.head.branch
  // A normal draft follows its branch. An amend or a paused merge belongs
  // only to that particular object or step, even on the same branch.
  const key=amend ? ['amend',branch,w.head.sha] : w.state==='merge' ? ['merge',w.step?.version??w.stamp] :
    ['commit',branch,branch?undefined:w.head.sha]
  return project+'/commit/'+JSON.stringify(key)
}
export type CommitAttempt={
  id:string
  key:string
  title:string
  body:string
  push:boolean
  before:string|null
  branch:string|null
}

export function commitReview(project:string,w:Workspace,amend=false) {
  return {key:commitKey(project,w,amend),stamp:w.stamp,stagedStamp:w.stagedStamp,sha:w.head.sha,state:w.state}
}
export type CommitReview=ReturnType<typeof commitReview> & { signoff?:boolean; all?:boolean }
export function commitState(review:CommitReview,project:string,w:Workspace,amend:boolean,includingWorktree:boolean) {
  const moved=review.key!==commitKey(project,w,amend) || review.state!==w.state
  const stale=moved || (amend || includingWorktree || w.state!=='none' ? review.stamp!==w.stamp : review.stagedStamp!==w.stagedStamp)
  return {moved,stale}
}

export function rewriteScope(data:Data['reword']) {
  const remote=[...(data.upstream?[data.upstream]:[]),...data.remoteBranches]
  const others=[...data.localBranches,...data.tags]
  const changes=data.rewritten===1?'Se recreará este commit.':'Se recrearán '+data.rewritten+' commits.'
  const published=remote.length?'Publicado en '+remote.join(', ')+'. El remoto conservará el historial original.'+
    (data.upstream?' Para cambiarlo, revisa el push con lease.':''):''
  const kept=others.length?'Conservarán el historial original · '+others.join(', '):''
  return {changes,published,kept,note:[changes,published,kept].filter(Boolean).join('\n')}
}

export type SyncReview={
  mode:SyncKind
  branch:string
  upstream:string|null
  remote:string
  target:string
  track:boolean
  pull:'ff-only'|'merge'|'rebase'
  prune:boolean
  stamp:string
  lease?:string
  ambiguousUpstream?:boolean
}
// What is typed on a phone often ends in a space. No Git name can have one
// at either end, and Git's own error doesn't say so.
export const typedName=(text:string|null|undefined)=>text?.trim() || undefined

// Moving a branch asks the same wherever it starts, with what it leaves behind.
export function moveNote(from:{name:string;sha:string},to:{name?:string;sha:string},lost:number) {
  return [to.name && from.name+' → '+to.name,from.sha.slice(0,8)+' → '+to.sha.slice(0,8),
    lost?(lost===1?'Se perderá ':'Se perderán ')+pluralize(lost,'commit')+' que solo conserva esta rama.':'Ningún commit quedará sin rama.'
  ].filter(Boolean).join('\n')
}
export const mergeModes=[
  {value:'normal',label:'Automático',note:'Avanza la rama sin crear un commit si se puede. Si no, crea un commit de merge.'},
  {value:'ff-only',label:'Solo avance directo',note:'Avanza la rama sin crear un commit. Se detiene si las dos tienen commits propios.'},
  {value:'no-ff',label:'Crear commit de merge',note:'Crea siempre un commit con dos padres.'},
  {value:'squash',label:'Squash',note:'Deja los cambios preparados en un solo bloque, sin commit.'}
] as const
// What each way of a pull does, in the words of the form and the question.
export const pullNames:Record<SyncReview['pull'],string>={
  'ff-only':'Solo avanza tu rama. No hace nada si tiene commits propios.',
  merge:'Une las dos historias con un commit más.',
  rebase:'Pone tus commits encima de los que llegan.'
}
export function trackedRemote(w:Workspace) {
  const name=w.status.upstream
  if (!name || w.ambiguousUpstream) return
  const destination=splitRemoteRef(name,w.remotes.map(r=>r.name))
  const ref=w.refs.remotes.find(r=>r.name===name && !r.isSymbolic)
  if (ref?.remote && ref.remote!==destination?.remote) return
  return w.remotes.find(r=>r.name===destination?.remote)
}
export function syncReview(w:Workspace,mode:SyncKind):SyncReview {
  const tracked=trackedRemote(w)
  const branch=w.head.branch??''
  const upstream=w.status.upstream
  const ambiguousUpstream=!!upstream && !tracked
  const remote=ambiguousUpstream ? '' : tracked?.name??w.remotes.find(r=>r.name==='origin')?.name??w.remotes[0]?.name??''
  const target=tracked && upstream?upstream.slice(tracked.name.length+1):branch
  return {mode,branch,upstream,remote,target,ambiguousUpstream,track:!upstream,pull:'ff-only',prune:false,stamp:w.remoteStamp}
}
// Store the destination at the time of review. A fetch must never shift
// the lease, including while a comparison is open over this page.
export function syncState(w:Workspace,review:SyncReview) {
  const tracked=trackedRemote(w)
  const ambiguousUpstream=!!w.status.upstream && !tracked
  const moved=review.branch!==(w.head.branch??'') || review.upstream!==w.status.upstream ||
    !!review.ambiguousUpstream!==ambiguousUpstream
  const reset=moved || (!!review.remote && !w.remotes.some(r=>r.name===review.remote))
  const stale=reset || review.stamp!==w.remoteStamp
  const draft=reset ? {...syncReview(w,review.mode),stamp:review.stamp} :
    stale && review.lease ? {...review,lease:undefined} : review
  const push=draft.mode==='push'
  const selected=draft.mode==='pull'?tracked:w.remotes.find(r=>r.name===draft.remote)
  const destination=draft.mode==='pull'?w.status.upstream:draft.remote ? draft.remote+'/'+draft.target : null
  const caseConflict=!!selected?.caseConflict || draft.mode==='fetch' && !draft.remote && w.remotes.some(r=>r.caseConflict)
  const ambiguous=caseConflict || draft.mode!=='fetch' && (
    (ambiguousUpstream && (!destination || destination===w.status.upstream)) ||
    (push && !!destination && splitRemoteRef(destination,w.remotes.map(r=>r.name))?.remote!==draft.remote))
  const remoteRef=ambiguous ? undefined : w.refs.remotes.find(r=>r.name===destination && !r.isSymbolic && r.remote===selected?.name)
  // Both fetch and push may update a local tracking ref. With separate
  // URLs it cannot tell us what the write endpoint contains.
  const different=push && !!selected && !(selected.sameDestination??(selected.fetchUrl===selected.pushUrl))
  const directions=different ? {
    read:'Lectura · '+selected.fetchUrl,
    write:'Escritura · '+selected.pushUrl,
    // Both endpoints can have the same redacted label. Keep the warning
    // without asking Desktop for credentials or absolute paths.
    notice:selected.fetchUrl===selected.pushUrl
      ? 'Las direcciones se muestran abreviadas. Comprueba el destino en el Mac.'
      : 'La comparación usa la referencia local. El destino puede tener otros commits.'
  } : undefined
  const same=!different && !!remoteRef && remoteRef.sha===w.head.sha
  const force=!stale && !different && push && !!draft.lease && draft.lease===remoteRef?.sha && !same
  return {draft,stale,destination,selected,remoteRef,force,ambiguous,different,directions,same,caseConflict}
}

export type PushDirections=NonNullable<ReturnType<typeof syncState>['directions']>

export function fetchLabel(w:Workspace,selected?:Workspace['remotes'][number]) {
  const all=w.lastFetchAll??0
  const one=selected?.lastFetch??0
  const at=Math.max(one,all)
  if (!at) return 'Sin fetch registrado para esta selección de remotos'
  const scope=one>all?selected?.name:'todos los remotos'
  return 'Último fetch en Adar · '+scope+' · '+new Date(at).toLocaleString('es')
}

export function pushReady(state:ReturnType<typeof syncState>,needsFetch:boolean,incoming:boolean,rewritten:boolean,more:boolean) {
  const {ambiguous,draft,destination,force,same,different}=state
  const trackOnly=draft.track && destination!==draft.upstream
  const mayForce=!ambiguous && !different && !needsFetch && incoming && (destination!==draft.upstream || rewritten)
  const ready=!ambiguous && !needsFetch && (force ? mayForce && !more : different || (!incoming && (!same || trackOnly)))
  return {mayForce,ready,trackOnly}
}
export function stepTitle(w:Workspace) {
  const step=w.step
  if (!step) return ''
  return [step.progress && (step.total?step.progress+' de '+step.total:'Paso '+step.progress),
    step.sha?.slice(0,8),step.subject].filter(Boolean).join(' · ')
}
