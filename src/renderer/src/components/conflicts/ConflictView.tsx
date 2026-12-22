import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, Check, Ellipsis, ExternalLink, FolderOpen, Info, RefreshCw, RotateCcw, X } from 'lucide-react'
import { api, isMac } from '@renderer/api/client'
import { absPath, openConflict, openInEditor, showGraph, showInFolder } from '@renderer/actions/git'
import { Button, EmptyState, IconButton, Spinner } from '@renderer/components/common/Button'
import { showContextMenu, showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { confirm } from '@renderer/components/common/dialogs'
import { FileBar } from '@renderer/components/diff/parts'
import { basename, pluralize } from '@renderer/lib/format'
import { isEditableTarget, isMod } from '@renderer/lib/keys'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import type { ConflictResolution, ConflictVersions } from '@shared/types'
import { ConflictChooser } from './ConflictChooser'
import {
  buildOutputWithRegions,
  buildPaneRows,
  chunkRowStarts,
  conflictSegments,
  countUnresolved,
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
  type Side,
  toggleSide
} from './conflictParser'
import { CACHE_LIMIT, cacheKeyOf, editorCache, type Choices } from './editorCache'
import { MergePane, type MergePaneHandle } from './MergePane'
import { OutputEditor, type OutputEditorHandle } from './OutputEditor'
import { markResolvedAndAdvance, resolveAndAdvance, resolveBusyKey } from './resolveFlow'
import './conflicts.css'

type LoadState = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; versions: ConflictVersions }

function readSplitRatio(): number {
  try {
    const v = Number(localStorage.getItem('adar.cf.split'))
    return v >= 0.15 && v <= 0.85 ? v : 0.55
  } catch {
    return 0.55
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
 * The resolution "Save and mark resolved" sends.
 * - Hand-edited output comes from a <textarea>, which turns every CRLF into LF: the file's line
 *   endings are put back so a CRLF file is not rewritten line by line.
 * - `expected` is the working-tree text the editor was built from: the backend refuses to write
 *   when the file changed on disk since (e.g. edited in an external editor meanwhile).
 */
export function saveResolution(
  outputText: string,
  manual: boolean,
  versions: Pick<ConflictVersions, 'merged' | 'ours'>,
  eol: '\n' | '\r\n'
): Extract<ConflictResolution, { kind: 'content' }> {
  const content = manual ? restoreLineEndings(outputText, versions.merged ?? versions.ours ?? '', eol) : outputText
  return { kind: 'content', content, expected: versions.merged }
}

/** Text merge tool for one file (exported for tests; mounted by ConflictView). */
export function MergeEditor({ repo, path, versions, segments, oursLabel, theirsLabel, resolving, onReload, bar }: MergeEditorProps) {
  const merged = versions.merged
  const cacheKey = cacheKeyOf(repo, path)
  const chunks = useMemo(() => conflictSegments(segments), [segments])
  const chunkCount = chunks.length
  const eol = useMemo(() => detectEol(merged ?? versions.ours ?? ''), [merged, versions.ours])

  const [restored] = useState(() => {
    const c = editorCache.get(cacheKey)
    return c && c.merged === merged && c.choices.length === chunkCount ? c : null
  })
  const [choices, setChoices] = useState<Choices>(() => restored?.choices ?? new Array<ChunkChoice | undefined>(chunkCount).fill(undefined))
  const [current, setCurrent] = useState(() => Math.min(restored?.current ?? 0, Math.max(0, chunkCount - 1)))
  // null = output generated from the choices; string = edited by hand.
  const [manualText, setManualText] = useState<string | null>(() => restored?.manualText ?? (merged == null ? (versions.ours ?? '') : null))
  const [saving, setSaving] = useState(false)
  const [pulse, setPulse] = useState(0)
  const [ratio, setRatio] = useState(readSplitRatio)

  const rootRef = useRef<HTMLDivElement>(null)
  const splitRef = useRef<HTMLDivElement>(null)
  const paneA = useRef<MergePaneHandle>(null)
  const paneB = useRef<MergePaneHandle>(null)
  const outputRef = useRef<OutputEditorHandle>(null)

  // Without conflict markers the panes show the raw stage versions, which are not aligned.
  const aligned = chunkCount > 0
  const rowsA = useMemo(
    () => (aligned ? buildPaneRows(segments, 'ours') : buildPaneRows([{ type: 'common', lines: splitLines(versions.ours ?? '') }], 'ours')),
    [aligned, segments, versions.ours]
  )
  const rowsB = useMemo(
    () =>
      aligned ? buildPaneRows(segments, 'theirs') : buildPaneRows([{ type: 'common', lines: splitLines(versions.theirs ?? '') }], 'theirs'),
    [aligned, segments, versions.theirs]
  )
  const columns = useMemo(
    () =>
      aligned
        ? maxLineColumns(segments)
        : Math.max(
            maxLineColumns([{ type: 'common', lines: splitLines(versions.ours ?? '') }]),
            maxLineColumns([{ type: 'common', lines: splitLines(versions.theirs ?? '') }])
          ),
    [aligned, segments, versions.ours, versions.theirs]
  )
  const rowStarts = useMemo(() => chunkRowStarts(segments), [segments])
  const baseTitles = useMemo(
    () =>
      chunks.map((c) => {
        if (!c.base) return undefined
        const shown = c.base.slice(0, 30).map(stripEol).join('\n')
        const more = c.base.length > 30 ? `\n… ${c.base.length - 30} more lines` : ''
        return `Common ancestor${c.baseLabel ? ` (${c.baseLabel})` : ''}:\n${c.base.length ? shown : '(no lines)'}${more}`
      }),
    [chunks]
  )

  const built = useMemo(() => buildOutputWithRegions(segments, choices, eol), [segments, choices, eol])
  const manual = manualText !== null
  // Latest values for stable callbacks (keeps memoised pane rows from re-rendering on every change).
  const latest = useRef({ choices, regions: built.regions, manual })
  latest.current = { choices, regions: built.regions, manual }
  const outputText = manualText ?? built.text
  const unresolved = countUnresolved(segments, choices)
  const busy = saving || resolving

  // Remember the editor state for this file (restored when coming back).
  useEffect(() => {
    const dirty = manualText !== null || choices.some(Boolean)
    if (!dirty) {
      editorCache.delete(cacheKey)
      return
    }
    editorCache.delete(cacheKey)
    editorCache.set(cacheKey, { merged, choices, manualText, current })
    while (editorCache.size > CACHE_LIMIT) editorCache.delete(editorCache.keys().next().value as string)
  }, [cacheKey, merged, choices, manualText, current])

  // Focus the editor so keyboard shortcuts work immediately; reveal the first chunk.
  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true })
    if (chunkCount) {
      requestAnimationFrame(() => {
        const row = rowStarts[current] ?? 0
        paneA.current?.revealRow(row)
        paneB.current?.revealRow(row)
      })
    }
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Chunk navigation & choices ──

  const revealOutput = useCallback((chunk: number) => {
    if (latest.current.manual) return
    const region = latest.current.regions.find((r) => r.chunk === chunk)
    if (region) outputRef.current?.revealLine(region.startLine, 'smooth')
  }, [])

  // Updated eagerly (not only on render) so several key presses within one task stay consistent.
  const currentRef = useRef(current)
  currentRef.current = current

  const goChunk = (i: number) => {
    if (!chunkCount) return
    const next = Math.max(0, Math.min(chunkCount - 1, i))
    currentRef.current = next
    setCurrent(next)
    const row = rowStarts[next] ?? 0
    paneA.current?.revealRow(row, 'smooth')
    if (!aligned) paneB.current?.revealRow(row, 'smooth')
    revealOutput(next)
  }

  const selectChunk = useCallback(
    (chunk: number) => {
      if (currentRef.current === chunk) return
      currentRef.current = chunk
      setCurrent(chunk)
      revealOutput(chunk)
    },
    [revealOutput]
  )

  const nudgeManual = useCallback(() => {
    if (latest.current.manual) setPulse((p) => p + 1)
  }, [])

  const nextUnresolvedAfter = (from: number, list: Choices): number => {
    for (let k = 1; k <= chunkCount; k++) {
      const i = (from + k) % chunkCount
      if (!list[i]) return i
    }
    return -1
  }

  const applyChoice = (chunk: number, choice: ChunkChoice | undefined, advance = false) => {
    if (manual) return nudgeManual()
    const next = choices.slice()
    next[chunk] = choice
    setChoices(next)
    if (advance && choice) {
      // The row whose button was pressed may scroll away, and the keyboard with it.
      rootRef.current?.focus({ preventScroll: true })
      const target = nextUnresolvedAfter(chunk, next)
      if (target >= 0 && target !== chunk) goChunk(target)
    }
  }

  const takeAll = (choice: ChunkChoice) => {
    if (manual) return nudgeManual()
    setChoices(new Array<ChunkChoice | undefined>(chunkCount).fill(choice))
  }

  // ── Scroll sync ──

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

  // ── Split resizing ──

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    const split = splitRef.current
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

  // ── Resolution ──

  const save = async () => {
    if (busy) return
    const resolution = saveResolution(outputText, manual, versions, eol)
    const content = resolution.content
    const pending = manual ? 0 : unresolved
    if (pending > 0 || hasConflictMarkers(content)) {
      const ok = await confirm({
        title: 'Conflicts remain',
        message:
          pending > 0
            ? `${pluralize(pending, 'conflict')} ${pending === 1 ? 'is' : 'are'} not resolved yet. The conflict markers will be saved in ${basename(path)}.`
            : `The output still contains conflict markers (<<<<<<< / >>>>>>>). Save ${basename(path)} with them anyway?`,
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

  const resolveWhole = async (side: Side) => {
    if (busy) return
    if (manual || choices.some(Boolean)) {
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

  const applyRef = useRef(applyChoice)
  applyRef.current = applyChoice
  const use = useCallback((chunk: number, side: Side) => {
    const choice = toggleSide(latest.current.choices[chunk], side)
    applyRef.current(chunk, choice, choice === side)
  }, [])
  const useOurs = useCallback((chunk: number) => use(chunk, 'ours'), [use])
  const useTheirs = useCallback((chunk: number) => use(chunk, 'theirs'), [use])
  const chunkMenu = useCallback(
    (e: React.MouseEvent, chunk: number) => {
      const c = latest.current.choices[chunk]
      const item = (label: string, choice: ChunkChoice): MenuItem => ({ label, checked: c === choice, onClick: () => applyRef.current(chunk, choice, true) })
      showContextMenu(e, [
        item(`Use ${oursLabel}`, 'ours'),
        item(`Use ${theirsLabel}`, 'theirs'),
        item(`Use both, ${oursLabel} first`, 'both-ours-first'),
        item(`Use both, ${theirsLabel} first`, 'both-theirs-first'),
        item('Use neither', 'none'),
        { type: 'separator' },
        { label: 'Undo the choice', disabled: !c, onClick: () => applyRef.current(chunk, undefined) }
      ])
    },
    [oursLabel, theirsLabel]
  )

  // ── Keyboard ──

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isMod(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void save()
      return
    }
    const t = e.target as HTMLElement
    if (isEditableTarget(t)) {
      // Esc leaves the output editor (a second Esc then closes the tool).
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        rootRef.current?.focus({ preventScroll: true })
      }
      return
    }
    if (e.altKey && !isMod(e) && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      goChunk(currentRef.current + (e.key === 'ArrowDown' ? 1 : -1))
      return
    }
    if (e.metaKey || e.ctrlKey || e.altKey || !chunkCount) return
    switch (e.key) {
      case 'a':
      case 'A':
        e.preventDefault()
        use(currentRef.current, 'ours')
        break
      case 'b':
      case 'B':
        e.preventDefault()
        use(currentRef.current, 'theirs')
        break
      case 'n':
      case 'j':
        e.preventDefault()
        goChunk(currentRef.current + 1)
        break
      case 'p':
      case 'k':
        e.preventDefault()
        goChunk(currentRef.current - 1)
        break
    }
  }

  const wholeFile = (side: Side, label: string): MenuItem => ({ label: `Use the whole file from ${label}`, disabled: busy, onClick: () => void resolveWhole(side) })
  const items: MenuItem[] = [
    ...(chunkCount > 1
      ? [
          { label: `Use ${oursLabel} in every conflict`, onClick: () => takeAll('ours') },
          { label: `Use ${theirsLabel} in every conflict`, onClick: () => takeAll('theirs') },
          { type: 'separator' as const }
        ]
      : []),
    wholeFile('ours', oursLabel),
    wholeFile('theirs', theirsLabel)
  ]
  const left = !chunkCount || manual ? undefined : unresolved ? `${pluralize(unresolved, 'conflict')} left` : 'No conflicts left'

  return (
    <div className="cf-editor" ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown}>
      {bar?.(
        left,
        chunkCount > 1 && (
          <>
            <IconButton label="Previous conflict (P)" size="sm" disabled={current <= 0} onClick={() => goChunk(current - 1)}>
              <ArrowUp size={14} />
            </IconButton>
            <IconButton label="Next conflict (N)" size="sm" disabled={current >= chunkCount - 1} onClick={() => goChunk(current + 1)}>
              <ArrowDown size={14} />
            </IconButton>
          </>
        ),
        items
      )}
      {chunkCount === 0 && (
        <div className="cf-notice">
          <Info size={14} />
          <span>
            {merged == null
              ? `This file is missing from the folder: the result starts from ${oursLabel}.`
              : 'This file has no conflict markers: it may be fixed already. Look at the result, then mark it resolved.'}
          </span>
        </div>
      )}

      <div className="cf-split" ref={splitRef}>
        <div className="cf-panes" style={{ flexBasis: `${ratio * 100}%` }}>
          <MergePane
            ref={paneA}
            side="ours"
            label={oursLabel}
            rows={rowsA}
            choices={choices}
            currentChunk={current}
            columns={columns}
            baseTitles={baseTitles}
            onUse={useOurs}
            onSelectChunk={selectChunk}
            onChunkMenu={chunkMenu}
            onScroll={onPaneScroll}
          />
          <MergePane
            ref={paneB}
            side="theirs"
            label={theirsLabel}
            rows={rowsB}
            choices={choices}
            currentChunk={current}
            columns={columns}
            baseTitles={baseTitles}
            onUse={useTheirs}
            onSelectChunk={selectChunk}
            onChunkMenu={chunkMenu}
            onScroll={onPaneScroll}
          />
        </div>
        <div className="cf-hresizer" role="separator" aria-orientation="horizontal" aria-label="Resize the result" onPointerDown={startResize} />
        <section className="cf-output" aria-label="Result">
          <header className="cf-output-header">
            <span className="cf-output-title">Result</span>
            {manual && merged != null && (
              <span key={pulse} className={`cf-manual${pulse ? ' cf-pulse' : ''}`}>
                Edited by hand: choosing a side no longer changes it
                <button className="ui-link cf-reset-link" title="Back to what the sides you chose give" onClick={() => setManualText(null)}>
                  <RotateCcw size={12} /> Start over
                </button>
              </span>
            )}
            <span className="cf-spacer" />
            <Button
              size="sm"
              variant={manual || !unresolved ? 'primary' : undefined}
              loading={saving}
              disabled={resolving && !saving}
              title={`Save ${basename(path)} and stage it (${isMac ? '⌘S' : 'Ctrl+S'})`}
              onClick={() => void save()}
            >
              Mark resolved
            </Button>
          </header>
          <OutputEditor
            ref={outputRef}
            value={outputText}
            onChange={(v) => setManualText(v)}
            regions={manual ? null : built.regions}
            currentChunk={current}
            readOnly={busy}
          />
        </section>
      </div>
    </div>
  )
}
