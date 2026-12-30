// Backend composition: the GitContext, startup/system services, the read side
// (./git/read) and the write side (./git/write) assembled into one AdarApi.
// Used by Electron IPC (main/index.ts) and the HTTP dev bridge (server/devServer.ts).

import { existsSync } from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { mobileRemoteName } from '../../packages/core/references'
import { API_METHODS, type AdarApi } from '@shared/api'
import { AdarError } from '@shared/errors'
import type { AdarEvent } from '@shared/types'
import { createGitContext, repoFolderNotFound, type GitContext } from './git/context'
import { HOSTING_METHODS, WRITE_METHODS, type HostingMethod, type WriteMethod } from './git/ops'
import { parseGitmodulesConfig } from './git/parsers/refs'
import { worktreeDetails } from './git/read/worktrees'
import { ownCommits } from './git/read/refs'
import { checkoutKnown, createBranchOps, mergeTitle, protectUntracked, type KnownCheckout } from './git/write/branches'
import { createRewordOps } from './git/write/reword'
import { committedNames, confirmedCommit, recentAtHead } from './git/read/reflog'
import { changeCounts } from './git/read/changeCounts'
import { commitsBetween, isAncestor } from './git/read/activity'
import type { AgentCommit } from '@shared/agents'
import type { FolderRepoOps } from './git/read/repo'
import { createFileOps, type FileGuard } from './files'
import { createReadOps } from './git/read'
import { createWorktreeWriteOps } from './git/write/worktrees'
import { selectedStash, type StashSelection } from './git/write/selectedStash'
import { updateSubmodule } from './git/write/config'
import { branchUpstream } from './git/write/util'
import { FetchHistory } from './git/fetchHistory'
import { createWriteOps } from './git/write'
import { createHostingOps } from './hosting'
import type { PlatformAdapter } from './platform'
import { createSystemServices, type SystemOptions } from './system'
import type { ActivityTracker } from './system/activity'
import type { TerminalManager } from './terminal/manager'

export interface BackendDeps {
  platform: PlatformAdapter
  emit: (event: AdarEvent) => void
  /** Optional startup overrides (tests disable the login-shell PATH lookup, for example). */
  system?: Partial<SystemOptions>
}

export type Backend = AdarApi & FolderRepoOps & {
  /** Private to main. Check a reviewed version and invoke existing operations under their normal repository lock. */
  withProvider<T>(repo: string, run: () => Promise<T>): Promise<T>
  inRepository<T>(repo: string | string[], run: () => Promise<T>, signal?: AbortSignal): Promise<T>
  checkedFiles(guard: FileGuard): Pick<AdarApi, 'saveTextFile' | 'createFile' | 'createFolder' | 'createDraft' | 'deleteDraft'>
  checkedWorktrees(check:NonNullable<Parameters<typeof createWorktreeWriteOps>[1]>):ReturnType<typeof createWorktreeWriteOps>
  scopedWorktrees(repo: string, allowed: (path: string) => boolean): ReturnType<typeof worktreeDetails>
  lostOnMove(repo:string,branch:string,to:string):Promise<number|null>
  checkoutKnown(repo:string,spec:KnownCheckout,check:()=>void):Promise<void>
  checkedReset(check:()=>Promise<void>):AdarApi['reset']
  checkedReword(check:()=>Promise<void>):AdarApi['rewordCommit']
  /** `merge`: only what merging that commit would write, not its whole tree. */
  protectUntracked(repo:string,sha:string,merge?:boolean):Promise<void>
  lastFetched: FetchHistory['last']
  trackedBranch(repo:string,branch:string):ReturnType<typeof branchUpstream>
  publishedCommit(repo:string,sha:string):Promise<boolean|null>
  stashSelection(repo:string,selection:StashSelection):ReturnType<typeof selectedStash>
  moduleUrls(repo:string):Promise<Map<string,string>>
  updateSubmodule(repo:string,dir:string,recursive:boolean,opId:string,check:()=>void): Promise<void>
  indexVersion(repo: string): Promise<string>
  recentAtHead(repo: string, since: number): ReturnType<typeof recentAtHead>
  confirmedCommit(repo:string, before:string|null, branch:string|null, sha:string, amend:boolean, asked?:{message:string;names:string[]}):Promise<boolean>
  committedNames(repo:string, before:string|null, sha:string):Promise<string[]>
  changeCounts(repo:string, status:Parameters<typeof changeCounts>[2]):ReturnType<typeof changeCounts>
  mergeTitle(repo:string, ref:string, sha:string):Promise<string>
  turnCommits(repo:string, from:string, to:string):Promise<AgentCommit[]|null>
  advertisedRefs(repo: string, remote: string): Promise<string>
  pushUrls(repo:string,remote:string):Promise<string[]>
  containsCommit(repo:string,tip:string,commit:string):Promise<boolean|undefined>
  dispose(): Promise<void>
  /** The terminals Adar runs (desktop app only): the host tells it when no window draws them. */
  terminals: TerminalManager | null
}

type ReadMethod = Exclude<keyof AdarApi, WriteMethod | HostingMethod>

const NOT_READ: ReadonlySet<string> = new Set([...WRITE_METHODS, ...HOSTING_METHODS])
const READ_METHODS = API_METHODS.filter((m) => !NOT_READ.has(m)) as ReadMethod[]

/**
 * Wait for the startup services (PATH fix, askpass) before spawning git, so the very first
 * commands already see the user's PATH and credential prompts. Bounded by ~3 s.
 */
function gateContext(ctx: GitContext, ready: Promise<void>): GitContext {
  return {
    ...ctx,
    git: (repo, args, opts) => ready.then(() => ctx.git(repo, args, opts)),
    gitGlobal: (args, opts) => ready.then(() => ctx.gitGlobal(args, opts)),
    gitNetwork: (repo, args, opts) => ready.then(() => ctx.gitNetwork(repo, args, opts))
  }
}

/** Tell the commit tracker about every operation Adar runs that may commit, move a branch or push. */
function ownContext(ctx: GitContext, activity: ActivityTracker): GitContext {
  const mark = <T>(repo: string | null | undefined, run: () => Promise<T>): Promise<T> => {
    if (!repo) return run()
    activity.ownStart(repo)
    return run().finally(() => activity.ownEnd(repo))
  }
  return {
    ...ctx,
    exclusive: (repo, fn) => mark(repo, () => ctx.exclusive(repo, fn)),
    gitNetwork: (repo, args, opts) => mark(repo ?? opts?.cwd, () => ctx.gitNetwork(repo, args, opts))
  }
}

/** Copy methods bound to their owner (works for object literals and class instances alike). */
function bindMethods<T extends object, K extends keyof T & string>(obj: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>
  for (const k of keys) {
    const v = obj[k]
    out[k] = (typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(obj) : v) as T[K]
  }
  return out
}

/** Methods whose first argument is not the root of an open repository. */
const NON_REPO_METHODS: ReadonlySet<string> = new Set([
  'getAppInfo',
  'pickDirectory',
  'wslHomeFolder',
  'openExternal',
  'showInFolder',
  'openInTerminal',
  'openInEditor',
  'getSettings',
  'updateSettings',
  'getRecentRepos',
  'removeRecentRepo',
  'findRepositories',
  'answerCredentialRequest',
  'readTextFile',
  'readImageFile',
  'saveTextFile',
  'pathKind',
  'pickFile',
  'findProjectLogo',
  'keepProjectLogo',
  'pickProjectIcon',
  'readProjectIcon',
  'readMarkdownFile',
  'markdownImage',
  'markdownLink',
  'pickMarkdownFile',
  'markdownDefaultApp',
  'setMarkdownDefaultApp',
  'watchAgents',
  'notifyAgent',
  'terminalOpen',
  'terminalAttach',
  'terminalWrite',
  'terminalPut',
  'terminalRun',
  'terminalMissing',
  'terminalResize',
  'terminalAck',
  'terminalSeen',
  'terminalClose',
  'terminalList',
  'notifyTerminal',
  'openRepo',
  'openFolder',
  'trustedRepos',
  'revokeTrust',
  'trustRepo',
  'closeRepo',
  'initRepo',
  'cloneRepo',
  'getGithubConnection',
  'connectGithub',
  'disconnectGithub',
  'startGithubSignIn',
  'checkGithubSignIn',
  'cancelGithubSignIn',
  'getBitbucketConnections',
  'connectBitbucket',
  'disconnectBitbucket',
  'getGitlabConnections',
  'connectGitlab',
  'disconnectGitlab',
  'getAzureConnections',
  'connectAzure',
  'disconnectAzure'
])

/**
 * Failures caused by the repository folder having vanished (moved, deleted, unmounted) are
 * NOT_FOUND whatever step noticed it first — a raw ENOENT from a file read, NOT_A_REPO from
 * `git rev-parse`... — so the UI can offer to remove the tab instead of e.g. "initialise here".
 */
export function missingRepoError(err: unknown, repo: unknown): unknown {
  if (err instanceof AdarError && (err.code === 'NOT_FOUND' || err.code === 'INVALID_ARGUMENT' || err.code === 'CANCELLED')) return err
  if (typeof repo !== 'string' || !path.isAbsolute(repo) || existsSync(repo)) return err
  return repoFolderNotFound(repo, err instanceof AdarError ? err.command : undefined)
}

/** Wrap the repository methods so missingRepoError() applies to every one of them. */
function guardRepoMethods(api: AdarApi): void {
  const target = api as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  for (const m of API_METHODS) {
    if (NON_REPO_METHODS.has(m)) continue
    const fn = target[m]
    target[m] = async (...args: unknown[]) => {
      try {
        return await fn(...args)
      } catch (err) {
        throw missingRepoError(err, args[0])
      }
    }
  }
}

export function createBackend(deps: BackendDeps): Backend {
  const base = createGitContext(deps.platform, deps.emit)
  const services = createSystemServices(base, deps.platform, deps.emit, deps.system)
  const ctx = gateContext(base, services.ready)
  // Only inRepository creates a scope. Nested AdarApi writes reuse its lock.
  // Mark it inactive before releasing it, including for any delayed callbacks.
  const locks = new AsyncLocalStorage<{ repos: Set<string>; active: boolean; signal?: AbortSignal }>()
  ctx.cancellable = (repo, run) => {
    const lock = locks.getStore()
    const signal = lock?.active && lock.repos.has(repo) ? lock.signal : undefined
    return base.cancellable(repo, signal ? local => run(AbortSignal.any([local, signal])) : run)
  }
  ctx.exclusive = (repo, fn) => {
    const lock = locks.getStore()
    return lock?.active && lock.repos.has(repo) ? fn() : base.exclusive(repo, fn)
  }

  const read = createReadOps(ctx, services)
  // What Adar itself commits or pushes is not news.
  const own = ownContext(ctx, services.activity)
  const fetches = new FetchHistory()
  const write = createWriteOps(own, fetches)
  const hosting = createHostingOps(own, services)

  let disposed: Promise<void> | null = null
  const backend: Backend = {
    ...bindMethods(read, READ_METHODS),
    ...bindMethods(write, WRITE_METHODS),
    ...bindMethods(hosting, HOSTING_METHODS),
    terminals: services.terminals,
    openExactRepo: read.openExactRepo,
    initNewRepo: read.initNewRepo,
    cloneNewRepo: read.cloneNewRepo,
    withProvider: hosting.withProvider,
    lostOnMove:(repo,branch,to)=>ownCommits(ctx,repo,branch,to),
    checkoutKnown:(repo,spec,check)=>checkoutKnown(own,repo,spec,check),
    checkedReset:check=>createBranchOps(own,check).reset,
    checkedReword:check=>createRewordOps(own,check).rewordCommit,
    protectUntracked:(repo,sha,merge)=>protectUntracked(ctx,repo,sha,merge),
    lastFetched: fetches.last.bind(fetches),
    trackedBranch: (repo,branch) => branchUpstream(ctx,repo,branch),
    async publishedCommit(repo,sha) {
      // Include remote tips which have advanced beyond the requested commit.
      const r=await ctx.git(repo,['for-each-ref','--count=1','--format=%(refname)','--contains='+sha,'refs/remotes/'],{allowFailure:true})
      return r.code===0 ? !!r.stdout.trim() : null
    },
    stashSelection: (repo,selection)=>selectedStash(own,repo,selection),
    async moduleUrls(repo) {
      const [file,config]=await Promise.all([
        ctx.git(repo,['config','-z','-f','.gitmodules','--get-regexp','^submodule\\..*\\.(path|url)$'],{allowFailure:true}),
        ctx.git(repo,['config','-z','--get-regexp','^submodule\\..*\\.url$'],{allowFailure:true})
      ])
      return parseGitmodulesConfig(file.stdout,config.stdout)
    },
    updateSubmodule: (repo,dir,recursive,opId,check)=>updateSubmodule(own,repo,dir,recursive,opId,check),
    checkedFiles: guard => createFileOps(ctx, guard),
    checkedWorktrees: check => createWorktreeWriteOps(own,check),
    scopedWorktrees: (repo, allowed) => worktreeDetails(ctx, repo, allowed),
    inRepository<T>(repo: string | string[], fn: () => Promise<T>, signal?: AbortSignal) {
      // Worktree operations can affect two folders. Always take both locks
      // in the same order, even when two devices start from opposite ends.
      const paths = [...new Set(typeof repo === 'string' ? [repo] : repo)].sort()
      const lock = { repos: new Set(paths), active: true, signal }
      const enter = async (index: number): Promise<T> => {
        if (index < paths.length) return base.exclusive(paths[index], () => enter(index + 1))
        try { return await locks.run(lock, fn) }
        finally { lock.active = false }
      }
      return enter(0)
    },
    async advertisedRefs(repo, remote) {
      // Only configured names, never a URL from a Mobile query.
      if (!mobileRemoteName(remote) || !(await read.getRepoInfo(repo)).remotes.some(r => r.name === remote)) {
        throw new Error('Unknown remote')
      }
      const result = await ctx.gitNetwork(repo, ['ls-remote', '--tags', '--heads', '--', remote])
      return result.stdout
    },
    async pushUrls(repo,remote) {
      if (!mobileRemoteName(remote)) throw new Error('Invalid remote')
      return (await ctx.git(repo,['remote','get-url','--push','--all',remote])).stdout.trimEnd().split(/\r?\n/)
    },
    async containsCommit(repo,tip,commit) {
      // Absence is only conclusive with complete history and a successful
      // ancestry check. Do not fetch missing objects during a receipt lookup.
      const read={allowFailure:true,env:{GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1'}}
      const ancestry=await ctx.git(repo,['merge-base','--is-ancestor',commit,tip],read)
      if (ancestry.code===0) return true
      if (ancestry.code!==1) return
      const shallow=await ctx.git(repo,['rev-parse','--is-shallow-repository'],read)
      if (shallow.code===0 && shallow.stdout.trim()==='false') return false
    },
    recentAtHead: (repo, since) => recentAtHead(ctx, repo, since),
    confirmedCommit: (repo,before,branch,sha,amend,asked)=>confirmedCommit(ctx,repo,before,branch,sha,amend,asked),
    committedNames: (repo,before,sha)=>committedNames(ctx,repo,before,sha),
    changeCounts: (repo,status)=>changeCounts(ctx,repo,status),
    mergeTitle: (repo,ref,sha)=>mergeTitle(ctx,repo,ref,sha),
    async turnCommits(repo,from,to) {
      if (!await isAncestor(ctx,repo,from,to)) return null
      return (await commitsBetween(ctx,repo,from,to,21)).commits
    },
    async indexVersion(repo) {
      const { stdout } = await ctx.git(repo, ['ls-files', '--stage', '-z'])
      return createHash('sha256').update(stdout).digest('hex')
    },
    dispose() {
      if (!disposed) disposed = services.dispose()
      return disposed
    }
  }
  guardRepoMethods(backend)
  return backend
}
