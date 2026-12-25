import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronUp, Eye, FileDiff as FileDiffIcon, History, ScanText, SquarePen, Trash2, X } from 'lucide-react'
import { api } from '@renderer/api/client'
import * as git from '@renderer/actions/git'
import { editFromDiff } from '@renderer/actions/editor'
import { withRenameSources } from '@renderer/components/details/targets'
import { liveSiblings, wipSiblings, type WipKind } from '@renderer/components/details/wipList'
import { lineOfChange } from '@renderer/components/editor/model'
import { Button, EmptyState, IconButton, Spinner } from '@renderer/components/common/Button'
import { isEditableTarget } from '@renderer/lib/keys'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { MarkdownPreview } from '@renderer/components/markdown/MarkdownPreview'
import { describeError } from '@shared/errors'
import { isMarkdownPath } from '@shared/markdown'
import { supportsPartialPatch, type HunkSelection, type PatchMode } from '@shared/patch'
import type { DiffTarget, FileDiff, FileStatusCode, WorkingStatus } from '@shared/types'
import { DiffBody } from './DiffBody'
import { EncodingNote } from './EncodingNote'
import type { ChangeNav, DiffRendererHandle, DiffStaging } from './DiffRenderer'
import { remapKeys, selectionFromKeys, validKeys } from './diffModel'
import type { MenuItem } from '@renderer/components/common/ContextMenu'
import { DiffMoreButton, FileBar } from './parts'
import { applyPartial, type PartialUnit } from './staging'
import { setFullFile, toggleFullFile, useDiffPrefs } from './prefs'
import { blameRev, modeChangeText, nextChangedSibling, sameTarget, stillChanged, viewShowsTarget } from './targets'
import './diff.css'

const tabOf = (repo: string) => useApp.getState().tabs.find((t) => t.path === repo)

function statusFileOf(status: WorkingStatus | null, target: DiffTarget): FileStatusCode | null {
  if (!status) return null
  if (target.kind === 'unstaged') return status.unstaged.find((f) => f.path === target.path)?.status ?? null
  if (target.kind === 'staged') return status.staged.find((f) => f.path === target.path)?.status ?? null
  return null
}

const isEmptyDiff = (d: FileDiff) => !d.hunks.length && !d.binary && !d.isImage && !d.tooLarge && !modeChangeText(d)

export function DiffView({ tab, target, siblings }: { tab: RepoTab; target: DiffTarget; siblings?: DiffTarget[] }) {
  const repo = tab.path
  const { mode, fullFile, ignoreWhitespace, context } = useDiffPrefs()
  const targetKey = JSON.stringify(target)
  const stagingKind = target.kind === 'unstaged' || target.kind === 'staged' ? target.kind : null

  const [diff, setDiff] = useState<FileDiff | null>(null)
  /** Whether the loaded `diff` holds the whole file (it lags the setting while reloading). */
  const [diffFull, setDiffFull] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [busy, setBusy] = useState(false)
  /** Position among the change blocks, reported by the text renderer. */
  const [changeNav, setChangeNav] = useState<ChangeNav | null>(null)
  /** A Markdown file shown as it reads instead of its changes. */
  const [preview, setPreview] = useState(false)

  const gen = useRef(0)
  const diffRef = useRef<FileDiff | null>(null)
  /** Generation from which a load may navigate away when the file has no changes left. */
  const navigateFromGen = useRef(0)
  const handle = useRef<DiffRendererHandle | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const propsRef = useRef({ siblings, target })
  propsRef.current = { siblings, target }

  // App keys this view by its target, so another file (or the staged copy of this
  // one) is a new instance: loads still in flight when this one goes away must
  // neither update it nor navigate on its behalf.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      gen.current++
    }
  }, [])

  /**
   * Whether this view may still navigate: mounted and still what the centre panel
   * shows (the store may already point elsewhere before React unmounts us).
   */
  const ownsCenter = useCallback(
    () => alive.current && viewShowsTarget(tabOf(repo)?.center, propsRef.current.target),
    [repo]
  )

  // ── Navigation ────────────────────────────────────────────────────────────
  // The arrows walk the changes of this file (like GitKraken); other files are picked in the right
  // panel's file list, or with [ and ].
  const jumpChange = useCallback((dir: 1 | -1) => handle.current?.jumpChange(dir), [])

  const back = tab.center.kind === 'diff' ? tab.center.back : undefined
  const goSibling = useCallback(
    (dir: 1 | -1) => {
      const list = liveSiblings(repo, tabOf(repo)?.status, target, siblings)
      const at = list?.findIndex((s) => sameTarget(s, target)) ?? -1
      if (!list || at < 0 || !ownsCenter()) return
      const next = list[at + dir]
      if (next) git.openDiff(repo, next, list, back?.kind === 'changes' ? { ...back, path: next.path } : back)
    },
    [repo, siblings, target, ownsCenter, back]
  )

  const close = useCallback(() => (back ? useApp.getState().setCenter(repo, back) : git.showGraph(repo)), [repo, back])

  /** After the file ran out of changes for this target: next / previous changed sibling, else where closing goes. */
  const leaveEmpty = useCallback(() => {
    if (!ownsCenter()) return
    const { siblings: stored, target: cur } = propsRef.current
    const now = tabOf(repo)?.status
    const sibs = liveSiblings(repo, now, cur, stored)
    const next = nextChangedSibling(sibs, cur, now)
    if (next) git.openDiff(repo, next, sibs)
    else close()
  }, [repo, ownsCenter, close])

  // ── Loading ───────────────────────────────────────────────────────────────
  const load = useCallback(
    /** silent: keep the current diff on screen; external: reload caused by a working tree / index change. */
    async (silent = false, external = false): Promise<void> => {
      const g = ++gen.current
      if (!silent) setLoading(true)
      try {
        const d = await api.getDiff(repo, propsRef.current.target, { context, ignoreWhitespace })
        if (g !== gen.current) return
        const prev = diffRef.current
        diffRef.current = d
        setDiff(d)
        setDiffFull(fullFile)
        setError(null)
        setSelected((sel) => (sel.size ? (prev ? remapKeys(prev, sel, d) : validKeys(d, sel)) : sel))
        if (navigateFromGen.current && g >= navigateFromGen.current) {
          navigateFromGen.current = 0
          if (isEmptyDiff(d)) leaveEmpty()
        } else if (external && isEmptyDiff(d) && !stillChanged(tabOf(repo)?.status, propsRef.current.target)) {
          // Staged / unstaged / committed / discarded elsewhere: nothing left to show here.
          leaveEmpty()
        }
      } catch (err) {
        if (g !== gen.current) return
        setError(describeError(err))
      } finally {
        if (g === gen.current) setLoading(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [repo, targetKey, context, fullFile, ignoreWhitespace, leaveEmpty]
  )

  useEffect(() => {
    void load()
  }, [load])

  // Working tree / index changed (file edited, staged elsewhere...): reload quietly.
  const status = tab.status
  const seenStatus = useRef(status)
  useEffect(() => {
    if (seenStatus.current === status) return
    seenStatus.current = status
    if (stagingKind) void load(true, true)
  }, [status, stagingKind, load])

  // ── Staging ───────────────────────────────────────────────────────────────
  const patchMode: PatchMode = stagingKind === 'staged' ? 'unstage' : 'stage'
  const partialOk = !!diff && !!stagingKind && supportsPartialPatch(diff, patchMode)

  const runPartial = useCallback(
    async (selection: HunkSelection[], mode: PatchMode, what: PartialUnit) => {
      const d = diffRef.current
      if (!d || !stagingKind || busy) return
      setBusy(true)
      try {
        const outcome = await applyPartial(repo, stagingKind, target.path, d, selection, mode, what)
        if (outcome === 'cancelled' || outcome === 'failed') return
        if (outcome === 'applied') {
          setSelected(new Set())
          navigateFromGen.current = gen.current + 1
        }
        await useApp.getState().refresh(repo, ['status'])
        if (!alive.current) return
        await load(true)
      } finally {
        if (alive.current) {
          setBusy(false)
          handle.current?.focus()
        }
      }
    },
    [repo, stagingKind, target.path, busy, load]
  )

  const staging: DiffStaging | null = useMemo(
    () =>
      stagingKind
        ? {
            kind: stagingKind,
            enabled: partialOk,
            selected,
            onSelect: setSelected,
            onHunk: (hunkIndex, m) => void runPartial([{ hunkIndex }], m, 'hunk'),
            onBlock: (sel, m) => void runPartial([sel], m, 'block'),
            busy
          }
        : null,
    [stagingKind, partialOk, selected, runPartial, busy]
  )

  const applySelected = useCallback(
    (m: PatchMode) => {
      if (!selected.size) return
      void runPartial(selectionFromKeys(selected), m, 'lines')
    },
    [selected, runPartial]
  )

  // Whole-file actions.
  const fileAction = useCallback(
    async (action: 'stage' | 'unstage' | 'discard') => {
      if (busy) return
      const path = target.path
      setBusy(true)
      try {
        const now = tabOf(repo)?.status
        if (action === 'stage') await git.stageFiles(repo, withRenameSources([path], now?.unstaged ?? []))
        else if (action === 'unstage') await git.unstageFiles(repo, withRenameSources([path], now?.staged ?? []))
        else await git.discardFiles(repo, [path])
        await useApp.getState().refresh(repo, ['status'])
        const st = tabOf(repo)?.status
        // The user may have opened something else meanwhile: leave their view alone.
        if (!st || !ownsCenter()) return
        if (action === 'stage' && st.staged.some((f) => f.path === path)) {
          // Keep the file open, now showing what is staged (like GitKraken).
          git.openDiff(
            repo,
            { kind: 'staged', path },
            wipSiblings(repo, st, { kind: 'staged', path }),
            back
          )
        } else if (action === 'unstage' && st.unstaged.some((f) => f.path === path)) {
          git.openDiff(
            repo,
            { kind: 'unstaged', path },
            wipSiblings(repo, st, { kind: 'unstaged', path }),
            back
          )
        } else if (!stillChanged(st, target)) {
          leaveEmpty()
        }
      } finally {
        if (alive.current) setBusy(false)
      }
    },
    [repo, target, busy, leaveEmpty, ownsCenter, back]
  )

  // ── Keyboard ──────────────────────────────────────────────────────────────
  /** Letter shortcuts only apply while the diff (or nothing in particular) has the focus. */
  const focusInView = () => {
    const a = document.activeElement
    return !a || a === document.body || !!rootRef.current?.contains(a)
  }
  const keyState = useRef({ selected, close, goSibling, jumpChange })
  keyState.current = { selected, close, goSibling, jumpChange }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isEditableTarget(e.target)) return
      if (document.querySelector('.ui-backdrop, .ui-menu')) return
      const k = keyState.current
      if (e.key === 'Escape') {
        e.preventDefault()
        if (k.selected.size) setSelected(new Set())
        else k.close()
        return
      }
      if (e.metaKey || e.ctrlKey) return
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        k.jumpChange(e.key === 'ArrowDown' ? 1 : -1)
      } else if (!e.altKey && (e.key === '[' || e.key === ']')) {
        e.preventDefault()
        k.goSibling(e.key === ']' ? 1 : -1)
      } else if (!e.altKey && !e.shiftKey && (e.key === 'n' || e.key === 'p' || e.key === 'f') && focusInView()) {
        e.preventDefault()
        if (e.key === 'f') toggleFullFile()
        else k.jumpChange(e.key === 'n' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ── Render ────────────────────────────────────────────────────────────────
  const path = target.path
  const fileStatus: FileStatusCode = diff?.status ?? statusFileOf(tab.status, target) ?? 'modified'
  const oldPath = diff?.oldPath ?? ('oldPath' in target ? target.oldPath : undefined)
  const conflicted = !!tab.status?.conflicted.some((c) => c.path === path)
  const exists = fileStatus !== 'deleted'
  /** Not in HEAD yet (untracked, or added in the index): nothing to blame. */
  const uncommittedNew = (target.kind === 'unstaged' || target.kind === 'staged') && (fileStatus === 'untracked' || fileStatus === 'added')
  /** Layout and full-file only matter for text diffs. */
  const textual = !diff || (!diff.isImage && !diff.binary)
  const modeText = diff ? modeChangeText(diff) : null
  const selCount = selected.size
  /** A Markdown file can be read as it will look. */
  const canPreview = isMarkdownPath(path) && (!diff || (!diff.binary && !diff.tooLarge))
  const previewing = preview && canPreview && !!diff
  /** Edit the file in Adar, at the change the view is on (the first one from the top of the file). */
  const edit = () => void editFromDiff(repo, path, diff && textual ? lineOfChange(diff.hunks, changeNav?.index ?? -1) : undefined)
  const other: WipKind | null = stagingKind && !conflicted ? (stagingKind === 'unstaged' ? 'staged' : 'unstaged') : null
  const showOther = () => {
    const st = tabOf(repo)?.status
    if (st && other) git.openDiff(repo, { kind: other, path }, wipSiblings(repo, st, { kind: other, path }), back)
  }
  const first: MenuItem[] = [
    ...(other && tab.status?.[other].some((f) => f.path === path) ? [{ label: other === 'staged' ? 'Show what is staged' : 'Show what is not staged', icon: <FileDiffIcon size={14} />, onClick: showOther }] : []),
    ...(canPreview ? [{ label: 'Preview', icon: <Eye size={14} />, checked: previewing, onClick: () => setPreview(!previewing) }] : []),
    ...(exists ? [{ label: 'Edit', icon: <SquarePen size={14} />, onClick: edit }] : []),
    { label: 'File history', icon: <History size={14} />, onClick: () => git.openFileHistory(repo, path) },
    ...(exists && !uncommittedNew ? [{ label: 'Blame', icon: <ScanText size={14} />, onClick: () => git.openBlame(repo, path, blameRev(target)) }] : [])
  ]
  const last: MenuItem[] =
    stagingKind === 'unstaged' && !conflicted ? [{ label: 'Discard changes…', icon: <Trash2 size={14} />, danger: true, disabled: busy, onClick: () => void fileAction('discard') }] : []
  const changesLabel = changeNav ? `Change ${Math.max(0, changeNav.index) + 1} of ${changeNav.count}` : undefined

  return (
    <div className="diff-view" ref={rootRef}>
      <div className="diff-header">
        <FileBar status={fileStatus} path={path} oldPath={oldPath} stats={diff && !diff.binary ? diff : null} loading={loading && !!diff}>
          {!previewing && changeNav && changeNav.count > 1 && (
            <div className="diff-nav" role="group" aria-label={changesLabel}>
              <IconButton size="sm" label="Previous change (P)" disabled={changeNav.index <= 0} onClick={() => jumpChange(-1)}>
                <ChevronUp size={15} />
              </IconButton>
              <IconButton size="sm" label="Next change (N)" disabled={changeNav.index >= changeNav.count - 1} onClick={() => jumpChange(1)}>
                <ChevronDown size={15} />
              </IconButton>
            </div>
          )}
          {conflicted ? (
            <Button size="sm" onClick={() => git.openConflict(repo, path)}>
              Resolve
            </Button>
          ) : (
            stagingKind && (
              <Button size="sm" disabled={busy} onClick={() => void fileAction(stagingKind === 'unstaged' ? 'stage' : 'unstage')}>
                {stagingKind === 'unstaged' ? 'Stage' : 'Unstage'}
              </Button>
            )
          )}
          <DiffMoreButton repo={repo} path={path} exists={exists} textual={textual && !previewing} first={first} last={last} />
          <IconButton size="sm" label="Close (Esc)" onClick={close}>
            <X size={15} />
          </IconButton>
        </FileBar>
        {modeText && diff && diff.hunks.length > 0 && <div className="diff-info">{modeText}</div>}
        {diff && <EncodingNote diff={diff} staging={!!stagingKind && !conflicted} />}
      </div>

      <div className="diff-body">
        {error && !diff ? (
          <EmptyState icon={<AlertTriangle size={36} />} title="Could not load the diff">
            <p className="diff-empty-text">{error}</p>
            <div className="diff-empty-actions">
              <Button size="sm" onClick={() => void load()}>
                Retry
              </Button>
              <Button size="sm" variant="ghost" onClick={close}>
                {back?.kind === 'files' ? 'Back to the file' : 'Back to graph'}
              </Button>
            </div>
          </EmptyState>
        ) : !diff ? (
          <div className="diff-center">
            <Spinner size="lg" />
          </div>
        ) : previewing ? (
          <MarkdownPreview repo={repo} target={target} diff={diff} />
        ) : (
          <DiffBody
            repo={repo}
            diff={diff}
            target={target}
            mode={mode}
            fullFile={diffFull}
            staging={staging}
            handle={handle}
            autoFocus
            ignoreWhitespace={ignoreWhitespace}
            onOpenInEditor={exists ? () => void git.openInEditor(git.absPath(repo, path)) : undefined}
            onShowChangesOnly={() => setFullFile(false)}
            onChangeNav={setChangeNav}
          />
        )}
        {error && diff && <div className="diff-error-strip">{error}</div>}

        {partialOk && selCount > 0 && (
          <div className="diff-selbar" role="toolbar" aria-label="Selected lines">
            <span className="diff-selbar-count">
              {selCount} line{selCount === 1 ? '' : 's'} selected
            </span>
            {stagingKind === 'unstaged' ? (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="diff-btn-danger"
                  disabled={busy}
                  onClick={() => applySelected('discard')}
                >
                  Discard
                </Button>
                <Button size="sm" loading={busy} onClick={() => applySelected('stage')}>
                  Stage
                </Button>
              </>
            ) : (
              <Button size="sm" loading={busy} onClick={() => applySelected('unstage')}>
                Unstage
              </Button>
            )}
            <IconButton size="sm" label="Clear selection (Esc)" onClick={() => setSelected(new Set())}>
              <X size={14} />
            </IconButton>
          </div>
        )}
      </div>
    </div>
  )
}
