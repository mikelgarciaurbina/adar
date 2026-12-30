import { remapSelection } from '@adar/core'
import type { Target, Workspace } from '@adar/mobile-protocol'
import { atLine, diffRows, keyFor, lineSelection, selectionFor, type Cell, type Diff, type Line, type Selection } from './diffModel'

type Side='LEFT'|'RIGHT'
export type Fragment={line:number;startLine?:number;side:Side;quote?:string[];version?:string}
export type Place={oldLine:number|null;newLine:number|null;content:string}
export type Location={line:number;content:string;current?:boolean}

export function visiblePlace(place:Place,rows:ReturnType<typeof diffRows>['rows']) {
  for (const row of rows) {
    if (row.type!=='code') continue
    for (const cell of [row.left,row.right]) {
      if (!cell) continue
      const {oldLine,newLine,content}=cell.line
      if (content===place.content && oldLine===place.oldLine && newLine===place.newLine) return cell.key
    }
  }
}

export function noteStillHere(diff:Diff,note:Fragment) {
  if (note.version && note.version!==diff.version) return false
  const side=note.side==='LEFT'?'oldLine':'newLine'
  const start=note.startLine??note.line
  if (note.quote && note.quote.length!==note.line-start+1) return false
  for (const hunk of diff.hunks) {
    let count=0
    for (const line of hunk.lines) {
      const n=line[side]
      if (n==null || n<start || n>note.line) continue
      if (n!==start+count || note.quote && note.quote[count]!==line.content) return false
      count++
    }
    if (count) return count===note.line-start+1
  }
  return false
}

// A deletion has no position on the new side. Prefer the next surviving
// line in the same hunk, then the previous one. Never reuse its old number.
export function editorLocation(diff:Diff,target:Target,cell?:Cell):Location|undefined {
  if (!cell || diff.status==='deleted') return
  const lines=diff.hunks[cell.hunk]?.lines
  const usable=(l?:Line)=>l?.newLine!=null
  const next=usable(cell.line)?cell.line:
    lines?.slice(cell.index+1).find(usable)??lines?.slice(0,cell.index).reverse().find(usable)
  if (next?.newLine==null) return
  return {line:next.newLine,content:next.content,current:target.kind==='unstaged'}
}

// Only a unique match can move an old line number across revisions.
// An ambiguous or missing quote opens the file with an explanation.
export function relocate(text:string,location:Location) {
  const {line,content,current}=location
  if (!current && !content.trim()) return
  const rows=text.split(/\r?\n/)
  if (current && rows[line-1]===content) return line
  if (!content.trim()) return
  const at=rows.indexOf(content)
  return at>=0 && rows.lastIndexOf(content)===at ? at+1 : undefined
}

// More or fewer lines around the same change. The marked line keeps its own
// number, and one that a link asked for may only come into view now.
export type Asked={line:number;side?:Side}
export type Kept={from:Diff;top?:Place;line?:Asked;hidden?:boolean}
export const askedFor=({oldLine,newLine}:ReadingPoint):Asked=>newLine!=null?{line:newLine,side:'RIGHT'}:{line:oldLine??0,side:'LEFT'}
export function keepPlace({from,top,line,hidden}:Kept,to:Diff,rows:ReturnType<typeof diffRows>['rows']) {
  const same=sameChange(from,to)
  const marked=line && same ? atLine(rows,line.line,line.side) : undefined
  return {marked,top:hidden && marked ? marked.key : top && visiblePlace(top,rows) || marked?.key,
    asked:same && !marked ? line : undefined,changed:!!line && !same}
}

function edited(diff:Diff) {
  return diff.hunks.flatMap(h=>h.lines.filter(l=>l.type!=='context'))
}
function sameChange(from:Diff,to:Diff) {
  if (from.path!==to.path || from.status!==to.status ||
    from.oldPath!==to.oldPath || from.oldMode!==to.oldMode || from.newMode!==to.newMode ||
    to.tooLarge || to.binary || to.encodingLossy) return false
  const a=edited(from),b=edited(to)
  return a.length===b.length && !a.some((l,i)=>l.type!==b[i].type || l.content!==b[i].content ||
    l.oldLine!==b[i].oldLine || l.newLine!==b[i].newLine || l.crlf!==b[i].crlf || l.noNewline!==b[i].noNewline)
}
export function resizeSelection(from:Diff,to:Diff,saved:Selection,stable:boolean):Selection|undefined {
  if (!stable || from.version!==saved.version || !sameChange(from,to)) return
  const {picked}=selectionFor(saved,from.version)
  const before=lineSelection(diffRows(from,false).changes,picked)
  const {selection,complete}=remapSelection(from,before,to)
  if (!complete) return
  const next:Selection['picked']={}
  for (const {hunkIndex,lineIndexes} of selection)
    for (const i of lineIndexes??[]) next[keyFor(hunkIndex,i)]=true
  if (Object.keys(next).length!==Object.values(picked).filter(Boolean).length) return
  return {version:to.version,picked:next}
}

export function liveEntries(entries:Target[]|undefined,target:Target,status?:Pick<Workspace['status'],'staged'|'unstaged'>) {
  if (!entries || !status || target.kind!=='unstaged' && target.kind!=='staged') return entries
  const staged=new Set(status.staged.map(f=>f.path))
  const unstaged=new Set(status.unstaged.map(f=>f.path))
  return entries.filter(e=>(e.path===target.path && e.kind===target.kind) ||
    (e.kind==='staged'?staged.has(e.path):e.kind==='unstaged' && unstaged.has(e.path)))
}
export function modeChange(diff:Diff) {
  return diff.oldMode && diff.newMode && diff.oldMode!==diff.newMode ?
    'Cambio de permisos · '+diff.oldMode+' → '+diff.newMode : ''
}

// These numbers are only for reading after a new revision. Never use a
// nearby line to carry a selection, a comment or a patch between versions.
export type ReadingPoint=Pick<Place,'oldLine'|'newLine'>
export function nearLine(point:ReadingPoint,rows:ReturnType<typeof diffRows>['rows']) {
  const side=point.newLine!=null?'newLine':'oldLine'
  const number=point[side]
  if (number==null) return
  let nearest:string|undefined
  let distance=Infinity
  for (const row of rows) {
    if (row.type!=='code') continue
    for (const cell of [row.left,row.right]) {
      const current=cell?.line[side]
      if (!cell || current==null) continue
      const gap=Math.abs(current-number)
      if (!gap) return cell.key
      if (gap<distance) {nearest=cell.key;distance=gap}
    }
  }
  return nearest
}
