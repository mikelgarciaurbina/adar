// Interactive rebase: list the commits of a rebase and run `git rebase -i`
// non-interactively with a todo built from the UI's list.

import { createHash } from 'node:crypto'
import { existsSync, promises as fs } from 'node:fs'
import path from 'node:path'
import type { Commit, OperationResult } from '@shared/types'
import { INTERACTIVE_REBASE_MARKER, type GitContext } from '../context'
import type { WriteOps } from '../ops'
import { getGitExecutable } from '../runner'
import { isWslPath } from '../wsl'
import { LOG_FORMAT, parseLog } from './log'
import { buildTodo, messagesNeeded, resolveTodo } from './rebaseTodo'
import { arg, describeCommit, FAMILY, finishOperation, gitAtLeast, invalid, isUnborn, resolveCommit, shellPath, shellQuote, withMove } from './util'

type InteractiveOps = Pick<WriteOps, 'getRebaseCommits' | 'getRebaseMergeCount' | 'interactiveRebase'>

/** Prefix key of a repository's rebase scratch dirs (exported for tests). */
export function repoKey(repo: string): string {
  return createHash('sha1').update(repo).digest('hex').slice(0, 12)
}

/**
 * Remove the message files of finished interactive rebases of `repo`. Message
 * files must outlive the `git rebase -i` call while the rebase is stopped
 * (edit / conflicts): the remaining exec lines still reference them.
 * Also removes the interactive-rebase marker once no rebase is in progress.
 */
export async function cleanupRebaseFiles(ctx: GitContext, repo: string): Promise<void> {
  try {
    const state = await ctx.operationState(repo)
    if (state !== 'rebase' && state !== 'rebase-interactive') await clearInteractiveRebaseMarker(ctx, repo)
    if (state !== 'none') return
    const prefix = `rebase-${repoKey(repo)}-`
    const entries = await fs.readdir(ctx.tmpDir)
    await Promise.all(
      entries.filter((e) => e.startsWith(prefix)).map((e) => fs.rm(path.join(ctx.tmpDir, e), { recursive: true, force: true }))
    )
  } catch {
    /* tmp dir missing or unreadable: nothing to clean */
  }
}

/** Path of the marker telling operationState() that the rebase in progress is an interactive one. */
async function markerPath(ctx: GitContext, repo: string): Promise<string> {
  return path.join(await ctx.gitDir(repo), INTERACTIVE_REBASE_MARKER)
}

/**
 * Remove the interactive-rebase marker when no rebase is in progress (a leftover of an
 * interactive rebase finished or aborted outside Adar would make the next plain rebase look
 * interactive). Call before starting a non-interactive rebase.
 */
export async function clearInteractiveRebaseMarker(ctx: GitContext, repo: string): Promise<void> {
  try {
    const gitDir = await ctx.gitDir(repo)
    if (existsSync(path.join(gitDir, 'rebase-merge'))) return
    await fs.rm(path.join(gitDir, INTERACTIVE_REBASE_MARKER), { force: true })
  } catch {
    /* not a repository any more / unreadable: nothing to clean */
  }
}

/** Revision range of an interactive rebase from `base` (validated; NOT_FOUND when base does not resolve). */
async function rebaseRange(ctx: GitContext, repo: string, base: string): Promise<string> {
  if (base === 'ROOT') return 'HEAD'
  const range = `${arg(base, 'base')}..HEAD`
  await resolveCommit(ctx, repo, base)
  return range
}

export async function loadRebaseCommits(ctx: GitContext, repo: string, base: string): Promise<Commit[]> {
  if (await isUnborn(ctx, repo)) return []
  const range = await rebaseRange(ctx, repo, base)
  const res = await ctx.git(repo, ['log', '--no-show-signature', '--reverse', '--topo-order', '--no-merges', '-z', `--format=${LOG_FORMAT}`, range, '--'])
  return parseLog(res.stdout)
}

/**
 * Merge commits in the rebase range. The todo only lists non-merge commits and the rebase runs with
 * --no-rebase-merges, so these merges would be flattened and any change made in the merge itself lost.
 */
export async function countRebaseMerges(ctx: GitContext, repo: string, base: string): Promise<number> {
  if (await isUnborn(ctx, repo)) return 0
  const range = await rebaseRange(ctx, repo, base)
  const res = await ctx.git(repo, ['rev-list', '--merges', '--count', range, '--'])
  return Number.parseInt(res.stdout.trim(), 10) || 0
}

export function createInteractiveOps(ctx: GitContext): InteractiveOps {
  return {
    getRebaseCommits(repo, base) {
      return loadRebaseCommits(ctx, repo, base)
    },

    getRebaseMergeCount(repo, base) {
      return countRebaseMerges(ctx, repo, base)
    },

    async interactiveRebase(repo, base, todo, opts) {
      const isRoot = base === 'ROOT'
      if (!isRoot) arg(base, 'base')
      const flattenMerges = !!opts && typeof opts === 'object' && opts.flattenMerges === true
      return ctx.exclusive(repo, () => withMove(ctx, repo, async (): Promise<OperationResult> => {
        const before = await ctx.operationState(repo)
        if (before !== 'none') throw invalid(`Cannot start an interactive rebase while a ${before} is in progress`)
        // Counted under the lock: the range may have gained merges since the UI asked.
        const merges = await countRebaseMerges(ctx, repo, base)
        if (merges > 0 && !flattenMerges) {
          const what = merges === 1 ? 'a merge commit' : `${merges} merge commits`
          throw invalid(
            `This range contains ${what}: an interactive rebase would flatten ${merges === 1 ? 'it' : 'them'} into a linear history and drop any changes made in the merge itself. Confirm flattening to continue.`
          )
        }
        const commits = await loadRebaseCommits(ctx, repo, base)
        if (!commits.length) throw invalid('There are no commits to rebase')
        const items = resolveTodo(todo, commits)

        const fullMessages = new Map<string, string>()
        for (const sha of messagesNeeded(items)) {
          // Read and write messages as UTF-8, whatever i18n.commitEncoding says (the text is decoded as UTF-8 here).
          const res = await ctx.git(repo, ['log', '-1', '--no-show-signature', '--encoding=UTF-8', '--format=%B', sha, '--'])
          fullMessages.set(sha, res.stdout)
        }
        const steps = buildTodo(items, fullMessages)

        const tmp = await ctx.ensureTmpDir()
        const dir = await fs.mkdtemp(path.join(tmp, `rebase-${repoKey(repo)}-`))
        const todoFile = path.join(dir, 'git-rebase-todo')
        // Inside WSL the exec lines run in the distribution, where git is the one on its PATH.
        const git = shellQuote(isWslPath(repo) ? 'git' : shellPath(getGitExecutable()))
        const lines: string[] = []
        let n = 0
        for (const step of steps) {
          if (step.kind === 'line') {
            lines.push(step.text)
            continue
          }
          const file = path.join(dir, `message-${++n}.txt`)
          await fs.writeFile(file, step.message, 'utf8')
          lines.push(
            `exec ${git} -c i18n.commitEncoding=UTF-8 commit --amend --only --allow-empty --no-verify --cleanup=whitespace -F ${shellQuote(shellPath(file, repo))}`
          )
        }
        await fs.writeFile(todoFile, `${lines.join('\n')}\n`, 'utf8')

        const args = ['rebase', '-i', '--autostash', '--no-autosquash', '--no-rebase-merges']
        if (await gitAtLeast(ctx, 2, 38, repo)) args.push('--no-update-refs')
        // A failed message amend (signing, identity) must run again on Continue instead of being dropped.
        if (await gitAtLeast(ctx, 2, 22, repo)) args.push('--reschedule-failed-exec')
        args.push(isRoot ? '--root' : base)

        let result: OperationResult
        try {
          // Written before git creates rebase-merge; cleanupRebaseFiles() removes it once the rebase is over.
          // (Not fatal: without it a paused rebase is merely reported as a plain one.)
          await fs.writeFile(await markerPath(ctx, repo), `${new Date().toISOString()}\n`, 'utf8').catch(() => undefined)
          const res = await ctx.git(repo, args, {
            allowFailure: true,
            env: { GIT_SEQUENCE_EDITOR: `cp ${shellQuote(shellPath(todoFile, repo))}`, GIT_EDITOR: 'true' }
          })
          result = await finishOperation(ctx, repo, args, res, FAMILY.rebase)
        } finally {
          await fs.rm(todoFile, { force: true }).catch(() => undefined)
          await cleanupRebaseFiles(ctx, repo)
        }

        if (!result.ok && !result.conflicts.length) {
          const stopped = await describeCommit(ctx, repo, 'HEAD')
          const intro = stopped
            ? `Rebase paused at ${stopped}. Make your changes, then Continue.`
            : 'Rebase paused. Make your changes, then Continue.'
          result = { ...result, message: `${intro}\n${result.message}`.trim() }
        }
        return result
      }, { amends: true }))
    }
  }
}
