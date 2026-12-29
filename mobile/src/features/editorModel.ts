// Offsets in CodeMirror count one character per line break even when the file uses CRLF.
export type Endings = '\n' | '\r\n' | '\r' | 'mixed'
export function endings(text:string):Endings {
  let first:Endings|undefined
  for (const [eol] of text.matchAll(/\r\n?|\n/g)) {
    if (!first) first=eol as Endings
    else if (eol!==first) return 'mixed'
  }
  return first ?? '\n'
}
export const asLF=(text:string)=>text.replace(/\r\n?/g,'\n')
export function withEndings(text:string,eol:Endings) {
  return eol==='mixed'?text:asLF(text).replace(/\n/g,eol)
}

export interface Selection { ranges:{anchor:number;head:number}[]; main:number }
export interface EditorPosition {
  ranges?:Selection
  top?:number
  gap?:number
  left?:number
  undo?:string
}

// An external save invalidates the old undo stack. Keep the viewport and
// selections anchored to the common prefix/suffix instead of a pixel offset.
export function movePosition(old:EditorPosition & {cursor:number},from:string,to:string):EditorPosition & {cursor:number} {
  const a=asLF(from), b=asLF(to)
  let lo=0,right=a.length,end=b.length
  while(lo<right && lo<end && a.charCodeAt(lo)===b.charCodeAt(lo)) lo++
  while(right>lo && end>lo && a.charCodeAt(right-1)===b.charCodeAt(end-1)) {right--;end--}
  const move=(pos:number)=>pos>=right ? pos+end-right : Math.min(pos,end)
  return {
    cursor:move(old.cursor),left:old.left,gap:old.gap,top:old.top==null?undefined:move(old.top),
    ranges:old.ranges && {main:old.ranges.main,ranges:old.ranges.ranges.map(r=>({anchor:move(r.anchor),head:move(r.head)}))}
  }
}

// A message belongs to the single local document instance that produced it.
// Different files can start with revision 1. The native port can also reload
// while an earlier postMessage is still queued.
let instance=0
export function nextDocument() { return ++instance }
export interface EditorUpdate extends EditorPosition {
  revision:number;serial:number;cursor:number;scroll:number;line:number;column:number;selection:string;text?:string
}
export function accepts(next:EditorUpdate,revision:number,serial:number) {
  return next.revision===revision && [next.cursor,next.scroll,next.line,next.column].every(Number.isFinite) &&
    Number.isSafeInteger(next.serial) && next.serial>=serial && (next.serial===serial || typeof next.text==='string')
}
