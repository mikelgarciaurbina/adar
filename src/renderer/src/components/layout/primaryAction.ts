import { badgeCount } from './chrome'

export interface PrimaryInput {
  /** The checked-out branch; null when HEAD is detached or nothing is loaded yet. */
  branch: { upstream?: string; upstreamGone?: boolean; ahead?: number; behind?: number; rewritten?: boolean } | null
  /** The branch has commits (false before the first one). */
  hasCommits: boolean
  hasRemotes: boolean
  /** The branch is on the remote, its service is on and it has no pull request yet. */
  canCreatePull: boolean
  /** A merge, rebase… is in progress: nothing to pull or push until it ends. */
  inOperation: boolean
}

export interface PrimaryAction {
  kind: 'pull' | 'push' | 'force-push' | 'create-pull' | 'fetch' | 'add-remote'
  /** Commits to bring or to push, as shown after the word; '' for none. */
  count: string
  /** Fetch is there when nothing waits: it does not take the accent. */
  main: boolean
}

/**
 * What the toolbar's button does now. Pull goes before push: a branch that is behind cannot be pushed. One rewritten
 * here (an amend, a rebase) is behind only its own old commits, and pulling would bring them back: it is force pushed.
 */
export function primaryAction({ branch, hasCommits, hasRemotes, canCreatePull, inOperation }: PrimaryInput): PrimaryAction {
  const idle: PrimaryAction = { kind: 'fetch', count: '', main: false }
  if (!hasRemotes) return { ...idle, kind: 'add-remote' }
  // Gone from the remote, as after its pull request was merged: pushing would bring it back.
  if (!branch || inOperation || branch.upstreamGone) return idle
  const tracked = !!branch.upstream
  if (tracked && branch.ahead && branch.behind && branch.rewritten) return { kind: 'force-push', count: badgeCount(branch.ahead), main: true }
  // Behind and ahead: Pull is there, without insisting, since a force push may be what the user wants.
  if (tracked && branch.behind) return { kind: 'pull', count: badgeCount(branch.behind), main: !branch.ahead }
  if (tracked && branch.ahead) return { kind: 'push', count: badgeCount(branch.ahead), main: true }
  if (!tracked) return hasCommits ? { kind: 'push', count: '', main: true } : idle
  return canCreatePull ? { kind: 'create-pull', count: '', main: true } : idle
}
