// Shared helpers for the write-side git operations: argument validation,
// pathspec plumbing, ref lookups and the conflict-aware operation runner.

import { constants as fsConstants, promises as fs } from 'node:fs'
import path from 'node:path'
import { AdarError } from '@shared/errors'
import type { HeadSnapshot, OperationResult, AdarErrorCode, RepoOperationState } from '@shared/types'
import type { GitContext } from '../context'
import { commandDisplay, friendlyMessage, gitError, gitPath, type GitResult, type GitRunOptions } from '../runner'
import { isWslPath, wslTarget } from '../wsl'

// ── Errors ─────────────────────────────────────────────────────────────────

export function invalid(message: string): AdarError {
  return new AdarError({ message, code: 'INVALID_ARGUMENT' })
}

export function notFound(message: string): AdarError {
  return new AdarError({ message, code: 'NOT_FOUND' })
}

/** Copy of `err` with a different code (AdarError fields are read-only). */
export function withCode(err: AdarError, code: AdarErrorCode, message?: string): AdarError {
  return new AdarError({ ...err.toPayload(), code, message: message ?? err.message })
}

const DIRTY_RE =
  /would be overwritten|commit your changes or stash them|please move or remove them|you have unstaged changes|your local changes to the following files|not uptodate\. cannot merge/i

/**
 * The runner checks for "conflict" before the dirty-worktree patterns, so a
 * checkout refused because of local changes to e.g. `conflict.txt` would be
 * reported as CONFLICT. Re-check the text and fix the code.
 */
export function reclassifyDirty(err: unknown): unknown {
  if (!(err instanceof AdarError)) return err
  if (err.code === 'DIRTY_WORKTREE' || err.code === 'AUTH_FAILED' || err.code === 'NETWORK' || err.code === 'CANCELLED') return err
  const text = `${err.stderr ?? ''}\n${err.message}`
  if (DIRTY_RE.test(text)) return withCode(err, 'DIRTY_WORKTREE', friendlyMessage('DIRTY_WORKTREE', text) ?? err.message)
  return err
}

/** Re-map errors whose text matches `re` to INVALID_ARGUMENT (e.g. "already exists"). */
export function mapInvalid(err: unknown, re: RegExp): unknown {
  if (err instanceof AdarError && err.code === 'GIT_FAILED' && re.test(`${err.stderr ?? ''}\n${err.message}`)) {
    return withCode(err, 'INVALID_ARGUMENT')
  }
  return err
}

export function displayCommand(args: string[]): string {
  return commandDisplay(args)
}

/** Throw the standard AdarError for a failed result obtained with allowFailure. */
export function failure(args: string[], res: GitResult): AdarError {
  return gitError(displayCommand(args), res)
}

/** Push one reviewed ref only. An explicit porcelain rejection of that
 * destination differs from e.g. losing the connection during publication. */
export async function publishRef(ctx:GitContext,repo:string,remote:string,ref:string,object:string,remove:boolean) {
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(object)) throw invalid('Invalid expected object')
  const args=['push','--porcelain','--no-follow-tags']
  if (remove) args.push('--force-with-lease='+ref+':'+object)
  args.push(remote,(remove?'':object)+':'+ref)
  const result=await ctx.gitNetwork(repo,args,{allowFailure:true})
  if (!result.code) return
  const error=failure(args,result)
  for (const line of result.stdout.split('\n')) {
    const [flag,pair,reason]=line.split('\t')
    if (flag!=='!' || pair!==((remove?'':object)+':'+ref) && !(remove && pair==='(delete):'+ref)) continue
    if (reason?.startsWith('[remote rejected]')) throw withCode(error,'INVALID_ARGUMENT')
    if (reason?.startsWith('[rejected]')) throw withCode(error,'HEAD_MOVED')
  }
  throw error
}

/** stdout + stderr, trimmed, for toasts. */
export function combinedOutput(res: GitResult): string {
  return [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n')
}

// ── Argument validation ────────────────────────────────────────────────────

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/

/**
 * Validate a user-provided ref / name / sha / remote / URL that is passed as a
 * git argument: non-empty string, no control characters, and never starting
 * with '-' (option injection).
 */
export function arg(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length === 0) throw invalid(`Missing ${what}`)
  if (CONTROL_RE.test(value)) throw invalid(`Invalid ${what}: contains control characters`)
  if (value.startsWith('-')) throw invalid(`Invalid ${what}: "${value}" must not start with "-"`)
  return value
}

/** Like arg() but additionally rejects whitespace (branch, tag and remote names). */
export function nameArg(value: unknown, what: string): string {
  const v = arg(value, what)
  if (/\s/.test(v)) throw invalid(`Invalid ${what}: "${v}" must not contain spaces`)
  return v
}

/** Optional ref: undefined / empty string → undefined. */
export function optionalArg(value: unknown, what: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  return arg(value, what)
}

/** Free-form single-line text (identity values). */
export function lineArg(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value.trim()) throw invalid(`Missing ${what}`)
  if (CONTROL_RE.test(value)) throw invalid(`Invalid ${what}: must be a single line`)
  return value.trim()
}

export function isInside(root: string, abs: string): boolean {
  const rel = path.relative(root, abs)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
}

/**
 * Validate repo-relative paths (lexically inside the repo root, no NUL) and
 * de-duplicate them, keeping order.
 */
export function repoPaths(repo: string, paths: unknown): string[] {
  if (!Array.isArray(paths)) throw invalid('Expected a list of paths')
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of paths) {
    if (typeof p !== 'string' || p.length === 0) throw invalid('Invalid empty path')
    if (p.includes('\0')) throw invalid('Invalid path: contains a NUL character')
    if (!isInside(repo, path.resolve(repo, p))) throw invalid(`Path is outside the repository: ${p}`)
    if (!seen.has(p)) {
      seen.add(p)
      out.push(p)
    }
  }
  return out
}

/** Single repo-relative path. */
export function repoPath(repo: string, p: unknown): string {
  return repoPaths(repo, [p])[0]
}

/**
 * Resolve `rel` against the repo and make sure its parent directory (following
 * symbolic links) stays inside the repo. The target itself may be a symlink:
 * callers unlink it rather than follow it.
 */
export function safeResolve(repo: string, rel: string): Promise<string> {
  return createSafeResolver(repo)(rel)
}

/** safeResolve() with the realpath lookups cached, for resolving many paths at once. */
export function createSafeResolver(repo: string): (rel: string) => Promise<string> {
  let rootReal: Promise<string> | null = null
  const dirs = new Map<string, Promise<string | null>>()
  const realDir = (dir: string): Promise<string | null> => {
    let p = dirs.get(dir)
    if (!p) {
      p = fs.realpath(dir).catch(() => null)
      dirs.set(dir, p)
    }
    return p
  }
  return async (rel: string) => {
    const abs = path.resolve(repo, rel)
    if (!isInside(repo, abs)) throw invalid(`Path is outside the repository: ${rel}`)
    rootReal ??= fs.realpath(repo)
    const root = await rootReal
    // Nearest existing ancestor directory.
    let dir = path.dirname(abs)
    for (;;) {
      const real = await realDir(dir)
      if (real !== null) {
        if (!isInside(root, real)) throw invalid(`Path escapes the repository through a symbolic link: ${rel}`)
        break
      }
      const parent = path.dirname(dir)
      if (parent === dir) break
      dir = parent
    }
    return abs
  }
}

// ── Worktree files without following symbolic links ───────────────────────

/** open() flag refusing a symbolic link as the last path component (ELOOP); 0 where unsupported (Windows). */
export const O_NOFOLLOW: number = fsConstants.O_NOFOLLOW ?? 0
/** Never block opening a FIFO swapped in for a file. */
const O_NONBLOCK: number = fsConstants.O_NONBLOCK ?? 0

export type WorktreeEntry =
  | { type: 'missing' }
  | { type: 'file'; data: Buffer }
  | { type: 'symlink'; target: string }
  /** Directory, FIFO, socket, device... */
  | { type: 'other' }

function isMissing(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * Read a worktree path without ever following a symbolic link in its last component (a link is
 * reported with its target string, never read through). Other errors are thrown.
 */
export async function readWorktreeEntry(abs: string): Promise<WorktreeEntry> {
  let st
  try {
    st = await fs.lstat(abs)
  } catch (err) {
    if (isMissing(err)) return { type: 'missing' }
    throw err
  }
  if (st.isSymbolicLink()) return { type: 'symlink', target: await fs.readlink(abs) }
  if (!st.isFile()) return { type: 'other' }
  // O_NOFOLLOW closes the window between lstat and open: a link swapped in meanwhile fails with ELOOP.
  const handle = await fs.open(abs, fsConstants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
  try {
    if (!(await handle.stat()).isFile()) return { type: 'other' }
    return { type: 'file', data: await handle.readFile() }
  } finally {
    await handle.close()
  }
}

// ── Pathspecs ──────────────────────────────────────────────────────────────

/** Treat pathspecs literally (file names containing * ? [ are not globs). */
export const LITERAL_ENV: Record<string, string> = { GIT_LITERAL_PATHSPECS: '1' }

/** Flags to read NUL-separated pathspecs from stdin. */
export const PATHSPEC_STDIN = ['--pathspec-from-file=-', '--pathspec-file-nul']

export function pathspecInput(paths: string[]): string {
  return paths.join('\0')
}

/** Run a command once per chunk of pathspecs passed as arguments after `--` (for commands without --pathspec-from-file). */
export async function chunkedPathspecs(
  paths: string[],
  fn: (chunk: string[]) => Promise<void>,
  maxChars = 60_000
): Promise<void> {
  let chunk: string[] = []
  let size = 0
  for (const p of paths) {
    if (chunk.length && size + p.length + 1 > maxChars) {
      await fn(chunk)
      chunk = []
      size = 0
    }
    chunk.push(p)
    size += p.length + 1
  }
  if (chunk.length) await fn(chunk)
}

/** git ls-files -z <flags> -- <paths> (chunked), returning repo-relative paths. */
export async function lsFiles(ctx: GitContext, repo: string, flags: string[], paths: string[]): Promise<string[]> {
  const out: string[] = []
  await chunkedPathspecs(paths, async (chunk) => {
    const res = await ctx.git(repo, ['ls-files', '-z', ...flags, '--', ...chunk], { env: LITERAL_ENV })
    for (const f of res.stdout.split('\0')) if (f) out.push(f)
  })
  return out
}

// ── Refs & repository facts ────────────────────────────────────────────────

export async function refExists(ctx: GitContext, repo: string, fullRef: string): Promise<boolean> {
  const res = await ctx.git(repo, ['show-ref', '--verify', '--quiet', fullRef], { allowFailure: true })
  return res.code === 0
}

/** From HEAD's full ref: git's --short says heads/v1 when a tag has the branch's name. */
export const branchOfHead = (symbolicRef: string): string | null => symbolicRef.trim().replace(/^refs\/heads\//, '') || null

/** Checked-out branch short name, or null when detached. */
export async function currentBranch(ctx: GitContext, repo: string): Promise<string | null> {
  const res = await ctx.git(repo, ['symbolic-ref', '--quiet', 'HEAD'], { allowFailure: true })
  return res.code === 0 ? branchOfHead(res.stdout) : null
}

/** True when HEAD has no commit yet. */
export async function isUnborn(ctx: GitContext, repo: string): Promise<boolean> {
  const res = await ctx.git(repo, ['rev-parse', '--verify', '--quiet', 'HEAD'], { allowFailure: true })
  return res.code !== 0
}

/** Full sha of a commit-ish, or NOT_FOUND. */
export async function resolveCommit(ctx: GitContext, repo: string, rev: string): Promise<string> {
  const res = await ctx.git(repo, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`], {
    allowFailure: true
  })
  const sha = res.stdout.trim()
  if (res.code !== 0 || !sha) throw notFound(`Unknown revision: ${rev}`)
  return sha
}

/** Full sha of a commit-ish, or null when it does not resolve. */
export async function tryResolveCommit(ctx: GitContext, repo: string, rev: string): Promise<string | null> {
  try {
    return await resolveCommit(ctx, repo, rev)
  } catch {
    return null
  }
}

export async function listRemotes(ctx: GitContext, repo: string): Promise<string[]> {
  const res = await ctx.git(repo, ['remote'])
  return res.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

export { splitRemoteRef } from '../../../../packages/core/references'

export async function getConfig(ctx: GitContext, repo: string, key: string): Promise<string | null> {
  const res = await ctx.git(repo, ['config', '--get', key], { allowFailure: true })
  return res.code === 0 ? res.stdout.trim() : null
}

/** Upstream of a local branch from config (works even if the remote branch is gone). */
export async function branchUpstream(
  ctx: GitContext,
  repo: string,
  branch: string
): Promise<{ remote: string; merge: string } | null> {
  const remote = await getConfig(ctx, repo, `branch.${branch}.remote`)
  const merge = await getConfig(ctx, repo, `branch.${branch}.merge`)
  return remote && merge ? { remote, merge } : null
}

/** True when the index differs from HEAD (any staged change). */
export async function hasStagedChanges(ctx: GitContext, repo: string): Promise<boolean> {
  if (await isUnborn(ctx, repo)) {
    const res = await ctx.git(repo, ['ls-files', '--cached', '-z'])
    return res.stdout.length > 0
  }
  const res = await ctx.git(repo, ['diff', '--cached', '--quiet'], { okCodes: [0, 1] })
  return res.code === 1
}

/** Installed git versions: '' for Adar's own git, `wsl:<distro>` for the one inside a WSL distribution. */
const gitVersions = new Map<string, Promise<number[]>>()

/** Version, as [major, minor, patch], of the git that runs in `cwd` (Adar's own when omitted). */
export function gitVersion(ctx: GitContext, cwd?: string): Promise<number[]> {
  const wsl = wslTarget(cwd)
  const key = wsl ? `wsl:${wsl.distro.toLowerCase()}` : ''
  let version = gitVersions.get(key)
  if (!version) {
    version = ctx
      .gitGlobal(['version'], wsl ? { cwd } : undefined)
      .then((r) => {
        const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(r.stdout)
        return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : [0, 0, 0]
      })
      .catch(() => [0, 0, 0])
    gitVersions.set(key, version)
  }
  return version
}

/** Whether the git that runs in `cwd` (a repository inside WSL has its own) is at least major.minor. */
export async function gitAtLeast(ctx: GitContext, major: number, minor: number, cwd?: string): Promise<boolean> {
  const [a, b] = await gitVersion(ctx, cwd)
  return a > major || (a === major && b >= minor)
}

// ── Conflict-aware operations ──────────────────────────────────────────────

/** States that mean "the operation is still in progress" for each family. */
export const FAMILY: Record<'merge' | 'rebase' | 'cherryPick' | 'revert' | 'am' | 'stash' | 'pull', readonly RepoOperationState[]> = {
  merge: ['merge'],
  rebase: ['rebase', 'rebase-interactive'],
  cherryPick: ['cherry-pick'],
  revert: ['revert'],
  am: ['am'],
  stash: [],
  pull: ['merge', 'rebase', 'rebase-interactive']
}

export function familyOf(state: RepoOperationState): readonly RepoOperationState[] {
  switch (state) {
    case 'merge':
      return FAMILY.merge
    case 'rebase':
    case 'rebase-interactive':
      return FAMILY.rebase
    case 'cherry-pick':
      return FAMILY.cherryPick
    case 'revert':
      return FAMILY.revert
    case 'am':
      return FAMILY.am
    default:
      return [state]
  }
}

/**
 * Turn the result of a command that may stop on conflicts into an
 * OperationResult:
 *  - fatal exits (>= 128) throw;
 *  - exit 0 → ok unless the repo is still in an operation of `family` (e.g. a
 *    rebase stopped at an `edit`), or conflicts remain;
 *  - other exits → ok:false when conflicts exist or the operation is still in
 *    progress (stopped), otherwise throw.
 */
export async function finishOperation(
  ctx: GitContext,
  repo: string,
  args: string[],
  res: GitResult,
  family: readonly RepoOperationState[],
  extraMessage?: string
): Promise<OperationResult> {
  // `git am` reports a patch that does not apply with exit 128 but stays in progress.
  if (res.code >= 128 && !(family.includes('am') && (await ctx.operationState(repo)) === 'am')) {
    throw reclassifyDirty(failure(args, res))
  }
  const [conflicts, state] = await Promise.all([ctx.conflictedPaths(repo), ctx.operationState(repo)])
  const message = [extraMessage, combinedOutput(res)].filter(Boolean).join('\n')
  const inProgress = family.includes(state)
  if (res.code === 0) return { ok: !inProgress && conflicts.length === 0, conflicts, message, state }
  if (conflicts.length > 0 || inProgress) return { ok: false, conflicts, message, state }
  throw reclassifyDirty(failure(args, res))
}

/** Run a conflict-capable command and convert its outcome with finishOperation(). */
export async function runOperation(
  ctx: GitContext,
  repo: string,
  args: string[],
  family: readonly RepoOperationState[],
  opts: Omit<GitRunOptions, 'cwd' | 'allowFailure'> = {}
): Promise<OperationResult> {
  const res = await ctx.git(repo, args, { ...opts, allowFailure: true })
  return finishOperation(ctx, repo, args, res, family)
}

/** Refuse (HEAD_MOVED) unless HEAD is where the user saw it; inside `exclusive`. */
export async function assertHead(ctx: GitContext, repo: string, expect: HeadSnapshot | undefined): Promise<void> {
  if (expect && ((await tryResolveCommit(ctx, repo, 'HEAD')) !== expect.sha || (await currentBranch(ctx, repo)) !== expect.branch)) {
    throw new AdarError({ code: 'HEAD_MOVED', message: 'The repository changed in the meantime' })
  }
}

/**
 * Run an operation (inside `exclusive`) and say how it moved the branch. Agents and terminals commit without Adar's
 * lock: when one did meanwhile, or the branch changed, there is no `moved`, since undoing it would take their work.
 */
export async function withMove(ctx: GitContext, repo: string, run: () => Promise<OperationResult>, opts: { amends?: boolean } = {}): Promise<OperationResult> {
  const branch = await currentBranch(ctx, repo)
  const from = await tryResolveCommit(ctx, repo, 'HEAD')
  const res = await run()
  if (!res.ok || !branch || !from) return res
  const to = await tryResolveCommit(ctx, repo, 'HEAD')
  if (!to || to === from || (await currentBranch(ctx, repo)) !== branch) return res
  const log = await ctx.git(repo, ['log', '-g', '-n', '1000', '--no-show-signature', '--format=%H %gs', 'HEAD', '--'], { allowFailure: true })
  const steps = log.stdout.split('\n')
  const start = steps.findIndex((l) => l.startsWith(from))
  // An interactive rebase rewords with `commit --amend`: there only what came after its last step is someone else's.
  const theirs = opts.amends ? !/^\S+ rebase\b/.test(steps[0]) : steps.slice(0, start).some((l) => /^\S+ commit\b/.test(l))
  if (log.code !== 0 || start < 1 || theirs) return res
  return { ...res, moved: { from, to, branch } }
}

/** Short sha + subject of a commit-ish ("abc1234 Fix the thing"), or null. */
export async function describeCommit(ctx: GitContext, repo: string, rev: string): Promise<string | null> {
  const res = await ctx.git(repo, ['log', '-1', '--no-show-signature', '--format=%h %s', rev, '--'], {
    allowFailure: true
  })
  const out = res.stdout.trim()
  return res.code === 0 && out ? out : null
}

/** Shell single-quote a string for sh (used only for GIT_SEQUENCE_EDITOR / exec lines). */
export function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

/**
 * Path as written into sh command lines run by git in `cwd`: forward slashes on Windows for MSYS sh,
 * a Linux path when git runs inside WSL.
 */
export function shellPath(p: string, cwd?: string): string {
  if (isWslPath(cwd)) return gitPath(cwd, p)
  return process.platform === 'win32' ? p.replace(/\\/g, '/') : p
}

/** True when `sha` is reachable from the branch's tip or from any commit its reflog recorded. */
export async function branchHasContained(ctx: GitContext, repo: string, branch: string, sha: string): Promise<boolean> {
  const ref = `refs/heads/${branch}`
  const reflog = await ctx.git(repo, ['log', '-g', '--no-show-signature', '--format=%H', ref, '--'], { allowFailure: true })
  const shas = reflog.code === 0 ? reflog.stdout.split('\n').filter((l) => /^[0-9a-f]{40,64}$/.test(l)) : []
  const tips = new Set([...shas, ref])
  // (--not does not apply to --stdin, hence the ^ on every line.)
  const res = await ctx.git(repo, ['rev-list', '--count', sha, '--stdin'], { input: [...tips].map((t) => `^${t}\n`).join('') })
  return res.stdout.trim() === '0'
}
