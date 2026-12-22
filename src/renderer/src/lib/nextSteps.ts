import { pluralize } from './format'

/** What the repository in front looks like, as far as "what now?" needs to know. */
export interface Situation {
  branch: { name: string; upstream?: string; upstreamGone?: boolean; ahead?: number; behind?: number; rewritten?: boolean } | null
  hasCommits: boolean
  hasRemotes: boolean
  canCreatePull: boolean
  /** A merge, rebase… is in progress. */
  inOperation: boolean
  /** What the hosting service calls a pull request. */
  noun: string
  staged: number
  unstaged: number
  conflicted: number
  /** Branches whose work is already in the main one. */
  cleanable: number
  /** Open pull requests, in any open repository, that wait for the user. */
  waiting: number
}

export type StepKind = 'resolve' | 'commit' | 'pull' | 'push' | 'create-pull' | 'review' | 'clean-up'

export interface Step {
  kind: StepKind
  label: string
  detail: string
}

/** What there is to do, most pressing first; empty when nothing waits. */
export function nextSteps(s: Situation): Step[] {
  const out: Step[] = []
  const add = (kind: StepKind, label: string, detail: string) => out.push({ kind, label, detail })
  const b = s.branch
  const tracked = !!b?.upstream
  if (s.conflicted) add('resolve', `Resolve ${pluralize(s.conflicted, 'conflicted file')}`, 'Then the operation can go on')
  else if (s.staged) add('commit', `Commit ${pluralize(s.staged, 'staged file')}`, b ? `On ${b.name}` : 'On a detached HEAD')
  else if (s.unstaged) add('commit', `Commit ${pluralize(s.unstaged, 'changed file')}`, 'Nothing is staged yet')
  if (b && s.hasRemotes && !s.inOperation && !b.upstreamGone) {
    if (tracked && b.behind && b.ahead && b.rewritten) add('push', `Force push ${b.name}`, `${b.upstream} has the commits from before`)
    else if (tracked && b.behind) add('pull', `Pull ${pluralize(b.behind, 'commit')}`, b.ahead ? `${b.upstream} and ${b.name} have both moved on` : `From ${b.upstream}`)
    else if (tracked && b.ahead) add('push', `Push ${pluralize(b.ahead, 'commit')}`, `To ${b.upstream}`)
    else if (!tracked && s.hasCommits) add('push', `Push ${b.name}`, 'It is only on this computer')
    else if (s.canCreatePull) add('create-pull', `Create a ${s.noun}`, `From ${b.name}`)
  }
  if (s.waiting) add('review', `Look at ${pluralize(s.waiting, s.noun)}`, s.waiting === 1 ? 'It waits for you' : 'They wait for you')
  if (s.cleanable) add('clean-up', `Clean up ${pluralize(s.cleanable, 'branch', 'branches')}`, 'Their work is in the main branch')
  return out
}

/** One line on where the branch stands, for a working tree with nothing to commit. */
export function standing(s: Pick<Situation, 'branch' | 'hasRemotes' | 'hasCommits'>): string {
  const b = s.branch
  if (!s.hasCommits) return 'There are no commits yet'
  if (!b) return 'HEAD is not on a branch'
  if (b.upstreamGone) return `${b.upstream} is no longer on the remote`
  if (!s.hasRemotes || !b.upstream) return `${b.name} is only on this computer`
  if (b.ahead && b.behind && b.rewritten) return `${b.name} was rewritten after it was pushed`
  if (b.ahead && b.behind) return `${b.name} and ${b.upstream} have both moved on`
  if (b.behind) return `${b.upstream} has ${pluralize(b.behind, 'commit')} to pull`
  if (b.ahead) return `${b.name} has ${pluralize(b.ahead, 'commit')} to push`
  return `${b.name} is the same as ${b.upstream}`
}
