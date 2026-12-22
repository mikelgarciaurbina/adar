// Commit details: message, author, date and SHA (its parent and the author's email on hover), then the changed files.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Pencil } from 'lucide-react'
import * as actions from '@renderer/actions/git'
import { api } from '@renderer/api/client'
import { toast } from '@renderer/components/common/toast'
import { useMessageEdit } from '@renderer/lib/messageEdit'
import { Avatar } from '@renderer/components/common/Avatar'
import { shortSha } from '@renderer/lib/format'
import { isAncestor } from '@renderer/components/graph/model'
import { LostCommitNote } from '@renderer/components/reflog/LostCommitNote'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import type { Commit, CommitDetails } from '@shared/types'
import { useCached } from './cache'
import { ChangesFileList } from './ChangesFileList'
import { CommitMessageEditor } from './CommitMessageEditor'
import { splitMessage } from './message'
import { DateText, ErrorBlock, LinkifiedText, LoadingBlock } from './parts'

/** Select a commit and page it into the graph if needed. */
export function goToCommit(repo: string, sha: string): void {
  const st = useApp.getState()
  st.select(repo, { kind: 'commit', sha })
  void st.ensureCommitLoaded(repo, sha)
}

export function commitDetailsKey(repo: string, sha: string): string {
  return `${repo}\u0000commit\u0000${sha}`
}

export function CommitPanel({ tab, sha }: { tab: RepoTab; sha: string }) {
  const repo = tab.path
  const listCommit = useMemo(() => tab.commits.find((c) => c.sha === sha) ?? null, [tab.commits, sha])
  const details = useCached<CommitDetails>(commitDetailsKey(repo, sha), () => api.getCommitDetails(repo, sha))
  const commit: Commit | null = details.data?.commit ?? listCommit
  const [bodyExpanded, setBodyExpanded] = useState(false)
  const editing = useMessageEdit((s) => (s.open[repo]?.sha === sha ? s.open[repo]! : null))
  const editRequest = useMessageEdit((s) => s.request)
  // Commits on the checked-out branch (HEAD or its ancestors) can have their message edited.
  const headSha = (tab.refs?.head ?? tab.info?.head)?.sha ?? null
  const canEdit = useMemo(() => !!headSha && isAncestor(tab.commits, sha, headSha), [tab.commits, sha, headSha])

  /** Open the inline editor if this commit's message can be edited (else say why). */
  const startEdit = async () => {
    try {
      const info = await api.getRewordInfo(repo, sha)
      if (!info.editable) {
        toast.info(info.reason ?? 'This commit cannot be edited')
        return
      }
      useMessageEdit.getState().setOpen(repo, { sha, info, ...splitMessage(info.message) })
    } catch (err) {
      toast.error(err)
    }
  }
  // "Edit commit message…" from the graph's context menu.
  useEffect(() => {
    if (editRequest && editRequest.repo === repo && editRequest.sha === sha) {
      useMessageEdit.getState().clear()
      void startEdit()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequest, repo, sha])
  // A different commit selected: drop the editor (the same commit shown again keeps it).
  useEffect(() => {
    const open = useMessageEdit.getState().open[repo]
    if (open && open.sha !== sha) useMessageEdit.getState().setOpen(repo, null)
  }, [repo, sha])

  if (!commit) {
    return (
      <div className="det-panel">
        {details.error ? <ErrorBlock message={details.error} onRetry={details.retry} /> : <LoadingBlock label="Loading commit…" />}
      </div>
    )
  }

  const committerDiffers = commit.committerName !== commit.authorName || commit.committerEmail !== commit.authorEmail
  const shaTitle = `${commit.sha}\n${commit.parents.length ? `Parent ${commit.parents.map(shortSha).join(', ')}` : 'The first commit'}\nClick to copy`
  const dateDiffers = Math.abs(commit.committerDate - commit.authorDate) > 60

  return (
    <div className="det-panel">
      <div className={`det-info${bodyExpanded ? ' det-info-expanded' : ''}`}>
        {editing ? (
          <CommitMessageEditor repo={repo} edit={editing} onDone={() => useMessageEdit.getState().setOpen(repo, null)} />
        ) : (
          <div className={`det-message${canEdit ? ' det-message-editable' : ''}`}>
            {canEdit && (
              <button type="button" className="ui-icon-btn ui-icon-btn-sm det-message-edit" aria-label="Edit commit message" data-tip="Edit commit message" onClick={() => void startEdit()}>
                <Pencil size={13} />
              </button>
            )}
            <div className="det-subject selectable">{commit.subject || <span className="det-muted">(no commit message)</span>}</div>
            {commit.body.trim() && <CommitBody text={commit.body.replace(/\s+$/, '')} expanded={bodyExpanded} onToggle={() => setBodyExpanded((v) => !v)} />}
          </div>
        )}

        <div className="det-byline">
          <Avatar name={commit.authorName} email={commit.authorEmail} sha={commit.sha} size={18} />
          <span className="det-person-name selectable" data-tip={commit.authorEmail}>
            {commit.authorName}
          </span>
          <DateText ts={commit.authorDate} />
          <span className="det-spacer" />
          <button type="button" className="det-sha" data-tip={shaTitle} onClick={() => void actions.copyText(commit.sha, 'Commit SHA copied')}>
            {commit.shortSha || shortSha(commit.sha)}
          </button>
        </div>
        {commit.parents.length > 1 && <Parents repo={repo} parents={commit.parents} />}
        <LostCommitNote repo={repo} sha={commit.sha} subject={commit.subject} />
        {(committerDiffers || dateDiffers) && (
          <div className="det-byline">
            <span>Committed{committerDiffers ? ' by' : ''}</span>
            {committerDiffers && (
              <span className="det-person-name selectable" data-tip={commit.committerEmail}>
                {commit.committerName}
              </span>
            )}
            <DateText ts={commit.committerDate} />
          </div>
        )}
      </div>

      <ChangesFileList
        tab={tab}
        scope={{ kind: 'commit', sha: commit.sha }}
        files={details.data?.files ?? null}
        loading={details.loading}
        error={details.error}
        onRetry={details.retry}
        additions={details.data?.additions}
        deletions={details.data?.deletions}
        ariaLabel="Files changed in this commit"
      />
    </div>
  )
}

function Parents({ repo, parents }: { repo: string; parents: string[] }) {
  return (
    <div className="det-byline">
      <span>Merges</span>
      {parents.map((p) => (
        <button key={p} type="button" className="det-sha" data-tip={`Go to parent ${p}`} onClick={() => goToCommit(repo, p)}>
          {shortSha(p)}
        </button>
      ))}
    </div>
  )
}

/** Commit body, clamped to a few lines with a Show more / Show less toggle when it is long. */
function CommitBody({ text, expanded, onToggle }: { text: string; expanded: boolean; onToggle: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || expanded) return
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text, expanded])
  return (
    <div className="det-body-wrap">
      <div ref={ref} className={`det-body selectable${expanded ? '' : ' det-body-clamped'}${!expanded && overflows ? ' det-body-fade' : ''}`}>
        <LinkifiedText text={text} />
      </div>
      {(overflows || expanded) && (
        <button type="button" className="ui-link det-more" aria-expanded={expanded} onClick={onToggle}>
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}
