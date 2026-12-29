// Numeric positions only. The actual text lives in xterm and is replayed
// from the authorized Mac by UTF-16 offset, never stored in app preferences.
export interface Reading {
  offset: number
  behind: number
  row: number
  col: number
  cols: number
  rows: number
}
export function reading(v:unknown):Reading|undefined {
  if (!v || typeof v!=='object') return
  const {offset,behind,row,col,cols,rows}=v as Reading
  if (![offset,behind,row,col,cols,rows].every(n=>Number.isFinite(n) && n>=0) ||
    ![offset,behind,cols,rows].every(n=>Number.isSafeInteger(n)) || !rows || cols<2 || cols>500 || rows>300 || row>rows || col>cols) return
  return {offset,behind,row,col,cols,rows}
}
export function bookmarkKey(project:string,id:string,startedAt:number) {
  return 'terminal/'+project+'/'+id+'/'+startedAt
}
// xterm scrolls the Mac's grid to the matching row. The phone can see
// just a portion of that grid. Reveal the start even for a wrapped match.
export function revealAxis(offset:number,viewport:number,start:number,extent:number) {
  const margin=Math.min(12,viewport*.1)
  if (start>=offset+margin && start+extent<=offset+viewport-margin) return offset
  const before=Math.max(margin,(viewport-extent)/2)
  return Math.max(0,start-before)
}
// Geist Mono cells are about .6 em. Reserve the WebView's padding and
// a small margin for renderer rounding. Very large grids remain pannable.
export function terminalFit(width:number,columns:number,font:number) {
  const space=Math.max(0,width-22)
  return {
    local:Math.max(4,Math.min(font,Math.floor(10*space/(.63*columns))/10)),
    shared:Math.max(20,Math.min(columns,Math.floor(space/(.63*font))))
  }
}
// After changing the font, the scrollable container can retain the *old*
// size for one frame. Clamp to the new grid rather than its scrollHeight.
export function gridOffset(offset:number,oldCell:number,newCell:number,count:number,viewport:number) {
  if (!oldCell || !newCell || !viewport) return 0
  const max=Math.max(0,count*newCell+16-viewport)
  return Math.min(max,Math.max(0,offset/oldCell*newCell))
}
// Split the replay at the last output actually rendered. Later output may
// contain arbitrary control sequences and cannot be counted as line breaks.
export function splitAt(text:string,end:number,point?:Reading):[string,Reading?,string?] {
  if (!point || point.offset>end || point.offset<=end-text.length) return [text]
  const at=text.length-(end-point.offset)
  return [text.slice(0,at),point,text.slice(at)]
}
