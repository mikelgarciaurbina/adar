// Two selected commits: the files changed between the older and the newer one.

import { useMemo, useState } from 'react'
import { ArrowDownUp } from 'lucide-react'
import { api } from '@renderer/api/client'
import { IconButton } from '@renderer/components/common/Button'
import { shortSha } from '@renderer/lib/format'
import type { RepoTab } from '@renderer/store/appStore'
import type { Commit, FileChange } from '@shared/types'
import { useCached } from './cache'
import { ChangesFileList } from './ChangesFileList'
import { goToCommit } from './CommitPanel'
import { compareFilesKey, showChangesOf } from './selectedChanges'
import { orderPair } from './targets'

export function ComparePanel({ tab, a, b }: { tab: RepoTab; a: string; b: string }) {
  const repo = tab.path
  const [older, newer] = useMemo(() => orderPair(tab.commits, a, b), [tab.commits, a, b])
  const [reversed, setReversed] = useState(() => {
    const target = tab.center.kind === 'changes' ? tab.center.targets[0] : null
    return target?.kind === 'compare' && target.from === newer && target.to === older
  })
  const from = reversed ? newer : older
  const to = reversed ? older : newer
  const files = useCached<FileChange[]>(compareFilesKey(repo, from, to), () => api.getCompareFiles(repo, from, to))
  const swap = () => {
    setReversed(!reversed)
    void showChangesOf(repo, { kind: 'compare', from: to, to: from }, () => true)
  }
  const bySha = useMemo(() => {
    const m = new Map<string, Commit>()
    for (const c of tab.commits) if (c.sha === from || c.sha === to) m.set(c.sha, c)
    return m
  }, [tab.commits, from, to])

  return (
    <div className="det-panel">
      <div className="ui-panel-header det-header">
        <span className="det-header-title">Two commits compared</span>
        <span className="det-spacer" />
        <IconButton size="sm" label="Swap comparison direction" active={reversed} onClick={swap}>
          <ArrowDownUp size={13} />
        </IconButton>
      </div>

      <div className="det-info det-compare">
        <CompareEnd label="From" sha={from} commit={bySha.get(from)} onOpen={() => goToCommit(repo, from)} />
        <CompareEnd label="To" sha={to} commit={bySha.get(to)} onOpen={() => goToCommit(repo, to)} />
      </div>

      <ChangesFileList
        tab={tab}
        scope={{ kind: 'compare', from, to }}
        files={files.data}
        loading={files.loading}
        error={files.error}
        onRetry={files.retry}
        ariaLabel="Files changed between the selected commits"
      />
    </div>
  )
}

function CompareEnd({ label, sha, commit, onOpen }: { label: string; sha: string; commit: Commit | undefined; onOpen: () => void }) {
  return (
    <div className="det-compare-end">
      <span className="det-compare-label">{label}</span>
      <button type="button" className="ui-link det-sha-link" onClick={onOpen} data-tip={`Show ${sha}`}>
        {shortSha(sha)}
      </button>
      <span className="det-compare-subject" data-tip={commit?.subject}>
        {commit?.subject ?? ''}
      </span>
    </div>
  )
}
