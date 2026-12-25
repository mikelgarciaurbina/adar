// Stash: save, apply / pop, drop.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { GitContext } from '../context'
import type { WriteOps } from '../ops'
import { gitPath } from '../runner'
import {
  combinedOutput,
  failure,
  FAMILY,
  finishOperation,
  gitAtLeast,
  hasStagedChanges,
  invalid,
  isUnborn,
  notFound,
  PATHSPEC_STDIN,
  pathspecInput,
  repoPaths,
  withCode
} from './util'

type StashOps = Pick<WriteOps, 'stashSave' | 'stashApply' | 'stashDrop'>

/** `git stash apply --index` failures after which the stash is applied without restoring its index. */
export const INDEX_FALLBACK_RE = /Index was not unstashed|would be overwritten by merge|conflicts in index|try without --index/i

const KEPT_STAGING_NOTE = 'You have staged changes, so the stash was applied as unstaged changes and your staging was kept.'
const NO_INDEX_NOTE = 'The staged part of the stash could not be restored separately, so it was applied as unstaged changes.'

/** Tree object of the current index, or null when it cannot be written (unmerged entries). */
async function writeTree(ctx: GitContext, repo: string): Promise<string | null> {
  const res = await ctx.git(repo, ['write-tree'], { allowFailure: true })
  const tree = res.stdout.trim()
  return res.code === 0 && /^[0-9a-f]{40,64}$/.test(tree) ? tree : null
}

/** Put the index back to `tree` when a failed command changed it (the working tree is not touched). */
async function restoreIndex(ctx: GitContext, repo: string, tree: string): Promise<void> {
  if ((await writeTree(ctx, repo)) === tree) return
  await ctx.git(repo, ['read-tree', tree])
  // read-tree drops the cached stat data: refresh it so unchanged files do not look modified.
  await ctx.git(repo, ['update-index', '-q', '--refresh'], { allowFailure: true })
}

function stashRef(index: unknown): string {
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) throw invalid(`Invalid stash index: ${String(index)}`)
  return `stash@{${index}}`
}

export function createStashOps(ctx: GitContext): StashOps {
  /** A stash's place changes with every other one made or popped, here or in a terminal: `sha` says which one was chosen. */
  const find = async (repo: string, index: unknown, sha?: string) => {
    const ref = stashRef(index)
    if (!sha) return ref
    const all = (await ctx.git(repo, ['rev-list', '--walk-reflogs', 'refs/stash', '--'], { allowFailure: true })).stdout.split('\n')
    const at = all.indexOf(sha)
    if (at < 0) throw notFound('That stash is no longer there')
    return stashRef(at)
  }

  const assertExists = async (repo: string, ref: string) => {
    const res = await ctx.git(repo, ['rev-parse', '--verify', '--quiet', ref], { allowFailure: true })
    if (res.code !== 0) throw notFound(`${ref} does not exist`)
  }

  const revision = async (repo: string, rev: string) => (await ctx.git(repo, ['rev-parse', '--verify', '--quiet', rev], { allowFailure: true })).stdout.trim()

  const saveStaged = async (repo: string, message: string) => {
    if (!(await gitAtLeast(ctx, 2, 35, repo))) throw invalid('Stashing only what is staged needs Git 2.35 or newer')
    if (await isUnborn(ctx, repo)) throw invalid('Cannot stash before the first commit')
    if ((await ctx.operationState(repo)) !== 'none') throw invalid('Finish or abort what is in progress before stashing what is staged')
    if (!(await hasStagedChanges(ctx, repo))) throw invalid('Nothing is staged to stash')
    const [before, index] = [await revision(repo, 'refs/stash'), await writeTree(ctx, repo)]
    const args = ['stash', 'push', '--staged', ...(message ? [`--message=${message}`] : [])]
    const res = await ctx.git(repo, args, { allowFailure: true })
    const kept = (await revision(repo, 'refs/stash')) !== before
    if (res.code === 0) {
      if (!kept) throw invalid('Git cannot stash what is staged here, such as a submodule on its own')
      return
    }
    // Only with these words has git left the files as they were: after any other failure the stash may be the only copy.
    if (/Cannot remove worktree changes/i.test(combinedOutput(res))) {
      if (kept && index && (await revision(repo, 'stash@{0}^2^{tree}')) === index) await ctx.git(repo, ['stash', 'drop', '--quiet', 'stash@{0}'])
      throw invalid('Some files were changed again after they were staged, so git cannot stash only what is staged. Nothing was changed: stage those files again, or stash everything.')
    }
    if (kept) throw withCode(failure(args, res), 'UNKNOWN', 'Git stopped before it finished. What was staged is safe in the newest stash: look at your files before going on.')
    throw failure(args, res)
  }

  /** What `git stash push --staged` took, put back in the index and beside later changes to the same files, which `git stash apply` refuses. */
  const putBackStaged = async (repo: string, ref: string): Promise<boolean> => {
    const [work, staged] = [await revision(repo, `${ref}^{tree}`), await revision(repo, `${ref}^2^{tree}`)]
    if (!work || work !== staged || (await revision(repo, `${ref}^3`))) return false
    const dir = await fs.mkdtemp(path.join(await ctx.ensureTmpDir(), 'stash-'))
    try {
      const patch = gitPath(repo, path.join(dir, 'staged.patch'))
      await ctx.git(repo, ['diff', '--binary', '--full-index', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', `--output=${patch}`, `${ref}^1`, `${ref}^2`])
      const apply = async (...how: string[]) => (await ctx.git(repo, ['apply', '--whitespace=nowarn', ...how, patch], { allowFailure: true })).code === 0
      if (!(await apply('--check')) || !(await apply('--cached', '--check')) || !(await apply())) return false
      if (await apply('--cached')) return true
      await apply('-R')
      return false
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }

  return {
    async stashSave(repo, opts = {}) {
      const paths = Array.isArray(opts.paths) && opts.paths.length ? repoPaths(repo, opts.paths) : []
      const message = typeof opts.message === 'string' ? opts.message.trim() : ''
      return ctx.exclusive(repo, async () => {
        if (opts.staged) {
          await saveStaged(repo, message)
          return revision(repo, 'refs/stash')
        }
        const args = ['stash', 'push']
        if (opts.includeUntracked) args.push('--include-untracked')
        if (opts.keepIndex) args.push('--keep-index')
        if (message) args.push(`--message=${message}`)
        if (paths.length) args.push(...PATHSPEC_STDIN)
        // `git stash` uses magic pathspecs internally (":/"), which GIT_LITERAL_PATHSPECS breaks:
        // mark each user path literal with the :(literal) magic instead.
        const res = await ctx.git(repo, args, {
          allowFailure: true,
          input: paths.length ? pathspecInput(paths.map((p) => `:(literal)${p}`)) : undefined
        })
        const out = combinedOutput(res)
        if (/no local changes to save/i.test(out)) throw invalid('No local changes to stash')
        if (/do not have the initial commit/i.test(out)) throw invalid('Cannot stash before the first commit')
        if (res.code !== 0) throw failure(args, res)
        return revision(repo, 'refs/stash')
      })
    },

    async stashApply(repo, index, opts = {}) {
      return ctx.exclusive(repo, async () => {
        const ref = await find(repo, index, opts.sha)
        await assertExists(repo, ref)
        const verb = opts.pop ? 'pop' : 'apply'
        const plain = ['stash', verb, ref]
        const applyPlain = async (note?: string) =>
          finishOperation(ctx, repo, plain, await ctx.git(repo, plain, { allowFailure: true }), FAMILY.stash, note)

        if (!opts.restoreIndex) return applyPlain()
        // `git stash apply --index` resets the index to HEAD before merging the stash and does not
        // put it back when that merge fails ("Index was not unstashed"): with staged changes in the
        // index the user's staging would be lost and the stash not applied. Keep the staging and
        // apply the stash as unstaged changes instead.
        if (await hasStagedChanges(ctx, repo)) return applyPlain(KEPT_STAGING_NOTE)

        // Safety net for the remaining --index failures: snapshot the index and restore it before
        // retrying without --index.
        const saved = await writeTree(ctx, repo)
        const args = ['stash', verb, '--index', ref]
        const res = await ctx.git(repo, args, { allowFailure: true })
        if (res.code !== 0 && INDEX_FALLBACK_RE.test(combinedOutput(res)) && (await ctx.conflictedPaths(repo)).length === 0) {
          if (saved) await restoreIndex(ctx, repo, saved)
          if (await putBackStaged(repo, ref)) {
            if (opts.pop) await ctx.git(repo, ['stash', 'drop', '-q', ref])
            return finishOperation(ctx, repo, args, { ...res, code: 0, stdout: '', stderr: '' }, FAMILY.stash)
          }
          return applyPlain(NO_INDEX_NOTE)
        }
        return finishOperation(ctx, repo, args, res, FAMILY.stash)
      })
    },

    async stashDrop(repo, index, sha) {
      await ctx.exclusive(repo, async () => {
        const ref = await find(repo, index, sha)
        await assertExists(repo, ref)
        await ctx.git(repo, ['stash', 'drop', '-q', ref])
      })
    }
  }
}
