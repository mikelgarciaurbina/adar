import type { Data, Workspace } from '@adar/mobile-protocol'
import { buildOutput, conflictSegments, detectEol, hasConflictMarkers, needsChooser,
  parseConflicts, restoreLineEndings, splitLines, type ChunkChoice, type Segment } from '@adar/core/conflicts'

type File=Data['conflicts']
export interface Decisions {
  index:number
  choices:(ChunkChoice|null)[]
  regions?:Record<number,string>
  manual?:string
  whole?:'ours'|'theirs'|'delete'
}
export type Cursor={start:number;end:number}
export type Resolution=Decisions & {
  base?:File
  operation?:string
  full?:boolean
  cursor?:Cursor
  undo?:Decisions[]
  redo?:Decisions[]
}
export const initial:Decisions = {index:0,choices:[]}
export const resolutionKey=(project:string,path:string)=>project+'/resolve/'+path
export const stepId=(w:Workspace)=>w.step?.instance??w.step?.version??JSON.stringify([w.state,w.head.branch,w.head.sha])

// The Mac may describe a side as "<short sha> <subject>". Keep that
// identifier once, even when Git chose a different abbreviation length.
export function sideTitle(label:string,sha?:string|null) {
  const prefix=label.match(/^([0-9a-f]{4,64})\s+(.+)$/i)
  return prefix && sha?.startsWith(prefix[1]) ? prefix[2] : label
}

export function resolutionState(w:Workspace,file:File,saved?:Resolution) {
  // A new server version never makes an earlier draft invisible or
  // authorizes saving it. The user must reload it explicitly.
  const base=saved?.base??file
  const operation=saved?.operation??stepId(w)
  const stale=file.version!==base.version || operation!==stepId(w)
  return {base,operation,stale}
}

export function decisions({index,choices,regions,manual,whole}:Decisions):Decisions {
  return {index,choices,regions,manual,whole}
}

export function selectVersion(state:Decisions,choice:ChunkChoice) {
  const {choices,index,regions}=state
  const next=choices.slice()
  next[index]=choice
  const edits={...regions}
  delete edits[index]
  return {choices:next,index,regions:edits}
}
export const forInput=(value:string)=>value.replace(/\r\n/g,'\n')

export function parseFile(file:File) {
  const source=file.merged??''
  const segments=parseConflicts(source,file.markerSize)
  return {segments,chunks:conflictSegments(segments),eol:detectEol(source)}
}

// Manual edits are scoped to one region until the user edits the complete
// result. Only the output has the original line endings, never TextInput.
export function preview(file:File,state:Decisions,parsed=parseFile(file)) {
  const {segments,chunks,eol}=parsed
  const {index,choices,whole:side,manual,regions}=state
  const choiceOnly=needsChooser(file.kind,file.binary) || file.merged===null
  const part=(i:number)=>buildOutput([chunks[i]],choices,eol)
  const block=(i:number)=>{
    const reference=part(i)
    const value=regions?.[i]
    return value!=null?restoreLineEndings(value,reference,eol):reference
  }
  const edited=segments.map((seg):Segment=>seg.type==='conflict' && regions?.[seg.index]!=null ?
    {type:'common',lines:splitLines(block(seg.index))}:seg)
  const generated=buildOutput(edited,choices,eol)
  const text=side ? (side==='delete'?null:file[side]) :
    manual!=null ? restoreLineEndings(manual,generated,eol) : generated
  const pending=side || manual!=null ? [] : chunks.filter(c=>{
    const edit=regions?.[c.index]
    return edit==null ? choices[c.index]==null : hasConflictMarkers(edit,file.markerSize)
  })
  const markers=!side && !file.binary && text!=null && hasConflictMarkers(text,file.markerSize)
  const valid=!file.symlink && !pending.length && !markers && (side || (!choiceOnly && text!=null))
  const region=chunks[index] && !side && manual==null ? forInput(block(index)) : undefined
  let first=1
  if (region!=null) {
    for (const seg of segments) {
      if (seg.type==='conflict' && seg.index===index) break
      first+=seg.type==='common'?seg.lines.length:splitLines(block(seg.index)).length
    }
  }
  return {text,valid:!!valid,choiceOnly,chunks,pending,markers,region,first}
}

export type ConflictLog={step:string;seen:string[];local:string[]}
export function observedFiles(w:Workspace,previous?:ConflictLog,local?:string):ConflictLog|undefined {
  if (!w.step) return
  const step=stepId(w)
  const current=previous?.step===step?previous:undefined
  const paths=w.status.conflicted.map(c=>c.path)
  const seen=new Set(current?.seen)
  paths.forEach(file=>seen.add(file))
  const resolved=new Set(current?.local)
  if (local) { seen.add(local);resolved.add(local) }
  else paths.forEach(file=>resolved.delete(file))
  return {step,seen:[...seen],local:[...resolved]}
}
