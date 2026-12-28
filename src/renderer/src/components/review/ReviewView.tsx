import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronUp, Circle, Ellipsis, ExternalLink, FileCode2, GitCommitHorizontal, GitPullRequest, MessageSquare, PencilLine, RefreshCw, Search, Sparkles, SquarePen } from 'lucide-react'
import * as git from '@renderer/actions/git'
import { openWebPage } from '@renderer/actions/pulls'
import { commentOnConversation, keyOf, loadReview, REVIEW_PAGE, setViewed } from '@renderer/actions/review'
import { editFromDiff } from '@renderer/actions/editor'
import { lineOfChange } from '@renderer/components/editor/model'
import { loadWorkReview } from '@renderer/actions/workReview'
import { api, onAdarEvent } from '@renderer/api/client'
import { Button, EmptyState, IconButton, Spinner } from '@renderer/components/common/Button'
import { Avatar } from '@renderer/components/common/Avatar'
import { goToCommit } from '@renderer/components/details/CommitPanel'
import { showContextMenu, showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { FileList } from '@renderer/components/details/FileList'
import type { FileViewMode } from '@renderer/components/details/fileTree'
import { listViewItems } from '@renderer/components/details/parts'
import { useFileViewMode, viewModeFor } from '@renderer/components/details/viewMode'
import { DiffMoreButton, FileBar } from '@renderer/components/diff/parts'
import { PullStateIcon } from '@renderer/components/pulls/PullChip'
import { usePulls } from '@renderer/components/pulls/pullStore'
import { absoluteTime, pluralize, relativeTime, shortSha } from '@renderer/lib/format'
import { isEditableTarget } from '@renderer/lib/keys'
import { providerName, pullRef } from '@renderer/lib/pulls'
import { useApp, type RepoTab, type ReviewMode, type ReviewTab } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import type { PullRequest } from '@shared/hosting'
import type { PullReviewData, TimelineEvent } from '@shared/review'
import type { FileChange, FileDiff } from '@shared/types'
import { coAuthorAgents, conversation, fileGroups, fileOrder, filterGroups, sinceBanner, threadCounts, threadsOf, workSinceBanner } from './model'
import { ago, CommentBody, Thread } from './parts'
import { ReviewDiff } from './ReviewDiff'
import { useDrafts, useReview, useReviewEntry, useReviewText, type ReviewEntry, type ReviewId } from './reviewStore'
import '@renderer/components/diff/diff.css'
import './review.css'

type View = { kind: 'review'; number: number; mode: ReviewMode; tab: ReviewTab; path?: string } | { kind: 'work-review'; mode: ReviewMode; tab: ReviewTab; path?: string }

const load = (repo: string, id: ReviewId, force?: boolean) => (id === 'work' ? loadWorkReview(repo, { force }) : loadReview(repo, id, { force }))

const shortBase = (ref: string) => ref.replace(/^origin\//, '')

const MANY_FILES = 10

const SINCE_LABEL = { review: 'Since your review', comment: 'Since your comment', seen: 'Since you looked' } as const

export function ReviewView({ tab, view }: { tab: RepoTab; view: View }) {
  const repo = tab.path
  const id: ReviewId = view.kind === 'review' ? view.number : 'work'
  const number = typeof id === 'number' ? id : 0
  const pr = usePulls((s) => (typeof id === 'number' ? s.repos[repo]?.data?.pulls.find((p) => p.number === id) : undefined))
  const entry = useReviewEntry(repo, id)
  const work = id === 'work'
  const set = (patch: Partial<View>) => useApp.getState().setCenter(repo, { ...view, ...patch } as View)

  useEffect(() => {
    void load(repo, id)
  }, [repo, id])

  const tabName = view.tab === 'conversation' && work ? 'files' : view.tab
  const inCommits = work && tabName === 'commits'
  const back = () => (inCommits ? set({ tab: 'files' }) : git.showGraph(repo))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isEditableTarget(e.target) || document.querySelector('.ui-backdrop, .ui-menu')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const canSince = !!entry.since && !!entry.range?.since && entry.range.sinceState !== 'missing'
  const mode: ReviewMode = view.mode === 'since' && canSince ? 'since' : 'all'
  const groups = useMemo(() => (entry.files ? fileGroups(entry.files, mode === 'since' ? (entry.sinceFiles ?? []) : null) : null), [entry.files, entry.sinceFiles, mode])
  const [lastChange, setLastChange] = useState<number | null>(null)
  useEffect(() => {
    if (!work) return
    return onAdarEvent((ev) => {
      if (ev.type === 'repo-changed' && ev.repoPath === repo && (ev.scopes.includes('worktree') || ev.scopes.includes('refs'))) setLastChange(Date.now())
    })
  }, [work, repo])
  const stale = work && !entry.loading && !!entry.at && !!lastChange && lastChange > entry.at

  const commitCount = entry.commits?.length ?? 0
  const menu: MenuItem[] = [
    ...(work && (commitCount || inCommits)
      ? [
          { label: 'Files', checked: !inCommits, onClick: () => set({ tab: 'files' }) },
          { label: 'Commits', checked: inCommits, onClick: () => set({ tab: 'commits' }) },
          { type: 'separator' as const }
        ]
      : []),
    { label: 'Refresh', icon: <RefreshCw size={14} />, disabled: entry.loading, onClick: () => void load(repo, id, true) },
    ...(pr ? [{ label: `Open on ${providerName(pr)}`, icon: <ExternalLink size={14} />, onClick: () => openWebPage(`${pr.url}${REVIEW_PAGE[pr.provider]}`) }] : [])
  ]

  return (
    <div className="rv-view">
      <div className="rv-bar">
        <IconButton label={inCommits ? 'Back to the files (Esc)' : 'Back to the graph (Esc)'} onClick={back}>
          <ArrowLeft size={16} />
        </IconButton>
        {work ? (
          <WorkTitle branch={entry.work ? entry.work.branch : (tab.info?.head.branch ?? tab.name)} base={entry.work ? entry.work.baseRef : null} loaded={!!entry.work} commits={inCommits} />
        ) : (
          <div className="rv-title" data-tip={pr ? `${pr.headFork ? `${pr.headFork.split('/')[0]}:` : ''}${pr.headRef} → ${pr.baseRef} · ${pr.authorName ?? pr.author}` : undefined}>
            {pr ? <PullStateIcon state={pr.state} size={14} /> : <GitPullRequest size={14} />}
            <span className="rv-num">{pr ? pullRef(pr) : `#${number}`}</span>
            <b>{pr?.title ?? entry.data?.title ?? `Pull request #${number}`}</b>
          </div>
        )}
        <span className="rv-spacer" />
        {stale && (
          <Button size="sm" variant="ghost" icon={<RefreshCw size={13} />} data-tip="The worktree changed after this review looked at it" onClick={() => void load(repo, id, true)}>
            New changes
          </Button>
        )}
        {tabName === 'files' && canSince && entry.since && (
          <div className="ui-seg ui-seg-lg" role="group" aria-label="Which changes">
            <button type="button" aria-pressed={mode === 'all'} onClick={() => set({ mode: 'all' })}>
              All changes
            </button>
            <button type="button" aria-pressed={mode === 'since'} onClick={() => set({ mode: 'since' })}>
              {SINCE_LABEL[entry.since.how]}
            </button>
          </div>
        )}
        {!work && (
          <div className="ui-seg ui-seg-lg" role="group" aria-label="What to show">
            <button type="button" aria-pressed={tabName === 'files'} onClick={() => set({ tab: 'files' })}>
              Files
            </button>
            <button type="button" aria-pressed={tabName === 'conversation'} onClick={() => set({ tab: 'conversation' })}>
              Conversation
            </button>
            <button type="button" aria-pressed={tabName === 'commits'} onClick={() => set({ tab: 'commits' })}>
              Commits
            </button>
          </div>
        )}
        <IconButton label="More" aria-haspopup="menu" onClick={(e) => showMenuBelow(e.currentTarget, menu)}>
          {entry.loading ? <Spinner size="sm" /> : <Ellipsis size={15} />}
        </IconButton>
      </div>

      {entry.error && !entry.data ? (
        <div className="rv-empty">
          <EmptyState title="The review could not be loaded">{entry.error}</EmptyState>
          <div className="rv-row rv-row-center">
            <Button onClick={() => void load(repo, id, true)}>Try again</Button>
            {pr && <Button icon={<ExternalLink size={13} />} onClick={() => openWebPage(`${pr.url}${REVIEW_PAGE[pr.provider]}`)}>Open on {providerName(pr)}</Button>}
          </div>
        </div>
      ) : !entry.data || !entry.range || !groups ? (
        <div className="rv-empty">
          <Spinner size="lg" />
          <span className="rv-muted">{work ? 'Looking at the worktree…' : 'Getting the pull request’s commits…'}</span>
        </div>
      ) : tabName === 'conversation' ? (
        <Conversation repo={repo} number={number} data={entry.data} pr={pr} />
      ) : tabName === 'commits' ? (
        <Commits repo={repo} entry={entry} />
      ) : (
        <Files tab={tab} id={id} view={view} mode={mode} entry={entry} data={entry.data} groups={groups} pr={pr} />
      )}
    </div>
  )
}

function WorkTitle({ branch, base, loaded, commits }: { branch: string | null; base: string | null; loaded: boolean; commits: boolean }) {
  const name = <b>{branch ?? 'Detached HEAD'}</b>
  if (commits) return <div className="rv-title">Commits of {name}</div>
  if (loaded && !base) return <div className="rv-title">Review what is not committed on {name}</div>
  return (
    <div className="rv-title">
      Review {name} {base && <>against {shortBase(base)}</>}
    </div>
  )
}

function Files({
  tab,
  id,
  view,
  mode,
  entry,
  data,
  groups,
  pr
}: {
  tab: RepoTab
  id: ReviewId
  view: View
  mode: ReviewMode
  entry: ReviewEntry
  data: PullReviewData
  groups: ReturnType<typeof fileGroups>
  pr: PullRequest | undefined
}) {
  const repo = tab.path
  const range = entry.range!
  const pull = keyOf(repo, id) ?? ''
  const drafts = useDrafts(pull)
  const [filter, setFilter] = useState('')
  const [showGenerated, setShowGenerated] = useState(false)
  const counts = useMemo(() => threadCounts(data.threads), [data.threads])
  const total = entry.files?.length ?? 0
  const listed = viewModeFor(useFileViewMode((s) => s.mode), total)
  const [list, setList] = useState<HTMLDivElement | null>(null)
  const all = useMemo(() => fileOrder(groups, showGenerated, listed), [groups, showGenerated, listed])
  const found = useMemo(() => filterGroups(groups, filter), [groups, filter])
  const order = useMemo(() => fileOrder(found, showGenerated, listed), [found, showGenerated, listed])
  const path = view.path && (all.some((f) => f.path === view.path) || groups.generated.some((f) => f.path === view.path)) ? view.path : all[0]?.path
  const file = [...all, ...groups.generated].find((f) => f.path === path) ?? null
  const at = order.findIndex((f) => f.path === path)
  const viewed = (p: string) => data.viewed[p] === 'viewed'
  const viewedCount = (entry.files ?? []).filter((f) => viewed(f.path)).length
  const select = (p: string) => useApp.getState().setCenter(repo, { ...view, path: p })
  const from = mode === 'since' ? range.since! : range.base
  const shared = { current: path, counts, viewed: data.viewed, onSelect: select, view: listed, scroller: list }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target) || document.querySelector('.ui-backdrop, .ui-menu')) return
      const i = order.findIndex((f) => f.path === path)
      if ((e.key === 'v' || e.key === 'V') && path) {
        e.preventDefault()
        void setViewed(repo, id, path, !viewed(path))
      } else if (e.key === 'n' || e.key === 'j') {
        e.preventDefault()
        // The next file not viewed yet, else simply the next one.
        const next = order.slice(i + 1).find((f) => !viewed(f.path)) ?? order[i + 1]
        if (next) select(next.path)
      } else if (e.key === 'p' || e.key === 'k') {
        e.preventDefault()
        if (i > 0) select(order[i - 1].path)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const work = entry.work
  const banner =
    mode !== 'since' || !entry.since
      ? null
      : work
        ? workSinceBanner(work, entry.sinceFiles?.length ?? 0, ago(entry.since.at), work.baseRef ? shortBase(work.baseRef) : 'the base branch')
        : sinceBanner(range, entry.since.how, ago(entry.since.at), pr?.baseRef ?? 'the base branch')

  return (
    <div className="rv-body">
      <div className="rv-tree">
        {(total > MANY_FILES || !!filter) && (
          <div className="rv-th">
            <div className="rv-progress">
              <i style={{ ['--p' as string]: `${Math.round((viewedCount / total) * 100)}%` }} />
              {viewedCount} of {total} viewed
            </div>
            <label className="rv-filter">
              <Search size={13} />
              <input value={filter} placeholder="Filter files" onChange={(e) => setFilter(e.target.value)} aria-label="Filter files" />
            </label>
          </div>
        )}
        <div className="rv-files" ref={setList}>
          {mode === 'since' && <div className="rv-gl">Changed since</div>}
          <GroupFiles {...shared} files={found.changed} label={mode === 'since' ? 'Changed since' : 'Files'} fresh={mode === 'since'} />
          {mode === 'since' && groups.reviewed.length > 0 && (
            <>
              <div className="rv-gl">Already reviewed</div>
              <GroupFiles {...shared} files={found.reviewed} label="Already reviewed" dim />
            </>
          )}
          {groups.generated.length > 0 && (
            <>
              <button type="button" className="rv-gen" onClick={() => setShowGenerated((v) => !v)} aria-expanded={showGenerated}>
                {showGenerated ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {pluralize(groups.generated.length, 'generated file')}
              </button>
              {showGenerated && <GroupFiles {...shared} files={found.generated} label="Generated files" dim />}
            </>
          )}
        </div>
      </div>

      <div className="rv-center">
        {banner?.text && <div className={`rv-since rv-since-${banner.tone}`}>{banner.text}</div>}
        {work?.uncommittedLeftOut ? (
          <div className="rv-since rv-since-calm">{pluralize(work.uncommittedLeftOut, 'file')} not committed are too many to review here: these are its commits only.</div>
        ) : null}
        {data.pendingOnService && (
          <div className="rv-since rv-since-calm">
            You started a review on {pr ? providerName(pr) : 'the website'} with {pluralize(data.pendingOnService.comments, 'comment')}: submitting from Adar adds yours to it and sends them all.
          </div>
        )}
        {file ? (
          <FileBody
            key={`${file.path}@${from}`}
            repo={repo}
            id={id}
            pull={pull}
            file={file}
            from={from}
            to={range.head}
            data={data}
            drafts={drafts}
            againstBase={mode === 'all'}
            canComment={!!work || pr?.state === 'open' || pr?.state === 'draft'}
            viewed={viewed(file.path)}
            changedSinceViewed={data.viewed[file.path] === 'changed'}
            prev={order[at - 1]?.path ?? null}
            next={at < 0 && found === groups ? null : (order[at + 1]?.path ?? null)}
            onGo={select}
          />
        ) : (
          <div className="rv-empty">
            <EmptyState icon={<FileCode2 size={26} />} title={mode === 'since' ? 'Nothing changed since' : 'Nothing to review'} />
          </div>
        )}
      </div>
    </div>
  )
}

function GroupFiles({ files, label, current, counts, viewed, onSelect, view, scroller, dim, fresh }: {
  files: FileChange[]
  label: string
  current: string | undefined
  counts: Map<string, number>
  viewed: PullReviewData['viewed']
  onSelect(path: string): void
  view: FileViewMode
  scroller: HTMLElement | null
  dim?: boolean
  fresh?: boolean
}) {
  if (!files.length) return null
  const select = (f: FileChange) => onSelect(f.path)
  const menu = (e: Parameters<typeof showContextMenu>[0]) => showContextMenu(e, listViewItems())
  return (
    <FileList
      files={files}
      mode={view}
      ariaLabel={label}
      className={dim ? 'rv-dim' : undefined}
      activePath={files.some((f) => f.path === current) ? current : null}
      scroller={scroller}
      onRowClick={select}
      onActivate={select}
      onFocusFile={select}
      onRowContextMenu={(_, e) => menu(e)}
      onDirContextMenu={(_, e) => menu(e)}
      renderMeta={(f) =>
        counts.get(f.path) ? (
          <span className="rv-f-bub" data-tip="Open comment threads">
            <MessageSquare size={11} /> {counts.get(f.path)}
          </span>
        ) : null
      }
      renderEnd={(f) => {
        const v = viewed[f.path]
        if (v === 'viewed') return <Check size={13} className="rv-f-vw" aria-label="Viewed" />
        return v === 'changed' || fresh ? <Circle size={7} className="rv-f-new" aria-label={v === 'changed' ? 'Changed since you viewed it' : 'Changed since your review'} /> : null
      }}
    />
  )
}

function FileBody(props: {
  repo: string
  id: ReviewId
  pull: string
  file: FileChange
  from: string
  to: string
  data: PullReviewData
  drafts: ReturnType<typeof useDrafts>
  againstBase: boolean
  canComment: boolean
  viewed: boolean
  changedSinceViewed: boolean
  prev: string | null
  next: string | null
  onGo(path: string): void
}) {
  const { repo, id, file } = props
  const [diff, setDiff] = useState<FileDiff | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setDiff(null)
    setError(null)
    api
      .getDiff(repo, { kind: 'compare', from: props.from, to: props.to, path: file.path, ...(file.oldPath ? { oldPath: file.oldPath } : {}) })
      .then((d) => alive && setDiff(d))
      .catch((err) => alive && setError(describeError(err)))
    return () => {
      alive = false
    }
  }, [repo, props.from, props.to, file.path, file.oldPath])

  const threads = useMemo(() => threadsOf(props.data.threads, file.path, props.againstBase, diff?.hunks), [props.data.threads, file.path, props.againstBase, diff])
  const drafts = useMemo(() => props.drafts.map((draft, index) => ({ draft, index })).filter((d) => d.draft.path === file.path), [props.drafts, file.path])
  const [showElsewhere, setShowElsewhere] = useState(false)
  const editable = id === 'work' && file.status !== 'deleted'
  const edit = () => void editFromDiff(repo, file.path, diff ? lineOfChange(diff.hunks, -1) : undefined)

  return (
    <>
      <FileBar status={file.status} path={file.path} oldPath={file.oldPath} stats={file.binary ? null : file} loading={!diff && !error}>
        {props.changedSinceViewed && <span className="rv-muted rv-changed">Changed since you viewed it</span>}
        {(props.prev || props.next) && (
          <div className="diff-nav" role="group" aria-label="Files">
            <IconButton size="sm" label="Previous file (P)" disabled={!props.prev} onClick={() => props.onGo(props.prev!)}>
              <ChevronUp size={15} />
            </IconButton>
            <IconButton size="sm" label="Next file (N)" disabled={!props.next} onClick={() => props.onGo(props.next!)}>
              <ChevronDown size={15} />
            </IconButton>
          </div>
        )}
        <Button size="sm" className="rv-viewed" aria-pressed={props.viewed} icon={props.viewed ? <Check size={13} /> : undefined} data-tip={props.viewed ? 'Not viewed (V)' : 'Mark as viewed (V)'} onClick={() => void setViewed(repo, id, file.path, !props.viewed)}>
          Viewed
        </Button>
        <DiffMoreButton repo={repo} path={file.path} exists={editable} first={editable ? [{ label: 'Edit', icon: <SquarePen size={14} />, onClick: edit }] : []} />
      </FileBar>
      <div className="rv-scroll diff-scroll">
        {threads.elsewhere.length > 0 && (
          <div className="rv-elsewhere">
            <button type="button" className="rv-elsewhere-head" onClick={() => setShowElsewhere((v) => !v)} aria-expanded={showElsewhere}>
              {showElsewhere ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              {pluralize(threads.elsewhere.length, 'comment thread')} on lines that changed or are not in this comparison
            </button>
            {showElsewhere &&
              threads.elsewhere.map((t) => (
                <div key={t.id} className="rv-elsewhere-item">
                  <div className="rv-muted">
                    {t.outdated ? 'Outdated · line' : t.side === 'LEFT' ? 'Old side · line' : 'Line'} {(t.outdated ? t.originalLine : null) ?? t.line ?? '?'}
                  </div>
                  <Thread repo={repo} number={id} thread={t} canAct={props.canComment} />
                </div>
              ))}
          </div>
        )}
        {error ? (
          <div className="rv-note-block">{error}</div>
        ) : !diff ? (
          <div className="rv-empty">
            <Spinner />
          </div>
        ) : (
          <ReviewDiff
            repo={repo}
            number={id}
            pull={props.pull}
            diff={diff}
            path={file.path}
            threads={threads}
            drafts={drafts}
            againstBase={props.againstBase}
            canComment={props.canComment}
            features={props.data.features}
          />
        )}
      </div>
    </>
  )
}

const VERDICT_TEXT = { approved: 'approved', 'changes-requested': 'requested changes', commented: 'reviewed', dismissed: 'reviewed (dismissed)' } as const

function eventText(e: TimelineEvent, name: (who: string) => string): { who: string; what: string } {
  switch (e.kind) {
    case 'commits':
      return { who: e.author, what: `pushed ${pluralize(e.commits.length, 'commit')}` }
    case 'force-push':
      return { who: e.actor, what: `force-pushed${e.before && e.after ? ` ${shortSha(e.before)} → ${shortSha(e.after)}` : ''}` }
    case 'review-requested':
      return { who: e.actor, what: `asked ${name(e.reviewer) === 'You' ? 'you' : e.reviewer} for a review` }
    case 'ready':
      return { who: e.actor, what: 'marked it ready for review' }
    case 'merged':
      return { who: e.actor, what: 'merged it' }
    case 'closed':
      return { who: e.actor, what: 'closed it' }
    case 'reopened':
      return { who: e.actor, what: 'reopened it' }
  }
}

function Conversation({ repo, number, data, pr }: { repo: string; number: number; data: PullReviewData; pr: PullRequest | undefined }) {
  const entries = useMemo(() => conversation(data, pr?.createdAt ?? ''), [data, pr?.createdAt])
  const pull = keyOf(repo, number)
  const { comment: body } = useReviewText(pull)
  const setBody = (comment: string) => useReview.getState().setText(pull, { comment })
  const [busy, setBusy] = useState(false)
  const me = data.viewer.toLowerCase()
  const name = (who: string) => (who.toLowerCase() === me ? 'You' : who)
  const send = async () => {
    if (!body.trim() || busy) return
    setBusy(true)
    if (await commentOnConversation(repo, number, body)) setBody('')
    setBusy(false)
  }
  return (
    <div className="rv-conv-scroll">
      <div className="rv-conv">
        {entries.map((e, i) => {
          const when = e.at ? <span data-tip={absoluteTime(Math.floor(Date.parse(e.at) / 1000))}>{ago(e.at)}</span> : null
          if (e.kind === 'description')
            return (
              <div key={i} className="rv-ev">
                <Avatar name={e.author} size={24} />
                <div className="rv-ev-tx">
                  <div>
                    <b>{name(e.author)}</b> opened it {when}
                  </div>
                  <div className="rv-card">
                    <CommentBody body={e.body} />
                  </div>
                </div>
              </div>
            )
          if (e.kind === 'review')
            return (
              <div key={i} className="rv-ev">
                <span className={`rv-ev-dot rv-ev-${e.review.verdict}`}>{e.review.verdict === 'approved' ? <Check size={13} /> : <MessageSquare size={12} />}</span>
                <div className="rv-ev-tx">
                  <div>
                    <b>{name(e.review.author)}</b> {VERDICT_TEXT[e.review.verdict]}
                    {e.review.comments ? `, with ${pluralize(e.review.comments, 'comment')} on lines` : ''} {when}
                  </div>
                  {e.review.body.trim() && (
                    <div className="rv-card">
                      <CommentBody body={e.review.body} />
                    </div>
                  )}
                </div>
              </div>
            )
          if (e.kind === 'comment')
            return (
              <div key={i} className="rv-ev">
                <Avatar name={e.comment.author} size={24} />
                <div className="rv-ev-tx">
                  <div>
                    <b>{name(e.comment.author)}</b> commented {when}
                  </div>
                  <div className="rv-card">
                    <CommentBody body={e.comment.body} />
                  </div>
                </div>
              </div>
            )
          const t = eventText(e.event, name)
          return (
            <div key={i} className="rv-ev">
              <span className={`rv-ev-dot${e.event.kind === 'commits' || e.event.kind === 'force-push' ? ' rv-ev-new' : ''}`}>
                <GitCommitHorizontal size={13} />
              </span>
              <div className="rv-ev-tx">
                <div>
                  <b>{name(t.who)}</b> {t.what} {when}
                </div>
                {e.event.kind === 'commits' && (
                  <div className="rv-ev-commits">
                    {e.event.commits.map((c) => (
                      <button key={c.sha} type="button" className="rv-ev-commit" data-tip="Select it in the graph" onClick={() => goToCommit(repo, c.sha)}>
                        <code>{shortSha(c.sha)}</code> {c.subject}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        })}
        <div className="rv-conv-compose">
          <textarea
            className="rv-textarea"
            placeholder="Add a comment…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <div className="rv-row">
            <span className="rv-spacer" />
            <Button variant="primary" loading={busy} disabled={!body.trim()} onClick={() => void send()}>
              Comment
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Commits({ repo, entry }: { repo: string; entry: ReviewEntry }) {
  const since = entry.range?.since ?? null
  const commits = entry.commits ?? []
  const sinceIndex = since ? commits.findIndex((c) => c.sha === since) : -1
  const uncommitted = entry.work?.uncommitted ?? 0
  return (
    <div className="rv-conv-scroll">
      <div className="rv-commits">
        {uncommitted > 0 && (
          <div className={`rv-commit rv-commit-wip${since ? ' rv-commit-new' : ''}`}>
            <PencilLine size={16} />
            <span className="rv-commit-subject">Not committed yet</span>
            <span className="rv-muted">{pluralize(uncommitted, 'file')}</span>
          </div>
        )}
        {commits.map((c, i) => (
          <button key={c.sha} type="button" className={`rv-commit${sinceIndex > 0 && i < sinceIndex ? ' rv-commit-new' : ''}`} data-tip="Select it in the graph" onClick={() => goToCommit(repo, c.sha)}>
            <Avatar name={c.authorName} email={c.authorEmail} sha={c.sha} size={20} />
            <span className="rv-commit-subject">{c.subject}</span>
            {coAuthorAgents([c.body]).map((a) => (
              <span key={a} className="rv-ai">
                <Sparkles size={10} /> {a}
              </span>
            ))}
            <span className="rv-muted">{c.authorName}</span>
            <span className="rv-muted">{relativeTime(c.authorDate)}</span>
            <code>{c.shortSha}</code>
          </button>
        ))}
        {!commits.length && <div className="rv-note-block">{uncommitted ? 'No commits yet: only changes not committed.' : 'No commits.'}</div>}
      </div>
    </div>
  )
}

