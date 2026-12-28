// The one list of changed files (right panel, review, an agent's card): Path view (flat, file
// name + directory dimmed) or Tree view (collapsible folders). Keyboard friendly (arrows,
// Home/End, Left/Right to collapse/expand, Enter/Space to activate, Cmd+A,
// context-menu key) and virtualised for long lists.

import { Fragment, memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { STATUS_LETTER, statusColor } from '@renderer/lib/format'
import { isMod } from '@renderer/lib/keys'
import type { FileChange, FileStatusCode } from '@shared/types'
import { LineCounts } from '@renderer/components/common/LineCounts'
import type { Mark } from './wipList'
import { bigFolders, buildRows, buildTree, fileBaseName, fileDirName, foldersOver, type FileRow, type FileViewMode } from './fileTree'

export const ROW_HEIGHT = 28
const DENSE_HEIGHT = 26
const NONE: ReadonlySet<string> = new Set()
export const VIRTUALIZE_THRESHOLD = 300
/** How long after an arrow-key move the list takes its focus back from a diff view that grabbed it. */
const KEY_NAV_FOCUS_MS = 2500

const STATUS_LABEL: Record<FileStatusCode, string> = {
  added: 'Added',
  untracked: 'Untracked',
  modified: 'Modified',
  deleted: 'Deleted',
  renamed: 'Renamed',
  copied: 'Copied',
  typechange: 'Type changed',
  conflicted: 'Conflicted'
}

/** The status as a letter on a tint of its colour (M, A, D, R, U…), like the diff header. */
export function StatusIcon({ status }: { status: FileStatusCode }) {
  return (
    <span className="det-status" style={{ color: statusColor(status) }} data-tip={STATUS_LABEL[status] ?? status}>
      {STATUS_LETTER[status] ?? '?'}
    </span>
  )
}

/** Position-only event used to open context menus from the keyboard. */
export interface MenuAnchor {
  clientX: number
  clientY: number
  preventDefault?: () => void
  stopPropagation?: () => void
}

export interface FileListProps {
  files: readonly FileChange[]
  /** What `files` is a part of, when they go from one list to another: see `buildTree`. */
  among?: readonly FileChange[]
  mode: FileViewMode
  ariaLabel: string
  /** File whose diff is currently open (highlighted). */
  activePath?: string | null
  /** Multi-selection (staging area). */
  selected?: ReadonlySet<string>
  /** Rows with an operation in flight (dimmed). */
  pending?: ReadonlySet<string>
  multiselectable?: boolean
  className?: string
  dense?: boolean
  /** In Path view, the files in the order they come in. */
  asGiven?: boolean
  /** Folders of many files start folded, and one with a file the user opened stays open. */
  foldBig?: boolean
  /** Files with something under their row, from `renderBelow`. */
  expanded?: ReadonlySet<string>
  renderBelow?: (file: FileChange) => ReactNode
  /** What scrolls, when it is not the list itself; null until it is on the page. */
  scroller?: HTMLElement | null
  /** Extra text after the file name (e.g. conflict kind). */
  renderMeta?: (file: FileChange) => ReactNode
  renderEnd?: (file: FileChange) => ReactNode
  /** Buttons revealed on hover / keyboard focus. */
  renderActions?: (file: FileChange) => ReactNode
  renderDirActions?: (dir: string) => ReactNode
  /** A box at the start of every row, in a column of its own. */
  renderCheck?: (file: FileChange) => ReactNode
  renderDirCheck?: (dir: string) => ReactNode
  markOf?: (path: string) => Mark
  onRowClick: (file: FileChange, e: React.MouseEvent) => void
  onRowDoubleClick?: (file: FileChange, e: React.MouseEvent) => void
  onRowContextMenu?: (file: FileChange, e: MenuAnchor) => void
  onDirContextMenu?: (dir: string, e: MenuAnchor) => void
  /** Keyboard focus moved onto a file with the arrow keys. */
  onFocusFile?: (file: FileChange, e: React.KeyboardEvent) => void
  /** Enter / Space on a file row. */
  onActivate?: (file: FileChange, e: React.KeyboardEvent) => void
  /** Space on a folder row, which Enter folds; without it, both do. */
  onDirSpace?: (dir: string) => void
  onSelectAll?: () => void
}

interface RowCallbacks {
  click(row: FileRow, e: React.MouseEvent): void
  doubleClick(row: FileRow, e: React.MouseEvent): void
  contextMenu(row: FileRow, e: React.MouseEvent): void
}

type Place = Pick<FileRow, 'kind' | 'key'>

/** Where focus goes when its row leaves the list: to what came after it, from a file to a file, so that Enter goes on staging. */
export function nextFocus(was: readonly Place[], rows: readonly Place[], key: string): string {
  const at = Math.max(0, was.findIndex((r) => r.key === key))
  const here = new Set(rows.map((r) => r.key))
  const stays = (r: Place) => here.has(r.key) && (r.kind === 'file' || was[at].kind === 'dir')
  const next = was.slice(at + 1).find(stays) ?? was.slice(0, at).findLast(stays) ?? rows[Math.min(at, rows.length - 1)]
  return next.key
}

export function FileList(props: FileListProps) {
  const { files, among, mode, activePath, selected, pending, ariaLabel, multiselectable, className, dense, asGiven, foldBig, expanded = NONE, scroller } = props
  const [chosen, setChosen] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const big = useRef(NONE)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [hasFocus, setHasFocus] = useState(false)
  /** Keyboard focus ring only after keyboard interaction (like :focus-visible). */
  const [keyboardMode, setKeyboardMode] = useState(false)
  /** The rows when the focused one was last among them. */
  const lastRows = useRef<readonly FileRow[]>([])
  /** Time of the last keyboard move that may have opened a diff (see onBlur). */
  const keyNavAt = useRef(0)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  // Also kept in state: the virtualizer mounts before this element's ref is attached and
  // must re-render once it exists, or a long list renders no rows at all.
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  const attachScroll = useCallback((el: HTMLDivElement | null) => {
    scrollRef.current = el
    setScrollEl(el)
  }, [])
  const virtRef = useRef<Virtualizer<HTMLDivElement, Element> | null>(null)
  const listId = useId()
  const propsRef = useRef(props)
  propsRef.current = props

  const collapsed = useMemo(() => {
    big.current = foldBig && mode === 'tree' ? bigFolders(buildTree(files), big.current) : NONE
    return new Set([...[...big.current].filter((dir) => !chosen.has(dir)), ...[...chosen].flatMap(([dir, folded]) => (folded ? [dir] : []))])
  }, [files, mode, chosen, foldBig])
  const rows = useMemo(() => buildRows(files, mode, collapsed, asGiven, among), [files, mode, collapsed, asGiven, among])

  // A click anywhere ends the "keep focus after arrowing" window (the user chose a new target).
  useEffect(() => {
    const reset = () => {
      keyNavAt.current = 0
    }
    document.addEventListener('pointerdown', reset, true)
    return () => document.removeEventListener('pointerdown', reset, true)
  }, [])
  const flows = scroller !== undefined
  const virtual = rows.length > VIRTUALIZE_THRESHOLD && !flows

  const focusIndex = useMemo(() => (focusKey ? rows.findIndex((r) => r.key === focusKey) : -1), [rows, focusKey])
  if (focusIndex >= 0) lastRows.current = rows

  // When the focused row disappears (e.g. the file was staged), go on from where it was.
  useEffect(() => {
    if (focusKey && focusIndex < 0 && rows.length && lastRows.current.length) setFocusKey(nextFocus(lastRows.current, rows, focusKey))
  }, [focusKey, focusIndex, rows])

  const scrollToIndex = useCallback((index: number) => {
    if (index < 0) return
    if (virtRef.current) {
      virtRef.current.scrollToIndex(index, { align: 'auto' })
      return
    }
    // Scroll only the list itself (scrollIntoView would also move overflow:hidden ancestors).
    const outer = propsRef.current.scroller
    const container = outer ?? scrollRef.current
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-row-index="${index}"]`)
    if (!container || !el) return
    const top = outer ? el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop : el.offsetTop
    const bottom = top + el.offsetHeight
    if (top < container.scrollTop) container.scrollTop = top
    else if (bottom > container.scrollTop + container.clientHeight) container.scrollTop = bottom - container.clientHeight
  }, [])

  // Follow the open diff (e.g. prev/next navigation in the diff view).
  const shown = useRef('')
  useLayoutEffect(() => {
    const now = activePath ? `${mode}:${activePath}` : ''
    if (shown.current === now || scroller === null) return
    const key = `f:${activePath}`
    const idx = rows.findIndex((r) => r.key === key)
    const folded = activePath ? [...collapsed].filter((dir) => activePath.startsWith(`${dir}/`)) : []
    if (idx < 0 && folded.length && files.some((f) => f.path === activePath)) {
      setChosen((prev) => new Map([...prev, ...folded.map((dir) => [dir, false] as const)]))
      return
    }
    const reopened = shown.current.endsWith(`:${activePath}`)
    shown.current = now
    if (idx < 0) return
    if (!reopened) setFocusKey(key)
    scrollToIndex(idx)
  }, [activePath, mode, rows, scroller])

  const toggleDir = useCallback((path: string, force?: boolean) => {
    setChosen((prev) => new Map(prev).set(path, force ?? !(prev.get(path) ?? big.current.has(path))))
  }, [])

  const keepShown = useCallback((path: string) => setChosen((prev) => new Map([...prev, ...foldersOver(path).map((dir) => [dir, false] as const)])), [])

  const callbacks = useMemo<RowCallbacks>(
    () => ({
      click(row, e) {
        setFocusKey(row.key)
        if (row.kind === 'dir') toggleDir(row.path)
        else {
          if (propsRef.current.foldBig) keepShown(row.file.path)
          propsRef.current.onRowClick(row.file, e)
        }
      },
      doubleClick(row, e) {
        if (row.kind === 'file') propsRef.current.onRowDoubleClick?.(row.file, e)
      },
      contextMenu(row, e) {
        setFocusKey(row.key)
        if (row.kind === 'file') {
          if (propsRef.current.onRowContextMenu) propsRef.current.onRowContextMenu(row.file, e)
        } else if (propsRef.current.onDirContextMenu) propsRef.current.onDirContextMenu(row.path, e)
      }
    }),
    [toggleDir, keepShown]
  )

  const rowHeight = dense ? DENSE_HEIGHT : ROW_HEIGHT

  const focusRow = (index: number, e: React.KeyboardEvent) => {
    const row = rows[index]
    if (!row) return
    keyNavAt.current = Date.now()
    setFocusKey(row.key)
    scrollToIndex(index)
    if (row.kind === 'file') props.onFocusFile?.(row.file, e)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Tabbing away is a deliberate focus move: do not pull the focus back (see onBlur).
    if (e.key === 'Tab') keyNavAt.current = 0
    // Ignore keys typed on the row action buttons (they handle Enter/Space themselves).
    if (e.target !== e.currentTarget || !rows.length) return
    if (handleKey(e)) {
      e.preventDefault()
      // Keep global handlers (e.g. graph arrow navigation) from reacting too.
      e.stopPropagation()
      if (!keyboardMode) setKeyboardMode(true)
    }
  }

  /** Returns true when the key was handled. */
  const handleKey = (e: React.KeyboardEvent): boolean => {
    const idx = focusIndex
    const row = idx >= 0 ? rows[idx] : undefined
    switch (e.key) {
      case 'ArrowDown':
        focusRow(idx < 0 ? 0 : Math.min(rows.length - 1, idx + 1), e)
        return true
      case 'ArrowUp':
        focusRow(idx < 0 ? rows.length - 1 : Math.max(0, idx - 1), e)
        return true
      case 'Home':
        focusRow(0, e)
        return true
      case 'End':
        focusRow(rows.length - 1, e)
        return true
      case 'PageDown':
      case 'PageUp': {
        const page = Math.max(1, Math.floor(((scroller ?? scrollRef.current)?.clientHeight ?? 240) / rowHeight) - 1)
        const base = idx < 0 ? 0 : idx
        focusRow(e.key === 'PageDown' ? Math.min(rows.length - 1, base + page) : Math.max(0, base - page), e)
        return true
      }
      case 'ArrowLeft': {
        if (!row) return false
        if (row.kind === 'dir' && !row.collapsed) {
          toggleDir(row.path, true)
          return true
        }
        for (let i = idx - 1; i >= 0; i--) {
          const r = rows[i]
          if (r.kind === 'dir' && r.depth < row.depth) {
            setFocusKey(r.key)
            scrollToIndex(i)
            break
          }
        }
        return true
      }
      case 'ArrowRight': {
        if (!row || row.kind !== 'dir') return false
        if (row.collapsed) toggleDir(row.path, false)
        else if (rows[idx + 1]) focusRow(idx + 1, e)
        return true
      }
      case 'Enter':
      case ' ': {
        if (!row) return false
        if (row.kind === 'dir') {
          if (e.key === ' ' && props.onDirSpace) props.onDirSpace(row.path)
          else toggleDir(row.path)
        } else {
          if (foldBig) keepShown(row.file.path)
          props.onActivate?.(row.file, e)
        }
        return true
      }
      case 'ContextMenu':
      case 'F10': {
        if ((e.key === 'F10' && !e.shiftKey) || !row) return false
        const el = scrollRef.current?.querySelector<HTMLElement>(`[data-row-index="${idx}"]`)
        const r = el?.getBoundingClientRect()
        const anchor: MenuAnchor = { clientX: (r?.left ?? 0) + 24, clientY: r?.bottom ?? 0 }
        if (row.kind === 'file') props.onRowContextMenu?.(row.file, anchor)
        else props.onDirContextMenu?.(row.path, anchor)
        return true
      }
      default:
        if (e.key.toLowerCase() === 'a' && isMod(e) && !e.shiftKey && !e.altKey && props.onSelectAll) {
          props.onSelectAll()
          return true
        }
        return false
    }
  }

  const role = props.renderBelow ? 'treeitem' : 'option'
  const renderRow = (row: FileRow, index: number) => {
    const isFile = row.kind === 'file'
    const path = isFile ? row.file.path : row.path
    const line = (
      <Row
        key={row.key}
        row={row}
        index={index}
        id={`${listId}${index}`}
        role={role}
        dense={dense}
        open={isFile && props.renderBelow ? expanded.has(path) : undefined}
        active={isFile && activePath === path}
        selected={isFile && !!selected?.has(path)}
        focused={hasFocus && keyboardMode && index === focusIndex}
        pending={isFile && !!pending?.has(path)}
        callbacks={callbacks}
        meta={isFile ? props.renderMeta?.(row.file) : undefined}
        end={isFile ? props.renderEnd?.(row.file) : undefined}
        check={isFile ? props.renderCheck?.(row.file) : props.renderDirCheck?.(row.path)}
        mark={isFile ? props.markOf?.(path) : undefined}
        actions={isFile ? props.renderActions?.(row.file) : props.renderDirActions?.(row.path)}
      />
    )
    if (!isFile || !expanded.has(path)) return line
    return (
      <Fragment key={row.key}>
        {line}
        {props.renderBelow?.(row.file)}
      </Fragment>
    )
  }

  return (
    <div
      ref={attachScroll}
      className={`det-list${dense ? ' det-list-dense' : ''}${flows ? ' det-list-flow' : ''}${className ? ' ' + className : ''}`}
      role={props.renderBelow ? 'tree' : 'listbox'}
      aria-label={ariaLabel}
      aria-activedescendant={focusIndex < 0 ? undefined : `${listId}${focusIndex}`}
      aria-multiselectable={multiselectable || undefined}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onMouseDown={() => {
        if (keyboardMode) setKeyboardMode(false)
      }}
      onFocus={() => setHasFocus(true)}
      onBlur={(e) => {
        const next = e.relatedTarget as HTMLElement | null
        if (e.currentTarget.contains(next)) return
        // The diff view focuses itself when it opens. When that diff was opened by arrowing
        // through this list, keep the focus here so the next arrow key moves to the next file.
        if (next?.closest('.diff-scroll') && Date.now() - keyNavAt.current < KEY_NAV_FOCUS_MS) {
          const list = e.currentTarget
          requestAnimationFrame(() => list.focus({ preventScroll: true }))
          return
        }
        setHasFocus(false)
      }}
    >
      {virtual ? (
        <VirtualRows scrollEl={scrollEl} virtRef={virtRef} rows={rows} rowHeight={rowHeight} renderRow={renderRow} />
      ) : (
        rows.map((row, i) => renderRow(row, i))
      )}
    </div>
  )
}

function VirtualRows({
  scrollEl,
  virtRef,
  rows,
  rowHeight,
  renderRow
}: {
  scrollEl: HTMLDivElement | null
  virtRef: React.RefObject<Virtualizer<HTMLDivElement, Element> | null>
  rows: FileRow[]
  rowHeight: number
  renderRow: (row: FileRow, index: number) => ReactNode
}) {
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollEl,
    estimateSize: () => rowHeight,
    getItemKey: (i) => rows[i]?.key ?? i,
    overscan: 16
  })
  useLayoutEffect(() => {
    virtRef.current = virtualizer
    return () => {
      virtRef.current = null
    }
  }, [virtualizer, virtRef])

  return (
    <div className="det-list-virtual" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((vi) => {
        const row = rows[vi.index]
        if (!row) return null
        return (
          <div key={row.key} ref={virtualizer.measureElement} data-index={vi.index} role="presentation" style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${vi.start}px)` }}>
            {renderRow(row, vi.index)}
          </div>
        )
      })}
    </div>
  )
}

interface RowProps {
  row: FileRow
  index: number
  id: string
  role: 'option' | 'treeitem'
  dense?: boolean
  /** Whether what goes under it shows; undefined for a row that has nothing to show there. */
  open?: boolean
  active: boolean
  selected: boolean
  focused: boolean
  pending: boolean
  callbacks: RowCallbacks
  meta?: ReactNode
  end?: ReactNode
  actions?: ReactNode
  check?: ReactNode
  mark?: Mark
}

const Row = memo(function Row({ row, index, id, role, dense, open, active, selected, focused, pending, callbacks, meta, end, actions, check, mark }: RowProps) {
  const paddingLeft = (check ? 38 : dense ? 8 : 14) + row.depth * 16
  const cls =
    'det-row' +
    (row.kind === 'dir' ? ' det-row-dir-node' : '') +
    (active ? ' det-row-active' : '') +
    (selected ? ' det-row-selected' : '') +
    (focused ? ' det-row-focus' : '') +
    (pending ? ' det-row-pending' : '')

  if (row.kind === 'dir') {
    return (
      <div
        id={id}
        className={cls}
        style={{ paddingLeft }}
        data-row-index={index}
        data-path={row.path}
        role={role}
        aria-selected={false}
        aria-expanded={!row.collapsed}
        data-tip={row.name}
        onClick={(e) => callbacks.click(row, e)}
        onContextMenu={(e) => callbacks.contextMenu(row, e)}
      >
        {check}
        <span className="det-row-chevron">{row.collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
        <span className="det-row-label">
          <span className="det-row-name det-row-dirname">{row.name}</span>
        </span>
        {row.count > 1 && <span className="det-row-count">{row.count}</span>}
        {actions && <span className="det-row-actions" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>{actions}</span>}
      </div>
    )
  }

  const f = row.file
  const renamed = !!f.oldPath && f.oldPath !== f.path
  const name = fileBaseName(f.path)
  const dir = fileDirName(f.path)
  const old = renamed && (fileDirName(f.oldPath!) === dir ? fileBaseName(f.oldPath!) : f.oldPath)
  const title = renamed ? `${f.oldPath} → ${f.path}` : row.folder ? `${row.folder}/${name}` : name

  const hasStats = f.binary || !!f.additions || !!f.deletions
  return (
    <div
      id={id}
      className={cls}
      style={{ paddingLeft }}
      data-row-index={index}
      data-path={f.path}
      role={role}
      aria-selected={selected || active}
      aria-expanded={open}
      aria-checked={mark && (mark === 'part' ? 'mixed' : mark === 'on')}
      data-tip={title}
      onClick={(e) => callbacks.click(row, e)}
      onDoubleClick={(e) => callbacks.doubleClick(row, e)}
      onContextMenu={(e) => callbacks.contextMenu(row, e)}
    >
      {check}
      <StatusIcon status={f.status} />
      <span className="det-row-label">
        {old && (
          <>
            <span className="det-row-old">{old}</span>
            <span className="det-row-arrow">→</span>
          </>
        )}
        {row.folder && (
          <span className="det-row-dir">
            <bdi>
              {row.folder}
              <span className="det-row-slash">/</span>
            </bdi>
          </span>
        )}
        <span className="det-row-name">{name}</span>
      </span>
      {meta && <span className="det-row-meta">{meta}</span>}
      {hasStats && (
        <span className="det-row-stats">
          {f.binary ? (
            <span className="det-row-bin">BIN</span>
          ) : (
            <LineCounts additions={f.additions} deletions={f.deletions} />
          )}
        </span>
      )}
      {end}
      {actions && (
        <span className="det-row-actions" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          {actions}
        </span>
      )}
    </div>
  )
})
