// Worktrees: adding one (an existing branch, or a new one from a start point), removing, locking and
// forgetting the ones whose folder is gone. Only worktrees git lists can be removed or locked, never the
// main one or the one the request comes from.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { GitContext } from '../context'
import type { WriteOps } from '../ops'
import { listWorktrees, type ListedWorktree } from '../read/worktrees'
import { gitPath } from '../runner'
import { arg, invalid, nameArg, optionalArg, withCode } from './util'
import { AdarError } from '@shared/errors'

type WorktreeOps = Pick<WriteOps, 'addWorktree' | 'removeWorktree' | 'setWorktreeLocked' | 'pruneWorktrees'>

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/

const real = (p: string) => fs.realpath(p).catch(() => path.resolve(p))

/** A folder for a new worktree: absolute, not there yet, in a folder that is. */
async function newFolder(value: unknown): Promise<string> {
  if (typeof value !== 'string' || !value.trim()) throw invalid('Choose a folder for the worktree')
  if (CONTROL_RE.test(value)) throw invalid('Invalid folder name')
  if (!path.isAbsolute(value)) throw invalid('The worktree folder must be an absolute path')
  const abs = path.resolve(value)
  if (await fs.lstat(abs).then(() => true, () => false)) throw invalid(`${abs} already exists. Choose a folder that does not exist yet.`)
  const parent = path.dirname(abs)
  if (!(await fs.stat(parent).then((s) => s.isDirectory(), () => false))) throw invalid(`The folder ${parent} does not exist`)
  return abs
}

/** Where disks are mounted: a folder missing right there is a disk that is not connected. */
const MOUNT_PARENTS = process.platform === 'darwin' ? [/^\/Volumes$/, /^\/Network(?:\/.*)?$/, /^\/System\/Volumes$/]
  : process.platform === 'win32' ? [/^\\\\wsl(?:\$|\.localhost)\\[^\\]+\\mnt$/i]
  : [/^\/mnt$/, /^\/media(?:\/[^/]+)?$/, /^\/run\/media(?:\/[^/]+)?$/, /^\/net(?:\/[^/]+)?$/]

/**
 * Why a worktree's folder may be missing without having been deleted, or null when it was: the nearest folder above it
 * that is still there tells. In doubt it is its disk, since git would forget a worktree whose work is still on it.
 */
export async function missingDisk(target: string): Promise<string | null> {
  const unplugged = `The disk of ${target} is not connected. Reconnect it before pruning.`
  const parent = path.dirname(path.resolve(target))
  let above = parent
  for (;;) {
    try {
      // Through links: one that leads nowhere is a folder that is not there.
      if ((await fs.stat(above)).isDirectory()) break
      return null
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR') return unplugged
    }
    const to = await fs.readlink(above).catch(() => null)
    if (to !== null) return missingDisk(path.join(path.resolve(path.dirname(above), to), path.relative(above, target))).then((why) => why && unplugged)
    // A drive or a network share that does not answer.
    if (above === path.dirname(above)) return unplugged
    above = path.dirname(above)
  }
  const real = await fs.realpath(above).catch(() => null)
  if (real === null || MOUNT_PARENTS.some((re) => re.test(real))) return unplugged
  if (above === parent) return null
  // Folders at the top of the disk are mounted more often than deleted.
  if (process.platform !== 'win32' && real === '/') return unplugged
  // A disk can be mounted anywhere, on a folder that stays there with nothing in it.
  const names = await fs.readdir(above).catch(() => [])
  return names.length ? null : `${above} is empty. Reconnect the disk of ${target} or, if its folder was deleted, delete ${above} too before pruning.`
}

/** A scoped caller rechecks its grants and reviewed metadata at the last
 * possible point, after list/realpath calls and after the repository lock. */
export function createWorktreeWriteOps(ctx: GitContext, check?: (entries: ListedWorktree[])=>void): WorktreeOps {
  /** A listed worktree other than the main one and `repo` itself. */
  const linked = async (repo: string, value: unknown, remove = false) => {
    const target = path.resolve(arg(value, 'worktree'))
    const list = await listWorktrees(ctx, repo)
    const here = await real(repo)
    const i = list.findIndex((w) => w.path === target)
    if (i < 0) throw invalid(`${target} is not a worktree of this repository`)
    if (i === 0) throw invalid(remove ? 'The main worktree cannot be removed' : 'The main worktree cannot be locked')
    if (remove) {
      // Removing an ignored directory can also remove an entire second
      // checkout, even one whose working tree is dirty.
      const nested = list.some(other => {
        const name = path.relative(target, other.path)
        return name && name !== '..' && !name.startsWith('..' + path.sep) && !path.isAbsolute(name)
      })
      if (nested) throw invalid('This worktree contains another worktree. Move the nested worktree before removing it.')
    }
    if ((await real(target)) === here) throw invalid('Open another tab of this repository to remove this worktree')
    return list[i]
  }

  return {
    async addWorktree(repo, opts) {
      const branch = nameArg(opts?.branch, 'branch')
      const from = optionalArg(opts?.from, 'start point')
      const folder = await newFolder(opts?.path)
      const where = gitPath(repo, folder)
      const args = from
        ? ['worktree', 'add', ...(opts.track ? ['--track'] : ['--no-track']), '-b', branch, where, from]
        : ['worktree', 'add', where, branch]
      await ctx.exclusive(repo, async () => {
        try {
          check?.([])
          await ctx.git(repo, args)
        } catch (err) {
          if (err instanceof AdarError && /already (checked out|used by worktree) at/i.test(`${err.stderr ?? ''} ${err.message}`)) {
            throw withCode(err, 'INVALID_ARGUMENT', `${branch} is already checked out in another worktree`)
          }
          throw err
        }
      })
      return real(folder)
    },

    async removeWorktree(repo, worktree, opts) {
      await ctx.exclusive(repo, async () => {
        const w = await linked(repo, worktree, true)
        if (w.locked) throw invalid(`${path.basename(w.path)} is locked. Unlock it first.`)
        check?.([w])
        try {
          await ctx.git(repo, ['worktree', 'remove', ...(opts?.force ? ['--force'] : []), gitPath(repo, w.path)])
        } catch (err) {
          if (err instanceof AdarError && /modified or untracked files/i.test(`${err.stderr ?? ''} ${err.message}`)) {
            throw withCode(err, 'DIRTY_WORKTREE', `${path.basename(w.path)} has changes that are not committed`)
          }
          throw err
        }
      })
    },

    async setWorktreeLocked(repo, worktree, locked) {
      await ctx.exclusive(repo, async () => {
        const w = await linked(repo, worktree)
        check?.([w])
        await ctx.git(repo, ['worktree', locked ? 'lock' : 'unlock', gitPath(repo, w.path)])
      })
    },

    async pruneWorktrees(repo) {
      await ctx.exclusive(repo, async () => {
        const list = await listWorktrees(ctx, repo)
        if (!list.length) throw invalid('Could not inspect the worktrees')
        for (const w of list) {
          if (!w.prunable || w.locked) continue
          const why = await missingDisk(w.path)
          if (why) throw invalid(why)
        }
        check?.(list)
        await ctx.git(repo, ['worktree', 'prune'])
      })
    }
  }
}
