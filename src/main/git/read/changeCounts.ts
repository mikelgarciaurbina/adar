// The lines each change adds and removes, for a list which shows them beside
// the names. A hint: what is too much to count quickly just has none.

import { constants, promises as fs } from 'node:fs'
import path from 'node:path'
import type { WorkingStatus } from '@shared/types'
import type { GitContext } from '../context'
import { parseNumstatZ } from '../parsers/files'
import { O_NOFOLLOW } from '../write/util'

type Files = WorkingStatus['staged']
export type ChangeCounts = Map<string, { additions: number; deletions: number } | { binary: true }>

const MAX_FILES = 1000
const TIME_MS = 2000
const MAX_NEW = 500
const MAX_NEW_BYTES = 1024 * 1024
const MAX_TOTAL_BYTES = 16 * 1024 * 1024

/** Lines of a file Git does not know yet. A link swapped in meanwhile is not
 * opened, and a file still growing is not read past the limit. */
async function newFile(file: string, limit: number) {
  const stat = await fs.lstat(file)
  if (!stat.isFile() || stat.size > limit) return
  const handle = await fs.open(file, constants.O_RDONLY | O_NOFOLLOW | (constants.O_NONBLOCK ?? 0))
  try {
    if (!(await handle.stat()).isFile()) return
    const buffer = Buffer.alloc(stat.size)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    const data = buffer.subarray(0, bytesRead)
    // Where Git looks to tell text from the rest.
    if (data.subarray(0, 8000).includes(0)) return { bytes: bytesRead, count: { binary: true } as const }
    let additions = 0
    for (let i = data.indexOf(10); i !== -1; i = data.indexOf(10, i + 1)) additions++
    if (bytesRead && data[bytesRead - 1] !== 10) additions++
    return { bytes: bytesRead, count: { additions, deletions: 0 } }
  } finally {
    await handle.close()
  }
}

export async function changeCounts(ctx: GitContext, repo: string, status: { staged: Files; unstaged: Files }): Promise<{ staged: ChangeCounts; unstaged: ChangeCounts }> {
  const tracked = async (files: Files, command: string[]) => {
    const found: ChangeCounts = new Map()
    if (!files.length || files.length > MAX_FILES) return found
    const names = new Map(files.map((f) => [f.path, f]))
    // The same pairs as in the list: a rename counts only what changed in it.
    const renames = files.some((f) => f.status === 'copied') ? '-C' : files.some((f) => f.status === 'renamed') ? '-M' : '--no-renames'
    const args = [...command, '--numstat', '-z', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all', renames, '--']
    const res = await ctx.git(repo, args, { allowFailure: true, timeoutMs: TIME_MS, env: { GIT_OPTIONAL_LOCKS: '0' } }).catch(() => null)
    if (res?.code !== 0) return found
    for (const { path, oldPath, additions, deletions, binary } of parseNumstatZ(res.stdout)) {
      const file = names.get(path)
      if (file && file.oldPath === oldPath) found.set(path, binary ? { binary: true } : { additions, deletions })
    }
    return found
  }
  const fresh = status.unstaged.filter((f) => f.status === 'untracked')
  const [staged, unstaged] = await Promise.all([
    tracked(status.staged, ['diff', '--cached']),
    // Not `git diff`, which writes the index to refresh it.
    tracked(status.unstaged.filter((f) => f.status !== 'untracked'), ['diff-files'])
  ])
  let left = MAX_TOTAL_BYTES
  for (const file of fresh.length > MAX_NEW ? [] : fresh) {
    const read = await newFile(path.join(repo, file.path), Math.min(MAX_NEW_BYTES, left)).catch(() => undefined)
    if (!read) continue
    left -= read.bytes
    unstaged.set(file.path, read.count)
  }
  return { staged, unstaged }
}
