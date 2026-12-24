import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { AlertTriangle, ArrowDown, ArrowUp, Check, Ellipsis, ExternalLink, FolderOpen, Info, RefreshCw, X } from 'lucide-react'
import { api, isMac } from '@renderer/api/client'
import { absPath, openConflict, openInEditor, showGraph, showInFolder } from '@renderer/actions/git'
import { Button, EmptyState, IconButton, Spinner } from '@renderer/components/common/Button'
import { showContextMenu, showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { confirm } from '@renderer/components/common/dialogs'
import { FileBar } from '@renderer/components/diff/parts'
import { useEditorFont } from '@renderer/lib/editorFont'
import { basename, pluralize } from '@renderer/lib/format'
import { isEditableTarget, isMod } from '@renderer/lib/keys'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import type { ConflictResolution, ConflictVersions } from '@shared/types'
import { ConflictChooser } from './ConflictChooser'
import {
  buildPaneRows,
  conflictSegments,
  detectEol,
  hasConflictMarkers,
  maxLineColumns,
  needsChooser,
  parseConflicts,
  restoreLineEndings,
  splitLines,
  stripEol,
  type ChunkChoice,
  type Segment,
  type Side
} from './conflictParser'
import { CACHE_LIMIT, cacheKeyOf, editorCache, keptState } from './editorCache'
import { MergePane, type MergePaneHandle } from './MergePane'
import { markResolvedAndAdvance, resolveAndAdvance, resolveBusyKey } from './resolveFlow'
import './conflicts.css'

type LoadState = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; versions: ConflictVersions }

function readSplitRatio(): number {
  try {
    const v = Number(localStorage.getItem('adar.cf.split'))
    return v >= 0.15 && v <= 0.85 ? v : 0.4
  } catch {
    return 0.4
  }
}
function saveSplitRatio(v: number): void {
  try {
    localStorage.setItem('adar.cf.split', String(v))
  } catch {
    /* storage unavailable */
  }
}

// ── ConflictView ───────────────────────────────────────────────────────────

export function ConflictView({ tab, path }: { tab: RepoTab; path: string }) {
  const repo = tab.path
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [reloadKey, setReloadKey] = useState(0)
  const resolving = useApp((s) => resolveBusyKey(repo) in s.busy)

  useEffect(() => {
    let alive = true
    setLoad({ status: 'loading' })
    api.getConflictVersions(repo, path).then(
      (versions) => alive && setLoad({ status: 'ready', versions }),
      (err) => alive && setLoad({ status: 'error', error: describeError(err) })
    )
    return () => {
      alive = false
    }
  }, [repo, path, reloadKey])

  const files = tab.status?.conflicted ?? []
  const index = files.findIndex((f) => f.path === path)
  const versions = load.status === 'ready' ? load.versions : null
  // Status may lag right after the operation stopped; only claim "resolved" once it is fresh.
  const stillConflicted = !tab.status || tab.loading.status || index >= 0

  const segments = useMemo<Segment[]>(() => (versions?.merged != null ? parseConflicts(versions.merged) : []), [versions])
  const firstChunk = useMemo(() => conflictSegments(segments)[0], [segments])
  const oursLabel = versions?.oursLabel || firstChunk?.oursLabel || 'Current'
  const theirsLabel = versions?.theirsLabel || firstChunk?.theirsLabel || 'Incoming'

  const close = useCallback(() => showGraph(repo), [repo])
  const reload = useCallback(() => setReloadKey((k) => k + 1), [])

  const next = files.length > 1 || (files.length === 1 && index < 0) ? files[(index + 1) % files.length] : null

  const markAsIs = async () => {
    if (versions?.merged != null && hasConflictMarkers(versions.merged)) {
      const ok = await confirm({
        title: 'Mark resolved with conflict markers?',
        message: `${basename(path)} still contains conflict markers (<<<<<<< / >>>>>>>). They will be committed as-is.`,
        confirmLabel: 'Mark resolved',
        danger: true
      })
      if (!ok) return
    }
    if (await markResolvedAndAdvance(repo, path)) editorCache.delete(cacheKeyOf(repo, path))
  }

  const fileItems: MenuItem[] = [
    ...(next ? [{ label: 'Next file with conflicts', icon: <ArrowDown size={14} />, onClick: () => openConflict(repo, next.path) }, { type: 'separator' as const }] : []),
    { label: 'Read it again from disk', icon: <RefreshCw size={14} />, onClick: reload },
    { label: 'Open in your editor', icon: <ExternalLink size={14} />, onClick: () => void openInEditor(absPath(repo, path)) },
    { label: 'Show in folder', icon: <FolderOpen size={14} />, onClick: () => void showInFolder(absPath(repo, path)) },
    { type: 'separator' },
    { label: 'Mark resolved as it is', icon: <Check size={14} />, disabled: resolving || !stillConflicted, onClick: () => void markAsIs() }
  ]
  const bar = (what?: string, tools?: ReactNode, items: MenuItem[] = []) => (
    <FileBar status="conflicted" path={path} what={what}>
      {tools}
      <IconButton label="More" size="sm" aria-haspopup="menu" onClick={(e) => showMenuBelow(e.currentTarget, items.length ? [...items, { type: 'separator' }, ...fileItems] : fileItems)}>
        <Ellipsis size={15} />
      </IconButton>
      <IconButton label="Close (Esc)" size="sm" onClick={close}>
        <X size={15} />
      </IconButton>
    </FileBar>
  )

  // Esc closes the tool. Registered on mount (capture) so it runs BEFORE the listeners that
  // context menus / dialogs add when they open — while they are open, Esc is theirs.
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('.ui-menu, .ui-backdrop')) return
      const active = document.activeElement
      const inView = !!active && (active === document.body || !!rootRef.current?.contains(active))
      if (!inView || isEditableTarget(active)) return
      e.preventDefault()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [close])

  const lineByLine = !!versions && !needsChooser(versions.kind, versions.binary)
  return (
    <div className="cf-root" ref={rootRef}>
      {!lineByLine && bar()}
      {!stillConflicted && load.status !== 'loading' && (
        <div className="cf-notice">
          <Info size={14} />
          <span>This file is no longer marked as conflicted.</span>
          <button className="ui-link" onClick={close}>
            Back to graph
          </button>
        </div>
      )}

      {load.status === 'loading' && (
        <div className="cf-center">
          <Spinner size="lg" />
        </div>
      )}

      {load.status === 'error' && (
        <EmptyState icon={<AlertTriangle size={30} />} title="Could not load the conflict">
          <div className="cf-error-text">{load.error}</div>
          <div className="cf-error-actions">
            <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => setReloadKey((k) => k + 1)}>
              Retry
            </Button>
            <Button size="sm" variant="ghost" onClick={close}>
              Back to graph
            </Button>
          </div>
        </EmptyState>
      )}

      {versions &&
        (!lineByLine ? (
          <ConflictChooser
            versions={versions}
            oursLabel={oursLabel}
            theirsLabel={theirsLabel}
            busy={resolving}
            onResolve={(resolution: ConflictResolution) => {
              void resolveAndAdvance(repo, path, resolution).then((ok) => ok && editorCache.delete(cacheKeyOf(repo, path)))
            }}
          />
        ) : (
          <MergeEditor
            key={reloadKey}
            repo={repo}
            path={path}
            versions={versions}
            segments={segments}
            oursLabel={oursLabel}
            theirsLabel={theirsLabel}
            resolving={resolving}
            onReload={reload}
            bar={bar}
          />
        ))}
    </div>
  )
}

// ── Merge editor ───────────────────────────────────────────────────────────

export interface MergeEditorProps {
  repo: string
  path: string
  versions: ConflictVersions
  segments: Segment[]
  oursLabel: string
  theirsLabel: string
  resolving: boolean
  /** Load the file again from disk (offered when it changed outside Adar since it was loaded). */
  onReload?: () => void
  bar?: (what?: string, tools?: ReactNode, items?: MenuItem[]) => ReactNode
}

/**
 * What "Mark resolved" sends: the editor holds every line ending as "\n", so each line is given back its own
 * (`reference`: the file with the same sides taken). `expected` is the text on disk the editor started from: the
 * backend refuses to write over any other.
 */
export function saveResolution(text: string, reference: string, versions: Pick<ConflictVersions, 'merged'>, eol: '\n' | '\r\n'): Extract<ConflictResolution, { kind: 'content' }> {
  return { kind: 'content', content: restoreLineEndings(text, reference, eol), expected: versions.merged }
}

type Merge = typeof import('./merge')

/** Text merge tool for one file (exported for tests; mounted by ConflictView). */
export function MergeEditor({ repo, path, versions, segments, oursLabel, theirsLabel, resolving, onReload, bar }: MergeEditorProps) {
  const merged = versions.merged
  const start = merged ?? versions.ours ?? ''
  const cacheKey = cacheKeyOf(repo, path)
  const chunks = useMemo(() => conflictSegments(segments), [segments])
  const [left, setLeft] = useState({ count: chunks.length, current: 0 })
  // Markers left that are no conflict to choose in: a side with a "=======" of its own, or a marker missing.
  const [stray, setStray] = useState(() => !chunks.length && hasConflictMarkers(start))
  const [saving, setSaving] = useState(false)
  const [both, setBoth] = useState(false)
  const [merge, setMerge] = useState<Merge | null>(null)
  const busy = saving || resolving

  const rootRef = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const font = useEditorFont(() => view.current && merge?.remeasure(view.current))
  const saveRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    let live = true
    void import('./merge').then((m) => live && setMerge(m))
    return () => {
      live = false
    }
  }, [])

  useLayoutEffect(() => {
    if (!merge || !host.current) return
    const fresh = merge.createMerge(start, { ours: oursLabel, theirs: theirsLabel })
    const kept = keptState(cacheKey, merged)
    let live = true
    const strayIn = (state: EditorState) => !merge.conflictsIn(state).count && hasConflictMarkers(state.doc.toString())
    const v = merge.mount(host.current, kept ?? fresh, {
      onUpdate: ({ docChanged, state }) => {
        setLeft((cur) => {
          const next = merge.conflictsIn(state)
          return next.count === cur.count && next.current === cur.current ? cur : next
        })
        if (!docChanged) return
        setStray(strayIn(state))
        editorCache.delete(cacheKey)
        if (state.doc.eq(fresh.doc)) return
        editorCache.set(cacheKey, { merged, state })
        while (editorCache.size > CACHE_LIMIT) editorCache.delete(editorCache.keys().next().value as string)
      },
      onSave: () => saveRef.current(),
      onFind: () => undefined,
      onEscape: () => (rootRef.current?.focus({ preventScroll: true }), true)
    })
    view.current = v
    setLeft(merge.conflictsIn(v.state))
    setStray(strayIn(v.state))
    // A state kept from before may have been left while it was being saved.
    merge.setReadOnly(v, false)
    merge.step(v, 0)
    void merge.colour(v, path, () => live)
    rootRef.current?.focus({ preventScroll: true })
    return () => {
      live = false
      view.current = null
      merge.unmount(v)
    }
  }, [merge])

  useEffect(() => {
    if (merge && view.current) merge.setReadOnly(view.current, busy)
  }, [merge, busy])

  const step = (by: 1 | -1): void => {
    if (merge && view.current) merge.step(view.current, by)
  }
  const take = (index: number, choice: ChunkChoice): void => {
    if (merge && view.current && index < left.count) merge.take(view.current, index, choice)
  }
  const takeAll = (choice: ChunkChoice): void => {
    if (merge && view.current) merge.takeAll(view.current, choice)
  }

  const save = async () => {
    if (busy || !merge || !view.current) return
    const { state } = view.current
    const resolution = saveResolution(state.doc.toString(), state.field(merge.reference), versions, detectEol(start))
    if (left.count > 0 || hasConflictMarkers(resolution.content)) {
      const ok = await confirm({
        title: 'Conflicts remain',
        message:
          left.count > 0
            ? `${pluralize(left.count, 'conflict')} ${left.count === 1 ? 'is' : 'are'} not resolved yet. Git's conflict markers will be saved in ${basename(path)}.`
            : `The text still contains conflict markers (<<<<<<< / >>>>>>>). Save ${basename(path)} with them anyway?`,
        confirmLabel: 'Save anyway',
        danger: true
      })
      if (!ok) return
    }
    setSaving(true)
    // Changed on disk since it was loaded → resolveAndAdvance asks: reload, or overwrite.
    const ok = await resolveAndAdvance(repo, path, resolution, { onReload })
    if (ok) editorCache.delete(cacheKey)
    else setSaving(false)
  }
  saveRef.current = () => void save()

  const resolveWhole = async (side: Side) => {
    if (busy) return
    if (editorCache.has(cacheKey)) {
      const ok = await confirm({
        title: `Use the whole file from ${side === 'ours' ? oursLabel : theirsLabel}?`,
        message: `What you chose or wrote for ${basename(path)} is discarded.`,
        confirmLabel: 'Use it',
        danger: true
      })
      if (!ok) return
    }
    setSaving(true)
    const ok = await resolveAndAdvance(repo, path, { kind: side })
    if (ok) editorCache.delete(cacheKey)
    else setSaving(false)
  }

  const onContextMenu = (e: React.MouseEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.cf-choices')
    if (!row) return
    const index = Number(row.dataset.conflict)
    showContextMenu(e, [
      { label: `Use both, ${theirsLabel} first`, onClick: () => take(index, 'both-theirs-first') },
      { label: 'Use neither', onClick: () => take(index, 'none') }
    ])
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented) return
    if (isMod(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void save()
      return
    }
    if (isEditableTarget(e.target)) return
    if (isMod(e) && !e.altKey && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (merge && view.current) merge.goBack(view.current, e.shiftKey)
      return
    }
    if (e.metaKey || e.ctrlKey) return
    const run: Record<string, () => void> = e.altKey
      ? { ArrowDown: () => step(1), ArrowUp: () => step(-1) }
      : { a: () => take(left.current, 'ours'), b: () => take(left.current, 'theirs'), n: () => step(1), j: () => step(1), p: () => step(-1), k: () => step(-1) }
    const does = run[e.altKey ? e.key : e.key.toLowerCase()]
    if (!does) return
    e.preventDefault()
    does()
  }

  const wholeFile = (side: Side, label: string): MenuItem => ({ label: `Use the whole file from ${label}`, disabled: busy, onClick: () => void resolveWhole(side) })
  const items: MenuItem[] = [
    { label: 'Show both files side by side', checked: both, onClick: () => setBoth(!both) },
    { type: 'separator' },
    ...(left.count > 1
      ? [
          { label: `Use ${oursLabel} in every conflict`, onClick: () => takeAll('ours') },
          { label: `Use ${theirsLabel} in every conflict`, onClick: () => takeAll('theirs') },
          { type: 'separator' as const }
        ]
      : []),
    wholeFile('ours', oursLabel),
    wholeFile('theirs', theirsLabel)
  ]

  return (
    <div className="cf-editor" ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown}>
      {bar?.(
        stray ? 'Conflict markers left' : !chunks.length ? undefined : left.count ? `${pluralize(left.count, 'conflict')} left` : 'No conflicts left',
        <>
          {left.count > 1 && (
            <>
              <IconButton label="Previous conflict (P)" size="sm" disabled={left.current <= 0} onClick={() => step(-1)}>
                <ArrowUp size={14} />
              </IconButton>
              <IconButton label="Next conflict (N)" size="sm" disabled={left.current >= left.count - 1} onClick={() => step(1)}>
                <ArrowDown size={14} />
              </IconButton>
            </>
          )}
          <Button
            size="sm"
            variant={left.count || stray ? undefined : 'primary'}
            loading={saving}
            disabled={!merge || (resolving && !saving)}
            data-tip={`Save ${basename(path)} and stage it (${isMac ? '⌘S' : 'Ctrl+S'})`}
            onClick={() => void save()}
          >
            Mark resolved
          </Button>
        </>,
        items
      )}
      {(stray || chunks.length === 0) && (
        <div className="cf-notice">
          <Info size={14} />
          <span>
            {stray
              ? 'Adar cannot tell the two sides apart between the conflict markers left here. Edit the text and delete them, or use the whole file from one side in ⋯.'
              : merged == null
                ? `This file is missing from the folder: the text starts from ${oursLabel}.`
                : 'This file has no conflict markers: it may be fixed already. Look at it, then mark it resolved.'}
          </span>
        </div>
      )}
      <div className="cf-split">
        {both && <BothFiles versions={versions} segments={segments} oursLabel={oursLabel} theirsLabel={theirsLabel} />}
        <div className="cf-result" ref={host} style={font} onContextMenu={onContextMenu}>
          {!merge && (
            <div className="cf-center">
              <Spinner />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function BothFiles({ versions, segments, oursLabel, theirsLabel }: Pick<MergeEditorProps, 'versions' | 'segments' | 'oursLabel' | 'theirsLabel'>) {
  const [ratio, setRatio] = useState(readSplitRatio)
  const top = useRef<HTMLDivElement>(null)
  const paneA = useRef<MergePaneHandle>(null)
  const paneB = useRef<MergePaneHandle>(null)
  // Without conflict markers the panes show the raw stage versions, which are not aligned.
  const aligned = segments.some((s) => s.type === 'conflict')
  const [ours, theirs] = useMemo(
    () => (aligned ? [segments, segments] : [versions.ours, versions.theirs].map((text): Segment[] => [{ type: 'common', lines: splitLines(text ?? '') }])),
    [aligned, segments, versions]
  )
  const rowsA = useMemo(() => buildPaneRows(ours, 'ours'), [ours])
  const rowsB = useMemo(() => buildPaneRows(theirs, 'theirs'), [theirs])
  const columns = useMemo(() => Math.max(maxLineColumns(ours), maxLineColumns(theirs)), [ours, theirs])
  const baseTitles = useMemo(
    () =>
      conflictSegments(segments).map((c) => {
        if (!c.base) return undefined
        const shown = c.base.slice(0, 30).map(stripEol).join('\n')
        const more = c.base.length > 30 ? `\n… ${c.base.length - 30} more lines` : ''
        return `Common ancestor${c.baseLabel ? ` (${c.baseLabel})` : ''}:\n${c.base.length ? shown : '(no lines)'}${more}`
      }),
    [segments]
  )

  // The pane we scrolled programmatically and the position we gave it: its next scroll
  // event is our own echo and must not be mirrored back (that would fight smooth/inertial
  // scrolling of the pane the user is actually driving).
  const syncEcho = useRef<{ el: HTMLElement | null; top: number; left: number }>({ el: null, top: 0, left: 0 })
  const onPaneScroll = useCallback(
    (side: Side, el: HTMLDivElement) => {
      if (!aligned) return
      const echo = syncEcho.current
      if (echo.el === el) {
        echo.el = null
        if (Math.abs(echo.top - el.scrollTop) < 1 && Math.abs(echo.left - el.scrollLeft) < 1) return
      }
      const other = (side === 'ours' ? paneB : paneA).current?.element
      if (!other || (other.scrollTop === el.scrollTop && other.scrollLeft === el.scrollLeft)) return
      other.scrollTop = el.scrollTop
      other.scrollLeft = el.scrollLeft
      syncEcho.current = { el: other, top: other.scrollTop, left: other.scrollLeft }
    },
    [aligned]
  )

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const split = top.current?.parentElement
    if (!split) return
    e.preventDefault()
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    document.body.classList.add('cf-resizing')
    let last = ratio
    let frame = 0
    const move = (ev: PointerEvent) => {
      const r = split.getBoundingClientRect()
      last = Math.max(0.15, Math.min(0.85, (ev.clientY - r.top) / r.height))
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          setRatio(last)
        })
    }
    const up = () => {
      if (frame) cancelAnimationFrame(frame)
      setRatio(last)
      document.body.classList.remove('cf-resizing')
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', up)
      saveSplitRatio(last)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', up)
  }

  return (
    <>
      <div className="cf-panes" ref={top} style={{ flexBasis: `${ratio * 100}%` }}>
        <MergePane ref={paneA} side="ours" label={oursLabel} rows={rowsA} columns={columns} baseTitles={baseTitles} onScroll={onPaneScroll} />
        <MergePane ref={paneB} side="theirs" label={theirsLabel} rows={rowsB} columns={columns} baseTitles={baseTitles} onScroll={onPaneScroll} />
      </div>
      <div className="cf-hresizer" role="separator" aria-orientation="horizontal" aria-label="Resize both files" onPointerDown={startResize} />
    </>
  )
}
