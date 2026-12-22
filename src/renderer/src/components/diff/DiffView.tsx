// File diff that replaces the graph in the centre panel (GitKraken style):
// header with path / status / target, previous / next change, layout (unified / split),
// full-file toggle, history / blame, an options menu (whitespace, context,
// editor, copy path), whole-file, hunk, change-block and line staging.
// The header is always one line: the path gives way first, then labels become icons (diff.css),
// and in a very narrow panel the layout, full file, history and blame move into the options menu.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { AlertTriangle, ChevronDown, ChevronUp, Eye, History, Minus, Plus, ScanText, SquarePen, Trash2, X } from 'lucide-react'
import { api, isMac } from '@renderer/api/client'
import * as git from '@renderer/actions/git'
import { editFromDiff } from '@renderer/actions/editor'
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
import { ChangeStats, DiffMoreButton, FullFileToggle, PathLabel, StatusBadge, ViewModeSwitch, viewMenuItems } from './parts'
import { applyPartial, type PartialUnit } from './staging'
import { setFullFile, toggleFullFile, useDiffPrefs } from './prefs'
import { blameRev, modeChangeText, nextChangedSibling, sameTarget, stillChanged, viewShowsTarget } from './targets'
import './diff.css'

const tabOf = (repo: string) => useApp.getState().tabs.find((t) => t.path === repo)
const altKey = isMac ? '⌥' : 'Alt+'

function statusFileOf(status: WorkingStatus | null, target: DiffTarget): FileStatusCode | null {
  if (!status) return null
  if (target.kind === 'unstaged') return status.unstaged.find((f) => f.path === target.path)?.status ?? null
  if (target.kind === 'staged') return status.staged.find((f) => f.path === target.path)?.status ?? null
  return null
}

const isEmptyDiff = (d: FileDiff) => !d.hunks.length && !d.binary && !d.isImage && !d.tooLarge && !modeChangeText(d)

/** Below this width the bar keeps the file, its changes and its actions; the view options go into the "⋯" menu. */
const FOLD_BELOW = 470

/** Whether an element is narrower than `width` (false until it is measured). */
function useNarrower(ref: RefObject<HTMLElement | null>, width: number): boolean {
  const [narrow, setNarrow] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const check = () => setNarrow(el.clientWidth > 0 && el.clientWidth < width)
    check()
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, width])
  return narrow
}

export function DiffView({ tab, target, siblings }: { tab: RepoTab; target: DiffTarget; siblings?: DiffTarget[] }) {
  const repo = tab.path
  const { mode, fullFile, ignoreWhitespace, context, contextLines } = useDiffPrefs()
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
  const barRef = useRef<HTMLDivElement>(null)
  const folded = useNarrower(barRef, FOLD_BELOW)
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
  const siblingIndex = useMemo(() => (siblings ? siblings.findIndex((s) => sameTarget(s, target)) : -1), [siblings, target])
  const jumpChange = useCallback((dir: 1 | -1) => handle.current?.jumpChange(dir), [])

  const back = tab.center.kind === 'diff' ? tab.center.back : undefined
  const goSibling = useCallback(
    (dir: 1 | -1) => {
      if (!siblings || siblingIndex < 0 || !ownsCenter()) return
      const next = siblings[siblingIndex + dir]
      if (next) git.openDiff(repo, next, siblings, back?.kind === 'changes' ? { ...back, path: next.path } : back)
    },
    [repo, siblings, siblingIndex, ownsCenter, back]
  )

  const close = useCallback(() => (back ? useApp.getState().setCenter(repo, back) : git.showGraph(repo)), [repo, back])

  /** After the file ran out of changes for this target: next / previous changed sibling, else where closing goes. */
  const leaveEmpty = useCallback(() => {
    if (!ownsCenter()) return
    const { siblings: sibs, target: cur } = propsRef.current
    const next = nextChangedSibling(sibs, cur, tabOf(repo)?.status)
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
        if (action === 'stage') await git.stageFiles(repo, [path])
        else if (action === 'unstage') await git.unstageFiles(repo, [path])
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
            st.staged.map((f) => ({ kind: 'staged', path: f.path })),
            back
          )
        } else if (action === 'unstage' && st.unstaged.some((f) => f.path === path)) {
          git.openDiff(
            repo,
            { kind: 'unstaged', path },
            st.unstaged.map((f) => ({ kind: 'unstaged', path: f.path })),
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
  const canBlame = exists && !uncommittedNew
  /** A Markdown file can be read as it will look. */
  const canPreview = isMarkdownPath(path) && (!diff || (!diff.binary && !diff.tooLarge))
  const previewing = preview && canPreview && !!diff
  /** Edit the file in Adar, at the change the view is on (the first one from the top of the file). */
  const edit = () => void editFromDiff(repo, path, diff && textual ? lineOfChange(diff.hunks, changeNav?.index ?? -1) : undefined)
  /** What a very narrow bar leaves out, as the first items of its "⋯" menu. */
  const foldedItems: MenuItem[] | undefined = folded
    ? [
        ...(canPreview ? [{ label: previewing ? 'Show the changes' : 'Preview', icon: <Eye size={14} />, onClick: () => setPreview(!previewing) }, { type: 'separator' } as MenuItem] : []),
        ...(textual && !previewing ? [...viewMenuItems(mode, fullFile), { type: 'separator' } as MenuItem] : []),
        ...(exists ? [{ label: 'Edit', icon: <SquarePen size={14} />, onClick: edit } as MenuItem] : []),
        { label: 'File history', icon: <History size={14} />, onClick: () => git.openFileHistory(repo, path) },
        { label: uncommittedNew ? 'Blame (not committed yet)' : 'Blame', icon: <ScanText size={14} />, disabled: !canBlame, onClick: () => git.openBlame(repo, path, blameRev(target)) }
      ]
    : undefined

  return (
    <div className="diff-view" ref={rootRef}>
      <div className="diff-header">
        {/* One line: the file and its stats, then navigation, view options and the file's actions. */}
        <div className="diff-toolbar diff-bar" ref={barRef}>
          <StatusBadge status={fileStatus} />
          <PathLabel path={path} />
          {oldPath && oldPath !== path && (
            <span className="diff-renamed" title={`Renamed from ${oldPath}`}>
              ← {oldPath}
            </span>
          )}
          {loading && diff && <Spinner size="sm" />}
          {diff && !diff.binary && <ChangeStats additions={diff.additions} deletions={diff.deletions} />}
          <span className="diff-tb-sep" />
          {!previewing && changeNav && changeNav.count > 0 && (
            <div className="diff-nav" role="group" aria-label="Changes in this file">
              <IconButton size="sm" label={`Previous change (P or ${altKey}↑)`} disabled={changeNav.index <= 0} onClick={() => jumpChange(-1)}>
                <ChevronUp size={15} />
              </IconButton>
              <span className="diff-nav-count" title={`${changeNav.count} ${changeNav.count === 1 ? 'change' : 'changes'} in this file`}>
                {changeNav.index >= 0 ? changeNav.index + 1 : '–'} / {changeNav.count}
              </span>
              <IconButton
                size="sm"
                label={`Next change (N or ${altKey}↓)`}
                disabled={changeNav.index >= changeNav.count - 1}
                onClick={() => jumpChange(1)}
              >
                <ChevronDown size={15} />
              </IconButton>
            </div>
          )}
          {canPreview && !folded && (
            <button
              type="button"
              className={`diff-toggle${previewing ? ' diff-toggle-on' : ''}`}
              aria-pressed={previewing}
              title={previewing ? 'Showing the document as it reads: click to show its changes' : 'Preview: the document as it reads'}
              onClick={() => setPreview(!previewing)}
            >
              <Eye size={14} />
              <span>Preview</span>
            </button>
          )}
          {textual && !folded && !previewing && (
            <>
              <ViewModeSwitch value={mode} />
              <FullFileToggle value={fullFile} />
              <span className="diff-tb-sep" />
            </>
          )}
          {!folded && (
            <>
              {exists && (
                <Button size="sm" variant="ghost" className="diff-tb-btn" icon={<SquarePen size={14} />} onClick={edit} title="Edit this file in Adar, at this change">
                  Edit
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="diff-tb-btn"
                icon={<History size={14} />}
                onClick={() => git.openFileHistory(repo, path)}
                title="File history"
              >
                History
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="diff-tb-btn"
                icon={<ScanText size={14} />}
                disabled={!canBlame}
                onClick={() => git.openBlame(repo, path, blameRev(target))}
                title={uncommittedNew ? 'Not committed yet: nothing to blame' : 'Blame: who changed each line'}
              >
                Blame
              </Button>
            </>
          )}
          <DiffMoreButton
            repo={repo}
            path={path}
            canOpen={exists}
            ignoreWhitespace={ignoreWhitespace}
            contextLines={contextLines}
            fullFile={fullFile}
            folded={foldedItems}
          />
          <span className="diff-spacer" />
          {conflicted && (
            <Button size="sm" variant="primary" className="diff-act" icon={<AlertTriangle size={14} />} title="Resolve Conflict" onClick={() => git.openConflict(repo, path)}>
              Resolve Conflict
            </Button>
          )}
          {!conflicted && stagingKind === 'unstaged' && (
            <>
              <Button
                size="sm"
                variant="ghost"
                className="diff-btn-danger"
                icon={<Trash2 size={14} />}
                title="Discard File"
                disabled={busy}
                onClick={() => void fileAction('discard')}
              >
                Discard File
              </Button>
              <Button size="sm" variant="primary" className="diff-act" icon={<Plus size={14} />} title="Stage File" disabled={busy} onClick={() => void fileAction('stage')}>
                Stage File
              </Button>
            </>
          )}
          {!conflicted && stagingKind === 'staged' && (
            <Button size="sm" className="diff-act" icon={<Minus size={14} />} title="Unstage File" disabled={busy} onClick={() => void fileAction('unstage')}>
              Unstage File
            </Button>
          )}
          <IconButton label="Close (Esc)" onClick={close}>
            <X size={16} />
          </IconButton>
        </div>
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
                  icon={<Trash2 size={13} />}
                  disabled={busy}
                  onClick={() => applySelected('discard')}
                >
                  Discard Lines
                </Button>
                <Button size="sm" variant="primary" icon={<Plus size={13} />} loading={busy} onClick={() => applySelected('stage')}>
                  Stage Lines
                </Button>
              </>
            ) : (
              <Button size="sm" variant="primary" icon={<Minus size={13} />} loading={busy} onClick={() => applySelected('unstage')}>
                Unstage Lines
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
