import type { Ref, RefsResult } from '@shared/types'

/** Remote branch name without the remote prefix: "origin/feature/x" → "feature/x". */
export function remoteBranchName(ref: Ref): string {
  if (ref.remote && ref.name.startsWith(ref.remote + '/')) return ref.name.slice(ref.remote.length + 1)
  const i = ref.name.indexOf('/')
  return i >= 0 ? ref.name.slice(i + 1) : ref.name
}

/** Branches nobody means to clean up, wherever they are. */
export const LONG_LIVED: readonly string[] = ['main', 'master', 'develop', 'development', 'dev', 'trunk', 'staging', 'production', 'stable']

/**
 * The main branch that a branch of another name tracks (`git checkout -b x origin/main` makes it so): a push would go
 * there. A main branch is one of LONG_LIVED, the one a remote's HEAD names, or the one its service says (`mains`).
 */
export function mainItTracks(
  branch: Pick<Ref, 'name' | 'upstream' | 'upstreamGone'>,
  refs?: Pick<RefsResult, 'remotes'> | null,
  mains: readonly string[] = []
): { remote: string; branch: string } | null {
  const at = branch.upstreamGone ? -1 : (branch.upstream?.indexOf('/') ?? -1)
  if (at < 0) return null
  const name = branch.upstream!.slice(at + 1)
  const isMain = LONG_LIVED.includes(name) || mains.includes(branch.upstream!) || refs?.remotes.some((r) => r.isSymbolic && r.target === branch.upstream)
  return name !== branch.name && isMain ? { remote: branch.upstream!.slice(0, at), branch: name } : null
}

/** Find the local branch tracking a remote branch, if any. */
export function localForRemote(refs: RefsResult | null, remote: Ref): Ref | undefined {
  return refs?.branches.find((b) => b.upstream === remote.name)
}

export function currentBranch(refs: RefsResult | null): Ref | undefined {
  return refs?.branches.find((b) => b.isHead)
}

/** Default remote: upstream remote of the current branch, else "origin", else the first remote. */
export function defaultRemote(refs: RefsResult | null, remoteNames: string[]): string | null {
  const cur = currentBranch(refs)
  if (cur?.upstream) {
    const r = remoteNames.find((n) => cur.upstream!.startsWith(n + '/'))
    if (r) return r
  }
  if (remoteNames.includes('origin')) return 'origin'
  return remoteNames[0] ?? null
}

/**
 * The repository's main local branch other than `exclude`: the one for the remote's default branch
 * (origin/HEAD), else main, master, develop or trunk, else the first branch.
 */
export function mainBranch(refs: RefsResult | null, exclude?: string): Ref | undefined {
  const branches = refs?.branches.filter((b) => b.name !== exclude) ?? []
  const heads = refs?.remotes.filter((r) => r.isSymbolic && r.target) ?? []
  const head = heads.find((r) => r.remote === 'origin') ?? heads[0]
  const byName = (name: string) => branches.find((b) => b.name === name)
  if (head?.target) {
    const local = branches.find((b) => b.upstream === head.target) ?? byName(remoteBranchName({ ...head, name: head.target }))
    if (local) return local
  }
  for (const name of ['main', 'master', 'develop', 'trunk']) {
    const b = byName(name)
    if (b) return b
  }
  return branches[0]
}
