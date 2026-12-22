import { TriangleAlert } from 'lucide-react'
import { abortOperation, openConflict, skipOperation } from '@renderer/actions/git'
import { Button } from '@renderer/components/common/Button'
import { showsChanges } from '@renderer/components/details/WipPanel'
import { shortSha } from '@renderer/lib/format'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { rightShown } from '@renderer/store/panels'
import { OPERATION_INFO } from './operationInfo'
import { continueWithDraft, resolveBusyKey } from './resolveFlow'
import './conflicts.css'

export function OperationBanner({ tab }: { tab: RepoTab }) {
  const repo = tab.path
  const state = tab.info?.state ?? 'none'
  const continuing = useApp((s) => `continue:${repo}` in s.busy)
  const aborting = useApp((s) => `abort:${repo}` in s.busy)
  const skipping = useApp((s) => `skip:${repo}` in s.busy)
  const resolving = useApp((s) => resolveBusyKey(repo) in s.busy)

  const inPanel = useApp((s) => state === 'merge' && !tab.error && rightShown(s, tab.center.kind) && showsChanges(tab))

  if (state === 'none') return null
  const info = OPERATION_INFO[state]
  const { what, onto } = tab.info?.operation ?? { what: null, onto: null }
  const conflicted = tab.status?.conflicted ?? []
  const statusKnown = !!tab.status
  const busy = continuing || aborting || skipping || resolving
  const center = tab.center
  const inConflictTool = center.kind === 'conflict' && conflicted.some((c) => c.path === center.path)

  // A rebase with no conflicts and nothing pending waits at an "edit" step: HEAD is the commit to amend.
  const paused =
    (state === 'rebase' || state === 'rebase-interactive') &&
    statusKnown &&
    conflicted.length === 0 &&
    tab.status!.staged.length === 0 &&
    !tab.status!.unstaged.some((f) => f.status !== 'untracked')
  const headSha = tab.info?.head.sha ?? null
  const headSubject = headSha ? tab.commits.find((c) => c.sha === headSha)?.subject : undefined

  return (
    <div className="cf-banner" role="status" aria-live="polite">
      <TriangleAlert size={15} className="cf-banner-icon" />
      <span className="cf-banner-title">
        {info.doing} {what && <b>{what}</b>}
        {what && onto && (
          <>
            {' '}
            {info.to} <b>{onto}</b>
          </>
        )}
      </span>
      {paused && headSha && (
        <span className="cf-banner-paused" data-tip={headSubject}>
          Stopped at <b>{shortSha(headSha)}</b> to amend it
        </span>
      )}
      <span className="cf-spacer" />
      {info.canSkip && (
        <Button size="sm" variant="ghost" loading={skipping} disabled={busy} data-tip="Leave this commit out" onClick={() => void skipOperation(repo)}>
          Skip
        </Button>
      )}
      <Button size="sm" variant="ghost" loading={aborting} disabled={busy} data-tip={`Go back to how it was before the ${info.noun}`} onClick={() => void abortOperation(repo)}>
        Abort
      </Button>
      {conflicted.length > 0 && !inConflictTool && (
        <Button size="sm" variant="primary" onClick={() => openConflict(repo, conflicted[0].path)}>
          Resolve
        </Button>
      )}
      {info.canContinue && !inPanel && (
        <Button
          size="sm"
          variant={statusKnown && !conflicted.length ? 'primary' : undefined}
          loading={continuing}
          disabled={busy || !statusKnown || conflicted.length > 0}
          data-tip={conflicted.length ? `Resolve every conflict to finish the ${info.noun}` : undefined}
          onClick={() => void continueWithDraft(repo)}
        >
          {state === 'merge' ? 'Commit merge' : 'Continue'}
        </Button>
      )}
    </div>
  )
}
