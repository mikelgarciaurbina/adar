import { create } from 'zustand'
import { movePosition, type EditorPosition } from '../features/editorModel'
import { bookmark, type Bookmark } from '../features/markdownPosition'
import type { Combination } from '../features/fileModel'
import { projectKeys, type Scope } from '../connection/scope'
import type { Data, MobileTerminal } from '@adar/mobile-protocol'

export interface BufferState extends EditorPosition {
  key: string
  project: string
  path: string
  draft?: string
  version: string
  bom: boolean
  original: string
  text: string
  scroll: number
  cursor: number
  line: number
  column: number
  revision: number
  reading:Bookmark
  submitted?: { text:string; version:string }
  merge?: Combination
  mode?: 'source' | 'preview'
}
export function bufferKey(project: string, path: string, draft?: string) {
  return project + '/' + (draft ? 'draft:' + draft : 'path:' + path)
}
// What a closed file leaves behind: where it was being read, not its text.
type Place = Omit<BufferState,'text'|'original'|'undo'|'submitted'|'merge'|'revision'>
export const useBuffers = create<{
  all: Record<string, BufferState>
  places: Record<string, Place>
  messages: Record<string, string>
  preparing: Record<string, symbol>
}>(() => ({ all: {}, places: {}, messages: {}, preparing: {} }))
export function rememberText(key: string, value: string) {
  useBuffers.setState(s => ({ messages: { ...s.messages, [key]: value } }))
}
// A response can arrive after editing a new draft, revoking the grant or
// changing Macs. Forget the submitted fields together, only if unchanged.
export function clearSubmitted(fields:Record<string,string>) {
  const saved=useBuffers.getState().messages
  const keys=Object.keys(fields)
  if (keys.some(key=>(saved[key]??'')!==fields[key])) return false
  if (keys.some(key=>saved[key]!==undefined)) {
    const messages={...saved}
    for (const key of keys) delete messages[key]
    useBuffers.setState({messages})
  }
  return true
}
type AgentSession=Pick<MobileTerminal,'project'|'id'|'startedAt'|'agentRun'>
export function agentKey(s:AgentSession) {
  return 'agent/' + s.project + '/' + s.id + '/' + s.startedAt + '/' + (s.agentRun ?? '-')
}
export function composerKey(s:AgentSession) {
  return agentKey(s).replace(/^agent\//,'compose/')
}
// Only a complete, authenticated snapshot can prove that a run ended.
// Going offline, visiting a picker, or changing the fold never ends it.
export function reconcileAgents(terminals:MobileTerminal[]) {
  const {messages,preparing}=useBuffers.getState()
  const live=new Set(terminals.filter(t=>t.agent).map(agentKey))
  const ended=(key:string)=>key.startsWith('agent/') && !live.has(key.split('/').slice(0,5).join('/'))
  if (!Object.keys(messages).some(ended) && !Object.keys(preparing).some(ended)) return
  useBuffers.setState({
    messages:Object.fromEntries(Object.entries(messages).filter(([key])=>!ended(key))),
    preparing:Object.fromEntries(Object.entries(preparing).filter(([key])=>!ended(key)))
  })
}
// A sheet, a window resize or a temporary switch to another terminal can
// remount the composer. Own the pending action by session, not by component.
export async function composing(key:string,task:(current:()=>boolean)=>Promise<void>) {
  if (useBuffers.getState().preparing[key]) return
  const token=Symbol()
  useBuffers.setState(s=>({preparing:{...s.preparing,[key]:token}}))
  const current=()=>useBuffers.getState().preparing[key]===token
  try { await task(current) }
  finally {
    if (current()) {
      const preparing={...useBuffers.getState().preparing}
      delete preparing[key]
      useBuffers.setState({preparing})
    }
  }
}
export function clearPrepared(key:string,text:string,reference:string,attachment:string) {
  const previous=useBuffers.getState().messages
  const same=(field:string,value:string)=>(previous[key+field]??'')===value
  if (!same('',text) || !same('/reference',reference) || !same('/attachment',attachment)) return false
  const messages={...previous}
  for (const suffix of ['','/reference','/attachment','/filename','/format']) delete messages[key+suffix]
  useBuffers.setState({messages})
  return true
}
// Only an explicit navigation with a new reference seeds the composer.
// Re-render, remount, return from a diff or fold never reset its contents.
export function referenceAt(text:string,part:string) {
  return part ? ('\n'+text+'\n').indexOf('\n'+part+'\n') : -1
}
export function addReference(s: MobileTerminal, line: string, replace?:string) {
  const key=agentKey(s)+'/reference'
  const previous=useBuffers.getState().messages[key]??''
  if (replace) {
    const at=referenceAt(previous,replace)
    if (at>=0) {
      if (replace!==line) rememberText(key,previous.slice(0,at)+line+previous.slice(at+replace.length))
      return
    }
  }
  if (referenceAt(previous,line)>=0) return
  rememberText(key, previous ? previous+'\n'+line : line)
}
export function useText(key: string) {
  const value = useBuffers(s => s.messages[key] ?? '')
  return [value, (text: string) => rememberText(key, text)] as const
}
export function updateBuffer(key: string, patch: Partial<BufferState>) {
  const old = useBuffers.getState().all[key]
  if (old) useBuffers.setState(s => ({ all: { ...s.all, [key]: { ...old, ...patch } } }))
}
export function reconcile(old: BufferState | undefined, project: string, path: string, draft: string | undefined, file: Data['text'], force = false): BufferState {
  if (old && !force) {
    if (old.version===file.version) return old
    // A previous save may have succeeded on the Mac before the reply was
    // lost. Acknowledge only what is verifiably on disk, never later edits.
    const matched=old.submitted?.version===old.version && old.submitted.text===file.text
    if ((matched || file.text===old.text) && old.bom===file.bom && !old.merge) {
      return {...old,original:file.text,version:file.version,submitted:undefined}
    }
    if (old.original!==old.text || old.merge) return old
  }
  return {
    key: bufferKey(project, path, draft), project, path, draft, bom:file.bom, version: file.version, original: file.text,
    text: file.text, mode:old?.mode, scroll: old?.scroll ?? 0, line: old?.line ?? 1, column: old?.column ?? 1,
    ...(old ? movePosition(old,old.text,file.text) : {cursor:0}),
    revision: (old?.revision ?? 0) + 1, reading:old?.reading ?? bookmark()
  }
}
export function receiveFile(project: string, path: string, draft: string | undefined, file: Data['text'], force = false) {
  const key = bufferKey(project, path, draft)
  useBuffers.setState(s => {
    const next = reconcile(s.all[key], project, path, draft, file, force)
    if (next === s.all[key]) return s
    const {[key]:place,...places} = s.places
    // The positions are offsets in the text they were taken from.
    const back = s.all[key] || !place ? {} : place.version===file.version && place.bom===file.bom ? place : {mode:place.mode}
    return { places, all: { ...s.all, [key]: { ...next, ...back } } }
  })
}
// Only for a file with nothing to save.
export function putAway(key: string) {
  const file = useBuffers.getState().all[key]
  if (!file || file.text!==file.original || file.merge || file.submitted) return
  const {text,original,undo,submitted,merge,revision,...place} = file
  closeBuffer(key)
  useBuffers.setState(s => ({ places: Object.fromEntries([...Object.entries(s.places).filter(([k])=>k!==key),[key,place]].slice(-200)) }))
}
export function closeBuffer(key: string) {
  const all = { ...useBuffers.getState().all }
  delete all[key]
  useBuffers.setState({ all })
}
export function pendingDestination(project:string,path:string) {
  // APFS can identify two spellings as the same file. Protect pending
  // mobile work in either spelling until it is explicitly resolved.
  const folded=(p:string)=>p.normalize('NFD').toLowerCase()
  return Object.values(useBuffers.getState().all).some(b=>b.project===project && !b.draft &&
    folded(b.path)===folded(path) && (b.text!==b.original || !!b.merge || !!b.submitted))
}
export function migrateBuffers(moves: ReadonlyMap<string,string>) {
  const {key, records} = projectKeys(moves)
  const file = <T extends Place>(value:T) => ({...value, project:key(value.project), key:key(value.key)})
  useBuffers.setState(s => ({
    all: records(s.all,file), places: records(s.places,file), messages: records(s.messages),
    // A prepared action is bound to the identity it was reviewed under.
    preparing: Object.fromEntries(Object.entries(s.preparing).filter(([k]) => key(k) === k))
  }))
}
export function restrictBuffers(projects: Scope[]) {
  const visible=(file:Pick<BufferState,'project'>)=>projects.some(p=>p.id===file.project && p.grants.includes('files'))
  const lost=Object.values(useBuffers.getState().all).filter(file=>!visible(file) && (file.text!==file.original || file.merge)).length
  useBuffers.setState(s => ({
    preparing: Object.fromEntries(Object.entries(s.preparing).filter(([key]) =>
      projects.some(p => p.id===key.split('/')[1] && p.grants.includes('agents') && p.grants.includes('output')))),
    all: Object.fromEntries(Object.entries(s.all).filter(([, file])=>visible(file))),
    places: Object.fromEntries(Object.entries(s.places).filter(([, file])=>visible(file))),
    messages: Object.fromEntries(Object.entries(s.messages).filter(([key]) => {
      const agent=key.startsWith('agent/')
      const project=key.split('/')[agent?1:0]
      const row=projects.find(p=>p.id===project)
      if (!row?.grants.includes('status')) return false
      if (!agent) return !(key.startsWith(project+'/pr/') || key.startsWith(project+'/private/')) || row.grants.includes('files')
      if (!row.grants.includes('output') || !row.grants.includes('agents')) return false
      if (key.includes('/answer/')) return row.grants.includes('terminal')
      if (/\/(attachment|filename|format)$/.test(key)) return row.grants.includes('files') && row.grants.includes('edit')
      return !key.endsWith('/reference') || row.grants.includes('files')
    }))
  }))
  return lost
}
