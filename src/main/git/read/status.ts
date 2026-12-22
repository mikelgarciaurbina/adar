// getStatus: staged / unstaged / untracked / conflicted files and branch tracking info.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { WorkingStatus } from '@shared/types'
import type { GitContext } from '../context'
import type { ReadOps } from '../ops'
import { parseStatusV2 } from '../parsers/status'
import { assertRepo, failed } from './common'

const TIMES_AT_ONCE = 500

export function createStatusOps(ctx: GitContext): Pick<ReadOps, 'getStatus' | 'getFileTimes'> {
  return {
    async getStatus(repo): Promise<WorkingStatus> {
      await assertRepo(ctx, repo)
      const args = ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']
      // GIT_OPTIONAL_LOCKS=0: never take index.lock just to refresh stat info (avoids racing writes).
      const res = await ctx.git(repo, args, { allowFailure: true, env: { GIT_OPTIONAL_LOCKS: '0' } })
      if (res.code !== 0) {
        if (/must be run in a work tree/i.test(res.stderr)) {
          // Bare repository: no working tree, nothing to stage.
          return { staged: [], unstaged: [], conflicted: [], branch: null, upstream: null, ahead: 0, behind: 0 }
        }
        failed(args, res)
      }
      return parseStatusV2(res.stdout)
    },
    async getFileTimes(repo, paths): Promise<Record<string, number>> {
      await assertRepo(ctx, repo)
      const times: Record<string, number> = Object.create(null)
      const asked = (Array.isArray(paths) ? paths : []).filter((p) => typeof p === 'string' && p && !path.isAbsolute(p) && !p.split(/[\\/]/).includes('..'))
      for (let i = 0; i < asked.length; i += TIMES_AT_ONCE) {
        await Promise.all(
          asked.slice(i, i + TIMES_AT_ONCE).map(async (p) => {
            const st = await fs.lstat(path.join(repo, p)).catch(() => null)
            if (st) times[p] = Math.floor(st.mtimeMs)
          })
        )
      }
      return times
    }
  }
}
