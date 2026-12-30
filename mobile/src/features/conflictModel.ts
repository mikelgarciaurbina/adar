import type { Data, Workspace } from '@adar/mobile-protocol'
import { buildOutput, conflictSegments, detectEol, hasConflictMarkers, needsChooser,
  parseConflicts, restoreLineEndings, sideText, splitLines, stripEol, type ChunkChoice, type Segment, type Side } from '@adar/core/conflicts'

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
  /** Written by hand now, in place of reading it. */
  writing?:boolean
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

// The text one region leaves in the file.
function regionText({chunks,eol}:ReturnType<typeof parseFile>,{choices,regions}:Decisions,i:number) {
  const reference=buildOutput([chunks[i]],choices,eol)
  const value=regions?.[i]
  return value!=null?restoreLineEndings(value,reference,eol):reference
}

// Manual edits are scoped to one region until the user edits the complete
// result. Only the output has the original line endings, never TextInput.
export function preview(file:File,state:Decisions,parsed=parseFile(file)) {
  const {segments,chunks,eol}=parsed
  const {index,choices,whole:side,manual,regions}=state
  const choiceOnly=needsChooser(file.kind,file.binary) || file.merged===null
  const block=(i:number)=>regionText(parsed,state,i)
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

// What is drawn of a version or of the result, line by line. A part nobody has
// decided is one row that says so. Git's own marks never reach the screen.
export interface ReadRow {
  text:string
  line?:number
  chunk?:number
  open?:boolean
  /** The region leaves nothing here. */
  empty?:boolean
}
const numbered=(text:string):ReadRow[]=>splitLines(text).map((line,i)=>({text:stripEol(line),line:i+1}))
export function sideRows(file:File,{segments,chunks,eol}:ReturnType<typeof parseFile>,side:Side,region?:number):ReadRow[] {
  const whole=file[side]??''
  // Lines away from the conflicts can have been edited in the working copy.
  // The whole version is the one that would be written.
  if (!chunks.length || region==null && sideText(segments,side,eol)!==whole) return numbered(whole)
  const rows:ReadRow[]=[]
  let line=1
  for (const seg of segments) {
    const chunk=seg.type==='conflict'?seg.index:undefined
    const lines=seg.type==='conflict'?seg[side]:seg.lines
    if (region==null || chunk===region) {
      lines.forEach((text,i)=>rows.push({text:stripEol(text),line:line+i,chunk}))
      if (!lines.length && chunk!=null) rows.push({text:'',chunk,empty:true})
    }
    line+=lines.length
  }
  return rows
}
export function resultRows(file:File,state:Decisions,parsed=parseFile(file),region?:number):ReadRow[] {
  const {whole,manual,choices,regions}=state
  if (whole) return whole==='delete'?[]:numbered(file[whole]??'')
  if (manual!=null) return numbered(manual)
  const rows:ReadRow[]=[]
  // Below a part without a decision nobody knows the number of a line yet.
  let line:number|undefined=1
  function add(lines:string[],chunk?:number) {
    for (const text of lines) {
      rows.push({text:stripEol(text),line,chunk})
      if (line!=null) line++
    }
  }
  for (const seg of parsed.segments) {
    if (seg.type==='common') {add(seg.lines);continue}
    const chunk=seg.index
    if (regions?.[chunk]==null && choices[chunk]==null) {
      rows.push({text:'',chunk,line,open:true})
      line=undefined
      continue
    }
    const lines=splitLines(regionText(parsed,state,chunk))
    if (lines.length) add(lines,chunk)
    else rows.push({text:'',chunk,empty:true})
  }
  if (region==null) return rows
  // The region, with the two lines on each side of it.
  let start=rows.findIndex(r=>r.chunk===region), end=start
  while (rows[end]?.chunk===region) end++
  for (let i=0;i<2 && start>0 && rows[start-1].chunk==null;i++) start--
  for (let i=0;i<2 && end<rows.length && rows[end].chunk==null;i++) end++
  return rows.slice(start,end)
}

// Long runs are folded to what is around the conflicts, and always say how
// many lines are left. "shown" has what was unfolded at the start of a run.
export type Folded=ReadRow | {fold:number;hidden:number}
export function foldRows(rows:ReadRow[],shown:Record<number,number>={}):Folded[] {
  const result:Folded[]=[]
  for (let start=0;start<rows.length;) {
    let end=start+1
    while (end<rows.length && rows[end].chunk===rows[start].chunk) end++
    const near=rows[start].chunk==null && (start>0 || end<rows.length)
    const head=(near?start?3:0:150)+(shown[start]??0), tail=near && end<rows.length?3:0
    const hidden=end-start-head-tail
    if (hidden>8) result.push(...rows.slice(start,start+head),{fold:start,hidden},...rows.slice(end-tail,end))
    else result.push(...rows.slice(start,end))
    start=end
  }
  return result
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
