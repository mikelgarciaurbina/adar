import type { Data, Workspace } from '@adar/mobile-protocol'
import { checkNewPath } from '@adar/core'
import { asLF, endings, withEndings } from './editorModel'

export function sensitive(path:string) {
  return /(^|\/)(?:\.env(?:\..*)?|\.netrc|\.npmrc|\.pypirc|\.aws|\.ssh|id_(?:rsa|ed25519|ecdsa)|.*(?:secret|credentials?|tokens?)\b.*|.*\.(?:pem|p12|pfx|key|keystore))(?:\/|$)/i.test(path)
}
export function localLink(source:string,link:string) {
  if (!link || /^([a-z][a-z0-9+.-]*:|\/\/|~|\\)/i.test(link)) return
  const hash=link.indexOf('#')
  let path=link.split(/[?#]/)[0]
  let anchor:string|undefined
  try {
    path=decodeURIComponent(path)
    if (hash>=0) anchor=decodeURIComponent(link.slice(hash+1))
  } catch { return }
  if (/^([a-z][a-z0-9+.-]*:|\/\/|~|\\)/i.test(path)) return
  if (!path) return
  const dirs=path.startsWith('/') ? [] : source.split('/').slice(0,-1)
  for(const name of path.split('/')) {
    if (!name || name==='.') continue
    if (name==='..') {
      if (!dirs.length) return
      dirs.pop()
    } else dirs.push(name)
  }
  path=dirs.join('/')
  if (checkNewPath(path)) return
  return { path,anchor }
}
export type FileKind='file'|'folder'|'repository'|'link'|'other'
export interface Node {
  path:string; name:string; level:number; kind:FileKind; ignored:boolean; lazy:boolean; children?:Map<string,Node>
  status?:string; open?:boolean
}
export function buildTree(data:Data['files'],status?:Workspace['status']) {
  const root = new Map<string,Node>()
  const byPath = new Map<string,Node>()
  function add(raw:string,kind:FileKind,ignored=false,lazy=false,change?:string) {
    const clean=raw.replace(/\/+$/,'')
    if (!clean || /(?:^|\/)\.git(?:\/|$)/i.test(clean)) return
    const names=clean.split('/')
    let children=root
    let path=''
    for (let i=0;i<names.length;i++) {
      const name=names[i]
      path=path?path+'/'+name:name
      const end=i===names.length-1
      let node=children.get(name)
      if (!node) {
        node={path,name,kind:end?kind:'folder',ignored:false,lazy:false,level:i}
        children.set(name,node)
        byPath.set(path,node)
      }
      if (end) {
        if (kind!=='file' || !node.children) node.kind=kind
        node.lazy ||= lazy
        node.ignored ||= ignored
        if (change) node.status=change
      } else {
        if (node.kind!=='folder') return
        if (change) node.status ||= change
        children=node.children ??= new Map()
      }
    }
  }
  for(const s of data.files) add(s,'file')
  for(const s of data.ignored) add(s,'file',true)
  for(const s of data.empty) add(s,'folder')
  for(const s of data.folders) add(s,'folder',true,true)
  for(const s of data.unread ?? []) add(s,'folder',false,true)
  for(const s of data.repositories) add(s,'repository')
  if (status) {
    for(const f of [...status.staged,...status.unstaged]) add(f.path,'file',false,false,f.status)
    for(const c of status.conflicted) add(c.path,'file',false,false,'conflicted')
  }
  return {root,byPath}
}
export const compareNodes=(a:Node,b:Node)=>Number(b.kind==='folder')-Number(a.kind==='folder') || a.name.localeCompare(b.name,'en',{numeric:true})
export function visibleTree(data:ReturnType<typeof buildTree>,at:string,expanded:Set<string>,needle:string) {
  const results:Node[]=[]
  if (needle) {
    for(const n of data.byPath.values()) if (n.path.toLowerCase().includes(needle)) results.push({...n,level:0})
    return results
  }
  const folder=data.byPath.get(at)
  function visit(list:Map<string,Node>,level:number) {
    for (const n of Array.from(list.values()).sort(compareNodes)) {
      const open=expanded.has(n.path)
      results.push({...n,level,open})
      if (open && n.children) visit(n.children,level+1)
    }
  }
  visit(folder?.children ?? (at?new Map():data.root),0)
  return results
}

// A conservative three-way merge. Changes to different spans are safe to
// combine. For overlap the editor makes the user resolve it before saving.
function span(original:string[],next:string[]) {
  let start=0,end=original.length,right=next.length
  while(start<end && start<right && original[start]===next[start]) start++
  while(end>start && right>start && original[end-1]===next[right-1]) {end--;right--}
  return {start,end,replacement:next.slice(start,right)}
}
// Keep newlines in the spans and avoid an unbounded line-by-line alignment
// on a phone. Equal-length edits can be split around untouched runs. For an
// insertion or deletion fall back to the entire span between matching ends.
type Edit={start:number;end:number;replacement:string[]}
function edits(base:string[],current:string[]):Edit[] {
  const part=span(base,current)
  if (base.length!==current.length) return [part]
  // A repeated separator (a blank line, "on", a closing brace) at
  // the same offset does not prove that the surrounding record remained
  // in place. Split only on unambiguous anchors in both versions.
  const counts=(lines:string[])=>{
    const found=new Map<string,number>()
    for(const line of lines) found.set(line,(found.get(line)??0)+1)
    return found
  }
  if (base.length>100_000) return [part]
  const before=counts(base),after=counts(current)
  const changes:Edit[]=[]
  let start=part.start,end=start,anchored=false
  const push=()=>{ if (end>start) changes.push({start,end,replacement:current.slice(start,end)}) }
  for(let i=part.start;i<part.end;i++) {
    if (base[i]===current[i]) {
      anchored ||= before.get(base[i])===1 && after.get(base[i])===1
      continue
    }
    if (anchored) {push();start=i;anchored=false}
    end=i+1
    if (changes.length>4096) return [part]
  }
  push()
  return changes
}

export function keepEndings(previous:string,text:string) {
  const prior=asLF(previous).split('\n'),lines=asLF(text).split('\n')
  const eol=previous.match(/\r\n?|\n/g)??[]
  const {start,end,replacement}=span(prior,lines)
  const offset=replacement.length-(end-start)
  const result:string[]=[]
  for(let i=0;i<lines.length;i++) {
    result.push(lines[i])
    if (i===lines.length-1) break
    const old=i>=start+replacement.length?i-offset:i<end?i:-1
    result.push(eol[old]??eol[Math.max(0,start-1)]??'\n')
  }
  return result.join('')
}

// Which line of a run of equal ones was removed or added cannot be told. When
// both sides did it to the same run it may be one change, not two.
function sameRun(lines:string[],first:Edit,next:Edit) {
  const removed=(e:Edit)=>lines.slice(e.start,e.end), added=(e:Edit)=>e.replacement
  if ([first,next].every(e=>e.replacement.length===1 && e.end-e.start===1)) return false
  return [removed,added].some(touched=>{
    const before=touched(first), then=touched(next)
    if (!then.length) return false
    const run=[...before,...lines.slice(first.end,next.start),then[0]]
    for(let step=1;step<=before.length;step++) {
      let at=before.length
      while(at<run.length && run[at]===run[at-step]) at++
      if (at===run.length) return true
    }
    return false
  })
}

function plan(original:string,local:string,remote:string,left='Your version',right='On the Mac') {
  if (local===remote || remote===original) return {text:local,conflict:false}
  if (local===original) return {text:remote,conflict:false}
  const split=(s:string)=>s.match(/[^\r\n]*(?:\r\n?|\n)|[^\r\n]+$/g) ?? []
  const lines=split(original)
  const changes=[
    ...edits(lines,split(local)).map(change=>({...change,ours:true})),
    ...edits(lines,split(remote)).map(change=>({...change,ours:false}))
  ].sort((a,b)=>a.start-b.start)
  let cursor=0,conflict=false
  const out:string[]=[]
  for(let i=0;i<changes.length;) {
    const first=changes[i++]
    const group=[first]
    const start=first.start
    let end=first.end,edge=first
    while(i<changes.length) {
      const next=changes[i]
      // Adjacent replacements are independent. Changing a boundary from
      // either side (insert/delete) requires a human decision.
      const independent=next.start===end && next.start>start &&
        edge.replacement.length && next.replacement.length && next.end>next.start
      if ((next.start>end || independent) && !(edge.ours!==next.ours && sameRun(lines,edge,next))) break
      group.push(next)
      if (next.end>end) {end=next.end;edge=next}
      i++
    }
    out.push(lines.slice(cursor,start).join(''))
    if (group.length===1) out.push(first.replacement.join(''))
    else {
      function apply(ours:boolean) {
        let at=start
        const part:string[]=[]
        for (const edit of group) {
          if (edit.ours!==ours) continue
          part.push(lines.slice(at,edit.start).join(''),edit.replacement.join(''))
          at=edit.end
        }
        part.push(lines.slice(at,end).join(''))
        return part.join('')
      }
      const a=apply(true),b=apply(false)
      if (a===b) out.push(a)
      else {
        conflict=true
        out.push(conflictDraft(a,b,left,right))
      }
    }
    cursor=end
  }
  out.push(lines.slice(cursor).join(''))
  return {text:out.join(''),conflict}
}

export function incorporate(original:string,local:string,remote:string) {
  const {text,conflict}=plan(original,local,remote)
  return conflict?undefined:text
}

export function beginCombination(original:string,local:string,remote:Data['text']):Combination {
  return {text:plan(original,local,remote.text).text,local,remote:remote.text,version:remote.version}
}

export interface Combination {
  local:string;remote:string;version:string;text:string
}
export function unresolved(text:string) {
  return /(?:<{7}|={7}|>{7}) Adar ·/.test(text)
}

// Keep both sides of an overlap in the working copy. A bare ======= can
// be an ordinary Markdown heading underline and never blocks adoption.
export function conflictDraft(local:string,remote:string,left='Your version',right='On the Mac') {
  const lines=asLF(local).split('\n')
  const {start,end,replacement}=span(lines,asLF(remote).split('\n'))
  const result=[
    ...lines.slice(0,start),'<<<<<<< Adar · '+left,...lines.slice(start,end),
    '======= Adar · '+right,...replacement,'>>>>>>> Adar · End',...lines.slice(end)
  ].join('\n')
  return withEndings(result,endings(remote))
}

export function staleCombination(merge:Combination,local:string,remote:Data['text']) {
  return merge.local!==local || merge.version!==remote.version || merge.remote!==remote.text
}
export function updateCombination(merge:Combination,local:string,remote:Data['text'],original?:string):Combination {
  if (original!==undefined && merge.text===plan(original,merge.local,merge.remote).text)
    return beginCombination(original,local,remote)
  const include=(base:string,previous:string,current:string,side:string)=>
    plan(base,previous,current,'Earlier merge',side).text
  const next=include(merge.local,merge.text,local,'Latest version on this device')
  const text=include(merge.remote,next,remote.text,'Latest version on the Mac')
  return {text,local,remote:remote.text,version:remote.version}
}

export function comparisonLines(text:string,other:string) {
  const lines=asLF(text).split('\n'), alt=asLF(other).split('\n')
  const {start,end}=span(lines,alt)
  return {lines,first:lines.length<=24?0:Math.max(0,Math.min(start-3,lines.length-12)),start,end}
}
