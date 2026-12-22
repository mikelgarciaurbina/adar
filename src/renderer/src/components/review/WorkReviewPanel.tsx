import { useState } from 'react'
import { GitPullRequest, Trash2 } from 'lucide-react'
import { selectPull, startPullRequest } from '@renderer/actions/pulls'
import { keyOf, removeDraft } from '@renderer/actions/review'
import { finishWorkReview } from '@renderer/actions/workReview'
import { Button, IconButton } from '@renderer/components/common/Button'
import { repoHosting, usePullIndex } from '@renderer/components/pulls/pullStore'
import { pluralize } from '@renderer/lib/format'
import { pullNoun, pullRef } from '@renderer/lib/pulls'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { linesLabel } from './parts'
import { useDrafts, useReviewEntry } from './reviewStore'
import './review.css'

export function WorkReviewPanel({ tab }: { tab: RepoTab }) {
  const repo = tab.path
  const entry = useReviewEntry(repo, 'work')
  const key = keyOf(repo, 'work')
  const notes = useDrafts(key)
  const [summary, setSummary] = useState('')
  const [busy, setBusy] = useState(false)
  const work = entry.work
  const copy = notes.length > 0 || !!summary.trim()
  const show = (path: string) => {
    const view = useApp.getState().tabs.find((t) => t.path === repo)?.center
    if (view?.kind === 'work-review') useApp.getState().setCenter(repo, { ...view, tab: 'files', path })
  }
  const finish = async () => {
    setBusy(true)
    const ok = await finishWorkReview(repo, summary)
    setBusy(false)
    if (ok) setSummary('')
  }

  return (
    <div className="det-panel rv-panel">
      <div className="rv-panel-body">
        <section className="rv-rs" id="rv-your-review">
          {notes.length > 0 && (
            <div className="rv-pends">
              {notes.map((d, i) => (
                <div key={i} className="rv-pend">
                  <button type="button" className="rv-pend-main" onClick={() => show(d.path)} data-tip="Show it in the diff">
                    <small>
                      {d.path.split('/').pop()} · {linesLabel(d.side, d.line, d.startLine)}
                    </small>
                    <span>{/^```suggestion/.test(d.body) ? 'Suggested change' : d.body.split('\n')[0]}</span>
                  </button>
                  <IconButton label="Delete" size="sm" onClick={() => key && removeDraft(key, i)}>
                    <Trash2 size={13} />
                  </IconButton>
                </div>
              ))}
            </div>
          )}
          <textarea
            className="rv-textarea rv-summary"
            aria-label="Notes for the agent"
            placeholder={notes.length ? 'Anything else for the agent' : 'Notes for the agent. Click + on a line to add one there.'}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
          <Button
            variant="primary"
            className="rv-finish"
            loading={busy}
            disabled={!work || (!copy && !entry.files?.length)}
            data-tip={`${copy ? 'Paste it into the agent’s chat. ' : ''}Next time you see only what changed after this version.`}
            onClick={() => void finish()}
          >
            {copy ? 'Copy for the agent' : 'Mark as reviewed'}
          </Button>
        </section>
        {work && <PullSection tab={tab} branch={work.branch} commits={entry.commits?.length ?? 0} uncommitted={work.uncommitted} />}
      </div>
    </div>
  )
}

function PullSection({ tab, branch, commits, uncommitted }: { tab: RepoTab; branch: string | null; commits: number; uncommitted: number }) {
  const { index } = usePullIndex(tab)
  const hosting = repoHosting(tab)
  if (!hosting || !branch || !commits) return null
  const pr = index.byLocal.get(branch)
  const open = pr && (pr.state === 'open' || pr.state === 'draft') ? pr : null
  return (
    <section className="rv-rs">
      {!open && uncommitted > 0 && <p className="rv-hint">{pluralize(uncommitted, 'file')} not committed would not be in it.</p>}
      <Button
        icon={<GitPullRequest size={14} />}
        data-tip={open ? open.title : undefined}
        onClick={() => (open ? selectPull(tab.path, open.number) : void startPullRequest(tab.path, { head: branch }))}
      >
        {open ? `Show ${pullRef(open)}` : `Create ${pullNoun(hosting.provider)}`}
      </Button>
    </section>
  )
}
