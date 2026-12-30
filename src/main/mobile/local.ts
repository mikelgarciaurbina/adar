import { randomUUID } from 'node:crypto'
import { constants, lstatSync, promises as fs } from 'node:fs'
import { join } from 'node:path'
import { agentIn, agentOfCommand, typedPaths } from '@shared/terminal'
import { acceptsImagePath, MAX_IMAGE_BYTES, type Action, type MobileTerminal } from '@shared/mobile'
import type { AdarEvent } from '@shared/types'
import { allows, forbidden, hash, invalid, RemoteError, stale, type Paired } from './access'
import type { Outcome, WriteContext } from './git'
import { draftPath, inside } from './read'
import type { Streams } from './streams'

// inside() has resolved the original path. Repeat the directory checks at the
// last synchronous boundary before each mutation, including intermediate mkdir.
function fileGuard(c: WriteContext, relative: string) {
  return { check() {
    c.check()
    let prefix = c.folder.path
    for (const part of relative.split('/')) {
      prefix = join(prefix, part)
      const stat = lstatSync(prefix, { throwIfNoEntry: false })
      if (!stat) break
      if (stat.isDirectory()) {
        if (lstatSync(join(prefix, '.git'), { throwIfNoEntry: false })) throw forbidden()
      } else if (!stat.isFile() || stat.nlink !== 1) throw forbidden()
    }
  } }
}

interface Attachment {
  device: string
  session: string
  startedAt: number
  agent: string
  agentRun: string
  file: string
  format: 'JPEG'|'PNG'
  project: string
  path: string
  bytes: number
  drafted?: boolean
}

/** Only attachments created by this run can be removed. They are never put
 * inside a repository or interpreted as filenames supplied by a terminal. */
export class LocalActions {
  private uploads = new Map<string, Attachment>()
  private prior:Promise<void>
  constructor(private dir: string, private streams: Streams, private emit: (e: AdarEvent) => void) {
    const base = join(dir, 'attachments')
    this.prior=fs.lstat(base).then(async stat=>{
      if (!stat.isDirectory()) return
      const old=(await fs.readdir(base)).filter(name=>/^[a-f0-9-]{36}\.(png|jpg)$/.test(name))
      await Promise.all(old.map(name=>fs.unlink(join(base,name)).catch(()=>{})))
    }).catch(()=>{})
  }
  /** The service stops with every sleep and every change of network. What an
   * agent was already given stays until its run or its terminal ends, since it
   * may not have read it yet. `all` is for when Adar quits. */
  clear(all = false) { void this.clean(item => all || !item.drafted) }

  // An acknowledgement can be lost when the photo picker backgrounds the
  // phone. Offer a way to remove or recover an unused upload. Never attach
  // one to a later message by inference.
  pendingImages(d:Paired,t:MobileTerminal) {
    if (!acceptsImagePath(t.agent) || !allows(d,t.project,'files','edit','agents','output')) return
    const list:NonNullable<MobileTerminal['pendingImages']>=[]
    for (const [id,u] of this.uploads) {
      if (!u.drafted && u.project===t.project && u.device===d.id && u.session===t.id &&
          u.startedAt===t.startedAt && u.agent===t.agent && u.agentRun===t.agentRun)
        list.push({id,file:u.file,format:u.format,bytes:u.bytes})
    }
    return list.length?list:undefined
  }

  async clean(match: (item: Attachment) => boolean) {
    const removing:Promise<unknown>[]=[]
    for (const [id, item] of this.uploads) {
      if (!match(item)) continue
      this.uploads.delete(id)
      removing.push(fs.unlink(item.path).catch(() => undefined))
    }
    await Promise.all(removing)
  }

  private checkSpace(bytes: number) {
    const current = [...this.uploads.values()]
    if (current.filter(u=>!u.drafted).length>=32) throw new RemoteError('FULL', 'Remove an attachment before adding another.')
    // A prepared image must survive until the agent reads it. Bound the total
    // including prepared files independently of the unsubmitted draft count.
    if (current.length>=512 || current.reduce((sum,u)=>sum+u.bytes,bytes)>256*1024*1024)
      throw new RemoteError('FULL', 'The Mac reached the limit of attachments. End the sessions you no longer use to free space.')
  }

  private session(c: WriteContext, a: { session: string; startedAt: number; agentRun?: string }) {
    const info = c.catalog.backend.terminals?.list().find(t => t.id === a.session)
    if (!info || info.owner !== c.folder.owner || a.startedAt !== info.startedAt) throw stale()
    if (a.agentRun && info.agentRun !== a.agentRun) throw stale()
    return info
  }

  async run(c: WriteContext, a: Action): Promise<Outcome | null> {
    const { folder: f, catalog, device } = c
    const b = catalog.backend
    const p = f.path
    if (f.groupId && !['openTerminal','closeTerminal','agentDraft'].includes(a.kind)) throw forbidden()
    switch (a.kind) {
      case 'openTerminal': {
        const settings=await b.getSettings()
        if (f.groupId) catalog.groups(settings)
        const launcher = settings.terminalLaunchers.find(l => catalog.launcher(l) === a.launcher)
        if (a.launcher && !launcher) throw stale()
        if ((!launcher || !agentOfCommand(launcher.command)) && !allows(device, f.id, 'terminal')) throw forbidden()
        if (!b.terminals) throw stale()
        c.check()
        const info = await b.terminals.open({ owner: f.owner, cwd: p, cols: a.cols, rows: a.rows, launcher: launcher?.id }, actual=>{
          c.check()
          if ((actual ? catalog.launcher(actual) : undefined)!==a.launcher) throw stale()
        })
        this.emit({ type: 'mobile-terminal-opened', info })
        this.streams.refresh(f.id, 'terminals')
        return { session: info.id, startedAt:info.startedAt, agentRun:info.agentRun, message: 'Session opened on the Mac.' }
      }
      case 'closeTerminal': {
        const info = this.session(c, a)
        if (info.agentRun!==a.agentRun || info.busy!==a.busy || info.reminders.length!==a.reminders) throw stale()
        await b.terminalClose(info.id)
        return { message: 'Session closed on the Mac.' }
      }
      case 'agentDecision': {
        this.session(c,a)
        c.check()
        if (!this.streams.requests) throw stale()
        return this.streams.requests.decide(f,device,a)
      }
      case 'agentDraft': {
        const info = this.session(c, a)
        if (!a.text && !a.attachment) throw invalid()
        // A message is not a reply to a live request. Some prompts accept
        // a single digit without a return. Recheck even if the UI was idle.
        if (!agentIn(info) || !this.streams.controls(device, info.id, a.epoch)) throw forbidden()
        if (info.state==='needs-you' || info.state==='working' || this.streams.requests?.waiting(info.id)) throw stale()
        const attachment = a.attachment && this.uploads.get(a.attachment)
        if (a.attachment && !attachment) throw new RemoteError('ATTACHMENT_GONE','The temporary image is no longer on the Mac. Attach it again.')
        if (attachment && (attachment.device !== device.id || attachment.project !== f.id || attachment.session !== info.id ||
          attachment.startedAt!==info.startedAt || attachment.agent!==agentIn(info) || attachment.agentRun!==a.agentRun ||
          attachment.drafted)) throw forbidden()
        // As when a file is dropped on the terminal: the agent reads its path as a
        // picture. The space at the end lets the user go on typing.
        const text = (attachment ? typedPaths([attachment.path], { shell: 'posix' }).text : '') + (a.text ? a.text + ' ' : '')
        if (b.terminals?.putRemote(info.id, text, a.agentRun) !== 'put') throw stale()
        if (attachment) attachment.drafted=true
        return { message: 'Added to the agent’s message. Nothing is sent until you send it.' }
      }
      case 'attach': {
        const agent=agentIn(this.session(c, a))
        if (!agent) throw stale()
        if (!acceptsImagePath(agent)) throw new RemoteError('UNSUPPORTED','This agent does not support attachments from Adar.')
        const data = Buffer.from(a.data, 'base64')
        if (data.length>MAX_IMAGE_BYTES) throw invalid()
        this.checkSpace(data.length)
        const jpeg=data.length>=32 && data.subarray(0,3).equals(Buffer.from('ffd8ff','hex')) && data.subarray(-2).equals(Buffer.from('ffd9','hex'))
        const png=data.length>=45 && data.subarray(0,16).equals(Buffer.from('89504e470d0a1a0a0000000d49484452','hex')) &&
          data.subarray(-12).equals(Buffer.from('0000000049454e44ae426082','hex'))
        if (!jpeg && !png) throw invalid()
        const id = randomUUID()
        const base = join(this.dir, 'attachments')
        await this.prior
        await fs.mkdir(base, { mode: 0o700, recursive: true })
        if (!(await fs.lstat(base)).isDirectory()) throw forbidden()
        const path = join(base, id + (jpeg ? '.jpg' : '.png'))
        c.check()
        if (agentIn(this.session(c,a))!==agent) throw stale()
        const handle = await fs.open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)
        try { await handle.writeFile(data) }
        catch (e) { await fs.unlink(path).catch(() => {}); throw e }
        finally { await handle.close() }
        try {
          c.check()
          if (agentIn(this.session(c,a))!==agent) throw stale()
          this.checkSpace(data.length)
        }
        catch (e) { await fs.unlink(path).catch(()=>{}); throw e }
        this.uploads.set(id, { device: device.id, session:a.session, startedAt:a.startedAt, agent, agentRun:a.agentRun,
          file:a.file, format:jpeg?'JPEG':'PNG', project:f.id, path, bytes:data.length })
        return { session: id, message: 'Image received. It has not been sent to the agent yet.' }
      }
      case 'removeAttachment': {
        const item = this.uploads.get(a.id)
        if (!item) return {}
        this.session(c,a)
        if (item.device !== device.id || item.project !== f.id || item.session !== a.session || item.startedAt!==a.startedAt ||
          item.agentRun!==a.agentRun || item.drafted) throw forbidden()
        await this.clean(u => u === item)
        return {}
      }
      case 'newFile': {
        await inside(f, a.path)
        const files = b.checkedFiles(fileGuard(c, a.path))
        if (a.folder) await files.createFolder(p, a.path)
        else await files.createFile(p, a.path)
        return { path: a.path }
      }
      case 'save': {
        const path = await inside(f, a.path)
        const files = b.checkedFiles(fileGuard(c, a.path))
        const file = await files.saveTextFile(path, { text: a.text, expected: a.version, root: p })
        return { version: file.version, path: a.path, message: 'Saved on the Mac.' }
      }
      case 'newDraft': return { session: hash((await b.checkedFiles({ check: c.check }).createDraft(p)).path) }
      case 'saveDraft': case 'deleteDraft': {
        const path = await draftPath(b, f, a.id)
        const files = b.checkedFiles({ check: c.check, draftVersion: a.version })
        if (a.kind === 'deleteDraft') {
          await files.deleteDraft(p, path)
          return {}
        }
        const file = await files.saveTextFile(path, { text: a.text, expected: a.version })
        return { version: file.version }
      }
      case 'init': case 'clone': case 'open': {
        if (!f.plain) throw forbidden()
        const folder = a.kind === 'init' ? p : await inside(f, a.folder, a.kind === 'open')
        c.check()
        if (a.kind === 'clone') {
          await b.cloneNewRepo(a.url, p, { dirName: a.folder, opId: c.opId, branch: a.branch, signal: c.signal, check: c.check })
        } else if (a.kind === 'init') await b.initNewRepo(p, a.branch, c.check)
        const verify = () => c.check(a.kind === 'init' ? 'initialized' : undefined)
        let createdProject: string
        try {
          const info = await b.openExactRepo(folder, verify)
          verify()
          const admitted = catalog.admit(info)
          if (!admitted) throw forbidden()
          createdProject = admitted.id
        } catch (error) {
          if (a.kind === 'open') throw error
          // Once git succeeded, a separate trust or permission check cannot
          // turn it into a failed clone and invite the user to run it twice.
          const done = a.kind === 'init' ? 'Repository initialized.' : 'Repository cloned.'
          return { message: done + ' Open the folder in Adar on the Mac to review and share it.' }
        }
        const done = a.kind === 'init' ? 'Repository initialized.' : a.kind === 'clone' ? 'Repository cloned.' : 'Repository opened.'
        return { createdProject, message: done + ' Review and share the folder in Settings → Mobile on the Mac.' }
      }
      default: return null
    }
  }
}
