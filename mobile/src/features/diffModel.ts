import type { Data, Target } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'

export type Diff = Data['diff']
export type Line = Diff['hunks'][number]['lines'][number]
export type Selected = Record<string,boolean>
export interface Cell { line:Line; key:string; index:number; hunk:number; peer?:Line }
export type DiffRow = { type:'header'; hunk:number; key:string } | { type:'code'; key:string; left?:Cell; right?:Cell; hunk:number }
export const keyFor = (h:number,i:number) => h + '.' + i
export function diffRows(diff:Diff,split:boolean) {
  const rows:DiffRow[] = []
  const changes:Cell[] = []
  const headers:number[] = []
  diff.hunks.forEach((hunk,h) => {
    headers.push(rows.length)
    rows.push({ type:'header', hunk:h, key:'h' + h })
    let deletions:Cell[] = []
    let additions:Cell[] = []
    function flush() {
      for (let i=0;i<Math.max(deletions.length,additions.length);i++) {
        const left = deletions[i],right = additions[i]
        if (left && right) { left.peer = right.line; right.peer = left.line }
        if (split) rows.push({type:'code',key:(left || right).key,left,right,hunk:h})
      }
      if (!split) {
        for (const left of deletions) rows.push({type:'code',key:left.key,left,hunk:h})
        for (const right of additions) rows.push({type:'code',key:right.key,right,hunk:h})
      }
      deletions = [];additions = []
    }
    hunk.lines.forEach((line,i) => {
      const cell = { line, key:keyFor(h,i), index:i, hunk:h }
      if (line.type === 'context') {
        flush()
        rows.push({type:'code',key:cell.key,left:cell,right:split ? cell : undefined,hunk:h})
      } else {
        changes.push(cell)
        if (line.type === 'del') {
          if (additions.length) flush()
          deletions.push(cell)
        } else additions.push(cell)
      }
    })
    flush()
  })
  return { rows,changes,headers }
}

export function lineSelection(lines:Cell[],selected:Selected) {
  const groups = new Map<number,number[]>()
  for (const c of lines) if (selected[c.key]) {
    const ids = groups.get(c.hunk) ?? []
    ids.push(c.index)
    groups.set(c.hunk,ids)
  }
  return Array.from(groups,([hunkIndex,lineIndexes]) => ({hunkIndex,lineIndexes}))
}
const numberOf=(cell:Cell)=>cell.line.newLine??cell.line.oldLine
export function selectionRange(cells:Cell[]) {
  const first=cells[0]
  if (!first) return
  const start=numberOf(first)
  if (start==null || !cells.every((c,i)=>c.hunk===first.hunk && c.line.type===first.line.type && numberOf(c)===start+i)) return
  return cells.length===1 ? String(start) : start+'–'+(start+cells.length-1)
}
// Scope the typed range to one side of one hunk. A context line or gap is
// never silently skipped, even when both endpoints identify real edits.
export function rangeSelection(cells:Cell[],hunk:number,side:'add'|'del',input:string):Selected|undefined {
  const m=input.trim().match(/^([1-9]\d{0,8})(?:\s*[-–—]\s*([1-9]\d{0,8}))?$/)
  if (!m) return
  const start=Number(m[1]),end=Number(m[2]??m[1])
  const rows=cells.filter(c=>c.hunk===hunk && c.line.type===side && (numberOf(c)??0)>=start && (numberOf(c)??0)<=end)
  if (!rows.length || rows.length!==end-start+1 || !selectionRange(rows)) return
  return Object.fromEntries(rows.map(c=>[c.key,true]))
}
export function neighbor(lines:Cell[],cell:Cell,first=false) {
  const i=lines.findIndex(c=>c.key===cell.key)
  const next=lines[i+(first?-1:1)]
  if (i<0 || !next || next.hunk!==cell.hunk || next.line.type!==cell.line.type || Math.abs(next.index-cell.index)!==1) return
  return next
}
export function extend(lines:Cell[],selected:Selected,direction:1|-1,first=false) {
  const cells=lines.filter(c=>selected[c.key])
  const edge=first?cells[0]:cells.at(-1)
  if (!edge) return selected
  const target=direction===1?neighbor(lines,edge,first):edge
  return target?{...selected,[target.key]:direction===1}:selected
}
export function sides(target:Target,head:string|null,parent?:string,untracked?:string) {
  switch (target.kind) {
    case 'staged': return {left:head,right:'INDEX'}
    case 'unstaged': return {left:'INDEX',right:'WORKTREE'}
    case 'compare': return {left:target.from,right:target.to}
    case 'commit': return {left:parent,right:target.sha}
    case 'stash': return untracked?{left:null,right:untracked}:{left:parent,right:target.sha}
  }
}
export function revision(label?:string|null) {
  return label === 'INDEX' ? 'Preparado' : label === 'WORKTREE' ? 'Carpeta' : label?.slice(0,8) ?? 'Sin archivo'
}

// In split mode an addition and a deletion may occupy the same row. The row
// key alone loses the right-hand line when switching back to a unified diff.
export function rowWithCell(rows: readonly DiffRow[], key:string) {
  return rows.findIndex(row=>row.key===key || (row.type==='code' && row.right?.key===key))
}
// No wrapping: before each code line there are hunk + 1 headers, and
// before a header hunk headers. This works even for an unmeasured line
// thousands of rows away from the render window.
export function diffLayout(rows:readonly DiffRow[],index:number,lineHeight:number,headerHeight:number) {
  const row=rows[index]
  if (!row) return {index,offset:0,length:0}
  const header=row.type==='header'
  const headers=row.hunk+(header?0:1)
  return {index,length:header?headerHeight:lineHeight,offset:headers*headerHeight+(index-headers)*lineHeight}
}

export function atLine(rows:readonly DiffRow[],line:number,side?:'LEFT'|'RIGHT') {
  // A replacement may have the same number on both sides. Prefer the
  // current file for an ordinary line link and never substitute sides when
  // following a review comment on a specific version.
  let removed:Cell|undefined
  for (const row of rows) {
    if (row.type==='header') continue
    if (side!=='LEFT') {
      if (row.right?.line.newLine===line) return row.right
      if (row.left?.line.newLine===line) return row.left
    }
    if (side!=='RIGHT' && row.left?.line.oldLine===line) {
      if (side==='LEFT') return row.left
      if (row.left.line.type==='del') removed=row.left
    }
  }
  return removed
}
export function readingLine(visible: readonly DiffRow[], marked?:string) {
  if (marked && rowWithCell(visible,marked)>=0) return marked
  return visible[0]?.key
}

export type Selection = {version:string; picked:Selected; context?:number}
export function selectionFor(selection:Selection|undefined,version:string,context=selection?.context??3) {
  // Indices belong to a specific hunk layout. A context change must
  // explicitly remap every selected line, even with an unchanged version.
  const valid=selection?.version===version && (selection.context??3)===context
  const lost=!!selection && !valid && Object.values(selection.picked).some(Boolean)
  const picked=valid ? selection.picked : {}
  return {lost, picked}
}
export function discardMessage(path:string,status:string,count=0) {
  return path+'\n'+(count ? (count===1?'Se perderá ':'Se perderán ')+pluralize(count,'línea seleccionada','líneas seleccionadas')+'.' :
    status==='untracked' ? 'Se borrará el archivo sin seguimiento en el Mac.' :
    'Perderás los cambios sin preparar en el Mac. Se conservará lo preparado.')
}
