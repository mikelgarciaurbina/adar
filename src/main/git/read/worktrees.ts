// getWorktrees: the repository's worktrees (git worktree list) with their branch and how many files
// each has changed, and which branches are checked out in a worktree other than this one.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { Worktree, WorktreeHead } from '@shared/types'
import type { GitContext } from '../context'
import { nativePath } from '../runner'
import type { ReadOps } from '../ops'
import { assertRepo, notFound } from './common'

/** Files listed by name for a worktree with changes (the rest are only counted). */
const NAMED_CHANGES = 5

export interface ListedWorktree {
  path: string
  sha: string | null
  /** Short branch name, or null when detached (or bare). */
  branch: string | null
  bare: boolean
  locked: boolean
  prunable: boolean
}

/** `git worktree list --porcelain` output: blocks of "key value" lines separated by blank lines. */
export function parseWorktreeList(out: string): ListedWorktree[] {
  const list: ListedWorktree[] = []
  for (const block of out.replace(/\r\n?/g, '\n').split(/\n\n+/)) {
    const lines = block.split('\n').filter(Boolean)
    const first = lines[0] ?? ''
    if (!first.startsWith('worktree ')) continue
    const w: ListedWorktree = { path: first.slice('worktree '.length), sha: null, branch: null, bare: false, locked: false, prunable: false }
    for (const line of lines.slice(1)) {
      if (line.startsWith('HEAD ')) w.sha = line.slice(5).trim().replace(/^0+$/, '') || null
      else if (line.startsWith('branch refs/heads/')) w.branch = line.slice('branch refs/heads/'.length)
      else if (line === 'bare') w.bare = true
      else if (line === 'locked' || line.startsWith('locked ')) w.locked = true
      else if (line === 'prunable' || line.startsWith('prunable ')) w.prunable = true
    }
    list.push(w)
  }
  return list
}

const real = (p: string) => fs.realpath(p).catch(() => path.resolve(p))

export async function listWorktrees(ctx: GitContext, repo: string): Promise<ListedWorktree[]> {
  const res = await ctx.git(repo, ['worktree', 'list', '--porcelain'], { allowFailure: true })
  return res.code === 0 ? parseWorktreeList(res.stdout).map((w) => ({ ...w, path: nativePath(repo, w.path) })) : []
}

export interface OtherWorktrees {
  /** Branches checked out in them, by name → that worktree's path. */
  branches: Map<string, string>
  /** The ones whose HEAD is detached. */
  heads: WorktreeHead[]
}

/** The worktrees other than `repo`'s: the branch each one has checked out, or where its detached HEAD is. */
export async function otherWorktrees(ctx: GitContext, repo: string): Promise<OtherWorktrees> {
  const list = await listWorktrees(ctx, repo)
  const out: OtherWorktrees = { branches: new Map(), heads: [] }
  if (list.length < 2) return out
  const here = await real(repo)
  for (const w of list) {
    if (w.bare || (await real(w.path)) === here) continue
    if (w.branch) out.branches.set(w.branch, w.path)
    else if (w.sha) out.heads.push({ path: w.path, name: path.basename(w.path) || w.path, sha: w.sha, missing: w.prunable })
  }
  return out
}

/** Branches checked out in a worktree other than `repo`'s, by name → that worktree's path. */
export async function otherWorktreeBranches(ctx: GitContext, repo: string): Promise<Map<string, string>> {
  return (await otherWorktrees(ctx, repo)).branches
}

/** Changed files of a worktree: how many, and the first few by name. */
async function changesOf(ctx: GitContext, dir: string, includeIgnored: boolean) {
  const args = ['status', '--porcelain=v1', '-z', '--untracked-files=normal']
  if (includeIgnored) args.push('--ignored=matching')
  const res = await ctx.git(dir, args, { allowFailure: true, env: { GIT_OPTIONAL_LOCKS: '0' } })
  if (res.code !== 0) return null
  const files: string[] = []
  const parts = res.stdout.split('\0')
  const ignored: string[] = []
  let count = 0
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]
    if (entry.length < 4) continue
    if (entry.startsWith('!! ')) {
      ignored.push(entry.slice(3))
      continue
    }
    count++
    if (files.length < NAMED_CHANGES) files.push(entry.slice(3))
    // Renames and copies are followed by their source path.
    if (entry[0] === 'R' || entry[0] === 'C') i++
  }
  return { count, files, ignored }
}

export function createWorktreeReadOps(ctx: GitContext): Pick<ReadOps, 'getWorktrees' | 'getWorktreeOwnCommits'> {
  return {
    async getWorktreeOwnCommits(repo, dir): Promise<number> {
      await assertRepo(ctx, repo)
      const list = await listWorktrees(ctx, repo)
      const wt = list.find((w) => w.path === dir)
      if (!wt) throw notFound(`The worktree ${dir} is no longer there`)
      if (wt.branch || !wt.sha) return 0
      // A single prune may drop several detached heads together. One
      // missing record must never look like a backup for another.
      const others = list.flatMap((w) => (w !== wt && !w.prunable && w.sha ? [w.sha] : []))
      const res = await ctx.git(repo, ['rev-list', '--count', wt.sha, '--not', '--branches', '--remotes', '--tags', ...others])
      return Number(res.stdout.trim())
    },

    getWorktrees: repo => worktreeDetails(ctx, repo)
  }
}

/** With a scope, never run git status inside a worktree the caller cannot
 * inspect. Keep all records in main for commands like prune, which affect the
 * entire list. Ignored names are used only to review a potential deletion. */
export async function worktreeDetails(ctx: GitContext, repo: string, scope?: (path: string) => boolean) {
  await assertRepo(ctx, repo)
  const list = await listWorktrees(ctx, repo)
  const here = await real(repo)
  return Promise.all(
    list.map(async (w, i): Promise<Worktree & { ignored?: string[] }> => {
      const missing = w.prunable || !(await fs.stat(w.path).then(s => s.isDirectory()).catch(() => false))
      const changes = missing || w.bare || (scope && !scope(w.path)) ? null : await changesOf(ctx, w.path, !!scope)
      return {
        path: w.path,
        name: path.basename(w.path) || w.path,
        branch: w.branch,
        sha: w.sha,
        isMain: i === 0,
        isCurrent: (await real(w.path)) === here,
        detached: !w.branch && !w.bare,
        locked: w.locked,
        missing,
        changes: changes?.count ?? null,
        changedFiles: changes?.files ?? [],
        ...(scope && changes ? { ignored: changes.ignored } : {})
      }
    })
  )
}
