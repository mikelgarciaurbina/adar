import { conflictingRemoteNames, splitRemoteRef } from '../../../packages/core/references'
import { marksOf, pullKey } from '../../../packages/core/following'
import { promises as fs } from 'node:fs'
import { join, sep } from 'node:path'
import { AdarError } from '@shared/errors'
import { checkNewPath, isGitInternal } from '@shared/files'
import { responses, type Grant, type Query, type Workspace } from '@shared/mobile'
import type { Backend } from '../backend'
import { allows, forbidden, hash, invalid, RemoteError, stale, type Paired } from './access'
import { contentId, fileReview } from './fileReview'
import { endpointOf } from './publication'
import { sharedTree, worktreeRows } from './worktrees'
import { pendingStep } from './step'
import type { DesktopTabs } from './tabs'
import type { Catalog, Folder } from './catalog'

export async function rebasePlan(b:Backend,p:string,base:string) {
  const {head}=await b.getRepoInfo(p)
  const [commits,merges]=await Promise.all([b.getRebaseCommits(p,base),b.getRebaseMergeCount(p,base)])
  const current=(await b.getRepoInfo(p)).head
  if (head.sha!==current.sha || head.branch!==current.branch) throw stale()
  const version=hash(JSON.stringify([head,base,commits.map(c=>c.sha),merges]))
  return {commits,merges,head,version}
}

export function readNeeds(q: Query): Grant[] {
  switch (q.kind) {
    case 'remoteRefs': return ['git']
    case 'log': return q.search?.mode === 'content' ? ['files'] : []
    case 'tab': case 'workspace': case 'details': case 'stash': case 'compare': case 'history':
    case 'reword': case 'todo': case 'message': case 'own': case 'cleanup': case 'worktrees':
    case 'recent': case 'reflog': case 'lost': case 'dangling': case 'pulls': case 'pullCommits': case 'checks': return []
    case 'diff': case 'blame': case 'content': case 'conflicts': case 'files': case 'folder':
    case 'changedText': case 'text': case 'image': case 'drafts': case 'draft': case 'work': case 'review': case 'range': return ['files']
  }
}

/** Real objects only, not a way to enter an adjacent project through a link,
 * nested repository or alias of .git. The existing editor also checks the real
 * path, expected content and O_NOFOLLOW when opening the file. */
export async function inside(f: Folder, relative: string, nested = false, seen?:Set<string>): Promise<string> {
  if (checkNewPath(relative) || relative !== relative.trim()) throw invalid()
  let prefix = f.path
  for (const part of relative.split('/')) {
    prefix = join(prefix, part)
    if (seen?.has(prefix)) continue
    const stat = await fs.lstat(prefix).catch(e => {
      if (!gone(e)) throw forbidden()
    })
    if (!stat) break
    if (stat.isSymbolicLink() || (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1))) {
      throw new RemoteError('LINK', 'Es un enlace o un archivo especial. Revísalo en el Mac.', 403)
    }
    const real = await fs.realpath(prefix)
    if (!real.startsWith(f.path + sep) || isGitInternal(real)) throw forbidden()
    if (stat.isDirectory() && !nested && await fs.lstat(join(real, '.git')).then(() => true, () => false)) {
      throw new RemoteError('NESTED', 'Abre y comparte este repositorio por separado en el Mac.', 403)
    }
    if (stat.isDirectory()) seen?.add(prefix)
  }
  return join(f.path, relative)
}
// Also a path below a folder which is now a file.
const gone = (e:NodeJS.ErrnoException) => e.code==='ENOENT' || e.code==='ENOTDIR'

type Change = Workspace['status']['staged'][number]
type MacOnly = NonNullable<Change['macOnly']>
const reasons:Record<MacOnly,string> = {
  repository:'es otro repositorio', submodule:'es un submódulo', link:'es un enlace o un archivo especial',
  name:'tiene un nombre o un sitio que el móvil no puede usar'
}
// Names come from the disk. Never let one break a message into lines.
export const quoted = (name:string) => {
  const line=name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,'\ufffd')
  return '«'+(line.length>120?'…'+line.slice(-119):line)+'»'
}
/** `brief` is what the receipt on disk keeps, which holds no file names. */
export class FileError extends RemoteError {
  constructor(code:string, message:string, readonly brief:string, status=409) { super(code,message,status) }
}

/** One change of the review, named from the phone. Neither a link nor a
 * folder, whose content nobody has reviewed. `removed`: must not be there. */
export async function changedFile(f:Folder, name:string, removed=false, seen?:Set<string>) {
  // Git's own replacement for bytes that are not text. The real name is lost.
  if (name.includes('\ufffd')) throw invalid()
  const file=await inside(f,name,false,seen)
  const stat=await fs.lstat(file).catch(e=>{ if (!gone(e)) throw stale() })
  if (stat && (removed || !stat.isFile())) throw stale()
}

/** The changes `changedFile` refuses, with the reason. The review marks them
 * and an action over everything leaves them out. */
export async function macOnly(f:Folder, files:Change[], submodules:{path:string}[]) {
  const modules=new Set(submodules.map(m=>m.path))
  const found=new Map<string,MacOnly>()
  const seen=new Set<string>()
  const check=async (name:string):Promise<MacOnly|undefined>=>{
    // Only a repository inside this one is listed as a folder.
    if (name.endsWith('/')) return 'repository'
    try { await changedFile(f,name,false,seen) } catch (error) {
      if (modules.has(name)) return 'submodule'
      const code=error instanceof RemoteError && error.code
      return code==='NESTED' ? 'repository' : code==='LINK' ? 'link' : 'name'
    }
  }
  for (let i=0;i<files.length;i+=64) {
    const batch=files.slice(i,i+64)
    const refused=await Promise.all(batch.map(async file=>
      await check(file.path) ?? (file.status==='renamed' && file.oldPath ? await check(file.oldPath) : undefined)))
    batch.forEach((file,n)=>{ const reason=refused[n]; if (reason) found.set(file.path,reason) })
  }
  return found
}
export const macOnlyError = (name:string, reason:MacOnly) => new FileError(
  reason==='link'?'LINK':reason==='name'?'INVALID':'NESTED',
  quoted(name)+' '+reasons[reason]+'. Inclúyelo desde el Mac.','Hay un elemento que solo se puede incluir desde el Mac.',403)

export async function draftPath(backend: Backend, f: Folder, id: string) {
  const match = (await backend.listDrafts(f.path)).find(d => hash(d.path) === id)
  if (!match) throw stale()
  return match.path
}

export function publicUrl(raw: string): string {
  if (/^git@[a-z\d.-]+:[^\s?#]+$/i.test(raw)) return raw
  try {
    const url = new URL(raw)
    if (['https:', 'ssh:', 'http:'].includes(url.protocol)) return url.protocol + '//' + url.host + url.pathname
  } catch { /* local path or helper */ }
  return 'Destino local del Mac'
}

function historyKey(refs: Awaited<ReturnType<Backend['getRefs']>>) {
  return hash(JSON.stringify([refs.head.branch,refs.head.sha, ...refs.branches.map(r => [r.fullName,r.sha]),
    ...refs.remotes.map(r => [r.fullName,r.sha]), ...refs.tags.map(r => [r.fullName,r.sha]),
    ...refs.worktreeHeads?.map(r => r.sha) ?? []]))
}

export class Reader {
  constructor(private catalog: Catalog, private tabs:DesktopTabs) {}
  private get b() { return this.catalog.backend }

  private shared(path: string, d: Paired) {
    return sharedTree(this.catalog,d,path)?.id
  }

  async workspace(d: Paired, f: Folder): Promise<Workspace> {
    const p = f.path
    if (f.plain) throw invalid()
    const [info, refs, status, identity, index] = await Promise.all([
      this.b.getRepoInfo(p), this.b.getRefs(p), this.b.getStatus(p), this.b.getIdentity(p), this.b.indexVersion(p)
    ])
    if (info.head.sha !== refs.head.sha || info.head.branch !== refs.head.branch) throw stale()
    // A name can still have the same git status after its contents changed.
    // Include nanosecond metadata, and the index entries themselves (not the
    // mtime of .git/index, which a read-only refresh can change).
    const files = [...new Set([...status.staged, ...status.unstaged, ...status.conflicted].map(e => e.path))].sort()
    const times: string[] = []
    for (let i = 0; i < files.length; i += 64) {
      times.push(...await Promise.all(files.slice(i, i + 64).map(async name => {
        if (checkNewPath(name)) return 'restricted'
        const stat = await fs.lstat(join(p, name), { bigint: true }).catch(() => undefined)
        return stat ? [stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join('.') : 'gone'
      })))
    }
    const tip=info.head.sha
    const names=info.remotes.map(r=>r.name)
    const conflicts=conflictingRemoteNames(names)
    const upstream=status.upstream && splitRemoteRef(status.upstream,names)
    const [step,modules,published,tracking]=await Promise.all([
      pendingStep(this.b,f,info.state,info.head,allows(d,f.id,'git')),
      refs.submodules.length?this.b.moduleUrls(p):new Map<string,string>(),
      !tip || !refs.remotes.length ? false : refs.remotes.some(r=>r.sha===tip) ||
        this.b.publishedCommit(p,tip).catch(()=>null),
      upstream && info.head.branch ? this.b.trackedBranch(p,info.head.branch).catch(()=>null) : null
    ])
    // "team/qa/main" can be a local branch or belong to either "team"
    // or "team/qa". Never guess a push destination from that label alone.
    const ambiguousUpstream=!!status.upstream && (!upstream || conflicts.has(upstream.remote) || tracking?.remote!==upstream.remote ||
      tracking.merge!=='refs/heads/'+upstream.branch)
    // A stash operation pins its entry by object ID. A new entry above it
    // must not invalidate an otherwise identical working copy.
    const {stashes,...otherRefs}=refs
    const stashStamp = hash(JSON.stringify([f.id, [...modules], info.head, info.state, info.operation, step?.version, info.remotes, ambiguousUpstream, info.keptBranches, otherRefs, status, index, times, identity]))
    const stamp=hash(JSON.stringify([stashStamp,stashes]))
    // Keep an unrelated edit in a running agent's working tree out of
    // operations that read only the index or remote and local refs.
    const stagedStamp = hash(JSON.stringify([f.id,info.head,info.state,info.operation,step?.version,index,status.conflicted,identity]))
    const remoteStamp = hash(JSON.stringify([f.id,info.head,info.state,info.operation,step?.version,info.remotes,ambiguousUpstream,info.keptBranches,refs.branches,refs.remotes,refs.tags]))
    const filesStamp = hash(JSON.stringify([index,status.staged,status.unstaged,status.conflicted,times]))
    // A fetch without ref changes must not invalidate an in-progress pull.
    const remotes = info.remotes.map(r => ({
      name: r.name, endpoint:endpointOf(r), sameDestination:r.fetchUrl===r.pushUrl, caseConflict:conflicts.has(r.name),
      fetchUrl: publicUrl(r.fetchUrl), pushUrl: publicUrl(r.pushUrl), lastFetch:this.b.lastFetched(p,[r],r.name)
    }))
    return responses.workspace.parse({
      ambiguousUpstream, mergeRef:true, lastFetchAll:this.b.lastFetched(p,info.remotes),
      stamp, stagedStamp, remoteStamp, stashStamp, indexStamp:index, filesStamp, published, history: historyKey(refs), head: info.head, state: info.state, operation: info.operation, step, remotes, keptBranches: info.keptBranches ?? [],
      refs: {
        ...refs,
        branches: refs.branches.map(r => r.worktree ? { ...r, worktree: this.shared(r.worktree, d) ?? 'unshared' } : r),
        worktreeHeads: refs.worktreeHeads?.flatMap(w => {
          const id = this.shared(w.path, d)
          return id ? [{ ...w, path: id }] : []
        }),
        submodules: refs.submodules.map(m => ({ ...m, source:hash(modules.get(m.path)??m.url), url: publicUrl(modules.get(m.path) ?? m.url) }))
      },
      status, identity
    })
  }

  async read(d: Paired, project: string, q: Query) {
    const f = this.catalog.require(d, project, ...readNeeds(q))
    if (f.groupId) throw forbidden()
    if (f.plain && !['tab','files','folder','text','changedText','image','drafts','draft'].includes(q.kind)) throw invalid()
    if ('path' in q && q.path && !(q.kind==='changedText' && q.id)) await inside(f, q.path)
    if (q.kind === 'diff' && (q.target.kind === 'staged' || q.target.kind === 'unstaged')) await inside(f, q.target.path)
    const data = await this.load(d, f, q)
    this.catalog.verify(f)
    return responses[q.kind].parse(data)
  }

  private async load(d: Paired, f: Folder, q: Query): Promise<unknown> {
    const p = f.path
    const b = this.b
    switch (q.kind) {
      case 'tab': return this.tabs.preview(d,f)
      case 'workspace': {
        // Only for the screen. Neither belongs to what a stamp proves.
        const w=await this.workspace(d,f)
        const {staged,unstaged}=w.status
        const left=await macOnly(f,[...staged,...unstaged],w.refs.submodules)
        const counts=await b.changeCounts(p,{staged:staged.filter(c=>!left.has(c.path)),unstaged:unstaged.filter(c=>!left.has(c.path))})
        const mark=(files:Change[],sizes:Map<string,object>)=>files.map(c=>({...c,...sizes.get(c.path),macOnly:left.get(c.path)}))
        return {...w,status:{...w.status,staged:mark(staged,counts.staged),unstaged:mark(unstaged,counts.unstaged)}}
      }
      case 'remoteRefs': {
        const remote = (await b.getRepoInfo(p)).remotes.find(r => r.name === q.remote)
        if (!remote) throw stale()
        const text = await b.advertisedRefs(p, q.remote)
        const tags = new Map<string, { name: string; object: string; sha: string }>()
        const branches: { name: string; sha: string }[] = []
        for (const line of text.split('\n')) {
          const m = /^([0-9a-f]{40}(?:[0-9a-f]{24})?)\trefs\/(heads|tags)\/(.+?)(\^\{\})?$/.exec(line)
          if (!m) continue
          const [, sha, type, name, peeled] = m
          if (type === 'heads') branches.push({ name, sha })
          else if (!peeled) tags.set(name, { name, object: sha, sha })
          else { const tag = tags.get(name); if (tag) tag.sha = sha }
        }
        return { tags: [...tags.values()], branches, sameDestination: remote.fetchUrl === remote.pushUrl }
      }
      case 'log': {
        if (q.search?.mode === 'sha' && !/^[0-9a-f]{4,64}$/i.test(q.search.text)) return { commits: [], hasMore: false }
        if (q.search?.mode === 'path' && /^(?:[:/]|[A-Za-z]:)|(?:^|\/)\.\.(?:\/|$)|[\0\\]/.test(q.search.text)) throw invalid()
        const data = await b.getLog(p, { skip: q.skip, maxCount: q.limit, path: q.path, revisions: q.range ? [q.range.from + '..' + q.range.to] : q.revisions, search: q.search })
        // A reset or deletion between skip-based pages would silently hide
        // commits. Only merge pages from the same ordered set of tips.
        if (q.history && historyKey(await b.getRefs(p)) !== q.history) throw stale()
        return data
      }
      case 'details': return b.getCommitDetails(p, q.sha)
      case 'stash': return b.getStashDetails(p, q.index, q.sha)
      case 'compare': return b.getCompareFiles(p, q.from, q.to)
      case 'history': return b.getFileHistory(p, q.path, { maxCount: 500 })
      case 'blame': return b.getBlame(p, q.path, q.rev)
      case 'content': {
        const value = await b.getFileContent(p, q.path, q.rev)
        if (q.expected && contentId(value) !== q.expected) throw stale()
        return value
      }
      case 'diff': {
        const value = await b.getDiff(p, q.target, { context: q.context, ignoreWhitespace: q.ignoreWhitespace })
        return fileReview(b, p, q.target.kind, value)
      }
      case 'conflicts': {
        const value = await b.getConflictVersions(p, q.path)
        return { ...value, version: hash(JSON.stringify(value)) }
      }
      case 'reword': {
        const info=await b.getRewordInfo(p,q.sha)
        if (q.history && historyKey(await b.getRefs(p))!==q.history) throw stale()
        const reason=!info.reason ? null :
          info.reason.includes('shallow')?'Este clon solo incluye parte del historial. Descarga el resto en el Mac.':
          info.reason.includes('checked-out branch')?'Cambia a una rama que contenga este commit.':
          info.reason.includes('no commits')?'Crea el primer commit en el Mac.':
          'Termina o cancela la operación en curso antes de editar el mensaje.'
        return {...info,reason}
      }
      case 'todo': return rebasePlan(b,p,q.base)
      case 'message': {
        if ((await b.getRepoInfo(p)).head.sha!==q.sha) throw stale()
        const message=await b.getHeadMessage(p)
        if ((await b.getRepoInfo(p)).head.sha!==q.sha) throw stale()
        return message
      }
      case 'own': {
        if (!q.to) return b.getBranchOwnCommits(p,q.branch)
        const count=await b.lostOnMove(p,q.branch,q.to)
        if (count===null) throw stale()
        return count
      }
      case 'cleanup': {
        const data = await b.getBranchCleanup(p, { base: q.base, remote: q.remote })
        return { ...data, protected: await b.getProtectedBranches(p).catch(() => null),
          local: data.local.map(r => r.worktree ? { ...r, worktree: this.shared(r.worktree, d) ?? 'unshared' } : r) }
      }
      case 'worktrees': return worktreeRows(this.catalog,d,f)
      case 'recent': return b.recentAtHead(p, q.since)
      case 'reflog': return b.getReflog(p, q.ref)
      case 'lost': return b.getLostCommits(p)
      case 'dangling': return b.findDanglingCommits(p)
      case 'files': return b.listFiles(p)
      case 'folder': return b.listFolder(p, q.path)
      case 'text': case 'changedText': {
        const draft = q.kind === 'changedText' && q.id
        const target = draft ? await draftPath(b, f, draft) : join(p, q.path)
        try {
          return await b.readTextFile(target, { root: draft ? undefined : p, unless: q.kind === 'changedText' ? q.version : undefined })
        } catch (e) {
          if (e instanceof AdarError && e.code === 'INVALID_ARGUMENT') {
            if (e.message.includes('too large to edit')) throw new RemoteError('TOO_LARGE','Este archivo es demasiado grande para editarlo. Ábrelo en el Mac.')
            if (e.message.includes('not a text file') || e.message.includes('not UTF-8')) throw new RemoteError('BINARY','Es binario o tiene otra codificación. Ábrelo en el Mac.')
          }
          throw e
        }
      }
      case 'image': return b.readImageFile(join(p, q.path), { root: p })
      case 'drafts': return (await b.listDrafts(p)).map(({ path, title, size }) => ({ id: hash(path), title, size }))
      case 'draft': return b.readTextFile(await draftPath(b, f, q.id))
      case 'work': return b.prepareWorkReview(p, { since: q.since })
      case 'pulls': {
        const repo = await b.withProvider(p,()=>b.getPullRequests(p))
        if (!repo) return null
        const settings = await b.getSettings()
        return { ...repo, webUrl: publicUrl(repo.webUrl), pulls: repo.pulls.map(pr => ({
          marks: marksOf(settings, pullKey(repo,pr.number)),
          ...pr, url: publicUrl(pr.url), body: allows(d, f.id, 'files') ? pr.body : '',
          checkRuns: pr.checkRuns.map(c => ({ ...c, url: c.url ? publicUrl(c.url) : null }))
        })) }
      }
      case 'checks': return b.getPullRequestMergeChecks(p, q.number)
      case 'pullCommits': return b.getPullRequestCommits(p, q.number)
      case 'review': return b.withProvider(p,()=>b.getPullReview(p, q.number))
      case 'range': return b.withProvider(p,async()=>{
        const current = await b.getPullReview(p, q.number)
        if (current.headSha !== q.head || (q.baseSha??null) !== (current.baseSha || null)) throw stale()
        return b.preparePullReview(p, q.number, { head: q.head, baseRef: q.baseRef, baseSha: current.baseSha, since: q.since })
      })
    }
  }
}
