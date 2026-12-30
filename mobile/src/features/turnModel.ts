import type { MobileTerminal, Target, Turn, Workspace } from '@adar/mobile-protocol'

export type AgentState = NonNullable<MobileTerminal['state']> | 'idle' | 'unknown'
export const state = (s: MobileTerminal): AgentState => s.state ?? (s.known ? 'idle' : 'unknown')

// Use elapsed time since the snapshot request started, including time
// spent looking at a diff. Opening the sheet twice cannot reset the clock.
export function promptLimit(expires:number, sample:{data?:{at:number};sampledAt?:number}) {
  if (!sample.data || sample.sampledAt==null) return 0
  return sample.sampledAt+Math.max(0,expires-sample.data.at)
}

export const requestKey=(s:Pick<MobileTerminal,'project'|'id'|'startedAt'>) => s.project+'/prompt/'+s.id+'/'+s.startedAt
// The Mac withdrawing a hook could mean local input, another device,
// cancellation or expiry. It does not establish a permission decision.
export function retiredRequest(expires:number, at:number) {
  if (!expires || !at || at>expires+120_000) return
  return at>=expires ? 'The request expired. Check the state in the terminal.' :
    'The request is no longer open. Check the state in the terminal.'
}

type Change = Workspace['status']['staged'][number]
export type Observed = { path:string; file?: Change; target?:Target; conflict:boolean; partial:boolean }
type Current = {
  head:Pick<Workspace['head'],'branch'>
  state:Workspace['state']
  status:Pick<Workspace['status'],'staged'|'unstaged'|'conflicted'>
}
export function observedFiles(turn:Turn | undefined, workspace:Current | undefined) {
  const {staged,unstaged,conflicted}=workspace?.status ?? {staged:[],unstaged:[],conflicted:[]}
  const index=new Map(staged.map(f=>[f.path,f]))
  const dirty=new Map(unstaged.map(f=>[f.path,f]))
  const conflicts=new Set(conflicted.map(f=>f.path))
  const rows:Observed[]=(turn?.paths ?? []).map(path=>{
    const file=dirty.get(path) ?? index.get(path)
    const conflict=conflicts.has(path)
    const target:Target|undefined= file && !conflict ? {kind:dirty.has(path)?'unstaged':'staged',path}:undefined
    return {path,conflict,file,target,partial:index.has(path) && dirty.has(path)}
  })
  // A partial index anywhere, an operation in progress or a different
  // branch requires a fresh selection in Changes.
  const interrupted=!!workspace && (workspace.state!=='none' || conflicts.size>0 ||
    staged.some(f=>dirty.has(f.path)) || !!turn?.moved || (!!turn && workspace.head.branch!==turn.branch))
  const entries=rows.flatMap(r=>r.target?[r.target]:[])
  return {rows,entries,interrupted,others:new Set([...index.keys(),...dirty.keys(),...conflicts].filter(path=>!turn?.paths.includes(path))).size}
}

// What the turn has written and is not in a commit yet, for the terminal's
// header. Lines are only added up when the Mac has counted every text file.
export function turnSize(turn:Turn | undefined, status:Current['status'] | undefined) {
  if (!turn || !status) return
  const paths=new Set(turn.paths)
  const files=new Set(status.conflicted.map(f=>f.path).filter(path=>paths.has(path)))
  let additions=0, deletions=0, known=!files.size
  for (const f of [...status.staged,...status.unstaged]) {
    if (!paths.has(f.path)) continue
    files.add(f.path)
    if (f.additions==null && f.deletions==null && !f.binary) known=false
    additions+=f.additions??0
    deletions+=f.deletions??0
  }
  if (!files.size) return
  return {files:files.size,...(known && additions+deletions>0?{additions,deletions}:{})}
}
