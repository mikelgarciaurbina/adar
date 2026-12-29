import type { Commit } from '@shared/types'
import type { RebaseEntry } from '../../../../../packages/core/rebase'
export * from '../../../../../packages/core/rebase'

const plans = new Map<string, RebaseEntry[]>()
/** A plan half made is kept while the user looks elsewhere, for as long as it is about the same commits. */
export const planKey = (repo: string, base: string, commits: readonly Commit[]): string => [repo, base, ...commits.map((c) => c.sha)].join('\0')
export const keptPlan = (key: string): RebaseEntry[] | undefined => plans.get(key)
export const keepPlan = (key: string, entries: RebaseEntry[] | null): void => void (entries ? plans.set(key, entries) : plans.delete(key))
