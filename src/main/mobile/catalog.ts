import { existsSync, lstatSync, readFileSync, realpathSync, type Stats } from 'node:fs'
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

export type Folder = Pick<LocalProject, 'id' | 'path' | 'name' | 'plain'> & { gitDir: string; owner:string; groupId?:string; parentId?:string; disk:string }

/** Saved grants that still name a folder as Adar 0.43 and before did. */
export interface EarlierGrants {
  earlier(): ReadonlySet<string>
  /** `latest` is the one of `earlier` made in this boot, if there was one. */
  adopt(project: string, earlier: ReadonlySet<string>, latest: string): void
}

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

// Opaque, stable under restarts of the app and of the Mac, invalid if the
// worktree or its .git changes identity. In particular a replacement folder
// cannot inherit a grant. macOS numbers its disks again at every boot, so
// device numbers never reach the id, which is saved. While Adar runs, `disk`
// still tells a folder apart from one on a volume mounted later in its place.
function identity(path: string, gitDir: string, groupId?:string, justInitialized = false) {
  const stat = lstatSync(path)
  if (!stat.isDirectory() || path !== realpathSync(path)) throw forbidden()
  const own: string[] = groupId ? [groupOwner(groupId)] : []
  let repo: { entry: Stats; git: Stats } | undefined
  if (!groupId && gitDir) {
    const marker = join(path, '.git')
    const entry = lstatSync(marker)
    if (entry.isSymbolicLink() || (!entry.isFile() && !entry.isDirectory())) throw forbidden()
    if (entry.isFile()) {
      if (entry.size > 4096) throw forbidden()
      own.push(hash(readFileSync(marker)))
    }
    const git = lstatSync(gitDir)
    if (!git.isDirectory()) throw forbidden()
    repo = { entry, git }
  } else if (!groupId && !justInitialized && existsSync(join(path, '.git'))) throw forbidden()
  // A freshly initialized repository can reuse the inode of the .git
  // directory that was just deleted. Check creation times too, including
  // both the pointer file and its target in a linked worktree. The older
  // on-disk format only recorded device and inode for those two entries.
  const id = (legacy?: { dev: number; gitDev: number }) => {
    const parts: (number | string)[] = [path]
    if (legacy) parts.push(legacy.dev)
    parts.push(stat.ino, stat.birthtimeMs, ...own)
    if (repo) {
      parts.push(gitDir)
      if (legacy) parts.push(legacy.dev, repo.entry.ino, legacy.gitDev, repo.git.ino)
      else parts.push(repo.entry.ino, repo.entry.birthtimeMs, repo.git.ino, repo.git.birthtimeMs)
    }
    return hash(JSON.stringify(parts)).slice(0, legacy ? EARLIER_LENGTH : ID_LENGTH)
  }
  return {
    id: id(), dev: stat.dev, gitDev: repo?.git.dev ?? stat.dev,
    disk: [stat.dev, repo?.entry.dev, repo?.git.dev].join(),
    // As Adar 0.43 and before made it, with the numbers of that boot.
    earlier: (dev: number, gitDev: number) => id({ dev, gitDev })
  }
}
type Seen = ReturnType<typeof identity>
// The two are told apart by their length (see earlierId in access.ts).
const ID_LENGTH = 40, EARLIER_LENGTH = 32

/** The ids this same folder had in other boots. Device numbers are small and
 * consecutive, so the ones around today's are enough. All the rest must match. */
function earlierIds(seen: Seen, waiting: ReadonlySet<string>) {
  const found = new Set<string>()
  const match = (dev: number, gitDev: number) => {
    const id = seen.earlier(dev, gitDev)
    if (waiting.has(id)) found.add(id)
  }
  if (seen.gitDev === seen.dev) for (let d = -64; d <= 64; d++) match(seen.dev + d, seen.dev + d)
  // A linked worktree with its repository on another disk: each has its own.
  else for (let d = -16; d <= 16; d++) for (let g = -16; g <= 16; g++) match(seen.dev + d, seen.gitDev + g)
  return found
}

const STATUS_MS = 15_000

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
  // Every title a terminal sets asks for a snapshot, which must not cost a
  // Git process per project. The watcher says when a repository changed, so
  // the last reading is good until then, or for a while where nothing watches
  // (its tab was closed). Only for display: writes always re-read Git.
  status(f:Folder,fresh=false) {
    this.verify(f)
    const previous=this.recent.get(f.id)
    if (!fresh && previous && Date.now()-previous.at<STATUS_MS) return previous.value
    const value=Promise.all([this.backend.getRepoInfo(f.path),this.backend.getStatus(f.path)])
    this.recent.set(f.id,{at:Date.now(),value})
    const clear=()=>{if (this.recent.get(f.id)?.value===value) this.recent.delete(f.id)}
    void value.catch(clear)
    setTimeout(clear,STATUS_MS).unref()
    return value
  }
  invalidate(path?:string) {
    if (!path) this.recent.clear()
    else {
      const f=this.byPath(path)
      if (f) this.recent.delete(f.id)
    }
  }
  constructor(readonly backend: Backend, private removed:(ids:string[])=>void=()=>{}, private grants?:EarlierGrants) {}

  // Grants given before the ids stopped depending on the disk's number go on
  // with this folder. Only while a saved grant is still waiting for its folder.
  private inherit(seen: Seen) {
    const waiting = this.grants?.earlier()
    if (!waiting?.size) return
    const earlier = earlierIds(seen, waiting)
    if (!earlier.size) return
    // If this cannot be saved the old grants stay, for the next time it is opened.
    try { this.grants!.adopt(seen.id, earlier, seen.earlier(seen.dev, seen.gitDev)) } catch { /* Not saved. */ }
  }

  /** Only called after Desktop has opened (and trust-checked) the project. */
  admit(info: RepoInfo): Folder | undefined {
    if (info.isBare) return
    try {
      const path = info.path
      const gitDir = info.plain ? '' : info.gitDir
      const seen = identity(path, gitDir)
      const folder = { id: seen.id, disk: seen.disk, path, owner:path, name: basename(path), plain: !!info.plain, gitDir,
        parentId:parentId(path,seen.dev) }
      const current = this.folders.get(path)
      this.inherit(seen)
      if (current?.id === folder.id && current.disk === folder.disk) return current
      // Its volume was mounted again: the folder keeps its grant, but a read
      // or a change that was under way does not go on.
      if (current?.id === folder.id) this.recent.delete(folder.id)
      else if (current) {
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
        const seen=identity(path,'',group.id)
        const {id,disk}=seen
        active.add(owner)
        const old=this.folders.get(owner)
        if (old?.id===id && old.disk===disk) continue
        if (old && old.id!==id) removed.push(old.id)
        this.inherit(seen)
        this.folders.set(owner,{
          id,disk,owner,path,groupId:group.id,name:basename(path) || path,plain:true,gitDir:''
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
      if (this.folders.get(f.owner) === f) {
        const seen = identity(f.path, f.gitDir, f.groupId, justInitialized)
        if (seen.id === f.id && seen.disk === f.disk) return
      }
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

  private async describe(f: Folder, settings: AppSettings, grants: Grant[], d: Paired): Promise<Project> {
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
        if (info.mainWorktree) {
          // Its repository is only named to a device it is shared with too.
          const main = this.byPath(info.mainWorktree)
          row.worktreeOf = main && allows(d, main.id) ? main.name : ''
        }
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
        return f && this.describe(f, settings, a.grants, d)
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
    return { v: 1, mac, device: d.name, deviceId: d.id, power, projects, terminals, ...(d.migrations?.length ? { migrations: d.migrations } : {}), ...(unopened ? { unopened } : {}), at: Date.now() }
  }
}
