// Identity, submodules and the branches Clean up branches keeps (adar.keepBranch).

import { isKeepPattern } from '@shared/hosting'
import type { GitContext } from '../context'
import type { WriteOps } from '../ops'
import { invalid, lineArg, LITERAL_ENV } from './util'

type ConfigOps = Pick<WriteOps, 'setIdentity' | 'keepBranch' | 'updateSubmodules'>

/** Multi-valued key of the repository's own config (the common one, so every worktree shares it). */
export const KEEP_BRANCH_KEY = 'adar.keepBranch'

/** The repository's kept branch names and patterns, in the order they were added. */
export async function keptBranches(ctx: GitContext, repo: string): Promise<string[]> {
  const res = await ctx.git(repo, ['config', '--local', '--get-all', KEEP_BRANCH_KEY], { allowFailure: true })
  if (res.code !== 0) return []
  return [...new Set(res.stdout.split('\n').map((l) => l.trim()).filter(isKeepPattern))]
}

/** A value pattern for git config that matches exactly `value`. */
const exactly = (value: string) => `^${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`

/** A Mobile request names one exact top-level gitlink. A .gitmodules
 * entry by itself (for example after a failed status) isn't sufficient.
 * Leave ordinary Desktop updates and its configured strategies alone. */
export async function updateSubmodule(ctx:GitContext,repo:string,dir:string,recursive:boolean,opId:string,check:()=>void) {
  const index=await ctx.git(repo,['ls-files','--stage','-z','--',dir],{env:LITERAL_ENV})
  const entries=index.stdout.split('\0').filter(Boolean)
  const link=entries.length===1 && /^160000 [a-f0-9]{40,64} 0\t(.+)$/.exec(entries[0])
  if (!link || link[1]!==dir) throw invalid('Expected an indexed submodule')
  const args=['submodule','update','--init','--checkout','--progress',...(recursive?['--recursive']:[]),'--',dir]
  await ctx.exclusive(repo,()=>{
    check()
    return ctx.gitNetwork(repo,args,{opId,env:LITERAL_ENV})
  })
}

export function createConfigOps(ctx: GitContext): ConfigOps {
  return {
    async setIdentity(repo, name, email, scope = 'local') {
      const n = lineArg(name, 'name')
      const e = lineArg(email, 'email')
      if (/[<>]/.test(n)) throw invalid('The name must not contain "<" or ">"')
      if (/[<>\s]/.test(e)) throw invalid('The email must not contain spaces, "<" or ">"')
      if (scope !== 'local' && scope !== 'global') throw invalid('Invalid scope')
      if (repo === null) {
        await ctx.gitGlobal(['config', '--global', '--', 'user.name', n])
        await ctx.gitGlobal(['config', '--global', '--', 'user.email', e])
        return
      }
      if (scope === 'global') {
        // Run in the repository: a repository inside WSL has the distribution's global config.
        await ctx.git(repo, ['config', '--global', '--', 'user.name', n])
        await ctx.git(repo, ['config', '--global', '--', 'user.email', e])
        return
      }
      await ctx.exclusive(repo, async () => {
        await ctx.git(repo, ['config', '--local', '--', 'user.name', n])
        await ctx.git(repo, ['config', '--local', '--', 'user.email', e])
      })
    },

    async keepBranch(repo, name, keep) {
      if (!isKeepPattern(name)) throw invalid('Use a branch name, or a pattern such as env/*')
      if (typeof keep !== 'boolean') throw invalid('Invalid choice')
      await ctx.exclusive(repo, async () => {
        const kept = await keptBranches(ctx, repo)
        if (keep && !kept.includes(name)) await ctx.git(repo, ['config', '--local', '--add', '--', KEEP_BRANCH_KEY, name])
        else if (!keep && kept.includes(name)) await ctx.git(repo, ['config', '--local', '--unset-all', '--', KEEP_BRANCH_KEY, exactly(name)])
      })
    },

    async updateSubmodules(repo, opts = {}) {
      const args = ['submodule', 'update', '--progress']
      if (opts.init) args.push('--init')
      if (opts.recursive) args.push('--recursive')
      await ctx.exclusive(repo, async () => {
        await ctx.gitNetwork(repo, args)
      })
    }
  }
}
