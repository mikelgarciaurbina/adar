// A card checks a diff before asking a question. "commit --only" would read the files again,
// even those already staged. Give Git a private index and check exactly what it will commit.
import { constants, promises as fs } from 'node:fs'
import path from 'node:path'
import { AdarError } from '@shared/errors'
import type { HeadSnapshot, ReviewedPath } from '@shared/types'
import type { GitContext } from '../context'
import { gitPath } from '../runner'
import { createDiffOps } from '../read/diff'
import { assertHead, invalid, LITERAL_ENV, PATHSPEC_STDIN, pathspecInput, tryResolveCommit } from './util'

const changed = () => new AdarError({ code: 'CONFLICT', message: 'The files changed. Review them again before committing.' })

/** A raw record is the old and new mode and full object IDs, followed by its one exact filename. */
async function changes(ctx: GitContext, repo: string, index: string) {
  const result = await ctx.git(repo, ['diff', '--cached', '--raw', '--no-abbrev', '--no-renames', '--no-ext-diff', '-z', '--'], {
    env: { GIT_INDEX_FILE: index, GIT_OPTIONAL_LOCKS: '0' }
  })
  if (result.truncated) throw changed()
  const records = result.stdout.split('\0')
  const entries = new Map<string, string>()
  for (let i = 0; i < records.length - 1; i += 2) {
    const record = records[i]
    if (!/^:\d{6} \d{6} [a-f0-9]+ [a-f0-9]+ [ADMT]$/.test(record) || !records[i + 1]) throw changed()
    entries.set(records[i + 1], record)
  }
  return entries
}

/** Called inside exclusive. Keep unrelated staging and run the project's own commit hooks. */
export async function commitReviewed(
  ctx: GitContext, repo: string, paths: string[], reviewed: ReviewedPath[], head: HeadSnapshot,
  args: string[], message: string, signal: AbortSignal
): Promise<string> {
  const selected = new Set(paths)
  if (!Array.isArray(reviewed) || !head || reviewed.length !== paths.length ||
      reviewed.some((file) => !file?.version || !selected.delete(file.path))) throw invalid('Missing reviewed files')

  const dir = await ctx.gitDir(repo)
  const index = path.join(dir, 'index')
  const lock = index + '.lock'
  const tmp = await fs.mkdtemp(path.join(dir, 'adar-commit-'))
  const candidate = path.join(tmp, 'index')
  const env = { GIT_INDEX_FILE: candidate }
  const scratch = ['-c', 'core.hooksPath=' + gitPath(repo, tmp), '-c', 'core.splitIndex=false']
  let locked = false
  try {
    // Refuse to compete for Git's lock. Only install our copy if the commit actually succeeds.
    try {
      await fs.copyFile(index, lock, constants.COPYFILE_EXCL)
      locked = true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      const file = await fs.open(lock, 'wx', 0o600)
      locked = true
      await file.close()
      await ctx.git(repo, [...scratch, 'read-tree', '--empty'], { env: { GIT_INDEX_FILE: lock } })
    }
    await assertHead(ctx, repo, head)
    if (await ctx.operationState(repo) !== 'none') throw changed()
    const original = await changes(ctx, repo, lock)
    if (reviewed.some((f) => original.has(f.path) !== f.staged)) throw changed()
    const prepare = async (command: string[], input?: string) =>
      ctx.git(repo, [...scratch, ...command], {
        env: { ...env, ...LITERAL_ENV }, input, timeoutMs: 0
      })
    await prepare(['read-tree', head.sha ?? '--empty'])
    await prepare(['add', '-A', ...PATHSPEC_STDIN], pathspecInput(paths))
    const proposed = await changes(ctx, repo, candidate)
    if (proposed.size !== paths.length) throw changed()
    const { getDiff } = createDiffOps({
      ...ctx,
      git: (cwd, cmd, opts) => ctx.git(cwd, cmd, { ...opts, env: { ...opts?.env, ...env, GIT_OPTIONAL_LOCKS: '0' } })
    })
    let input = ''
    for (const { path: name, staged, version } of reviewed) {
      if (signal.aborted) throw new AdarError({ code: 'CANCELLED', message: 'Commit cancelled' })
      const record = proposed.get(name)
      if (!record || (staged && record !== original.get(name))) throw changed()
      const diff = await getDiff(repo, { kind: 'staged', path: name, forCommit: true })
      if (diff.reviewVersion !== version) throw changed()
      // --index-info takes literal names, including a deletion. Never reset a directory prefix.
      const [, mode, , object] = record.split(' ')
      input += `${mode} ${object}\t${name}\0`
    }
    await ctx.git(repo, [...scratch, 'update-index', '-z', '--index-info'], { env: { GIT_INDEX_FILE: lock }, input, timeoutMs: 0 })
    await assertHead(ctx, repo, head)
    if (await ctx.operationState(repo) !== 'none') throw changed()
    try {
      await ctx.git(repo, args, { input: message, env, signal })
    } catch (err) {
      // As for a normal commit, cancellation can reach a post-commit hook.
      if (!(err instanceof AdarError) || err.code !== 'CANCELLED' || (await tryResolveCommit(ctx, repo, 'HEAD')) === head.sha) throw err
    }
    await fs.rename(lock, index)
    locked = false
    return (await ctx.git(repo, ['rev-parse', 'HEAD'])).stdout.trim()
  } finally {
    if (locked) await fs.rm(lock, { force: true })
    await fs.rm(tmp, { recursive: true, force: true })
  }
}
