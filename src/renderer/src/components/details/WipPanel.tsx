// Staging area (GitKraken "WIP" panel): conflicted / unstaged / staged file
// sections with hover Stage/Unstage buttons, multi-select (Cmd/Shift click,
// Shift+Arrows, Cmd+A) with Enter/Space to stage or unstage, context menus,
// and the commit composer pinned at the bottom.

import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CircleCheck, Ellipsis, FilePen, TriangleAlert, Undo2 } from 'lucide-react'
import { editFile } from '@renderer/actions/editor'
import * as actions from '@renderer/actions/git'
import { Button, EmptyState, IconButton } from '@renderer/components/common/Button'
import { showContextMenu } from '@renderer/components/common/ContextMenu'
import { markResolvedAndAdvance } from '@renderer/components/conflicts/resolveFlow'
import { isMod } from '@renderer/lib/keys'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { isBinaryPath } from '@shared/files'
import type { ConflictFile, ConflictKind, DiffTarget, FileChange, WorkingStatus } from '@shared/types'
import { CommitComposer } from './CommitComposer'
import { FileList, type MenuAnchor } from './FileList'
import { displayOrder, filesUnder, type FileViewMode } from './fileTree'
import { changesMenu, conflictMenu, wipDirMenu, wipFileMenu } from './menus'
import { LoadingBlock } from './parts'
import { applyClick, EMPTY_SELECTION, markedPaths, pruneSelection, selectAll, targetsOf, type PathSelection } from './selection'
import { uniquePathCount, withRenameSources } from './targets'
import { steadyViewMode, useFileViewMode } from './viewMode'

type WipKind = 'unstaged' | 'staged'

const CONFLICT_LABEL: Partial<Record<ConflictKind, string>> = {
  'both-added': 'both added',
  'both-deleted': 'both deleted',
  'added-by-us': 'added by us',
  'added-by-them': 'added by them',
  'deleted-by-us': 'deleted by us',
  'deleted-by-them': 'deleted by them'
}

/** True when the working tree has anything to show in the staging area. */
export function hasWorkingChanges(status: WorkingStatus | null): boolean {
  return !!status && (status.staged.length > 0 || status.unstaged.length > 0 || status.conflicted.length > 0)
}

/**
 * True when the right panel should default to the staging area: there are changes, or a merge
 * waits for its commit (even one whose resolution left no file changes) — the composer is where
 * it is committed.
 */
export function wantsWipPanel(tab: Pick<RepoTab, 'status' | 'info' | 'error'>): boolean {
  return hasWorkingChanges(tab.status) || (!!tab.status && !tab.error && tab.info?.state === 'merge')
}

export function isAllClear(tab: RepoTab): boolean {
  return !!tab.status && !!tab.refs && !tab.error && !wantsWipPanel(tab) && (tab.info?.state ?? 'none') === 'none'
}

export function showsChanges(tab: RepoTab): boolean {
  if (tab.center.kind === 'review' || tab.center.kind === 'work-review') return false
  if (tab.center.kind === 'files' || tab.selection.kind === 'wip') return !isAllClear(tab)
  return tab.selection.kind === 'none' && wantsWipPanel(tab)
}

function getTab(repo: string): RepoTab | undefined {
  return useApp.getState().tabs.find((t) => t.path === repo)
}

/**
 * After staging/unstaging the file whose diff is open, show the diff of its new
 * location (unstaged → staged or back). The staging actions resolve once the
 * status has been refreshed, so the store already holds the new lists.
 */
function followDiff(repo: string, from: WipKind, paths: string[]): void {
  const t = getTab(repo)
  const st = t?.status
  const c = t?.center
  if (!st || c?.kind !== 'diff' || c.target.kind !== from || !paths.includes(c.target.path)) return
  const path = c.target.path
  const fromList = from === 'unstaged' ? st.unstaged : st.staged
  if (fromList.some((f) => f.path === path)) return // still (partially) there
  const to: WipKind = from === 'unstaged' ? 'staged' : 'unstaged'
  const toList = to === 'staged' ? st.staged : st.unstaged
  if (!toList.some((f) => f.path === path)) return
  const mode = steadyViewMode(useFileViewMode.getState().mode, repo, uniquePathCount(st.unstaged, st.staged, st.conflicted))
  const siblings: DiffTarget[] = displayOrder(toList, mode).map((f) => ({ kind: to, path: f.path }))
  actions.openDiff(repo, { kind: to, path }, siblings, c.back)
}

/** Selection updates are functional so several clicks handled before a re-render compose correctly. */
export type SelectionUpdate = (sel: PathSelection) => PathSelection

export function WipPanel({ tab }: { tab: RepoTab }) {
  const repo = tab.path
  const status = tab.status
  const mode = steadyViewMode(
    useFileViewMode((s) => s.mode),
    repo,
    status ? uniquePathCount(status.unstaged, status.staged, status.conflicted) : 0
  )
  const [selection, setSelection] = useState<{ kind: WipKind; sel: PathSelection }>({ kind: 'unstaged', sel: EMPTY_SELECTION })
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set())

  const { conflicted, unstaged, staged } = useMemo(() => {
    if (!status) return { conflicted: [] as ConflictFile[], unstaged: [] as FileChange[], staged: [] as FileChange[] }
    const conflictPaths = new Set(status.conflicted.map((c) => c.path))
    return {
      conflicted: status.conflicted,
      unstaged: status.unstaged.filter((f) => !conflictPaths.has(f.path)),
      staged: status.staged.filter((f) => !conflictPaths.has(f.path))
    }
  }, [status])

  const conflictFiles = useMemo<FileChange[]>(() => conflicted.map((c) => ({ path: c.path, status: 'conflicted' })), [conflicted])
  const conflictKinds = useMemo(() => new Map(conflicted.map((c) => [c.path, c.kind])), [conflicted])

  const runOp = useCallback(
    async (kind: WipKind, paths: string[]) => {
      if (!paths.length) return
      setPending((prev) => new Set([...prev, ...paths]))
      const st = getTab(repo)?.status
      // A rename is two index entries: move both sides, or half of it stays behind.
      const withOld = withRenameSources(paths, (kind === 'unstaged' ? st?.unstaged : st?.staged) ?? [])
      let ok = false
      try {
        // Both actions resolve after the status refresh, so the rows have moved by now.
        ok = kind === 'unstaged' ? await actions.stageFiles(repo, withOld) : await actions.unstageFiles(repo, withOld)
      } finally {
        setPending((prev) => {
          const next = new Set(prev)
          for (const p of paths) next.delete(p)
          return next
        })
      }
      if (ok) followDiff(repo, kind, paths)
    },
    [repo]
  )
  const stage = useCallback((paths: string[]) => void runOp('unstaged', paths), [runOp])
  const unstage = useCallback((paths: string[]) => void runOp('staged', paths), [runOp])

  const stageAll = useCallback(async () => {
    const paths = (getTab(repo)?.status?.unstaged ?? []).map((f) => f.path)
    if (await actions.stageAll(repo)) followDiff(repo, 'unstaged', paths)
  }, [repo])
  const unstageAll = useCallback(async () => {
    const paths = (getTab(repo)?.status?.staged ?? []).map((f) => f.path)
    if (await actions.unstageAll(repo)) followDiff(repo, 'staged', paths)
  }, [repo])

  const onSelUnstaged = useCallback(
    (update: SelectionUpdate) => setSelection((prev) => ({ kind: 'unstaged', sel: update(prev.kind === 'unstaged' ? prev.sel : EMPTY_SELECTION) })),
    []
  )
  const onSelStaged = useCallback(
    (update: SelectionUpdate) => setSelection((prev) => ({ kind: 'staged', sel: update(prev.kind === 'staged' ? prev.sel : EMPTY_SELECTION) })),
    []
  )

  // The repository could not be read (e.g. its folder was deleted or moved): the lists would be
  // stale, so show the error instead and keep staging/committing off until a refresh succeeds
  // (a successful repository refresh clears tab.error).
  if (tab.error) {
    return (
      <div className="det-panel det-wip">
        <div className="det-sections">
          <div className="det-unavailable" role="alert">
            <TriangleAlert size={22} />
            <div className="det-unavailable-title">Repository unavailable</div>
            <div className="det-unavailable-body selectable">{tab.error}</div>
            <Button size="sm" onClick={() => void useApp.getState().refresh(repo)}>
              Retry
            </Button>
          </div>
        </div>
        {/* Keyed so it remounts (and re-reads the identity) once the repository is back. */}
        <CommitComposer key="unavailable" tab={tab} staged={0} unstaged={0} conflicted={0} unavailable="The repository is unavailable: committing is disabled" />
      </div>
    )
  }

  if (tab.info?.isBare) {
    return (
      <div className="det-panel">
        <EmptyState icon={<FilePen size={28} />} title="Bare repository">
          Bare repositories have no working tree to stage or commit from.
        </EmptyState>
      </div>
    )
  }

  if (!status) {
    return (
      <div className="det-panel">
        <LoadingBlock label="Reading working tree…" />
      </div>
    )
  }

  const total = uniquePathCount(unstaged, staged, conflicted)
  const center = tab.center
  const editing = center.kind === 'files' ? center.path : undefined
  const fileOpen = center.kind === 'diff' || center.kind === 'conflict' || !!editing
  const editingUnstaged = unstaged.some((f) => f.path === editing)
  const openMenu = (e: MenuAnchor) => showContextMenu(e, changesMenu(repo, unstaged.length, total))
  const first = conflicted.length ? 'conflicted' : unstaged.length ? 'unstaged' : 'staged'

  return (
    <div className="det-panel det-wip">
      <div className="det-sections">
        {conflicted.length > 0 && (
          <Section id="conflicted" title="Conflicts" count={conflicted.length} onMenu={openMenu} more={first === 'conflicted'}>
            <FileList
              files={conflictFiles}
              mode={mode}
              ariaLabel="Conflicted files"
              activePath={center.kind === 'conflict' ? center.path : null}
              renderMeta={(f) => <span className="det-conflict-kind">{CONFLICT_LABEL[conflictKinds.get(f.path) ?? 'both-modified']}</span>}
              renderActions={(f) => (
                <button
                  type="button"
                  className="det-row-icon-btn"
                  data-tip="Mark as resolved (stage the file as it is)"
                  aria-label={`Mark ${f.path} as resolved`}
                  onClick={() => void markResolvedAndAdvance(repo, f.path)}
                >
                  <CircleCheck size={14} />
                </button>
              )}
              onRowClick={(f) => actions.openConflict(repo, f.path)}
              onActivate={(f) => actions.openConflict(repo, f.path)}
              onRowContextMenu={(f, e) => showContextMenu(e, conflictMenu(repo, f.path))}
            />
          </Section>
        )}

        {unstaged.length > 0 && (
          <WipSection
            repo={repo}
            kind="unstaged"
            files={unstaged}
            mode={mode}
            activePath={center.kind === 'diff' && center.target.kind === 'unstaged' ? center.target.path : editingUnstaged ? editing! : null}
            open={fileOpen}
            selection={selection.kind === 'unstaged' ? selection.sel : EMPTY_SELECTION}
            onSelection={onSelUnstaged}
            pending={pending}
            stage={stage}
            unstage={unstage}
            stageAll={stageAll}
            unstageAll={unstageAll}
            total={total}
            unstagedCount={unstaged.length}
            more={first === 'unstaged'}
          />
        )}
        {staged.length > 0 && (
          <WipSection
            repo={repo}
            kind="staged"
            files={staged}
            mode={mode}
            activePath={center.kind === 'diff' && center.target.kind === 'staged' ? center.target.path : (!editingUnstaged && editing) || null}
            open={fileOpen}
            selection={selection.kind === 'staged' ? selection.sel : EMPTY_SELECTION}
            onSelection={onSelStaged}
            pending={pending}
            stage={stage}
            unstage={unstage}
            stageAll={stageAll}
            unstageAll={unstageAll}
            total={total}
            unstagedCount={unstaged.length}
            more={first === 'staged'}
          />
        )}

        {total === 0 &&
          (tab.info?.state === 'merge' ? (
            // Every conflict was resolved in favour of the current branch: still a merge to commit.
            <div className="det-clean">
              <CircleCheck size={22} />
              <div className="det-clean-title">No file changes</div>
              <div className="det-clean-body">The merge changes nothing in {status.branch ?? 'HEAD'}. Commit it to record it.</div>
            </div>
          ) : (
            <div className="det-clean">
              <CircleCheck size={22} />
              <div className="det-clean-title">No changes</div>
              <div className="det-clean-body">Your working tree is clean.</div>
            </div>
          ))}
      </div>

      <CommitComposer key="ready" tab={tab} staged={staged.length} unstaged={unstaged.length} conflicted={conflicted.length} />
    </div>
  )
}

function Section({ id, title, count, action, onMenu, more, children }: { id: string; title: string; count: number; action?: ReactNode; onMenu: (e: MenuAnchor) => void; more: boolean; children: ReactNode }) {
  return (
    <section className="det-section" aria-labelledby={`det-sec-${id}`}>
      <div className="det-section-head" onContextMenu={onMenu}>
        <h3 className="det-section-title" id={`det-sec-${id}`}>
          {title}
        </h3>
        {count > 1 && <span className="det-section-count">{count}</span>}
        <span className="det-spacer" />
        {action}
        {more && (
          <IconButton size="sm" label="Stash, discard and how the files are listed" onClick={(e) => onMenu(e)}>
            <Ellipsis size={14} />
          </IconButton>
        )}
      </div>
      {children}
    </section>
  )
}

interface WipSectionProps {
  repo: string
  kind: WipKind
  files: FileChange[]
  mode: FileViewMode
  activePath: string | null
  open: boolean
  selection: PathSelection
  onSelection: (update: SelectionUpdate) => void
  pending: ReadonlySet<string>
  stage: (paths: string[]) => void
  unstage: (paths: string[]) => void
  stageAll: () => Promise<void>
  unstageAll: () => Promise<void>
  total: number
  unstagedCount: number
  more: boolean
}

/** Memoised so typing in the commit composer does not re-render the file lists. */
const WipSection = memo(function WipSection(props: WipSectionProps) {
  const { repo, kind, files, mode, activePath, open, selection, onSelection, pending, stage, unstage, total, unstagedCount, more } = props
  const isUnstaged = kind === 'unstaged'
  const order = useMemo(() => displayOrder(files, mode).map((f) => f.path), [files, mode])
  const existing = useMemo(() => new Set(order), [order])
  const sel = useMemo(() => pruneSelection(selection, existing), [selection, existing])
  // Forget files that left the list so they are not re-selected when they come back.
  useEffect(() => {
    if (sel !== selection) onSelection((cur) => pruneSelection(cur, existing))
  }, [sel, selection, existing, onSelection])
  const selectedSet = useMemo(() => new Set(markedPaths(sel, open)), [sel, open])
  const siblings = useMemo<DiffTarget[]>(() => order.map((path) => ({ kind, path })), [order, kind])

  const openDiff = (f: FileChange) => actions.openDiff(repo, { kind, path: f.path }, siblings)
  const show = (f: FileChange) => {
    if (f.status !== 'deleted' && !isBinaryPath(f.path) && getTab(repo)?.center.kind === 'files') void editFile(repo, f.path)
    else openDiff(f)
  }
  const apply = (paths: string[]) => (isUnstaged ? stage(paths) : unstage(paths))

  const onRowClick = (f: FileChange, e: React.MouseEvent) => {
    const toggle = isMod(e)
    const range = e.shiftKey
    onSelection((cur) => applyClick(order, pruneSelection(cur, existing), f.path, { toggle, range }))
    if (!toggle && !range) show(f)
  }

  const onFocusFile = (f: FileChange, e: React.KeyboardEvent) => {
    if (e.shiftKey) {
      onSelection((cur) => {
        const c = pruneSelection(cur, existing)
        return applyClick(order, c.anchor ? c : { paths: [], anchor: f.path }, f.path, { range: true })
      })
      return
    }
    onSelection(() => ({ paths: [f.path], anchor: f.path }))
    const cur = useApp.getState().tabs.find((t) => t.path === repo)?.center
    if (cur?.kind === 'diff') show(f)
  }

  const onContextMenu = (f: FileChange, e: MenuAnchor) => {
    let current = sel
    if (!sel.paths.includes(f.path)) {
      const only: PathSelection = { paths: [f.path], anchor: f.path }
      current = only
      onSelection(() => only)
    }
    const paths = targetsOf(current, f.path, order)
    showContextMenu(e, wipFileMenu({ repo, kind, file: f, paths, openDiff: () => openDiff(f), stage, unstage }))
  }

  const all = isUnstaged ? props.stageAll : props.unstageAll
  const staging = isUnstaged ? 'Stage' : 'Unstage'

  return (
    <Section
      id={kind}
      title={isUnstaged ? 'Changes' : 'Staged'}
      count={files.length}
      more={more}
      onMenu={(e) => showContextMenu(e, changesMenu(repo, unstagedCount, total))}
      action={
        <button type="button" className="det-section-btn" onClick={() => void all()}>
          {staging} all
        </button>
      }
    >
      <FileList
        files={files}
        mode={mode}
        ariaLabel={isUnstaged ? 'Unstaged files' : 'Staged files'}
        multiselectable
        activePath={activePath}
        selected={selectedSet}
        pending={pending}
        onRowClick={onRowClick}
        onRowDoubleClick={(f) => apply([f.path])}
        onFocusFile={onFocusFile}
        onActivate={(f) => apply(targetsOf(sel, f.path, order))}
        onSelectAll={() => onSelection(() => selectAll(order))}
        onRowContextMenu={onContextMenu}
        onDirContextMenu={(dir, e) => showContextMenu(e, wipDirMenu({ repo, kind, dir, paths: filesUnder(files, dir).map((f) => f.path), stage, unstage }))}
        renderActions={(f) => (
          <>
            {isUnstaged && (
              <button
                type="button"
                className="det-row-icon-btn det-row-discard"
                data-tip="Discard changes"
                aria-label={`Discard changes to ${f.path}`}
                onClick={() => void actions.discardFiles(repo, [f.path])}
              >
                <Undo2 size={12} />
              </button>
            )}
            <button type="button" className="det-row-btn" onClick={() => apply([f.path])}>
              {staging}
            </button>
          </>
        )}
        renderDirActions={(dir) => (
          <button type="button" className="det-row-btn" aria-label={`${staging} folder ${dir}`} onClick={() => apply(filesUnder(files, dir).map((f) => f.path))}>
            {staging}
          </button>
        )}
      />
    </Section>
  )
})
