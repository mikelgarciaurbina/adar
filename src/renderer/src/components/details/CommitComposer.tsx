// Commit composer pinned at the bottom of the changes: the message and one Commit button, with what else it can do
// behind its arrow. The draft lives in tab.draft so it survives selection changes and tab switches.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronDown, ListChecks, TriangleAlert, UserPen } from 'lucide-react'
import { api } from '@renderer/api/client'
import * as actions from '@renderer/actions/git'
import { Button } from '@renderer/components/common/Button'
import { showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { toast } from '@renderer/components/common/toast'
import { pluralize } from '@renderer/lib/format'
import { isMod, shortcutLabel } from '@renderer/lib/keys'
import { currentBranch } from '@renderer/lib/refs'
import { useApp, type CommitDraft, type RepoTab } from '@renderer/store/appStore'
import { resolveBusyKey } from '@renderer/components/conflicts/resolveFlow'
import { useIdentity } from './identity'
import { prefillMergeMessage } from './mergeDraft'
import { draftAfter, joinMessage, splitMessage, summaryLength, SUMMARY_SOFT_LIMIT, type SplitMessage } from './message'

const COUNT_FROM = 12
const DESC_MAX_HEIGHT = 220

export interface CommitComposerProps {
  tab: RepoTab
  staged: number
  unstaged: number
  conflicted: number
  counts?: boolean
  /** Set when the repository cannot be read (tab.error): the draft stays editable but nothing can be committed. */
  unavailable?: string
}

function getTab(repo: string): RepoTab | undefined {
  return useApp.getState().tabs.find((t) => t.path === repo)
}

function getDraft(repo: string): CommitDraft {
  return getTab(repo)?.draft ?? { summary: '', description: '', amend: false }
}

interface ComposerMenuState {
  amend: boolean
  forces: boolean
  offerPush: boolean
  pushBlocked: string | null
  canPrimary: boolean
  canStage: boolean
  inFlight: boolean
  canAmend: boolean
  who: string
}

export function composerMenu(s: ComposerMenuState, run: { push(): void; stageAll(): void; amend(): void; identity(): void }): MenuItem[] {
  return [
    ...(s.offerPush
      ? [
          {
            label: s.pushBlocked ? `Commit and push (${s.pushBlocked})` : `Commit and ${s.forces ? 'force push' : 'push'}`,
            icon: <ArrowUp size={14} />,
            shortcut: shortcutLabel('Mod+Alt+Enter'),
            disabled: !s.canPrimary || !!s.pushBlocked,
            onClick: run.push
          }
        ]
      : []),
    { label: s.amend ? 'Stage all and amend' : 'Stage all and commit', icon: <ListChecks size={14} />, shortcut: shortcutLabel('Mod+Shift+Enter'), disabled: !s.canStage || s.inFlight, onClick: run.stageAll },
    { type: 'separator' },
    { label: 'Amend the last commit', checked: s.amend, disabled: !s.canAmend, onClick: run.amend },
    { type: 'separator' },
    { label: s.who ? `Committing as ${s.who}…` : 'Set who commits…', icon: <UserPen size={14} />, onClick: run.identity }
  ]
}

export function CommitComposer({ tab, staged, unstaged, conflicted, counts, unavailable }: CommitComposerProps) {
  const repo = tab.path
  const draft = tab.draft
  const busy = useApp((s) => !!s.busy[`commit:${repo}`] || !!s.busy[`continue:${repo}`])
  const held = useApp((s) => !!s.busy[`abort:${repo}`] || resolveBusyKey(repo) in s.busy)
  const identity = useIdentity(repo)
  const [working, setWorking] = useState(false)
  const summaryRef = useRef<HTMLInputElement>(null)
  const descRef = useRef<HTMLTextAreaElement>(null)
  const prefilled = useRef<SplitMessage | null>(null)

  // Stale repository info must not drive the composer while the repository is unavailable.
  const opState = unavailable ? 'none' : (tab.info?.state ?? 'none')
  const inMerge = opState === 'merge'
  const mergeMode = inMerge && conflicted === 0
  // A merge cannot be amended (git refuses): ignore a leftover amend flag until it is over.
  const amend = draft.amend && !inMerge
  const unborn = tab.info?.head.unborn ?? tab.refs?.head.unborn ?? false
  const inFlight = busy || working

  const len = summaryLength(draft.summary)
  const remaining = SUMMARY_SOFT_LIMIT - len

  // Auto-grow the description.
  useLayoutEffect(() => {
    const el = descRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight + 2, DESC_MAX_HEIGHT)}px`
  }, [draft.description])

  const update = (patch: Partial<CommitDraft>) => useApp.getState().updateDraft(repo, patch)

  // During a merge, prefill git's prepared message (MERGE_MSG) once, like GitKraken. It is
  // removed again if the merge ends without it (see mergeDraft.ts).
  useEffect(() => {
    if (opState === 'merge') void prefillMergeMessage(repo)
  }, [opState, repo])

  // ── Button state ─────────────────────────────────────────────────────────
  const anySelected = staged > 0 || amend
  const all = staged === 0 && unstaged > 0 && !amend
  const canStage = !unavailable && !held && !mergeMode && conflicted === 0 && unstaged > 0
  const canCommit = !unavailable && !inFlight && !held && conflicted === 0 && (mergeMode || anySelected)
  const canPrimary = canCommit || (canStage && all && !inFlight)
  const primaryLabel = inMerge ? 'Commit merge' : amend ? 'Amend' : all ? 'Commit all' : counts && staged ? `Commit ${pluralize(staged, 'file')}` : 'Commit'
  const branch = currentBranch(tab.refs)
  // Amending what was pushed needs a force push, which the toolbar then offers: never in the same gesture.
  const offerPush = !!branch && !!tab.info?.remotes.length && !amend && !unavailable
  const behind = !mergeMode && branch?.upstream && !branch.upstreamGone ? (branch.behind ?? 0) : 0
  // Rewritten here: what the remote has is its old commits, and pushing asks before it replaces them.
  const forces = behind > 0 && !!branch?.rewritten
  const pushBlocked = behind > 0 && !forces ? `Pull first: ${branch!.upstream} has ${pluralize(behind, 'commit')} you do not have` : null

  const problem = unavailable ?? (conflicted > 0 ? `Resolve ${pluralize(conflicted, 'conflict')} ${inMerge ? 'first' : 'before committing'}` : null)

  // ── Actions ──────────────────────────────────────────────────────────────
  const clearDraft = (used: CommitDraft) => update(draftAfter(getDraft(repo), used))

  const finishMerge = async (): Promise<boolean> => {
    const d = getDraft(repo)
    const message = joinMessage(d.summary, d.description)
    setWorking(true)
    try {
      // Resolves after the repository state has been refreshed.
      await actions.continueOperation(repo, message || undefined)
      const t = getTab(repo)
      if ((t?.info?.state ?? 'none') !== 'merge') {
        prefilled.current = null
        clearDraft(d)
        // With nothing left the panel says what comes next (AllClear).
        return true
      }
      return false
    } finally {
      setWorking(false)
    }
  }

  const doCommit = async (stageAllFirst: boolean): Promise<boolean> => {
    if (inFlight || held || unavailable) return false
    if (mergeMode) return finishMerge()
    const d = getDraft(repo)
    if (!d.summary.trim()) {
      summaryRef.current?.focus()
      return false
    }
    setWorking(true)
    try {
      if (stageAllFirst) {
        if (!(await actions.stageAll(repo))) return false
        const st = getTab(repo)?.status
        if (!st || (st.staged.length === 0 && !d.amend)) return false
      } else {
        const st = getTab(repo)?.status
        if (st && st.staged.length === 0 && !d.amend) {
          toast.info('Stage files to commit them')
          return false
        }
      }
      const before = getTab(repo)?.status
      const sha = await actions.commit(repo, joinMessage(d.summary, d.description), { amend: d.amend })
      if (!sha) return false
      prefilled.current = null
      clearDraft(d)
      const changesRemain = !!before && (before.unstaged.length > 0 || before.conflicted.length > 0)
      if (!changesRemain) useApp.getState().select(repo, { kind: 'none' })
      return true
    } finally {
      setWorking(false)
    }
  }

  const commitAndPush = async () => {
    if (await doCommit(all)) await actions.push(repo, { branch: branch!.name })
  }

  const toggleAmend = async (on: boolean) => {
    if (on && (unavailable || inMerge)) return
    const d = getDraft(repo)
    if (!on) {
      const p = prefilled.current
      prefilled.current = null
      // Restore the empty draft if the user did not touch the prefilled message.
      if (p && d.summary === p.summary && d.description === p.description) update({ amend: false, summary: '', description: '' })
      else update({ amend: false })
      return
    }
    update({ amend: true })
    if (d.summary.trim() || d.description.trim()) return
    try {
      const parts = splitMessage(await api.getHeadMessage(repo))
      const cur = getDraft(repo)
      if (cur.amend && !cur.summary.trim() && !cur.description.trim()) {
        prefilled.current = parts
        update(parts)
      }
    } catch (err) {
      toast.error(err)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && isMod(e)) {
      e.preventDefault()
      if (e.altKey && offerPush) {
        if (canPrimary && !pushBlocked) void commitAndPush()
        else toast.info(pushBlocked ?? problem ?? 'Nothing to commit')
      } else if (e.shiftKey && canStage) void doCommit(true)
      else if (canCommit) void doCommit(false)
      else if (all) toast.info(`Nothing is staged. Press ${shortcutLabel('Mod+Shift+Enter')} to stage all changes and commit.`)
      else toast.info(problem ?? 'Nothing to commit')
      return
    }
    if (e.key === 'Enter' && e.currentTarget === summaryRef.current && !e.shiftKey && !e.altKey) {
      // Enter in the summary moves to the description, like most commit UIs.
      e.preventDefault()
      descRef.current?.focus()
    }
  }

  const who = identity?.identity
  const missingIdentity = !!identity && (identity.error || !who?.name.trim() || !who.email.trim())
  const setIdentity = () => useApp.getState().openModal({ kind: 'identity', repo })

  const moreItems = () =>
    composerMenu(
      { amend, forces, offerPush, pushBlocked, canPrimary, canStage, inFlight, canAmend: !unborn && !inFlight && (!unavailable || draft.amend), who: who && !missingIdentity ? who.name : '' },
      { push: () => void commitAndPush(), stageAll: () => void doCommit(true), amend: () => void toggleAmend(!amend), identity: setIdentity }
    )

  const mergeTitle = conflicted > 0 ? 'Resolve every conflict to finish the merge' : `Finish the merge (${shortcutLabel('Mod+Enter')})`
  const primaryTitle = `${all ? 'Stage every change and commit' : amend ? 'Replace the last commit' : 'Commit what is staged'} (${shortcutLabel(all ? 'Mod+Shift+Enter' : 'Mod+Enter')})${who && !missingIdentity ? `\nAs ${who.name} <${who.email}>` : ''}`

  return (
    <div className="det-composer" aria-label="Commit">
      <div className="det-message-box">
        <div className="det-summary">
          <input
            ref={summaryRef}
            data-commit-summary=""
            className="det-summary-input"
            placeholder="Summary"
            aria-label="Commit summary"
            value={draft.summary}
            spellCheck
            onChange={(e) => update({ summary: e.target.value })}
            onKeyDown={onKeyDown}
          />
          {remaining <= COUNT_FROM && (
            <span className={`det-summary-count${remaining < 0 ? ' det-warn' : ''}`} data-tip={`${len} characters (keep summaries within ${SUMMARY_SOFT_LIMIT})`}>
              {remaining}
            </span>
          )}
        </div>
        <textarea
          ref={descRef}
          className="det-desc"
          placeholder="Description"
          aria-label="Commit description"
          rows={2}
          value={draft.description}
          spellCheck
          onChange={(e) => update({ description: e.target.value })}
          onKeyDown={onKeyDown}
        />
      </div>

      <div className="det-commit-row">
        {problem ? (
          <span className="det-commit-note det-warn">{problem}</span>
        ) : missingIdentity ? (
          <button type="button" className="det-commit-note det-warn" onClick={setIdentity}>
            <TriangleAlert size={12} />
            <span>{identity.error ? 'Could not read who commits' : 'Set who commits: name and email'}</span>
          </button>
        ) : null}
        <span className="det-spacer" />
        <span className={inMerge ? undefined : 'ui-split'}>
          <Button variant={canCommit ? 'primary' : undefined} loading={inFlight} disabled={!canPrimary} data-tip={inMerge ? mergeTitle : primaryTitle} onClick={() => void doCommit(all)}>
            {primaryLabel}
          </Button>
          {!inMerge && (
            <Button
              variant={canCommit ? 'primary' : undefined}
              className="ui-split-more"
              data-tip="Commit and push, stage all, amend"
              aria-label="Commit and push, stage all, amend"
              onClick={(e) => showMenuBelow(e.currentTarget.parentElement ?? e.currentTarget, moreItems())}
            >
              <ChevronDown size={13} />
            </Button>
          )}
        </span>
      </div>
    </div>
  )
}
