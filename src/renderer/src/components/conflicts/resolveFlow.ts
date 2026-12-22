// Glue between the conflict tool and the store: write a resolution, refresh,
// then open the next conflicted file or go back to the graph with a
// "Continue <operation>" toast, withdrawn as soon as it no longer applies.

import { api } from '@renderer/api/client'
import { continueOperation, markResolved, openConflict, showGraph } from '@renderer/actions/git'
import { choose } from '@renderer/components/common/dialogs'
import { toast } from '@renderer/components/common/toast'
import { joinMessage } from '@renderer/components/details/message'
import { basename } from '@renderer/lib/format'
import { useApp } from '@renderer/store/appStore'
import { toErrorPayload } from '@shared/errors'
import type { ConflictResolution } from '@shared/types'
import { nextConflictPath } from './conflictParser'
import { operationInfo } from './operationInfo'

const tabOf = (repo: string) => useApp.getState().tabs.find((t) => t.path === repo)
const conflictOrder = (repo: string) => (tabOf(repo)?.status?.conflicted ?? []).map((c) => c.path)

export function resolveBusyKey(repo: string): string {
  return `resolve:${repo}`
}

export interface ResolveOptions {
  /**
   * For content resolutions that carry `expected`: offered as "Reload from disk" when the backend
   * refuses because the file changed on disk since the editor loaded it.
   */
  onReload?: () => void
}

/**
 * The backend's refusal of a content resolution whose `expected` text no longer matches the
 * working-tree file (it was edited outside Adar after the merge tool loaded it).
 */
export function isChangedOnDisk(err: unknown, resolution: ConflictResolution): boolean {
  return resolution.kind === 'content' && resolution.expected !== undefined && toErrorPayload(err).code === 'CONFLICT'
}

type ChangedOnDiskChoice = 'reload' | 'overwrite'

function askChangedOnDisk(path: string, canReload: boolean): Promise<ChangedOnDiskChoice | null> {
  const name = basename(path)
  return choose<ChangedOnDiskChoice>({
    title: `${name} changed on disk`,
    message: `${name} was modified outside Adar (for example in an editor) after the merge tool loaded it. Saving now would replace those changes.`,
    options: [
      ...(canReload
        ? [
            {
              value: 'reload' as const,
              label: 'Reload from disk',
              description: 'Show the file as it is now. Your selections and edits in the merge tool are discarded.'
            }
          ]
        : []),
      {
        value: 'overwrite' as const,
        label: 'Overwrite',
        description: `Replace the changes on disk with the output shown here and mark ${name} resolved.`,
        danger: true
      }
    ]
  })
}

/** Write + stage a resolution, then advance. Returns false when it failed (already toasted) or was abandoned. */
export async function resolveAndAdvance(repo: string, path: string, resolution: ConflictResolution, opts: ResolveOptions = {}): Promise<boolean> {
  const order = conflictOrder(repo)
  const key = resolveBusyKey(repo)
  let attempt = resolution
  for (;;) {
    useApp.getState().setBusy(key, `Resolving ${basename(path)}…`)
    try {
      await api.resolveConflict(repo, path, attempt)
      break
    } catch (err) {
      if (!isChangedOnDisk(err, attempt)) {
        toast.error(err)
        return false
      }
    } finally {
      useApp.getState().setBusy(key, null)
    }
    // The file changed on disk since it was loaded: never overwrite it without asking.
    const choice = await askChangedOnDisk(path, !!opts.onReload)
    if (choice === 'reload') opts.onReload?.()
    if (choice !== 'overwrite' || attempt.kind !== 'content') return false
    attempt = { kind: 'content', content: attempt.content }
  }
  await useApp.getState().refresh(repo)
  advanceAfterResolve(repo, path, order)
  return true
}

/** Stage a file as resolved as-is (e.g. after fixing it in an external editor), then advance. */
export async function markResolvedAndAdvance(repo: string, path: string): Promise<boolean> {
  const order = conflictOrder(repo)
  const key = resolveBusyKey(repo)
  useApp.getState().setBusy(key, `Marking ${basename(path)} resolved…`)
  let ok: boolean
  try {
    // The shared action toasts ("Marked … as resolved" / the error) and refreshes before resolving.
    ok = await markResolved(repo, [path])
  } finally {
    useApp.getState().setBusy(key, null)
  }
  if (ok) advanceAfterResolve(repo, path, order, { quiet: true })
  return ok
}

/**
 * After `path` was resolved and the status refreshed: open the next conflicted file (in the
 * order the files had before), or go back to the graph, whose banner continues the operation.
 */
export function advanceAfterResolve(repo: string, path: string, order: readonly string[], opts: { quiet?: boolean } = {}): void {
  const tab = tabOf(repo)
  if (!tab) return
  const remaining = (tab.status?.conflicted ?? []).map((c) => c.path).filter((p) => p !== path)
  const next = nextConflictPath(order, path, remaining)
  // The user may have navigated elsewhere while we were saving — only steer when still on this file.
  const stillHere = tab.center.kind === 'conflict' && tab.center.path === path
  if (next) {
    if (!opts.quiet) toast.success(`Resolved ${basename(path)} · ${remaining.length} conflicted file${remaining.length === 1 ? '' : 's'} left`)
    if (stillHere) openConflict(repo, next)
    return
  }
  if (stillHere) showGraph(repo)
  if (!operationInfo(tab.info?.state ?? 'none')?.canContinue) toast.success('All conflicts resolved')
}

/**
 * Continue the in-progress operation. A merge is committed with the message drafted in the
 * commit panel (prefilled from MERGE_MSG), or git's prepared message when there is none;
 * the draft is cleared once the merge commit exists.
 */
export async function continueWithDraft(repo: string): Promise<void> {
  const tab = tabOf(repo)
  const isMerge = tab?.info?.state === 'merge'
  const message = isMerge && tab ? joinMessage(tab.draft.summary, tab.draft.description) : ''
  await continueOperation(repo, message || undefined)
  if (isMerge && tabOf(repo)?.info?.state === 'none') {
    useApp.getState().updateDraft(repo, { summary: '', description: '', amend: false })
  }
}
