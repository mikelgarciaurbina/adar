// Tags: create / delete locally, push / delete on a remote.

import { AdarError } from '@shared/errors'
import type { GitContext } from '../context'
import type { WriteOps } from '../ops'
import { arg, invalid, mapInvalid, nameArg, publishRef, withCode, failure } from './util'

type TagOps = Pick<WriteOps, 'createTag' | 'deleteTag' | 'pushTag' | 'deleteRemoteTag'>

export function createTagOps(ctx: GitContext): TagOps {
  return {
    async createTag(repo, name, sha, opts = {}) {
      const tag = nameArg(name, 'tag name')
      const target = arg(sha, 'commit')
      const message = typeof opts.message === 'string' && opts.message.trim() ? opts.message : undefined
      await ctx.exclusive(repo, async () => {
        try {
          if (message) await ctx.git(repo, ['tag', '-a', '-F', '-', '--cleanup=whitespace', tag, target], { input: message })
          else await ctx.git(repo, ['-c', 'tag.gpgSign=false', 'tag', tag, target])
        } catch (err) {
          throw mapInvalid(err, /already exists|not a valid tag name|failed to resolve/i)
        }
      })
    },

    async deleteTag(repo, name, expected) {
      const tag = nameArg(name, 'tag name')
      await ctx.exclusive(repo, async () => {
        if (expected!==undefined) {
          if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(expected)) throw invalid('Invalid expected tag')
          const args=['update-ref','--no-deref','-d','refs/tags/'+tag,expected]
          const result=await ctx.git(repo,args,{allowFailure:true})
          if (result.code) throw withCode(failure(args,result),'HEAD_MOVED')
        } else await ctx.git(repo, ['tag', '-d', tag])
      })
    },

    async pushTag(repo, remote, name, expected) {
      const r = arg(remote, 'remote')
      const tag = nameArg(name, 'tag name')
      if (expected!==undefined) return publishRef(ctx,repo,r,'refs/tags/'+tag,expected,false)
      await ctx.gitNetwork(repo, ['push', r, `refs/tags/${tag}`])
    },

    async deleteRemoteTag(repo, remote, name, expected) {
      const r = arg(remote, 'remote')
      const tag = nameArg(name, 'tag name')
      if (expected!==undefined) {
        const ref='refs/tags/'+tag
        try { return await publishRef(ctx,repo,r,ref,expected,true) }
        catch (err) {
          if (!(err instanceof AdarError && err.code==='HEAD_MOVED')) throw err
          const there=await ctx.gitNetwork(repo,['ls-remote','--',r,ref]).catch(()=>{throw err})
          if (there.stdout.trim()) throw err
          return // Already absent. Never issue an unguarded second delete.
        }
      }
      await ctx.gitNetwork(repo, ['push', r, '--delete', `refs/tags/${tag}`])
    }
  }
}
