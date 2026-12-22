import { useEffect, useMemo, useState } from 'react'
import { Clock, X } from 'lucide-react'
import { api } from '@renderer/api/client'
import { openInbox } from '@renderer/actions/review'
import { IconButton } from '@renderer/components/common/Button'
import { goToCommit } from '@renderer/components/details/CommitPanel'
import { useIdentity } from '@renderer/components/details/identity'
import { buildInbox } from '@renderer/components/pulls/inbox'
import { usePulls } from '@renderer/components/pulls/pullStore'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { commitsText, newCommits, pullsText, sinceText, tipsOf, type NewCommits } from './model'
import { patchSince, useSince, type Since } from './sinceStore'
import './since.css'

export function SinceBar({ tab }: { tab: RepoTab }) {
  const since = useSince((s) => s.repos[tab.path])
  return since && !since.dismissed ? <SinceLast tab={tab} since={since} /> : null
}

function SinceLast({ tab, since }: { tab: RepoTab; since: Since }) {
  const repo = tab.path
  const who = useIdentity(repo)
  const data = usePulls((s) => s.repos[repo]?.data)
  const settings = useApp((s) => s.settings)
  const now = useMemo(() => (tab.refs ? tipsOf(tab.refs).join() : ''), [tab.refs])
  const [found, setFound] = useState<ReadonlySet<string> | null>(null)
  useEffect(() => {
    let live = true
    api.getCommitsSince(repo, since.tips).then(
      (shas) => live && setFound(shas && new Set(shas)),
      () => live && setFound(null)
    )
    return () => {
      live = false
    }
  }, [repo, since.tips, now])
  const fresh = useMemo(() => (who && found ? newCommits(tab.commits, found, who.identity?.email ?? '') : null), [tab.commits, found, who])
  // Nothing of it in the graph any more (one branch on its own): it would stay dimmed with no way back.
  const lost = !!since.marked && !fresh?.shas.length
  useEffect(() => {
    if (lost) patchSince(repo, { marked: null })
  }, [lost, repo])
  const waiting = useMemo(() => (data ? buildInbox([{ repo, name: tab.name, data }], settings).requested.length : 0), [data, repo, tab.name, settings])
  return (
    <SinceLine
      when={sinceText(since.at, Date.now())}
      fresh={fresh?.shas.length ? fresh : null}
      waiting={waiting}
      marked={!!since.marked}
      onShow={() => {
        if (since.marked || !fresh) return patchSince(repo, { marked: null })
        patchSince(repo, { marked: new Set(fresh.shas) })
        goToCommit(repo, fresh.shas[0])
      }}
      onClose={() => patchSince(repo, { dismissed: true, marked: null })}
    />
  )
}

interface LineProps {
  when: string
  fresh: NewCommits | null
  waiting: number
  marked: boolean
  onShow: () => void
  onClose: () => void
}

export function SinceLine({ when, fresh, waiting, marked, onShow, onClose }: LineProps) {
  if (!fresh && !waiting) return null
  return (
    <div className="since-bar" role="status">
      <Clock size={13} />
      <b>{when}</b>
      {fresh && <span>{commitsText(fresh)}</span>}
      {fresh && waiting > 0 && <span aria-hidden="true">·</span>}
      {waiting > 0 && (
        <button className="since-pulls" onClick={openInbox}>
          {pullsText(waiting)}
        </button>
      )}
      <span className="since-space" />
      {fresh && (
        <button className="ui-link" onClick={onShow}>
          {marked ? 'Show all' : fresh.shas.length === 1 ? 'Show it' : 'Show them'}
        </button>
      )}
      <IconButton size="sm" label="Dismiss" onClick={onClose}>
        <X size={13} />
      </IconButton>
    </div>
  )
}
