import { useState } from 'react'
import { create } from 'zustand'
import type { Data, Result, Target } from '@adar/mobile-protocol'
import type { Attempt, Note, Seen, Viewed, WorkMessage, WorkSource } from '../features/reviewModel'
import { projectKeys } from '../connection/scope'
import { clearSubmitted } from './buffers'
import type { CommitAttempt, CommitReview, SyncReview } from '../features/commitModel'
import { settleMove, type History } from '../features/historyModel'
import type { Selection } from '../features/diffModel'
import type { Fragment, Location } from '../features/diffLocation'
import type { Reading } from '../features/terminalPosition'
import type { ConflictLog,Resolution } from '../features/conflictModel'
import type { RebaseEntry } from '@adar/core/rebase'

export type Home = 'agents' | 'projects' | 'reviews'
export type Section = 'terminal' | 'graph' | 'changes' | 'files'
export type SyncKind = 'push' | 'fetch' | 'pull'
export type RefSection = 'branches' | 'worktrees' | 'tags' | 'stashes' | 'remotes' | 'modules' | 'cleanup'
export type StatusPage = { kind: 'connection' | 'settings' | 'activity' | 'palette' | 'projectPicker' | 'organize' } | {kind:'activityResult';receipt?:string}
type FromTerminal = { origin?:{ session:string; startedAt:number; agent:boolean } }
export type Detail =
  | { kind: 'newProject'; submitted?: string; group?:string }
  | { kind: 'agent'; session: string; startedAt?:number; agentRun?:string }
  | { kind: 'turn'; session: string; startedAt:number; agentRun?:string }
  | { kind: 'session'; session: string; startedAt: number; other?: string; otherAt?: number }
  | { kind: 'launcher'; shell?: boolean; prompt?: string; work?:WorkMessage }
  | { kind: 'refs'; section?: RefSection; from?: string; branch?: string }
  | { kind: 'commit'; sha: string; stash?: number }
  | { kind: 'compare'; from: string; to?: string }
  | { kind: 'diff'; target: Target; entries?: Target[]; pull?: number; privateReview?: boolean; line?: number; side?: "LEFT" | "RIGHT"; reviewId?: string; onlyNew?: boolean; base?:string; baseSha?:string|null; fragment?:Fragment; context?:number; white?:boolean }
  | { kind: 'commitForm'; amend?: boolean; all?: boolean; paths?: string[]; draft?: CommitReview; submitted?:string; failure?:{cancelled:boolean;message:string} }
  | { kind: 'committed'; sha: string; subject: string }
  | { kind: 'sync'; mode: SyncKind; source?: string; draft?: SyncReview; submitted?:string }
  | { kind: 'conflict'; path: string }
  | { kind: 'rescue' }
  | { kind: 'rebase'; base: string; interactive: boolean }
  | { kind: 'reword'; sha: string }
  | ({ kind: 'editor'; path: string; line?: number; column?: number; draft?: string; anchor?: string; location?:Location } & FromTerminal)
  | ({ kind: 'history' | 'blame' | 'image'; path: string; rev?:string } & FromTerminal)
  | ({ kind: 'web'; url: string } & FromTerminal)
  | { kind: 'review'; number: number; scope?: string; section?: 'overview'|'threads'|'files'|'commits' }
  | { kind: 'submitReview'|'mergeReview'; number: number; scope:string; head:string; base:string; baseSha:string|null; comparison?:string }
  | { kind: 'work'; session?: string; finish?:string }
  | { kind: 'newPull' }
  | { kind: 'repoSettings' }
type AgentPreview={home:'agents';project:string;detail:Extract<Detail,{kind:'agent'}>}
export type GraphChoice={sha:string;stash?:number}
export interface Page { home: Home; picked?:boolean; preview?:AgentPreview; project?: string; section?: Section; detail?: Detail | StatusPage }
interface Stack {
  pages: Page[]
  sections: Record<string, Section>
  focused: boolean
  serial: number
  filters: Record<string, string>
  positions: Record<string, number>
  readings: Record<string,Reading | undefined>
  committing: Record<string,CommitAttempt|undefined>
  diffLines: Record<string,Selection | undefined>
  reviewed: Record<string, Record<string, Viewed>>
  notes: Record<string, Note[]>
  resolutions: Record<string, Resolution | undefined>
  conflicts: Record<string, ConflictLog | undefined>
  plans: Record<string, RebaseEntry[] | undefined>
  deletedBranch: Record<string,{branch:string;sha:string}|undefined>
  checkout: Record<string, History | undefined>
  attempts: Record<string, Attempt | undefined>
  publications: Record<string, {id:string;fields:Record<string,string>}>
  seen: Record<string, Seen | undefined>
  inspections: Record<string, Seen | undefined>
  following: Record<string, boolean | undefined>
  work: Record<string, Pick<Data['work'], 'head' | 'tip'>>
  sources: Record<string,WorkSource|undefined>
  handoffs: Record<string,WorkMessage>
  agentDrafts: Record<string,{id:string;key:string;text:string;reference:string;attachment:string;work?:WorkMessage}>
  graph: Record<string, GraphChoice | undefined>
  lastSession: Record<string, { id: string; startedAt: number }|undefined>
}

const first = (home: Home = 'projects'): Stack => ({
  pages: [{ home }], sections: {}, focused: false, filters: {}, positions: {}, readings: {}, diffLines: {}, committing:{},  serial: 0,
  reviewed: {}, notes: {}, attempts:{}, publications:{}, seen:{}, inspections:{}, following:{}, resolutions: {}, conflicts:{},  plans: {}, checkout: {}, deletedBranch:{},
  work: {}, sources:{}, handoffs:{}, agentDrafts:{}, graph: {}, lastSession: {}
})
export const useNavigation = create<Stack>(() => first())
export const here = () => useNavigation.getState().pages.at(-1)!
// Parent links and comparison files can temporarily select another node.
// Returning to the original page restores the original commit on every size.
function graphAt(page:Page,graph:Stack['graph']) {
  if (page.section!=='graph' || !page.project) return graph
  const d=page.detail
  const node=d?.kind==='diff' ? d.target:d
  if (node?.kind!=='commit' && node?.kind!=='stash') return graph
  const stash=node.kind==='stash'?node.index:'stash' in node?node.stash:undefined
  return {...graph,[page.project]:{sha:node.sha,stash}}
}
// The keyboard may still own the end of a word when the user taps another
// pane. Give the active editor a chance to synchronize before replacing it.
// Security resets and reductions always discard the route immediately.
type Departure={page:Page;run:(proceed:()=>void)=>void}
let departure:Departure|undefined
export function guardDeparture(page:Page,run:Departure['run']) {
  const handler={page,run}
  departure=handler
  return ()=>{ if (departure===handler) departure=undefined }
}
function afterInput(proceed:()=>void) {
  const page=here()
  if (departure && departure.page===page && page.detail?.kind==='editor') {
    let active=true
    departure.run(()=>{ if (active && here()===page) { active=false;proceed() } })
  } else proceed()
}
export const navigate = (page: Page, replace = false) => afterInput(()=>useNavigation.setState(s => ({
  graph:graphAt(page,s.graph),
  pages: [...(replace ? s.pages.slice(0, -1) : s.pages).slice(-39), page], focused: false, serial: s.serial + 1
})))
// Keep a review with the page which opened it, including while reading
// a diff or comparison. A delayed picker cannot change a different page.
export function rememberReview(from:Detail,to:Detail) {
  const pages=useNavigation.getState().pages
  const page=pages.at(-1)
  if (page?.detail===from) useNavigation.setState({pages:[...pages.slice(0,-1),{...page,detail:to}]})
}
// Only the matching receipt, including after a reconnect, can turn the
// last undo into a redo. A late reply cannot reinstate an older move.
export function trackMove(project:string,id:string,action:NonNullable<History['pending']>['action']) {
  const {move}=useNavigation.getState().checkout[project]??{}
  put('checkout',project,{move,pending:{id,action}})
}
export function finishMove(project:string,result:Result) {
  const old=useNavigation.getState().checkout[project]
  if (!old) return
  const next=settleMove(old,result)
  if (next!==old) put('checkout',project,next)
}

// Track a submitted form independently of the connection or its mounted
// screen. Reconciliation can finish after a hook or a trip to the background.
export function submitCommit(project:string,form:Extract<Detail,{kind:'commitForm'}>,attempt:CommitAttempt) {
  useNavigation.setState(s=>({
    committing:{...s.committing,[project]:attempt},
    pages:s.pages.map(page=>page.detail===form ? {...page,detail:{...form,submitted:attempt.id,failure:undefined}} : page)
  }))
}
export function finishCommit(project:string,result:Result) {
  const state=useNavigation.getState()
  const attempt=state.committing[project]
  if (!attempt || attempt.id!==result.id || result.status==='running' || result.status==='unknown') return
  const {key,title,body,branch,push}=attempt
  const completed=result.status==='done'
  const pages:Page[]=[]
  let moved=false
  for (const page of state.pages) {
    const d=page.detail
    if (page.project!==project || d?.kind!=='commitForm' || d.submitted!==attempt.id) {
      pages.push(page)
    } else if (!completed) {
      pages.push({...page,detail:{...d,submitted:undefined,failure:{cancelled:result.code==='CANCELLED',message:result.message}}})
    } else {
      const current=page===state.pages.at(-1)
      if (current) moved=true
      const next={...page,section:'changes' as const}
      pages.push({...next,detail:result.sha ? {kind:'committed',sha:result.sha,subject:title.trim()}:undefined})
      if (push && result.sha && branch && current) pages.push({...next,detail:{kind:'sync',mode:'push',source:result.sha}})
    }
  }
  useNavigation.setState({
    committing:{...state.committing,[project]:undefined},pages,
    ...(moved?{serial:state.serial+1,focused:false}:{})
  })
  if (!completed) return
  clearSubmitted({[key+'/title']:title,[key+'/body']:body})
}

export function home(home: Home, immediate=false) {
  const open=()=>useNavigation.setState(s => ({ pages: [{ home }], focused: false, serial: s.serial + 1 }))
  if (immediate) open()
  else afterInput(open)
}
// Preview a fixed agent beside the list on wide layouts. A size change is
// not navigation: it must neither close a question nor clear a keyboard.
export function pinAgent(page:Page,t:{id:string;startedAt:number;project:string;agentRun?:string}) {
  if (page!==here() || page.picked || page.home!=='agents' || page.detail || page.project) return
  const preview:AgentPreview={home:'agents',project:t.project,detail:{kind:'agent',session:t.id,startedAt:t.startedAt,...(t.agentRun?{agentRun:t.agentRun}:{})}}
  useNavigation.setState(s=>({pages:[...s.pages.slice(0,-1),{...page,picked:true,preview}]}))
}
export function displayedPage(page:Page,count:number):Page {
  return count>1 && !page.detail && !page.project && page.preview ? page.preview : page
}
export function activateAgent(page:Page) {
  const {preview}=page
  if (page!==here() || !preview || page.detail || page.project) return
  useNavigation.setState(s=>({pages:[...s.pages.slice(0,-1),{...page,preview:undefined},preview]}))
}
export function selectProject(project: string, section?: Section) {
  afterInput(()=>{
    const s = useNavigation.getState()
    const target = section ?? s.sections[project] ?? 'terminal'
    const previous = here()
    const page = { home: previous.home, project, section: target }
    useNavigation.setState({
      sections: { ...s.sections, [project]: target }, focused: false, serial: s.serial + 1,
      pages: [{ home: previous.home }, page]
    })
  })
}
export function show(detail: Detail | StatusPage, project?: string, section?: Section, replace?: boolean) {
  const before = here()
  const next = project ?? before.project
  if (detail.kind==='agent') {
    if (before.preview && !before.detail && !replace) {
      activateAgent(before)
      replace=true
    }
    return navigate({home:'agents',project:next,detail},replace)
  }
  navigate({ ...before, preview:undefined, detail, project: next, section: section ?? (next === before.project ? before.section : undefined) }, replace)
}
// On a phone these are answered over the page they were opened from. They
// are pages like the others: receipts, drafts and Back work the same.
const sheets=new Set<string|undefined>(['launcher','sync','palette','mergeReview','turn','connection'])
export const isSheet=(page:Page)=>sheets.has(page.detail?.kind)
// The page to draw under a sheet. Without one, as after opening a link, the
// sheet is a page of its own.
export function pageUnder(pages:Page[],drawable:(page:Page)=>boolean):Page|undefined {
  if (!isSheet(pages[pages.length-1])) return
  for (let i=pages.length-2;i>=0;i--) if (!isSheet(pages[i])) return drawable(pages[i]) ? pages[i] : undefined
}
// Something written goes with this page. A tap beside the sheet must not
// lose it: only its close button, Back or the escape gesture do.
export function holdsText({detail:d}:Page) {
  if (d?.kind==='launcher') return !!d.prompt
  if (d?.kind!=='sync' || !d.draft) return false
  const {target,branch,remote,upstream}=d.draft
  return target!==branch && remote+'/'+target!==upstream
}
// What was chosen on a page. Unfolding a phone moves that page from its
// sheet to a panel, which mounts it again.
const held=new WeakMap<Page,Map<string,unknown>>()
export function useHeld<T>(name:string,initial:T) {
  const [page]=useState(here)
  const [value,set]=useState(()=>held.get(page)?.has(name) ? held.get(page)!.get(name) as T : initial)
  return [value,(next:T)=>{
    held.set(page,(held.get(page) ?? new Map<string,unknown>()).set(name,next))
    set(()=>next)
  }] as const
}

let backGuard:(()=>boolean)|undefined
export function guardBack(guard:()=>boolean) {
  backGuard=guard
  return ()=>{ if (backGuard===guard) backGuard=undefined }
}
export function pop(bypass=false) {
  const s = useNavigation.getState()
  if (s.focused) { useNavigation.setState({ focused: false }); return true }
  // The guard belongs to an editor or a web page, which may be under a sheet.
  if (bypass !== true && !isSheet(here()) && backGuard?.()) return true
  if (s.pages.length <= 1) return false
  const pages=s.pages.slice(0,-1)
  useNavigation.setState({pages,graph:graphAt(pages.at(-1)!,s.graph),serial:s.serial+1})
  return true
}
export function resetNavigation(home?: Home) { useNavigation.setState(first(home)) }
export function put<K extends Exclude<keyof Stack, 'pages' | 'focused' | 'serial'>>(key: K, id: string, value: Stack[K][string]) {
  useNavigation.setState(s => ({ [key]: { ...s[key], [id]: value } } as Partial<Stack>))
}
export function useFilter(key: string, initial = '') {
  const value = useNavigation(s => s.filters[key] ?? initial)
  return [value, (text: string) => put('filters', key, text)] as const
}
export function addNote(id: string, note: Note) {
  const old = useNavigation.getState().notes[id] ?? []
  put('notes', id, [...old, note])
}
export function markReview(scope:string,{comparison,...seen}:Seen) {
  useNavigation.setState(s=>({
    seen:{...s.seen,[scope]:seen},
    inspections:comparison ? {...s.inspections,[scope]:{...seen,comparison}} : s.inspections
  }))
}
type ReviewPage=Extract<Detail,{kind:'review'}>
export function selectReviewSection(project:string,scope:string,number:number,section:NonNullable<ReviewPage['section']>) {
  // The page may have been opened by a link to Files. Update that page
  // before opening a diff, so Back also returns to the right thread.
  put('filters',scope+'/section',section)
  show({kind:'review',number,scope,section},project,undefined,true)
}

// Keep texts in memory under the same access scope as their editors.
// Only the opaque receipt is persisted. Reconnect settles it even when
// the original screen has closed or the component has been remounted.
export function trackPublication(key:string,id:string,fields:Record<string,string>) {
  put('publications',key,{id,fields})
}
export function finishPublication(project:string,result:Result) {
  if (result.status==='unknown' || result.status==='running') return
  const s=useNavigation.getState()
  const sent=result.status==='done'
  const partial=result.code==='PARTIAL'
  for (const [key,item] of Object.entries(s.publications)) {
    if (!key.startsWith(project+'/') || item.id!==result.id) continue
    const publications={...s.publications}
    delete publications[key]
    useNavigation.setState({publications})
    if (sent && !partial) clearSubmitted(item.fields)
    return
  }
  for (const [scope,attempt] of Object.entries(s.attempts)) {
    if (!scope.startsWith(project+'/') || attempt?.id!==result.id) continue
    const attempts={...s.attempts}
    delete attempts[scope]
    const confirmed=new Set(sent?attempt.comments.filter(n=>!partial || attempt.verified?.includes(n.id)):[])
    // An edited note is a different object, even at the same line.
    const notes=confirmed.size ? {...s.notes,[scope]:(s.notes[scope]??[]).filter(n=>!confirmed.has(n))}:s.notes
    const verdict=attempt.verdictKey
    const filters={...s.filters}
    if (sent && !partial && clearSubmitted({[scope+'/summary']:attempt.body}) &&
        verdict && filters[verdict]===attempt.event) delete filters[verdict]
    useNavigation.setState({attempts,notes,filters})
    return
  }
}

export function migrateNavigation(moves: ReadonlyMap<string,string>) {
  const {key, records} = projectKeys(moves)
  const work = (w:WorkMessage) => ({...w, scope:key(w.scope)})
  useNavigation.setState(s => ({
    pages:s.pages.map((page):Page => {
      let detail = page.detail
      if (detail?.kind === 'commitForm' && detail.draft) detail = {...detail, draft:{...detail.draft,key:key(detail.draft.key)}}
      if (detail && 'scope' in detail && detail.scope) detail = {...detail,scope:key(detail.scope)}
      if (detail?.kind === 'launcher' && detail.work) detail = {...detail,work:work(detail.work)}
      return {...page, detail, project:page.project && key(page.project),
        preview:page.preview && {...page.preview,project:key(page.preview.project)}}
    }),
    serial:s.serial+1, sections:records(s.sections), lastSession:records(s.lastSession),
    readings:records(s.readings), diffLines:records(s.diffLines), filters:records(s.filters), positions:records(s.positions), graph:records(s.graph),
    committing:records(s.committing,v=>v && {...v,key:key(v.key)}), checkout:records(s.checkout), deletedBranch:records(s.deletedBranch),
    plans:records(s.plans), following:records(s.following), seen:records(s.seen), inspections:records(s.inspections),
    reviewed:records(s.reviewed), attempts:records(s.attempts,v=>v && {...v,verdictKey:v.verdictKey && key(v.verdictKey)}),
    publications:records(s.publications,v=>({...v,fields:records(v.fields)})), sources:records(s.sources), handoffs:records(s.handoffs,work),
    agentDrafts:records(s.agentDrafts,v=>({...v,key:key(v.key),work:v.work && work(v.work)})),
    resolutions:records(s.resolutions), conflicts:records(s.conflicts), notes:records(s.notes), work:records(s.work)
  }))
}

// Keys begin with the project ID except for the following fixed namespaces.
// A lost read grant removes all page parameters which can contain a selected
// line or path. Do not lose other folders' notes, drafts or selections.
function without<T>(values:Record<string,T>, ids:Set<string>) {
  if (!ids.size) return values
  const keep = (key:string) => {
    const owner=key.replace(/^(?:(?:locate|graph)\.|(?:compose|reopened|turn|terminal)\/)/,'')
    return !Array.from(ids).some(id=>owner.startsWith(id))
  }
  return Object.fromEntries(Object.entries(values).filter(([key])=>keep(key)))
}
type Reductions = import('../connection/scope').Reductions
export function restrictNavigation({ removed, files, output, agents, away = new Set() }: Omit<Reductions,'away'> & Partial<Reductions>, initReceipts = new Set<string>()) {
  const hidden = new Set([...removed,...files,...output])
  const drafts = new Set([...hidden,...agents])
  if (!drafts.size && !away.size) return
  useNavigation.setState(s => {
    const pages = s.pages.flatMap((page):Page[]=>{
      // The launcher may include a prepared prompt. Losing the ability to
      // direct an agent does not revoke reading that terminal or the editor.
      if (page.project && agents.has(page.project) && page.detail?.kind==='launcher') return []
      if (page.project && hidden.has(page.project)) {
        const d=page.detail
        // Init replaces the folder's identity. Keep just the receipt view,
        // never the old project, form values, preview or group assignment.
        if (d?.kind==='newProject' && d.submitted && initReceipts.has(d.submitted)) {
          return [{home:'projects',detail:{kind:'newProject',submitted:d.submitted}}]
        }
        return []
      }
      // The user's own pages wait for a folder the Mac has not opened. An
      // agent shown beside the list on its own would only cover the list.
      return [page.preview && (hidden.has(page.preview.project) || away.has(page.preview.project))?{...page,preview:undefined}:page]
    })
    const lost = pages.at(-1)!==s.pages.at(-1)
    return {
      pages:pages.length ? pages : [{home:'projects' as const}], focused: lost ? false : s.focused,
      serial:s.serial+Number(lost), sections:without(s.sections,removed), lastSession:without(s.lastSession,output),
      readings:without(s.readings,output), diffLines:without(s.diffLines,files), filters:without(s.filters,hidden), positions:without(s.positions,hidden), graph:without(s.graph,removed),
      committing:without(s.committing,removed), checkout:without(s.checkout,removed), deletedBranch:without(s.deletedBranch,removed), plans:without(s.plans,removed), following:without(s.following,removed),
      seen:without(s.seen,files), inspections:without(s.inspections,files), reviewed:without(s.reviewed,files), attempts:without(s.attempts,files), publications:without(s.publications,files),
      sources:without(s.sources,files), handoffs:without(s.handoffs,drafts), agentDrafts:without(s.agentDrafts,drafts),
      resolutions:without(s.resolutions,files), conflicts:without(s.conflicts,files), notes:without(s.notes,files), work:without(s.work,files)
    }
  })
}
