import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { reminderTime } from '@shared/reminders'
import { groupFolder } from '@shared/groupFolder'
import { PROJECT_ICONS } from '@shared/projectIcon'
import { agentIn, agentOfCommand, groupOwner, type TerminalInfo } from '@shared/terminal'
import { groupGrants } from '@shared/mobile'
import type { Grant, LocalProject, MobileTerminal, Power, Project, Selection, Snapshot } from '@shared/mobile'
import type { Turns } from './turns'
import type { AppSettings, RepoInfo, WorkingStatus } from '@shared/types'
import type { Backend } from '../backend'
import { allows, forbidden, hash, invalid, type Paired } from './access'

export type Folder = Pick<LocalProject, 'id' | 'path' | 'name' | 'plain'> & { gitDir: string; owner:string; groupId?:string; parentId?:string }

// A vanished path is not by itself proof of a deletion. When a volume
// disappears, the same parent must still be there on the original device.
function parentId(path:string,original?:number) {
  try {
    const parent=dirname(path)
    const stat=lstatSync(parent)
    if (!stat.isDirectory() || (original!==undefined && stat.dev!==original) || realpathSync(parent)!==parent) return
    return hash(JSON.stringify([parent,stat.dev,stat.ino,stat.birthtimeMs]))
  } catch { return }
}

// Opaque, stable under app restarts, invalid if the worktree or its .git
// changes identity. In particular a replacement folder cannot inherit a grant.
function identity(path: string, gitDir: string, groupId?:string, justInitialized = false) {
  const stat = lstatSync(path)
  if (!stat.isDirectory() || path !== realpathSync(path)) throw forbidden()
  const parts: (number | string)[] = [path, stat.dev, stat.ino, stat.birthtimeMs]
  if (groupId) parts.push(groupOwner(groupId))
  else if (gitDir) {
    const marker = join(path, '.git')
    const entry = lstatSync(marker)
    if (entry.isSymbolicLink() || (!entry.isFile() && !entry.isDirectory())) throw forbidden()
    if (entry.isFile()) {
      if (entry.size > 4096) throw forbidden()
      parts.push(hash(readFileSync(marker)))
    }
    const git = lstatSync(gitDir)
    if (!git.isDirectory()) throw forbidden()
    parts.push(gitDir, entry.dev, entry.ino, git.dev, git.ino)
  } else if (!justInitialized && existsSync(join(path, '.git'))) throw forbidden()
  return hash(JSON.stringify(parts)).slice(0, 32)
}

export class Catalog {
  private readonly launchKey=randomUUID()
  // The untrusted client can only select the exact launcher it saw. IDs
  // change on any change to the command without disclosing its arguments.
  launcher(l:AppSettings['terminalLaunchers'][number]) {
    return hash(JSON.stringify([this.launchKey,l.id,l.name,l.command])).slice(0,32)
  }
  private folders = new Map<string, Folder>()
  // A replaced identity still has receipts, but the old grant cannot be
  // reopened by opening a tab. Settings must grant the new identity.
  private replaced = new Set<string>()
  private recent=new Map<string,{at:number;value:Promise<[RepoInfo,WorkingStatus]>}>()
  // Snapshots for several connected screens and terminal changes can arrive
  // together. Only the display cache is shared. Writes always re-read Git.
  status(f:Folder,fresh=false) {
    this.verify(f)
    const previous=this.recent.get(f.id)
    if (!fresh && previous && Date.now()-previous.at<1800) return previous.value
    const value=Promise.all([this.backend.getRepoInfo(f.path),this.backend.getStatus(f.path)])
    this.recent.set(f.id,{at:Date.now(),value})
    const clear=()=>{if (this.recent.get(f.id)?.value===value) this.recent.delete(f.id)}
    void value.catch(clear)
    setTimeout(clear,2000).unref()
    return value
  }
  invalidate(path?:string) {
    if (!path) this.recent.clear()
    else {
      const f=this.byPath(path)
      if (f) this.recent.delete(f.id)
    }
  }
  constructor(readonly backend: Backend, private removed:(ids:string[])=>void=()=>{}) {}

  /** Only called after Desktop has opened (and trust-checked) the project. */
  admit(info: RepoInfo): Folder | undefined {
    if (info.isBare) return
    try {
      const path = info.path
      const gitDir = info.plain ? '' : info.gitDir
      const folder = { id: identity(path, gitDir), path, owner:path, name: basename(path), plain: !!info.plain, gitDir,
        parentId:parentId(path,lstatSync(path).dev) }
      const current = this.folders.get(path)
      if (current?.id === folder.id) return current
      if (current) {
        this.replaced.add(current.id)
        this.removed([current.id])
      }
      this.replaced.delete(folder.id)
      this.folders.set(path, folder)
      return folder
    } catch { return }
  }

  // A group terminal has its own owner and requires its own permission,
  // even when its starting directory is itself an authorized project.
  groups(settings:AppSettings) {
    const active=new Set<string>()
    const removed:string[]=[]
    for (const group of settings.tabGroups) {
      const path=groupFolder(group)
      if (!path || !group.id) continue
      const owner=groupOwner(group.id)
      try {
        const id=identity(path,'',group.id)
        active.add(owner)
        const old=this.folders.get(owner)
        if (old && old.id!==id) removed.push(old.id)
        if (old?.id!==id) this.folders.set(owner,{
          id,owner,path,groupId:group.id,name:basename(path) || path,plain:true,gitDir:''
        })
      } catch { /* Missing or replaced folders are removed below. */ }
    }
    for (const f of this.folders.values()) if (f.groupId && !active.has(f.owner)) {
      this.folders.delete(f.owner)
      removed.push(f.id)
    }
    if (removed.length) this.removed(removed)
  }
  byPath(path: string) { return this.folders.get(path) }
  byId(id: string) { return Array.from(this.folders.values()).find(f => f.id === id) }
  verify(f: Folder, justInitialized = false) {
    try {
      // Only after our own git init may the same plain folder have a new
      // .git directory. Check all the other parts of its original identity.
      if (justInitialized && (!f.plain || f.groupId || !lstatSync(join(f.path, '.git')).isDirectory())) throw forbidden()
      if (this.folders.get(f.owner) === f && identity(f.path, f.gitDir, f.groupId, justInitialized) === f.id) return
    } catch { /* moved, removed or replaced */ }
    throw forbidden()
  }
  require(d: Paired, project: string, ...needs: Grant[]) {
    const f = this.byId(project)
    if (!f || !allows(d, project, ...needs)) throw forbidden()
    this.verify(f)
    return f
  }

  missing(f:Folder) {
    if (!f.parentId || this.byPath(f.path)!==f || f.parentId!==parentId(f.path)) return false
    try { return !lstatSync(f.path,{throwIfNoEntry:false}) } catch { return false }
  }
  containsProject(f:Folder) {
    for (const other of this.folders.values()) {
      if (other.path.startsWith(f.path+sep) && existsSync(other.path)) return true
    }
    return false
  }
  retired(f:Folder) {
    if (this.byPath(f.path)!==f) return
    this.recent.delete(f.id)
    this.folders.delete(f.path)
    this.replaced.add(f.id)
    this.removed([f.id])
  }

  validate(access: Selection[]) {
    for (const row of access) {
      const folder = this.byId(row.project)
      if (!folder || (folder.groupId && row.grants.some(g=>!groupGrants.includes(g)))) throw invalid()
      this.verify(folder)
    }
  }

  async list(): Promise<LocalProject[]> {
    const settings = await this.backend.getSettings()
    this.groups(settings)
    return Array.from(this.folders.values()).flatMap(f => {
      try { this.verify(f) } catch { return [] }
      const group = settings.tabGroups.find(g => f.groupId ? g.id===f.groupId : g.repos.includes(f.path))
      return [{ id: f.id, name: f.groupId?'Group terminals':f.name, path: f.path, group: group?.name ?? '', groupId: group?.id, plain: f.plain, groupSession:!!f.groupId }]
    })
  }

  private async describe(f: Folder, settings: AppSettings, grants: Grant[]): Promise<Project> {
    const group = settings.tabGroups.find(g => f.groupId ? g.id===f.groupId : g.repos.includes(f.path))
    const row: Project = {
      id: f.id, name: f.groupId?'Terminales del grupo':f.name, group: group?.name ?? '', groupId: group?.id ?? '',
      groupSession:!!f.groupId, open:f.groupId ? true : settings.openTabs.includes(f.path),
      groupIcon:PROJECT_ICONS.find(icon=>icon===group?.icon),
      color: group?.color ?? settings.tabColors[f.path] ?? settings.accentColor, grants, plain: f.plain, active: !f.groupId && f.path === settings.activeTab,
      available: true, branch: null, sha: null, operation: 'none', ahead: 0, behind: 0, staged: 0, changes: 0,
      conflicts: 0, upstream: null,
      launchers: grants.includes('terminal') || grants.includes('agents')
        ? settings.terminalLaunchers.map(l => ({ id:this.launcher(l), name:l.name, agent:agentOfCommand(l.command) })) : []
    }
    try {
      this.verify(f)
      if (!f.plain) {
        const [info, status] = await this.status(f)
        this.verify(f)
        row.sha = info.head.sha
        row.branch = info.head.branch
        row.operation = info.state
        row.ahead = status.ahead
        row.behind = status.behind
        row.staged = status.staged.length
        row.changes = new Set([...status.staged, ...status.unstaged, ...status.conflicted].map(e => e.path)).size
        row.conflicts = status.conflicted.length
        row.upstream = status.upstream
      }
    } catch {
      // A Git lock, busy volume or transient process failure does not revoke
      // the folder. Never treat missing status as a clean working tree.
      try { this.verify(f); row.gitPending = true }
      catch { row.available = false }
    }
    return row
  }

  private session(info: TerminalInfo, project: Project, by?: string, turns?:Turns): MobileTerminal {
    const agent = agentIn(info)
    const f=this.byId(project.id)
    if (agent && f) turns?.terminal(info,true)
    return {
      turn:f ? turns?.summary(info,f) : undefined,known:info.since!==undefined,
      id: info.id, project: project.id, agent, agentRun: agent ? info.agentRun : undefined,
      name: info.name || 'Terminal', state: info.state, busy: info.busy,
      startedAt: info.startedAt, since: info.since ?? info.startedAt, reopened: info.reopened, resumes: !!info.resumes,
      ...(project.grants.includes('output') ? {
        process: info.process, title: info.title, message: info.message, reminders: info.reminders?.map(r => ({ ...r, next: reminderTime(r, Date.now()) })), controller: by
      } : {})
    }
  }

  async snapshot(d: Paired, mac: string, power: Power, by: (id: string) => string | undefined, turns?: Turns): Promise<Snapshot> {
    const settings = await this.backend.getSettings()
    this.groups(settings)
    const projects: Project[] = []
    const selected = d.access.filter(a => a.grants.includes('status'))
    // Git uses subprocesses. Bound concurrency when a group has many repositories.
    for (let i = 0; i < selected.length; i += 3) {
      const rows = await Promise.all(selected.slice(i, i + 3).map(a => {
        const f = this.byId(a.project)
        return f && this.describe(f, settings, a.grants)
      }))
      for (const row of rows) if (row) projects.push(row)
    }
    // Only expose paths relative to another explicitly shared root.
    const shared=projects.flatMap(p=>p.available && !p.groupSession?[this.byId(p.id)!]:[]).filter(Boolean)
    for (const row of projects) {
      const f=shared.find(f=>f.id===row.id)
      if (!f) continue
      const root=shared.filter(parent=>parent.plain && f.path.startsWith(parent.path+sep)).sort((a,b)=>b.path.length-a.path.length)[0]
      if (root) {
        row.parent=root.id
        row.location=join(root.name,relative(root.path,f.path))
      }
      else if (projects.some(p=>p.id!==row.id && p.name===row.name && p.group===row.group)) row.location='· '+f.id.slice(0,6)
    }
    const terminals: MobileTerminal[] = []
    for (const info of this.backend.terminals?.list() ?? []) {
      const id = this.folders.get(info.owner)?.id
      const row = projects.find(p => p.id === id && p.available)
      if (row) terminals.push(this.session(info, row, by(info.id), turns))
    }
    // Do not reopen an old path before Desktop's trust check, or send its
    // name. A count distinguishes a cold start from an empty grant list.
    const unopened = selected.filter(a=>!this.replaced.has(a.project)).length - projects.length
    return { v: 1, mac, device: d.name, deviceId: d.id, power, projects, terminals, ...(unopened ? { unopened } : {}), at: Date.now() }
  }
}
