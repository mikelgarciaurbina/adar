// Read-only file list for commits, stashes and comparisons (virtualised). Clicking a file opens
// all of them one after another under the graph (in its place where it is not drawn), at that one.

import { useCallback, useMemo, type ReactNode } from 'react'
import { FileX } from 'lucide-react'
import * as actions from '@renderer/actions/git'
import { LineCounts } from '@renderer/components/common/LineCounts'
import { showContextMenu } from '@renderer/components/common/ContextMenu'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import type { FileChange } from '@shared/types'
import { MAX_FILES } from '@renderer/components/diff/changesModel'
import { useReading } from '@renderer/components/diff/ChangesView'
import { FileList } from './FileList'
import { displayOrder } from './fileTree'
import { readOnlyFileMenu } from './menus'
import { ErrorBlock, listViewItems, LoadingBlock } from './parts'
import { activePathIn, blameRev, makeTarget, sameScope, sumStats, type ChangeScope } from './targets'
import { useFileViewMode, viewModeFor } from './viewMode'

export interface ChangesFileListProps {
  tab: RepoTab
  scope: ChangeScope
  files: FileChange[] | null
  loading: boolean
  error: string | null
  onRetry?: () => void
  /** Totals when known (otherwise summed from files). */
  additions?: number
  deletions?: number
  ariaLabel: string
}

export function ChangesFileList({ tab, scope, files, loading, error, onRetry, additions, deletions, ariaLabel }: ChangesFileListProps) {
  const repo = tab.path
  const mode = viewModeFor(useFileViewMode((s) => s.mode), files?.length ?? 0)
  // Scope objects are usually created inline; key memoisation on their content.
  const scopeKey = JSON.stringify(scope)
  const stableScope = useMemo(() => JSON.parse(scopeKey) as ChangeScope, [scopeKey])

  const ordered = useMemo(() => (files ? displayOrder(files, mode) : []), [files, mode])
  const siblings = useMemo(() => ordered.map((f) => makeTarget(stableScope, f)), [ordered, stableScope])
  const totals = useMemo(() => {
    if (additions !== undefined && deletions !== undefined) return { additions, deletions }
    return sumStats(files ?? [])
  }, [files, additions, deletions])

  const center = tab.center
  const sample = makeTarget(stableScope, { path: '' })
  const reading = useReading((s) => s.files[repo])
  const activePath = center.kind === 'diff' ? activePathIn(center.target, sample) : center.kind === 'changes' && activePathIn(center.targets[0], sample) ? (reading ?? null) : null

  const open = useCallback(
    (f: FileChange) => {
      const cur = useApp.getState().tabs.find((t) => t.path === repo)?.center
      if (cur?.kind === 'diff' || siblings.length > MAX_FILES) actions.openDiff(repo, makeTarget(stableScope, f), siblings, cur?.kind === 'diff' && sameScope(cur.target, siblings[0]) ? cur.back : undefined)
      else {
        const commits = useApp.getState().tabs.find((t) => t.path === repo)?.commits ?? []
        const drawn = cur?.kind === 'graph' && (stableScope.kind !== 'commit' || commits.some((c) => c.sha === stableScope.sha))
        actions.openChanges(repo, ordered, siblings, f.path, cur?.kind === 'changes' ? cur.below : drawn || undefined)
      }
    },
    [repo, stableScope, siblings, ordered]
  )

  const onFocusFile = useCallback(
    (f: FileChange) => {
      // Arrow navigation follows along in the diff view when one is open.
      const cur = useApp.getState().tabs.find((t) => t.path === repo)?.center
      if (cur?.kind === 'diff' || cur?.kind === 'changes') open(f)
    },
    [repo, open]
  )

  const onContextMenu = useCallback(
    (f: FileChange, e: Parameters<typeof showContextMenu>[0]) => {
      showContextMenu(e, readOnlyFileMenu(repo, f, makeTarget(stableScope, f), siblings, blameRev(stableScope, f)))
    },
    [repo, stableScope, siblings]
  )

  let body: ReactNode
  if (error) body = <ErrorBlock message={error} onRetry={onRetry} />
  else if (loading || !files) body = <LoadingBlock label="Loading files…" />
  else if (!files.length)
    body = (
      <div className="det-list-empty">
        <FileX size={16} />
        <span>No file changes</span>
      </div>
    )
  else
    body = (
      <FileList
        files={files}
        mode={mode}
        ariaLabel={ariaLabel}
        activePath={activePath}
        onRowClick={open}
        onActivate={open}
        onFocusFile={onFocusFile}
        onRowContextMenu={onContextMenu}
        onDirContextMenu={(_, e) => showContextMenu(e, listViewItems())}
      />
    )

  return (
    <div className="det-files">
      {files && files.length > 1 && !error && (
        <div className="det-files-head">
          <span>{files.length} files</span>
          <LineCounts additions={totals.additions} deletions={totals.deletions} />
        </div>
      )}
      {body}
    </div>
  )
}
