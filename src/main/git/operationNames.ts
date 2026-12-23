import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { RepoOperation, RepoOperationState } from '@shared/types'
import type { GitContext } from './context'
import { mergeSourceFromMessage, mergeSourceUrl } from './write/conflictParse'
import { currentBranch, describeCommit } from './write/util'

const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** What the operation in progress brings in, and where: for its banner and for the two sides of its conflicts. */
export function createOperationNames(ctx: GitContext) {
  const nameCache = new Map<string, string | null>()

  /**
   * Short branch-ish name for a commit, preferring local branches, then remote
   * ones, then tags. Refs pointing exactly at the commit are found cheaply with
   * for-each-ref; only otherwise does name-rev walk the history ("main~2").
   * With several branches there, the first of `likely` names it.
   */
  const nameRev = async (repo: string, sha: string, likely: readonly string[] = []): Promise<string | null> => {
    if (!OBJECT_ID.test(sha)) return null
    const exact = await ctx.git(
      repo,
      ['for-each-ref', `--points-at=${sha}`, '--format=%(refname)', 'refs/heads', 'refs/remotes', 'refs/tags'],
      { allowFailure: true }
    )
    const refs = exact.code === 0 ? exact.stdout.split('\n').map((l) => l.trim()).filter((r) => r && !r.endsWith('/HEAD')) : []
    const named = ['refs/heads/', 'refs/remotes/', 'refs/tags/'].flatMap((prefix) => refs.filter((r) => r.startsWith(prefix)).map((r) => r.slice(prefix.length)))
    if (named.length) return likely.find((n) => named.includes(n)) ?? named[0]
    const key = `${repo}\0${sha}`
    if (nameCache.has(key)) return nameCache.get(key) ?? null
    let name: string | null = null
    for (const pattern of ['refs/heads/*', 'refs/remotes/*']) {
      const res = await ctx.git(repo, ['name-rev', '--name-only', '--no-undefined', `--refs=${pattern}`, sha], { allowFailure: true })
      const out = res.stdout.trim()
      if (res.code === 0 && out && out !== 'undefined') {
        name = out.replace(/^remotes\//, '').replace(/\^0$/, '')
        break
      }
    }
    if (nameCache.size > 200) nameCache.clear()
    nameCache.set(key, name)
    return name
  }

  const shortSha = async (repo: string, rev: string): Promise<string | null> => {
    const res = await ctx.git(repo, ['rev-parse', '--verify', '--quiet', '--short', rev], { allowFailure: true })
    return res.code === 0 ? res.stdout.trim() || null : null
  }

  const remoteForUrl = async (repo: string, url: string): Promise<string | null> => {
    const res = await ctx.git(repo, ['config', '--get-regexp', '^remote\\..*\\.url$'], { allowFailure: true })
    // fmt-merge-msg drops a trailing ".git" / "/" from the URL.
    const norm = (u: string) => u.trim().replace(/\/+$/, '').replace(/\.git$/, '').replace(/\/+$/, '')
    for (const line of res.stdout.split('\n')) {
      const m = /^remote\.(.+)\.url (.*)$/.exec(line.trim())
      if (m && norm(m[2]) === norm(url)) return m[1]
    }
    return null
  }

  const readGitFile = async (repo: string, rel: string): Promise<string | null> => {
    try {
      return await fs.readFile(path.join(await ctx.gitDir(repo), rel), 'utf8')
    } catch {
      return null
    }
  }

  const headLabel = async (repo: string): Promise<string> =>
    (await currentBranch(ctx, repo)) ?? (await shortSha(repo, 'HEAD')) ?? 'HEAD'

  const mergeSource = async (repo: string): Promise<string | null> => {
    const msg = (await readGitFile(repo, 'MERGE_MSG')) ?? ''
    let fromMsg = mergeSourceFromMessage(msg)
    // `git pull` writes "Merge branch 'main' of <url>": show it as <remote>/main.
    const url = mergeSourceUrl(msg)
    if (fromMsg && url) {
      const remote = await remoteForUrl(repo, url)
      if (remote) fromMsg = `${remote}/${fromMsg}`
    }
    const mergeHead = ((await readGitFile(repo, 'MERGE_HEAD')) ?? '').split('\n')[0].trim()
    return fromMsg ?? (OBJECT_ID.test(mergeHead) ? ((await nameRev(repo, mergeHead)) ?? mergeHead.slice(0, 7)) : null)
  }

  const rebaseFile = async (repo: string, name: string): Promise<string> =>
    ((await readGitFile(repo, `rebase-merge/${name}`)) ?? (await readGitFile(repo, `rebase-apply/${name}`)) ?? '').trim()

  const likelyOnto = async (repo: string, onto: string, branch: string): Promise<string[]> => {
    const [log, upstream] = await Promise.all([
      ctx.git(repo, ['log', '-g', '-n50', '--format=%H%x00%gs', 'HEAD', '--'], { allowFailure: true }),
      ctx.git(repo, ['for-each-ref', '--format=%(upstream:short)', `refs/heads/${branch}`], { allowFailure: true })
    ])
    const start = log.stdout.split('\n').find((l) => l.startsWith(`${onto}\0`) && l.includes('(start): checkout '))
    return [start?.split('(start): checkout ')[1] ?? '', upstream.stdout.trim(), 'main', 'master'].filter(Boolean)
  }

  const rebaseNames = async (repo: string): Promise<{ branch: string | null; onto: string | null }> => {
    const onto = await rebaseFile(repo, 'onto')
    const branch = (await rebaseFile(repo, 'head-name')).replace(/^refs\/heads\//, '')
    return {
      branch: branch && branch !== 'detached HEAD' ? branch : null,
      onto: OBJECT_ID.test(onto) ? ((await nameRev(repo, onto, await likelyOnto(repo, onto, branch))) ?? onto.slice(0, 7)) : null
    }
  }

  return {
    async operationNames(repo: string, state: RepoOperationState): Promise<RepoOperation> {
      switch (state) {
        case 'merge':
          return { what: await mergeSource(repo), onto: await headLabel(repo) }
        case 'rebase':
        case 'rebase-interactive': {
          const { branch, onto } = await rebaseNames(repo)
          return { what: branch, onto }
        }
        case 'cherry-pick':
          return { what: await shortSha(repo, 'CHERRY_PICK_HEAD'), onto: await headLabel(repo) }
        case 'revert':
          return { what: await shortSha(repo, 'REVERT_HEAD'), onto: await headLabel(repo) }
        default:
          return { what: null, onto: null }
      }
    },

    async conflictLabels(repo: string): Promise<{ oursLabel: string; theirsLabel: string }> {
      const [state, head] = await Promise.all([ctx.operationState(repo), headLabel(repo)])
      switch (state) {
        case 'merge':
          return { oursLabel: head, theirsLabel: (await mergeSource(repo)) ?? 'Incoming' }
        case 'rebase':
        case 'rebase-interactive': {
          const { branch, onto } = await rebaseNames(repo)
          return { oursLabel: onto ?? 'Upstream', theirsLabel: (await describeCommit(ctx, repo, 'REBASE_HEAD')) ?? branch ?? 'Commit being rebased' }
        }
        case 'cherry-pick':
          return { oursLabel: head, theirsLabel: (await describeCommit(ctx, repo, 'CHERRY_PICK_HEAD')) ?? 'Cherry-picked commit' }
        case 'revert': {
          const s = await shortSha(repo, 'REVERT_HEAD')
          return { oursLabel: head, theirsLabel: s ? `revert of ${s}` : 'Revert' }
        }
        default:
          return { oursLabel: head, theirsLabel: 'Incoming' }
      }
    }
  }
}
