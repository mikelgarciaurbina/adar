import type { Data, Workspace, Query } from '@adar/mobile-protocol'
import { extendGraph, type GraphPage, type Edge } from '@adar/git-graph'
import { buildDisplayRows, looseCommits, type DisplayRow, type CommitRow } from '@adar/git-graph/display'
import { groupColorVariants, hexToHsv, normalizeHexColor } from '@shared/groupColor'
import type { CustomGroupColor } from '@shared/types'
import { hue, night, type Theme } from '../theme/palette'
import type { Commit, Ref } from './git'

export type Log = Extract<Query,{kind:'log'}>
export type LogMode = NonNullable<Log['search']>['mode']
export const modes:Record<LogMode,string> = {
  all:'Mensaje, autor o SHA', message:'Mensaje', author:'Autor', sha:'SHA', path:'Archivo', content:'Código cambiado'
}
export const chunk = 10

export function historyPages(pages: Data['log'][]) {
  // Adjacent pages can overlap if a ref moves while git is reading.
  const seen = new Set<string>()
  const rows:Commit[] = []
  for (const page of pages) for (const c of page.commits) {
    if (!seen.has(c.sha)) {
      rows.push(c)
      seen.add(c.sha)
    }
  }
  return rows
}

export function tips(w:Workspace) {
  const map = new Map<string,Ref[]>()
  function add(r:Ref) {
    if (r.isSymbolic) return
    const list = map.get(r.sha)
    if (!list) map.set(r.sha,[r])
    else if (r.isHead) list.unshift(r)
    else list.push(r)
  }
  for (const r of w.refs.branches) add(r)
  for (const r of w.refs.remotes) add(r)
  for (const r of w.refs.tags) add(r)
  for (const wt of w.refs.worktreeHeads ?? []) {
    add({ sha:wt.sha, type:'branch', name:'HEAD · ' + wt.name,fullName:'',worktree:wt.path })
  }
  if (w.head.detached && w.head.sha) add({ sha:w.head.sha,type:'branch',name:'HEAD',fullName:'',isHead:true })
  return map
}
// The lane of the palette with the project's colour, -1 if it has none. A
// custom colour counts as a lane's when nobody could tell the two apart.
function laneOf(t:Theme,code?:string) {
  const custom=normalizeHexColor(code)
  if (!custom) {
    const named=t.hues.indexOf(hue(t,code))
    return named<t.lanes.length ? named : -1
  }
  const a=hexToHsv(custom)
  return a.s<.2 ? -1 : night.lanes.findIndex(lane=>{
    const d=Math.abs(a.h-hexToHsv(lane as CustomGroupColor).h)
    return Math.min(d,360-d)<=10
  })
}
// The current branch is drawn in the project's colour, and the lane which
// had that colour takes the current branch's, as the desktop does. Lines and
// nodes use `lanes`, words `inks`. Unknown while HEAD is not in the list.
export function laneColours(t:Theme,code?:string,head?:number) {
  const lanes=[...t.lanes],inks=t.hues.slice(0,lanes.length)
  if (head===undefined || head<0) return {lanes,inks}
  const own=head%lanes.length,taken=laneOf(t,code),custom=normalizeHexColor(code)
  if (taken>=0) { lanes[taken]=t.lanes[own];inks[taken]=t.hues[own] }
  inks[own]=hue(t,code)
  lanes[own]=!custom && taken>=0 ? t.lanes[taken] : custom && !t.dark ? groupColorVariants(custom).day : inks[own]
  return {lanes,inks}
}
// Branch lists take each colour from the graph which is already loaded.
export function tipColours(commits:Commit[],w:Workspace) {
  const {rows}=extendGraph(commits)
  const tips=new Set([w.head.sha,...w.refs.branches.map(r=>r.sha),...w.refs.remotes.map(r=>r.sha),...w.refs.tags.map(r=>r.sha)])
  const colours=new Map<string,number>()
  commits.forEach((c,i)=>{ if (tips.has(c.sha)) colours.set(c.sha,rows[i].color) })
  return colours
}
// Leave enough room for both the selected lane and the commit subject.
// A narrow graph should still identify the checked-out branch without a tap.
export function graphSize(maxLanes:number,width:number,zoom:boolean,limit:number) {
  const step = zoom ? 17 : 20
  const count = Math.max(1,Math.min(maxLanes,zoom ? 20 : limit,Math.floor((width * (zoom ? .6:.35)-12)/step)))
  return {count,step,left:32+step*(count-1)}
}

// On a wide pane share the line with the subject only when both the
// complete reference group and a useful part of the subject will fit.
export function inlineLabel(available:number,scale:number,ref:Ref|undefined,extraRefs:number,stash:boolean) {
  if (!Number.isFinite(available) || !ref && !stash) return false
  const label=ref?ref.name.length*7.7+18+(ref.type==='branch'?0:17)+(extraRefs?31+String(extraRefs).length*8:0):49
  return available/scale>=Math.max(300,label+244)
}

export function referenceText(name:string,columns:number) {
  if (name.length<=columns) return name
  const slash = name.lastIndexOf('/',columns-1)
  if (slash>0 && name.length-slash-1<=columns) return name.slice(0,slash+1)+'\n'+name.slice(slash+1)
  return name
}

// On returning to a multi-pane graph, preserve a visible selection at its
// original position. A commit opened from another view may be off screen.
export function revealCommit(top:number,height:number,y:number,rowHeight:number) {
  if (height<=0 || (y>=top && y+rowHeight<=top+height)) return
  return Math.max(0,y-Math.max(0,(height-rowHeight)/2))
}

export function authorBadge(name:string) {
  const words=name.trim().split(/\s+/u)
  let seed=0
  for (const x of name) seed=(seed*31+x.codePointAt(0)!)>>>0
  const letters=words.slice(0,2).map(s=>Array.from(s)[0]??'').join('').toLocaleUpperCase('es')
  return {letters,colour:seed%6}
}

export function graphDescription(row:DisplayRow,rows:DisplayRow[],indices:Map<string,number>,subject:string) {
  if (row.kind==='wip') return subject
  function parent(id:string) {
    const r=rows[indices.get(id) ?? -1]
    return r?.kind==='commit'?r.commit.subject:id.slice(0,8)
  }
  if (row.kind==='stash') return 'Stash · '+subject+' · Base '+parent(row.stash.baseSha)
  const parents=row.commit.parents.map(parent)
  if (!parents.length) return 'Commit inicial · '+subject
  if (parents.length===1) return 'Commit · '+subject+' · Padre '+parents[0]
  return [subject,'Merge de '+parents.length+' padres',...parents].join(' · ')
}

export function referenceDescription(refs:Ref[]) {
  return refs.map(r=>{
    const type=r.type==='tag'?'Tag':r.type==='remote'?'Rama remota':r.worktree?'Worktree':r.isHead?'Rama actual':'Rama'
    return r.fullName ? type+' '+r.name : r.name
  }).join(', ')
}

export interface GraphBlock {
  offset:number
  height:number
  cells: { y:number; height:number; item:DisplayRow; refs:Ref[]; label?:string; inline:boolean }[]
}
interface PageCache {
  commits:Commit[]; w:Workspace; scale:number; search:boolean; filtered:boolean; available:number
  blocks:GraphBlock[]; layout:GraphPage; cache:WeakMap<GraphPage['rows'][number],CommitRow>
}
export function graphModel(commits:Commit[],w:Workspace,scale:number,filtered:boolean,search:boolean,prior?:PageCache,view?:{width:number;zoom:boolean;limit:number}) {
  const indices = tips(w)
  const loose = looseCommits(commits,w.refs)
  // Matching rows in a search need not have an edge between them.
  const previous = prior?.w===w && prior.search===search && prior.filtered===filtered && prior.commits.length<=commits.length &&
    prior.commits.every((c,i)=>c===commits[i]) ? prior : undefined
  const rest = previous ? commits.slice(previous.commits.length) : commits
  const cache = previous?.cache ?? new WeakMap<GraphPage['rows'][number],CommitRow>()
  const layout = extendGraph(search ? rest.map(c => ({sha:c.sha,parents:[]})) : rest,loose,previous?.layout)
  const changes = new Set([...w.status.staged,...w.status.unstaged,...w.status.conflicted].map(f => f.path)).size
  const model = buildDisplayRows({ layout, commits, cache, headSha:w.head.sha, showWip:changes > 0 && !filtered,
    stashes:search ? [] : w.refs.stashes })
  const available = view ? Math.floor(view.width - graphSize(model.maxLanes,view.width,view.zoom,view.limit).left) : Infinity
  const blocks:GraphBlock[] = []
  let top = 0
  for (let i=0;i<model.rows.length;i+=chunk) {
    const reusable = previous?.blocks[i/chunk]
    if (reusable && previous?.scale===scale && previous.available===available && reusable.cells.length===chunk && reusable.offset===top &&
      reusable.cells.every((cell,j)=>cell.item===model.rows[i+j])) {
      blocks.push(reusable)
      top+=reusable.height
      continue
    }
    const block:GraphBlock = { offset:top,height:0,cells:[] }
    for (const item of model.rows.slice(i,i+chunk)) {
      const refs = indices.get(item.key) ?? []
      const ref=refs[0]
      const space=available-39-(refs.length>1?34*scale:0)-(ref?.type==='remote'||ref?.type==='tag'?17:0)
      const cols=Math.max(4,Math.floor(space/(7.6*scale)))
      const label=ref && referenceText(ref.name,cols)
      const extra=ref && ref.name.length>cols ? 18 : 0
      const inline=inlineLabel(available,scale,ref,refs.length-1,item.kind==='stash')
      const h = Math.ceil(Math.max(48,(!inline && (ref || item.kind==='stash') ? 68+extra : 48) * scale))
      block.cells.push({item,y:block.height,height:h,refs,label,inline})
      top += h
      block.height += h
    }
    blocks.push(block)
  }
  function offset(key:string) {
    const i = model.index.get(key)
    if (i == null) return
    const b = blocks[Math.floor(i/chunk)]
    return b.offset + b.cells[i%chunk].y
  }
  function reveal(key:string,at:number,height:number) {
    const i=model.index.get(key)
    if (i==null) return
    const block=blocks[Math.floor(i/chunk)]
    const cell=block.cells[i%chunk]
    return revealCommit(at,height,block.offset+cell.y,cell.height)
  }
  function anchor(y:number) {
    let low = 0, high = blocks.length-1
    while (low < high) {
      const mid = Math.floor((low + high + 1)/2)
      if (blocks[mid].offset > y) high = mid-1
      else low = mid
    }
    const b = blocks[low]
    const cell = b?.cells.find(c => b.offset+c.y+c.height > y)
    return cell && {key:cell.item.key, inset:y-b.offset-cell.y}
  }
  const page:PageCache = {commits,w,scale,search,filtered,layout,blocks,cache,available}
  return { ...model, loose, changes, blocks, offset, anchor, reveal, page }
}

export function linePath(edge:Edge, y:number, h:number, x:(lane:number)=>number) {
  const a = x(edge.from), b = x(edge.to)
  const top = y + (edge.type === 'out' ? h/2 : 0)
  const end = y + (edge.type === 'in' ? h/2 : h)
  if (a === b) return `M${a} ${top} V${end}`
  const r = Math.min(12,Math.abs(a-b)/2,h/4)
  const dir = a<b ? 1 : -1
  const m = (end+top)/2
  return `M${a} ${top} V${m-r} Q${a} ${m} ${a+dir*r} ${m} H${b-dir*r} Q${b} ${m} ${b} ${m+r} V${end}`
}
