// Branches & HEAD: checkout, create/delete/rename, upstreams, fast-forward, moving a branch, reset.

import type { Stats } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { AdarError } from '@shared/errors'
import type { ResetMode } from '@shared/types'
import type { GitContext } from '../context'
import type { WriteOps } from '../ops'
import {
  assertHead,
  arg,
  currentBranch,
  invalid,
  listRemotes,
  mapInvalid,
  nameArg,
  notFound,
  optionalArg,
  reclassifyDirty,
  refExists,
  resolveCommit,
  splitRemoteRef,
  tryResolveCommit
} from './util'

type BranchOps = Pick<
  WriteOps,
  'checkout' | 'createBranch' | 'deleteBranch' | 'renameBranch' | 'setUpstream' | 'fastForwardBranch' | 'moveBranch' | 'reset'
>

const RESET_MODES: readonly ResetMode[] = ['soft', 'mixed', 'hard', 'keep']

export type KnownCheckout = {sha:string;branch?:string;remote?:string}

/** The title Git gives the merge of a name, for a merge of the exact commit
 * reviewed: that one alone would be called "Merge commit '69f3…'". */
export async function mergeTitle(ctx:GitContext,repo:string,ref:string,sha:string) {
  const [,group,name]=/^refs\/(heads|remotes|tags)\/([^\n]+)$/.exec(ref) ?? []
  if (!name || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(sha)) throw invalid('Expected a branch or a tag')
  const type=group==='heads'?'branch':group==='tags'?'tag':'remote-tracking branch'
  const {stdout}=await ctx.git(repo,['fmt-merge-msg','--no-log'],{input:`${sha}\t\t${type} '${name}' of .\n`})
  return stdout.trim()
}

/** Git's --keep can replace an ignored file, and so can a merge. Read the
 * additions from the destination's point of view (missing from the index,
 * even after a staged deletion) and look at what is on disk in their place.
 * It may go only if Git tracks it: the same file under another case, a file
 * that becomes a folder or a folder of tracked files that becomes a file.
 * The mobile review cannot have covered anything else. */
export async function protectUntracked(ctx:GitContext,repo:string,sha:string,merge=false) {
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(sha)) throw invalid('Expected a commit')
  let tree=sha
  if (merge) {
    // A merge does not bring back what this side stopped tracking. Ask Git for
    // the files it would leave. Before 2.38 it cannot say: check every one.
    const result=await ctx.git(repo,['merge-tree','--write-tree','-z','--name-only','HEAD',sha],{allowFailure:true})
    const [written]=result.stdout.split('\0')
    if (result.code<2 && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(written)) tree=written
  }
  const {stdout}=await ctx.git(repo,['diff','--cached','--no-ext-diff','--no-textconv','--no-renames',
    '--name-only','-z','--diff-filter=D',tree,'--'])
  const paths=stdout.split('\0').filter(Boolean)
  const directories=new Set<string>()
  const occupied=new Map<string,Stats>()
  const stop=()=>new AdarError({code:'DIRTY_WORKTREE',message:'An untracked file could be overwritten.'})
  const at=(name:string)=>lstat(join(repo,name)).catch(e=>{ if (e.code!=='ENOENT') throw stop() })
  const check=async (name:string)=>{
    const parts=name.split('/')
    if (parts.some(part=>!part || part==='.' || part==='..' || part.includes('\ufffd'))) throw stop()
    for (let i=1;i<=parts.length;i++) {
      const path=parts.slice(0,i).join('/')
      if (i<parts.length && directories.has(path)) continue
      const st=await at(path)
      if (!st) break
      if (i<parts.length && st.isDirectory()) directories.add(path)
      else { occupied.set(path,st);break }
    }
  }
  for (let i=0;i<paths.length;i+=48) await Promise.all(paths.slice(i,i+48).map(check))
  if (!occupied.size) return
  // Names that differ in case can be one file or two, depending on the disk.
  const key=(name:string)=>name.normalize('NFC').toLowerCase()
  const tracked=new Map<string,string[]>()
  for (const name of (await ctx.git(repo,['ls-files','-z'])).stdout.split('\0')) {
    if (name) tracked.set(key(name),[...tracked.get(key(name))??[],name])
  }
  const release=async (name:string,st:Stats)=>{
    if (st.isDirectory()) {
      for (const child of await readdir(join(repo,name)).catch(()=>{ throw stop() })) {
        const path=name+'/'+child, inner=await at(path)
        if (inner) await release(path,inner)
      }
      return
    }
    for (const known of tracked.get(key(name))??[]) {
      const same=await at(known)
      if (same && same.ino===st.ino && same.dev===st.dev) return
    }
    throw stop()
  }
  const found=[...occupied]
  for (let i=0;i<found.length;i+=48) await Promise.all(found.slice(i,i+48).map(([name,st])=>release(name,st)))
}

/** Mobile has already reviewed a specific local or remote branch. Git's
 * convenience guessing could silently use a different local branch. */
export function checkoutKnown(ctx:GitContext,repo:string,spec:KnownCheckout,check:()=>void) {
  return ctx.exclusive(repo,async()=>{
    const {sha,branch,remote}=spec
    if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(sha)) throw invalid('Expected a commit')
    const args=['switch','--no-guess','--no-recurse-submodules','--no-overwrite-ignore']
    if (!branch) args.push('--detach',sha)
    else {
      nameArg(branch,'branch name')
      if (remote) nameArg(remote,'remote')
      const local='refs/heads/'+branch
      const ref=remote?'refs/remotes/'+remote+'/'+branch:local
      const actual=await ctx.git(repo,['show-ref','--verify','--hash',ref],{allowFailure:true})
      if (actual.code || actual.stdout.trim()!==sha || remote && await refExists(ctx,repo,local))
        throw new AdarError({code:'HEAD_MOVED',message:'The selected branch has changed.'})
      if (remote) args.push('--track','-c',branch,ref)
      else args.push('--',branch)
    }
    check()
    try { await ctx.git(repo,args) } catch(err) { throw reclassifyDirty(err) }
  })
}

export function createBranchOps(ctx: GitContext, beforeReset?:()=>Promise<void>): BranchOps {
  /** Run a command that changes the worktree, surfacing local-change refusals as DIRTY_WORKTREE. */
  const worktreeCmd = async (repo: string, args: string[]) => {
    try {
      await ctx.git(repo, args)
    } catch (err) {
      throw reclassifyDirty(err)
    }
  }

  /** "origin/HEAD" → "origin/main" (symbolic remote HEAD). */
  const derefRemoteHead = async (repo: string, ref: string): Promise<string> => {
    const res = await ctx.git(repo, ['symbolic-ref', '--quiet', `refs/remotes/${ref}`], { allowFailure: true })
    const target = res.stdout.trim()
    return res.code === 0 && target.startsWith('refs/remotes/') ? target.slice('refs/remotes/'.length) : ref
  }

  return {
    async checkout(repo, ref, opts = {}) {
      const raw = arg(ref, 'ref')
      const force = opts.force ? ['--force'] : []
      await ctx.exclusive(repo, async () => {
        const localName = raw.startsWith('refs/heads/') ? raw.slice('refs/heads/'.length) : raw
        if (await refExists(ctx, repo, `refs/heads/${localName}`)) {
          await worktreeCmd(repo, ['checkout', ...force, localName, '--'])
          return
        }
        let target = raw.startsWith('refs/remotes/') ? raw.slice('refs/remotes/'.length) : raw
        if (await refExists(ctx, repo, `refs/remotes/${target}`)) {
          const remotes = await listRemotes(ctx, repo)
          let split = splitRemoteRef(target, remotes)
          if (split?.branch === 'HEAD') {
            target = await derefRemoteHead(repo, target)
            split = splitRemoteRef(target, remotes)
          }
          // Remote-tracking ref of a remote that is no longer configured: use the first path segment.
          const local = split?.branch ?? target.slice(target.indexOf('/') + 1)
          if (local && local !== 'HEAD') {
            if (await refExists(ctx, repo, `refs/heads/${local}`)) {
              await worktreeCmd(repo, ['checkout', ...force, local, '--'])
            } else {
              await worktreeCmd(repo, ['checkout', ...force, '-b', local, '--track', target, '--'])
            }
            return
          }
        }
        await resolveCommit(ctx, repo, raw)
        await worktreeCmd(repo, ['checkout', ...force, '--detach', raw, '--'])
      })
    },

    async createBranch(repo, name, startPoint, opts = {}) {
      const branch = nameArg(name, 'branch name')
      const start = optionalArg(startPoint, 'start point')
      await ctx.exclusive(repo, async () => {
        const from = start?.replace(/^refs\/remotes\//, '')
        const other = from && (await refExists(ctx, repo, `refs/remotes/${from}`)) && splitRemoteRef(from, await listRemotes(ctx, repo))?.branch !== branch
        // Git would make it track the branch it starts from, and Push would then go straight to that one.
        const track = other ? ['--no-track'] : []
        const args = opts.checkout ? ['checkout', ...track, '-b', branch] : ['branch', ...track, branch]
        if (start) args.push(start)
        try {
          await ctx.git(repo, args)
        } catch (err) {
          throw mapInvalid(reclassifyDirty(err), /already exists|not a valid branch name|not a valid object name/i)
        }
      })
    },

    async deleteBranch(repo, name, opts = {}) {
      const branch = nameArg(name, 'branch name')
      await ctx.exclusive(repo, async () => {
        try {
          if (opts.expect && (await tryResolveCommit(ctx, repo, `refs/heads/${branch}`)) !== opts.expect) {
            throw new AdarError({ code: 'HEAD_MOVED', message: `${branch} has moved since, so it was not deleted.` })
          }
          await ctx.git(repo, ['branch', opts.force ? '-D' : '-d', branch])
        } catch (err) {
          throw mapInvalid(err, /cannot delete branch .* (checked out|used by worktree)/i)
        }
      })
    },

    async renameBranch(repo, oldName, newName) {
      const from = nameArg(oldName, 'branch name')
      const to = nameArg(newName, 'new branch name')
      await ctx.exclusive(repo, async () => {
        try {
          await ctx.git(repo, ['branch', '-m', from, to])
        } catch (err) {
          throw mapInvalid(err, /already exists|not a valid branch name/i)
        }
      })
    },

    async setUpstream(repo, branch, upstream) {
      const b = nameArg(branch, 'branch name')
      await ctx.exclusive(repo, async () => {
        if (upstream === null || upstream === undefined || upstream === '') {
          const res = await ctx.git(repo, ['branch', '--unset-upstream', b], { allowFailure: true })
          if (res.code !== 0 && !/has no upstream information/i.test(res.stderr)) {
            await ctx.git(repo, ['branch', '--unset-upstream', b]) // rethrow with the standard error
          }
          return
        }
        const up = arg(upstream, 'upstream')
        const res = await ctx.git(repo, ['branch', `--set-upstream-to=${up}`, b], { allowFailure: true })
        if (res.code === 0) return
        // The remote branch may not exist yet (never pushed): write the config directly.
        if (/does not exist|not a valid|no such branch/i.test(res.stderr)) {
          if (!(await refExists(ctx, repo, `refs/heads/${b}`))) throw notFound(`Branch ${b} does not exist`)
          const split = splitRemoteRef(up, await listRemotes(ctx, repo))
          if (split) {
            await ctx.git(repo, ['config', `branch.${b}.remote`, split.remote])
            await ctx.git(repo, ['config', `branch.${b}.merge`, `refs/heads/${split.branch}`])
            return
          }
        }
        await ctx.git(repo, ['branch', `--set-upstream-to=${up}`, b])
      })
    },

    async fastForwardBranch(repo, branch, to) {
      const b = nameArg(branch, 'branch name')
      const target = arg(to, 'target')
      await ctx.exclusive(repo, async () => {
        if (!(await refExists(ctx, repo, `refs/heads/${b}`))) throw notFound(`Branch ${b} does not exist`)
        if ((await currentBranch(ctx, repo)) === b) {
          await worktreeCmd(repo, ['merge', '--ff-only', target])
          return
        }
        // Refuse to move a branch checked out in another worktree.
        const wt = await ctx.git(repo, ['worktree', 'list', '--porcelain'], { allowFailure: true })
        if (wt.code === 0 && wt.stdout.split('\n').some((l) => l.trim() === `branch refs/heads/${b}`)) {
          throw invalid(`${b} is checked out in another worktree`)
        }
        const toSha = await resolveCommit(ctx, repo, target)
        const oldSha = await resolveCommit(ctx, repo, `refs/heads/${b}`)
        if (oldSha === toSha) return
        const anc = await ctx.git(repo, ['merge-base', '--is-ancestor', oldSha, toSha], { okCodes: [0, 1] })
        if (anc.code !== 0) throw invalid(`Cannot fast-forward ${b} to ${target}: not a fast-forward`)
        await ctx.git(repo, ['update-ref', '-m', `adar: fast-forward ${b} to ${target}`, `refs/heads/${b}`, toSha, oldSha])
      })
    },

    async moveBranch(repo, branch, to, from) {
      const b = nameArg(branch, 'branch name')
      const target = arg(to, 'target')
      const expected = arg(from, 'current commit')
      await ctx.exclusive(repo, async () => {
        if (!(await refExists(ctx, repo, `refs/heads/${b}`))) throw notFound(`Branch ${b} does not exist`)
        // A checked-out branch moves with its files (reset); this only moves the branch itself.
        const wt = await ctx.git(repo, ['worktree', 'list', '--porcelain'], { allowFailure: true })
        if ((await currentBranch(ctx, repo)) === b || (wt.code === 0 && wt.stdout.split('\n').some((l) => l.trim() === `branch refs/heads/${b}`))) {
          throw invalid(`${b} is checked out`)
        }
        const toSha = await resolveCommit(ctx, repo, target)
        const fromSha = await resolveCommit(ctx, repo, expected)
        // update-ref refuses when the branch is no longer at `from` (it moved since Adar looked).
        try {
          await ctx.git(repo, ['update-ref', '-m', `adar: move ${b} to ${target}`, `refs/heads/${b}`, toSha, fromSha])
        } catch (err) {
          throw mapInvalid(err, /cannot lock ref|is at .* but expected/i)
        }
      })
    },

    async reset(repo, target, mode, expect) {
      const t = arg(target, 'target')
      if (!RESET_MODES.includes(mode)) throw invalid(`Invalid reset mode: ${String(mode)}`)
      await ctx.exclusive(repo, async () => {
        await assertHead(ctx, repo, expect)
        const sha=await resolveCommit(ctx, repo, t)
        if (beforeReset) {
          if (mode==='keep' || mode==='hard') await protectUntracked(ctx,repo,sha)
          await beforeReset()
          await assertHead(ctx,repo,expect)
        }
        await worktreeCmd(repo, ['reset', '-q', `--${mode}`, t, '--'])
      })
    }
  }
}
