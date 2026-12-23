import type { RepoOperationState } from '@shared/types'

export type ActiveOperation = Exclude<RepoOperationState, 'none'>

export interface OperationInfo {
  doing: string
  to: string
  /** Lower-case noun for buttons/tooltips: "merge", "rebase"... */
  noun: string
  canSkip: boolean
  canContinue: boolean
}

export const OPERATION_INFO: Record<ActiveOperation, OperationInfo> = {
  merge: { doing: 'Merging', to: 'into', noun: 'merge', canSkip: false, canContinue: true },
  rebase: { doing: 'Rebasing', to: 'onto', noun: 'rebase', canSkip: true, canContinue: true },
  // The backend tells them apart by git's own marker (rebase-merge/interactive), not by the backend used.
  'rebase-interactive': { doing: 'Rebasing', to: 'onto', noun: 'rebase', canSkip: true, canContinue: true },
  'cherry-pick': { doing: 'Cherry-picking', to: 'onto', noun: 'cherry-pick', canSkip: true, canContinue: true },
  revert: { doing: 'Reverting', to: 'on', noun: 'revert', canSkip: true, canContinue: true },
  bisect: { doing: 'Bisecting', to: '', noun: 'bisect', canSkip: false, canContinue: false },
  am: { doing: 'Applying patches', to: '', noun: 'patch series', canSkip: true, canContinue: true }
}

export function operationInfo(state: RepoOperationState | undefined | null): OperationInfo | null {
  return state && state !== 'none' ? OPERATION_INFO[state] : null
}
