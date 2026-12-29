import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { checkNewPath } from '@shared/files'
import type { Turn } from '@shared/mobile'
import { agentIn, type TerminalInfo } from '@shared/terminal'
import type { AdarEvent, WorkingStatus } from '@shared/types'
import type { Catalog, Folder } from './catalog'

type Sample={head:string|null; branch:string|null; worktree:boolean; files:Map<string,string>; limited:boolean}
interface Window {
  id:string
  startedAt:number
  agentRun?:string
  project:string
  state:Turn
  before?:Sample
  seen:Set<string>
  final?:boolean
}
const MAX_TRACKED=256, PATHS=60, COMMITS=20, PUSHES=12
const active=(w:Window)=>w.state.until===undefined

// No file contents or commands. The same dirty file may change many times
// without its Git status or even the size of its contents changing.
async function versions(f:Folder,status:WorkingStatus) {
  const values=new Map<string,string>()
  const entries=[...status.staged.map(s=>[s.path,'i'+s.status]),
    ...status.unstaged.map(s=>[s.path,'w'+s.status]),...status.conflicted.map(s=>[s.path,'c'+s.kind])]
  for (const [path,kind] of entries) {
    if (values.size>=MAX_TRACKED && !values.has(path)) continue
    values.set(path,(values.get(path) ?? '')+kind)
  }
  const paths=Array.from(values.keys())
  for(let i=0;i<paths.length;i+=48) {
    await Promise.all(paths.slice(i,i+48).map(async path=>{
      if (checkNewPath(path)) return
      const st=await fs.lstat(join(f.path,path),{bigint:true}).catch(()=>undefined)
      if (st) values.set(path,[values.get(path),st.ino,st.size,st.ctimeNs].join('.'))
    }))
  }
  return {files:values,limited:entries.length>MAX_TRACKED}
}

// One in-memory observation window per terminal incarnation. These are
// temporal correlations in this worktree, never an assertion of authorship.
export class Turns {
  private windows=new Map<string,Window>()
  private timers=new Map<string,NodeJS.Timeout>()
  private reads=new Map<string,{more:boolean}>()
  constructor(private catalog:Catalog,private shared:(project:string)=>boolean,private changed:(project:string)=>void) {}

  stop() {
    this.windows.clear()
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
    this.reads.clear()
  }
  restrict() {
    for (const [id,w] of this.windows) if (!this.shared(w.project)) this.windows.delete(id)
  }
  summary(t:TerminalInfo,f:Folder):Turn|undefined {
    const w=this.windows.get(t.id)
    if (!w || w.startedAt!==t.startedAt || w.agentRun!==t.agentRun || w.project!==f.id || !agentIn(t)) return
    return {...w.state,paths:Array.from(w.seen).slice(0,PATHS),commits:w.state.commits.slice(),pushes:w.state.pushes.slice()}
  }
  terminal(t:TerminalInfo,existing=false) {
    let w=this.windows.get(t.id)
    const f=this.catalog.byPath(t.owner)
    if (!f || f.plain || !this.shared(f.id) || !agentIn(t)) {this.windows.delete(t.id);return}
    if (w && (w.startedAt!==t.startedAt || w.agentRun!==t.agentRun || w.project!==f.id)) {
      this.windows.delete(t.id)
      w=undefined
    }
    const now=Date.now()
    const working=t.state==='working' || t.state==='needs-you'
    if (working && (!w || !active(w))) {
      w={id:t.id,project:f.id,startedAt:t.startedAt,agentRun:t.agentRun,seen:new Set(),state:{
        since:existing ? now : (t.since ?? now),partial:existing || t.state!=='working',worktree:false,
        branch:null,head:null,moved:false,paths:[],truncated:false,commits:[],pushes:[]
      }}
      this.windows.set(t.id,w)
      this.schedule(f,0)
    } else if (w && active(w) && !working) {
      w.state.until=now
      w.final=true
      // Last sample after the end signal, including any commit or push
      // whose file watcher has not yet fired.
      this.schedule(f,0)
    }
  }
  event(event:AdarEvent) {
    if (event.type==='terminal-info') return this.terminal(event.info)
    if (event.type==='terminal-exit') {this.windows.delete(event.id);return}
    if (event.type==='repo-changed') {
      const f=this.catalog.byPath(event.repoPath)
      if (f && this.forFolder(f).some(active)) this.schedule(f,250)
      return
    }
    if (event.type!=='agents') return
    for(const e of event.events) {
      const f=this.catalog.byPath(e.path)
      if (!f) continue
      for (const w of this.forFolder(f)) {
        if (!active(w)) continue
        if (e.kind==='push') {
          if (w.state.pushes.length>=PUSHES) w.state.truncated=true
          w.state.pushes=[{upstream:e.upstream,count:e.count,at:Date.now()},...w.state.pushes].slice(0,PUSHES)
        } else this.commits(w,e.commits)
        this.changed(f.id)
      }
    }
  }

  private forFolder(f:Folder) {return Array.from(this.windows.values()).filter(w=>w.project===f.id)}
  private schedule(f:Folder,ms:number) {
    // At most one read and one pending sample per folder, even when many
    // agents are writing at once. Stop observing a turn after its final read.
    const reading=this.reads.get(f.id)
    if (reading) {reading.more=true;return}
    const timer=this.timers.get(f.id)
    if (timer && ms>0) return
    clearTimeout(timer)
    const next=setTimeout(()=>{
      this.timers.delete(f.id)
      const windows=this.forFolder(f).filter(w=>active(w) || w.final)
      for (const w of windows) w.final=false
      if (!windows.length) return
      const read={more:false}
      this.reads.set(f.id,read)
      void this.sample(f,windows).catch(()=>{
        for (const w of windows) w.state.partial=true
      }).finally(()=>{
        if (this.reads.get(f.id)!==read) return
        this.reads.delete(f.id)
        if (windows.some(w=>this.windows.get(w.id)===w)) this.changed(f.id)
        if (read.more) this.schedule(f,0)
      })
    },ms)
    next.unref()
    this.timers.set(f.id,next)
  }
  private commits(w:Window,commits:Turn['commits']) {
    const old=new Set(w.state.commits.map(c=>c.sha))
    const fresh=commits.filter(c=>!old.has(c.sha))
    if (fresh.length+w.state.commits.length>COMMITS) w.state.truncated=true
    w.state.commits=[...fresh,...w.state.commits].slice(0,COMMITS)
  }
  private path(w:Window,path:string) {
    if (w.seen.size<PATHS) w.seen.add(path)
    else if (!w.seen.has(path)) w.state.truncated=true
  }
  private async sample(f:Folder,windows:Window[]) {
    const live=(w:Window)=>this.windows.get(w.id)===w && this.shared(f.id)
    if (!windows.some(live)) return
    this.catalog.verify(f)
    const [info,status]=await this.catalog.status(f,true)
    const current:Sample={head:info.head.sha,branch:info.head.branch,worktree:!!info.mainWorktree,...await versions(f,status)}
    this.catalog.verify(f)
    const comparisons=new Map<string,Promise<{commits:Turn['commits']|null;paths:string[]}>>()
    for(const w of windows) {
      if (!live(w)) continue
      const previous=w.before
      w.before=current
      w.state.worktree=current.worktree
      if (current.limited) w.state.truncated=true
      if (!previous) {
        w.state.branch=current.branch
        w.state.head=current.head
        if (w.state.until) w.state.partial=true
        continue
      }
      for (const path of new Set([...current.files.keys(),...previous.files.keys()])) {
        if (previous.files.get(path)!==current.files.get(path)) this.path(w,path)
      }
      if (current.branch!==previous.branch) w.state.moved=true
      if (previous.head===current.head) continue
      if (current.branch!==previous.branch || !previous.head || !current.head) {
        w.state.moved=true
        continue
      }
      const from=previous.head,to=current.head
      let compare=comparisons.get(from)
      if (!compare) {
        compare=this.catalog.backend.turnCommits(f.path,from,to).then(async commits=>({
          commits,paths:commits?(await this.catalog.backend.getCompareFiles(f.path,from,to)).map(p=>p.path):[]
        }))
        comparisons.set(from,compare)
      }
      const {commits,paths}=await compare
      if (!live(w)) continue
      this.catalog.verify(f)
      if (!commits) {w.state.moved=true;continue}
      this.commits(w,commits)
      for (const path of paths) this.path(w,path)
    }
  }
}
