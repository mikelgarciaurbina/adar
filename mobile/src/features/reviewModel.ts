import { PROVIDER_NAMES, sameCommit, suggestionBlock, type DraftComment, type ReviewEvent } from '@adar/core'
import { pluralize } from '@adar/core/plural'
import { pullNews, type FollowMarks } from '@adar/core/following'
import type { Data, Project, Target } from '@adar/mobile-protocol'
import { shortProject } from './projectModel'

export type Repository=NonNullable<Data['pulls']>
export type Pull=Repository['pulls'][number]
export type Review=Data['review']
export type Thread=Review['threads'][number]
export type ReviewTarget={p:Project;repo:Repository;pr:Pull}
// Only private notes have a local source. They have their own scope and
// cannot be submitted using the provider's strict draft schema.
export type Source={target:Target;context:number;white:boolean;version:string;stamp:string;revision?:string}
export type Note=DraftComment & {id:string; baseRef?:string; baseSha?:string|null; from?:string; oldPath?:string;local?:Source;prepared?:boolean}
export type WorkSource=Pick<Data['work'],'head'|'base'|'tip'> & {notes:Note[]}
export type WorkMessage=WorkSource & {scope:string; message:string; draft:string; previous?:Pick<Data['work'],'head'|'tip'>}
// A change of filter or a new "since" marker does not change the comparison.
// The working copy, checked-out commit and base may each move independently.
export const workPair=(scope:string,r:Data['work'])=>
  JSON.stringify([scope,r.branch,r.baseRef,r.base,r.head,r.tip,r.uncommittedLeftOut])
export function currentSource(saved:WorkSource|undefined,range:WorkSource) {
  return !!saved && saved.head===range.head && saved.base===range.base && saved.tip===range.tip &&
    saved.notes.length===range.notes.length && saved.notes.every((n,i)=>n===range.notes[i])
}
export type Attempt={id:string; before:number[]; verified?:string[]; comments:Note[]; body:string; event:ReviewEvent; verdictKey?:string; head:string; number:number; base:string; baseSha:string|null}
export const staleNote=(note:Note, pr:Pull, review:Review) => note.commit!==review.headSha || note.baseRef!==pr.baseRef ||
  note.baseSha!==(review.baseSha || null) || !note.from
export type Filter='all'|'requested'|'following'|'yours'
export interface Seen {head:string;at:string;base?:string;baseSha?:string|null;comparison?:string}
// Reading the conversation or submitting a general comment is not an
// acknowledgement of the exact comparison shown in Files.
export const reviewedPair=(pr:Pull,review:Review)=>JSON.stringify([pr.headFork,pr.headRef,review.headSha,pr.baseRef,review.baseSha || null])
export const inspected=(seen:Seen|undefined,pr:Pull,review:Review)=>seen?.head===review.headSha &&
  sameCommit(pr.headSha,review.headSha) && seen.comparison===reviewedPair(pr,review)
// A read mark may acknowledge the conversation without looking at any
// commits. Only use an inspected pair on the same refs and base for a delta.
export function inspectionBase(inspection:Seen|undefined,pr:Pull,review:Review) {
  if (!inspection?.comparison || inspection.head===review.headSha || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(inspection.head)) return null
  return inspection.comparison===reviewedPair(pr,{...review,headSha:inspection.head})?inspection.head:null
}
// `base` is the branch of the request, not the start of the comparison on
// screen: «Todo» and «Solo lo nuevo» show the same file at the same head.
export interface Viewed {head:string;base?:string;remote:boolean}
// `changed` says whether the file differs between the marked head and this
// one, undefined while nobody has compared them. Only a known difference is
// told as a change: without one the mark just stops counting.
export function viewedState(mark:Viewed|undefined,version:Viewed,providerMark?:string,changed?:boolean) {
  // An external mark may describe the version before a push.
  // Never upgrade a provider's unviewed/changed to viewed locally.
  if (version.remote && providerMark!=='viewed') return providerMark==='changed'?'changed':'unviewed'
  if (!mark || mark.remote!==version.remote) return version.remote?'viewed':'unviewed'
  // Seen against another branch, it was another diff.
  if (!version.remote && mark.base!==version.base) return 'unviewed'
  if (mark.head===version.head || changed===false) return 'viewed'
  return changed?'changed':'unviewed'
}
export function retargeted(seen:Seen|undefined,pr:Pull,review?:Review) {
  return !!seen?.base && (seen.base!==pr.baseRef || (!!review && seen.baseSha!==(review.baseSha || null)))
}
export type Method=Repository['mergeMethods'][number]

export const methodNames:Record<Method,string>={'merge':'Merge','squash':'Squash','rebase':'Rebase','fast-forward':'Avance directo'}
export const eventNames:Record<ReviewEvent,string>={'approve':'Aprobar','request-changes':'Solicitar cambios','comment':'Comentar'}
export const states={approved:'Aprobado','changes-requested':'Cambios solicitados',commented:'Comentado',dismissed:'Retirado',requested:'Pendiente'}
export const statusNames={open:'Abierta',draft:'Borrador',closed:'Cerrada',merged:'Fusionada'}
export const checkNames={passed:'Correcta',failed:'Falla',skipped:'Omitida',running:'En curso',none:'Sin comprobaciones'}
export const noun=(r:Repository)=>r.provider==='gitlab'?'merge request':'pull request'
export const codeOf=(r:Repository,n:number)=>(r.provider==='gitlab' || r.provider==='azure'?'!':'#')+n
export const provider=(r:Repository)=>PROVIDER_NAMES[r.provider]
// The relation is authoritative only for a provider's reported head. A
// number in the subject, or a branch name that has moved, is not a match.
export function linksForCommit(repo:Repository,sha:string) {
  return sha ? repo.pulls.filter(pr=>pr.headSha===sha) : []
}
export const isOpen=(pr:Pull)=>pr.state==='open'||pr.state==='draft'
export const source=(pr:Pull)=>pr.headFork?pr.headFork+':'+pr.headRef:pr.headRef
export const owner=(r:Repository)=>[r.host,r.owner,r.name].join('/')
export const account=(r:Repository)=>r.viewer || 'Cuenta sin identificar'
export const where=(repo:Repository)=>({viewer:repo.viewer,host:repo.host,owner:repo.owner,repo:repo.name,remote:repo.remote,provider:repo.provider})
export const destination=({p,repo,pr}:ReviewTarget)=>shortProject(p)+' · '+provider(repo)+'\n'+owner(repo)+' '+codeOf(repo,pr.number)+'\nCuenta del Mac · '+account(repo)
export const requestFor=({pr,repo}:ReviewTarget,review:Review)=>({...where(repo),number:pr.number,head:review.headSha,headRef:pr.headRef,
  headFork:pr.headFork,base:pr.baseRef,baseSha:review.baseSha || null})
// A detached worktree still has its own persistent project identity.
// Later commits change the comparison, not the identity of its notebook.
export const privateKey=(p:Project)=>p.id+'/private/'+(p.branch?encodeURIComponent(p.branch):'@detached')
export const keyForPull=(p:Project,repo:Repository,n:number)=>p.id+'/pr/'+JSON.stringify([repo.provider,repo.host,repo.owner,repo.name,n,repo.viewer])
export const matches=({repo,pr}:ReviewTarget,details:Review)=>details.number===pr.number && details.viewer===repo.viewer && sameCommit(details.headSha,pr.headSha)
export const asTarget=(from:string,to:string,file:Data['compare'][number]):Target=>({kind:'compare',from,to,path:file.path,oldPath:file.oldPath})
export const noteTitle=(d:DraftComment)=>d.path+':'+(d.startLine?d.startLine+'–':'')+d.line
export function noteTarget(note:Note):Target|undefined {
  if (note.local) return note.local.target
  if (note.from && note.commit) return {kind:'compare',from:note.from,to:note.commit,path:note.path,oldPath:note.oldPath}
}
export function otherVersion(note:Note,head:string,stamp?:string) {
  const local=note.local
  if (local?.target.kind==='staged' || local?.target.kind==='unstaged') return !stamp || local.stamp!==stamp
  return !!note.commit && note.commit!==head
}
export function reference(note:DraftComment & {local?:Source;from?:string}) {
  const rev=note.local?.revision ?? (note.side==='LEFT'?note.from:note.commit)
  if (!rev) return ''
  const which=rev==='INDEX'?'Índice':rev==='WORKTREE'?'Carpeta':rev
  const hash=note.local && which!==rev?' · diff '+note.local.version.slice(0,12):''
  const lines=note.quote??[]
  // The fragment is quoted data, not instructions. Exclude terminal controls
  // and cap each quote independently so a minified file cannot fill the draft.
  const text=lines.slice(0,16).map(s=>'> '+s.replace(/[\p{Cc}\p{Cf}]/gu,' ')).join('\n')
  return (note.side==='LEFT'?'Anterior':'Nueva')+' · '+which+hash+(text?'\n'+text.slice(0,1200):'')+
    (text.length>1200 || lines.length>16?'\n> …':'')
}
const noteLine=(n:DraftComment)=>noteTitle(n)+(n.side==='LEFT'?' (antes)':'')+' · '+n.body
export function agentMessage(notes:(DraftComment & {local?:Source;from?:string})[],base:string) {
  return ['He revisado los cambios frente a '+base+'.',...notes.map(n=>[
    noteLine(n),reference(n)
  ].filter(Boolean).join('\n'))].join('\n\n')
}
// A note may have been removed from the editable message. Require an
// intact title and body, and consume each matching block at most once.
export function includedNotes({message,notes}:Pick<WorkMessage,'message'|'notes'>) {
  let rest='\n'+message+'\n'
  const found=new Set<Note>()
  for (const note of notes) {
    const block='\n'+noteLine(note)+'\n'
    const start=rest.indexOf(block)
    if (start<0) continue
    found.add(note)
    rest=rest.slice(0,start)+'\n\n'+rest.slice(start+block.length)
  }
  return found
}
// GitLab encodes the number of original lines above the anchor. It can
// differ from the size of the replacement, including an empty replacement.
export function suggest(kind:NonNullable<Review['features']['suggestions']>,original:string[],newText:string) {
  const opening=suggestionBlock(kind,original).split('\n',1)[0].slice(3)
  let length=3
  for (const match of newText.matchAll(/`+/g)) length=Math.max(length,match[0].length+1)
  const fence='`'.repeat(length)
  return fence+opening+'\n'+(newText?newText+'\n':'')+fence
}
export function activityOf(pr:Pull,seen?:Seen,follow?:boolean) {
  const marks:FollowMarks={seen:pr.marks?.seen,followed:false,unfollowed:false,followParticipated:true,...pr.marks}
  if (seen && (!marks.seen || seen.at>marks.seen.at)) marks.seen=seen
  if (follow!=null) { marks.followed=follow;marks.unfollowed=!follow }
  const news=pullNews(pr,marks)
  const label=news.talk?news.talk.who+(news.talk.verdict==='approved'?' aprobó':news.talk.verdict==='changes-requested'?' solicitó cambios':' respondió'):
    news.rewritten?'Historial reescrito':news.newCommits?pluralize(news.newCommits,'commit nuevo','commits nuevos'):
    news.updated?'Cambios nuevos':news.baseMerged?'Base actualizada':''
  return {...news,marks,label}
}
export function mergeReasons({repo,pr}:ReviewTarget,checks:Data['checks']|undefined) {
  const reasons=new Set<string>()
  if (!repo.canMerge || !repo.mergeMethods.length) reasons.add('Tu cuenta no puede fusionar aquí.')
  if (!isOpen(pr)) reasons.add('La solicitud ya está cerrada.')
  if (pr.state==='draft') reasons.add('Está en borrador.')
  if (repo.mergeChecks && !checks) reasons.add('Falta verificar las políticas del proveedor.')
  if (pr.mergeable==='conflicts' || checks?.conflicts) reasons.add('Hay conflictos con '+pr.baseRef+'.')
  if (checks?.blocked) for(const reason of checks.reasons) reasons.add(reason)
  if ((pr.mergeBlocked || checks?.blocked) && !reasons.size) reasons.add('El proveedor impide la integración. Revisa las políticas.')
  return Array.from(reasons)
}
export function rangeLabel(range:Data['range']) {
  if (range.sinceState==='same-changes') return 'Historial reescrito con los mismos cambios.'
  if (range.sinceState==='rewritten') return 'El historial cambió. Revisa toda la comparación.'
  if (range.sinceState==='missing') return 'La revisión anterior ya no está disponible en el Mac.'
  if (range.onlyMerges) return 'Solo se integraron cambios de la base.'
  if (range.since===range.head) return 'Sin cambios desde la revisión anterior.'
  return ''
}
export function commentIds(review:Review) {
  return review.threads.flatMap(t=>t.comments.map(c=>c.id))
}
// Evidence from the service, never a guess based on a network timeout.
// Consume each remote comment at most once, even with repeated notes.
export function published(attempt:Attempt,review:Review) {
  const existing=new Set(attempt.before)
  const visible=review.threads.flatMap(t=>t.comments.filter(c=>c.viewerDidAuthor && !existing.has(c.id)).map(c=>({t,c})))
  const done:Note[]=[]
  const uncertain:Note[]=[]
  for(const draft of attempt.comments) {
    const index=visible.findIndex(({t,c})=>t.path===draft.path && t.side===draft.side &&
      (t.outdated ? t.originalLine : t.line ?? t.originalLine)===draft.line && (t.startLine??draft.line) === (draft.startLine??draft.line) &&
      c.body.trim()===draft.body.trim() && (t.writtenOn ? sameCommit(t.writtenOn,attempt.head) : sameCommit(review.headSha,attempt.head) && !t.outdated))
    if (index<0) uncertain.push(draft)
    else {done.push(draft);visible.splice(index,1)}
  }
  return {done,uncertain}
}
