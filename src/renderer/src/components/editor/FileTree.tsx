// The tree of a repository's files, to find the one to edit: folders that open and close, the files git ignores
// (a .env) dimmed among the others, what changed marked as in the list of changes, and a field that finds a file by
// name. Above the files, the drafts of this tab: files with no place yet, which Adar keeps until they are saved or
// discarded. A file or a folder is made from the tree (its name is typed where it goes); renaming, moving and
// deleting are not done here.

import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Copy,
  ExternalLink,
  File,
  FilePlus,
  FileSymlink,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  NotepadTextDashed,
  Plus,
  RefreshCw,
  RotateCcwClock,
  Save,
  ScanText,
  Search,
  SquarePen,
  Trash2,
  X
} from 'lucide-react'
import { copyDraft, createInRepo, discardDraft, newDraft, openDraft, saveDraftAs } from '@renderer/actions/editor'
import * as git from '@renderer/actions/git'
import { isElectron, isMac } from '@renderer/api/client'
import { Spinner } from '@renderer/components/common/Button'
import { showContextMenu, showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { highlightSegments } from '@renderer/components/palette/fuzzy'
import { STATUS_LETTER, statusColor } from '@renderer/lib/format'
import { shortcutLabel } from '@renderer/lib/keys'
import { checkNewPath } from '@shared/files'
import type { WorkingStatus } from '@shared/types'
import { useRepoDrafts } from './drafts'
import { useEditor } from './editorStore'
import { loadFiles, loadFolder, setOpenFolders, shapeOf, useFileLists, useFiles } from './fileList'
import { buildTree, changeMarks, draftRowId, folderFor, foldersAbove, isChosen, rowId, shownRows, type Naming, type ShownRow, type TreeNode } from './model'

const ROW = 26
/** The line between the drafts and the files. */
const RULE = 9
const FOLDER = isMac ? 'Show in Finder' : 'Show in folder'

export interface FileTreeProps {
  repo: string
  status: WorkingStatus | null
  /** The file being edited (relative to the repository). */
  current?: string
  /** The draft being edited (its full path). */
  currentDraft?: string
  /** The file being edited has text that was not saved. */
  unsaved?: boolean
  onOpen(path: string): void
}

type Row = ShownRow
const idOf = rowId
const chosen = isChosen
const folderOf = folderFor

export function FileTree({ repo, status, current, currentDraft, unsaved, onOpen }: FileTreeProps) {
  const listed = useFiles(repo, shapeOf(status))
  const drafts = useRepoDrafts(repo, (path) => !!useEditor.getState().docs[path])
  const [query, setQuery] = useState('')
  const [active, setActive] = useState<string | null>(null)
  const [naming, setNaming] = useState<Naming | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)

  const root = useMemo(() => (listed.listing ? buildTree(listed.listing, listed.folders) : null), [listed.listing, listed.folders])
  const open = useMemo(() => new Set(listed.open), [listed.open])
  const marks = useMemo(() => changeMarks(status), [status])
  // Typing stays quick in a very large repository: the list follows a moment behind.
  const sought = useDeferredValue(query)
  const rows = useMemo<Row[]>(
    () => shownRows({ listing: listed.listing, root, open, query: sought, drafts, naming: naming ? { dir: naming.dir, problem: naming.problem } : null }),
    [listed.listing, root, open, sought, drafts, naming?.dir, naming?.problem]
  )

  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: (i) => (rows[i]?.kind === 'rule' ? RULE : ROW), overscan: 14 })
  // A row of another height came or went (the line under the drafts): the rows are measured again.
  const shape = rows.findIndex((r) => r.kind === 'rule')
  useEffect(() => virtualizer.measure(), [shape])

  // The file being edited shows in the tree: its folders open, its row in view.
  const revealed = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!current || !root || revealed.current === current) return
    revealed.current = current
    const above = foldersAbove(current).filter((f) => !open.has(f))
    if (above.length) setOpenFolders(repo, [...listed.open, ...above])
    setActive(current)
  }, [current, root])
  useEffect(() => {
    if (!currentDraft) return
    revealed.current = undefined
    setActive(draftRowId(currentDraft))
  }, [currentDraft])
  useEffect(() => {
    if (!active) return
    const index = rows.findIndex((r) => idOf(r) === active)
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' })
  }, [active, rows.length])
  // The row a name is typed in is in view.
  useEffect(() => {
    if (!naming) return
    const index = rows.findIndex((r) => r.kind === 'naming')
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' })
  }, [naming?.dir, naming?.what])

  const toggle = (node: TreeNode): void => {
    const isOpen = open.has(node.path)
    setOpenFolders(repo, isOpen ? listed.open.filter((p) => p !== node.path) : [...listed.open, node.path])
    if (!isOpen && node.lazy) void loadFolder(repo, node.path)
  }

  const choose = (r: Row): void => {
    if (!chosen(r)) return
    setActive(idOf(r))
    if (r.kind === 'draft') return void openDraft(repo, r.draft.path)
    if (r.kind === 'found') return onOpen(r.file.path)
    const node = r.row.node
    if (node.kind === 'folder') toggle(node)
    else if (!node.special) onOpen(node.path)
  }

  /** Ask for the name of a new file or folder, in `dir`: its row shows there, with the folders above it open. */
  const startNaming = (what: Naming['what'], dir: string): void => {
    setQuery('')
    if (dir) {
      const now = useFileLists.getState().repos[repo]?.open ?? []
      const above = [...foldersAbove(dir), dir].filter((f) => !now.includes(f))
      if (above.length) setOpenFolders(repo, [...now, ...above])
    }
    setNaming({ what, dir, value: '' })
  }

  const create = async (): Promise<void> => {
    const asked = naming
    if (!asked || asked.busy) return
    const typed = asked.value.trim().replace(/\/+$/, '')
    const why = checkNewPath(typed)
    if (why) return setNaming({ ...asked, problem: why })
    const rel = asked.dir ? `${asked.dir}/${typed}` : typed
    setNaming({ ...asked, busy: true, problem: undefined })
    const failed = await createInRepo(repo, rel, asked.what)
    if (failed) return setNaming((n) => (n ? { ...n, busy: false, problem: failed } : n))
    setNaming(null)
    const now = useFileLists.getState().repos[repo]?.open ?? []
    const above = foldersAbove(rel).filter((f) => !now.includes(f))
    if (above.length) setOpenFolders(repo, [...now, ...above])
    setActive(rel)
    if (asked.what === 'file') onOpen(rel)
  }

  /** What can be made, as the first entries of a menu: in `dir`, or greyed where nothing is made (null). */
  const making = (dir: string | null): MenuItem[] => [
    { label: 'New File…', icon: <FilePlus size={14} />, disabled: dir === null, onClick: () => startNaming('file', dir ?? '') },
    { label: 'New Folder…', icon: <FolderPlus size={14} />, disabled: dir === null, onClick: () => startNaming('folder', dir ?? '') }
  ]
  const draftItem: MenuItem = { label: 'New Draft', icon: <NotepadTextDashed size={14} />, shortcut: shortcutLabel('Mod+N'), onClick: () => void newDraft(repo) }

  const menu = (e: React.MouseEvent, r: Row): void => {
    if (!chosen(r)) return
    setActive(idOf(r))
    if (r.kind === 'draft') {
      const path = r.draft.path
      return showContextMenu(e, [
        { label: 'Save…', icon: <Save size={14} />, shortcut: shortcutLabel('Mod+S'), onClick: () => void saveDraftAs(repo, path) },
        { label: 'Copy text', icon: <Copy size={14} />, onClick: () => void copyDraft(path) },
        { type: 'separator' },
        { label: 'Discard draft', icon: <Trash2 size={14} />, danger: true, onClick: () => void discardDraft(repo, path) }
      ])
    }
    const path = idOf(r)
    const abs = git.absPath(repo, path)
    const isFolder = r.kind === 'node' && r.row.node.kind === 'folder'
    const tracked = r.kind === 'found' ? !r.file.ignored : !r.row.node.ignored && !marks.files.has(path)
    const fresh: MenuItem[] = isElectron ? [...making(folderOf(r, root)), { type: 'separator' }] : []
    const items: MenuItem[] = isFolder
      ? [
          ...fresh,
          { label: FOLDER, icon: <FolderOpen size={14} />, onClick: () => git.showInFolder(abs) },
          { type: 'separator' },
          { label: 'Copy path', icon: <Copy size={14} />, onClick: () => git.copyText(path, 'Path copied') },
          { label: 'Copy full path', icon: <ClipboardCopy size={14} />, onClick: () => git.copyText(abs, 'Full path copied') },
          { type: 'separator' },
          { label: 'Close every folder', disabled: !listed.open.length, onClick: () => setOpenFolders(repo, []) }
        ]
      : [
          { label: 'Edit', icon: <SquarePen size={14} />, onClick: () => onOpen(path) },
          { type: 'separator' },
          ...fresh,
          { label: 'File history', icon: <RotateCcwClock size={14} />, disabled: !tracked, onClick: () => git.openFileHistory(repo, path) },
          { label: 'Blame', icon: <ScanText size={14} />, disabled: !tracked, onClick: () => git.openBlame(repo, path) },
          { type: 'separator' },
          { label: 'Open in your editor', icon: <ExternalLink size={14} />, onClick: () => void git.openInEditor(abs) },
          { label: FOLDER, icon: <FolderOpen size={14} />, onClick: () => git.showInFolder(abs) },
          { type: 'separator' },
          { label: 'Copy path', icon: <Copy size={14} />, onClick: () => git.copyText(path, 'Path copied') },
          { label: 'Copy full path', icon: <ClipboardCopy size={14} />, onClick: () => git.copyText(abs, 'Full path copied') }
        ]
    showContextMenu(e, items)
  }

  /** A click with the other button where there is no row: what can be made in the repository's own folder. */
  const areaMenu = (e: React.MouseEvent): void => {
    if (!isElectron || (e.target as HTMLElement).closest('.ed-row')) return
    showContextMenu(e, [draftItem, { type: 'separator' }, ...making('')])
  }

  /** The + of the head: a draft, or a file or folder beside what is selected. */
  const newMenu = (el: HTMLElement): void => {
    const at = rows.find((r) => idOf(r) === active)
    showMenuBelow(el, [draftItem, { type: 'separator' }, ...making(folderOf(at, root) ?? '')])
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (!rows.length) return
    const index = active ? rows.findIndex((r) => idOf(r) === active) : -1
    /** The row to go to from `to`, in the direction of travel: the next one the keys stop on. */
    const go = (to: number, step: 1 | -1): void => {
      let i = Math.max(0, Math.min(rows.length - 1, to))
      while (i >= 0 && i < rows.length && !chosen(rows[i])) i += step
      if (chosen(rows[i])) setActive(idOf(rows[i]))
    }
    const at = index >= 0 ? rows[index] : null
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        go(index + 1, 1)
        break
      case 'ArrowUp':
        e.preventDefault()
        go(index < 0 ? 0 : index - 1, index < 0 ? 1 : -1)
        break
      case 'Home':
        e.preventDefault()
        go(0, 1)
        break
      case 'End':
        e.preventDefault()
        go(rows.length - 1, -1)
        break
      case 'ArrowRight':
        if (at?.kind !== 'node' || at.row.node.kind !== 'folder') break
        e.preventDefault()
        if (!at.row.open) toggle(at.row.node)
        else go(index + 1, 1)
        break
      case 'ArrowLeft': {
        if (at?.kind !== 'node') break
        e.preventDefault()
        if (at.row.node.kind === 'folder' && at.row.open) toggle(at.row.node)
        else {
          const cut = at.row.node.path.lastIndexOf('/')
          if (cut >= 0) setActive(at.row.node.path.slice(0, cut))
        }
        break
      }
      case 'Enter':
        if (!at) break
        e.preventDefault()
        choose(at)
        break
      case 'Escape':
        if (query) {
          e.preventDefault()
          e.stopPropagation()
          setQuery('')
        }
        break
    }
  }

  const count = listed.listing ? listed.listing.files.length + listed.listing.ignored.length : 0

  return (
    <div className="ed-tree" onKeyDown={onKeyDown}>
      <div className="ed-tree-head">
        <Search size={13} className="ed-tree-search" />
        <input
          ref={field}
          className="ed-tree-field"
          placeholder="Find a file"
          aria-label="Find a file by name"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(null)
          }}
          data-file-filter
        />
        {isElectron && (
          <button type="button" className="ed-tree-tool ed-tree-new" title="New draft, file or folder" aria-label="New draft, file or folder" aria-haspopup="menu" onClick={(e) => newMenu(e.currentTarget)}>
            <Plus size={14} />
            <ChevronDown size={10} />
          </button>
        )}
        {query ? (
          <button type="button" className="ed-tree-tool" title="Clear" aria-label="Clear" onClick={() => (setQuery(''), field.current?.focus())}>
            <X size={13} />
          </button>
        ) : (
          <button type="button" className="ed-tree-tool" title="List the files again" aria-label="List the files again" onClick={() => void loadFiles(repo)}>
            {listed.loading ? <Spinner size="sm" /> : <RefreshCw size={13} />}
          </button>
        )}
      </div>
      <div className="ed-tree-rows" ref={scroller} tabIndex={0} role="tree" aria-label="Files" onContextMenu={areaMenu}>
        {!listed.listing && listed.loading && (
          <div className="ed-tree-note">
            <Spinner size="sm" /> Listing the files…
          </div>
        )}
        {listed.error && !listed.listing && <div className="ed-tree-note ed-tree-failed">{listed.error}</div>}
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const r = rows[item.index]
            if (!r) return null
            const id = idOf(r)
            const style = { transform: `translateY(${item.start}px)`, height: item.size }
            if (r.kind === 'rule') return <div key={id} className="ed-tree-rule" style={style} role="separator" />
            if (r.kind === 'drafts') {
              return (
                <div key={id} className="ed-tree-part" style={style} title="Files with no place yet. Adar keeps them, outside the repository, until you save or discard them.">
                  <span>Drafts</span>
                  <span className="ed-tree-count">{r.count}</span>
                </div>
              )
            }
            if (r.kind === 'problem') {
              return (
                <div key={id} className="ed-row-problem" style={{ ...style, paddingLeft: 8 + r.depth * 14 + 37 }} role="alert" title={r.message}>
                  {r.message}
                </div>
              )
            }
            if (r.kind === 'naming') {
              if (!naming) return null
              const where = naming.dir || 'the repository’s folder'
              return (
                <NameRow
                  key={id}
                  what={naming.what}
                  label={`Name of the new ${naming.what} in ${where}`}
                  style={{ ...style, paddingLeft: 8 + r.depth * 14 }}
                  value={naming.value}
                  wrong={!!naming.problem}
                  busy={!!naming.busy}
                  onChange={(value) => setNaming((n) => (n ? { ...n, value, problem: undefined } : n))}
                  onEnter={() => void create()}
                  onCancel={() => setNaming((n) => (n?.busy ? n : null))}
                />
              )
            }
            if (r.kind === 'draft') {
              const isCurrent = r.draft.path === currentDraft
              const title = r.draft.title
              return (
                <div
                  key={id}
                  className={`ed-row ed-row-draft${isCurrent ? ' ed-row-current' : ''}${id === active ? ' ed-row-active' : ''}`}
                  style={style}
                  role="treeitem"
                  aria-selected={isCurrent}
                  title={title ? `${title} · a draft, kept by Adar until you save or discard it` : 'A draft that says nothing yet'}
                  onClick={() => choose(r)}
                  onContextMenu={(e) => menu(e, r)}
                >
                  <NotepadTextDashed size={14} className="ed-row-icon" />
                  <span className={`ed-row-name${title ? '' : ' ed-row-untitled'}`}>{title ? highlightSegments(title, r.indexes).map((seg, i) => (seg.match ? <mark key={i}>{seg.text}</mark> : <span key={i}>{seg.text}</span>)) : 'Untitled'}</span>
                  <button
                    type="button"
                    className="ed-row-drop"
                    title="Discard this draft"
                    aria-label={`Discard the draft ${title || 'Untitled'}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      void discardDraft(repo, r.draft.path)
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
              )
            }
            const path = id
            const isCurrent = path === current
            const className = `ed-row${isCurrent ? ' ed-row-current' : ''}${path === active ? ' ed-row-active' : ''}`
            if (r.kind === 'found') {
              const cut = r.file.path.lastIndexOf('/') + 1
              const mark = marks.files.get(path)
              return (
                <div key={path} className={`${className}${r.file.ignored ? ' ed-row-ignored' : ''}`} style={style} role="treeitem" aria-selected={isCurrent} title={path} onClick={() => choose(r)} onContextMenu={(e) => menu(e, r)}>
                  <File size={14} className="ed-row-icon" />
                  <span className="ed-row-name">
                    {highlightSegments(r.file.path.slice(cut), r.file.indexes.filter((i) => i >= cut).map((i) => i - cut)).map((seg, i) => (seg.match ? <mark key={i}>{seg.text}</mark> : <span key={i}>{seg.text}</span>))}
                  </span>
                  <span className="ed-row-folder">{cut ? r.file.path.slice(0, cut - 1) : ''}</span>
                  {mark && (
                    <span className="ed-row-mark" style={{ color: statusColor(mark) }}>
                      {STATUS_LETTER[mark]}
                    </span>
                  )}
                </div>
              )
            }
            const { node, depth } = r.row
            const isFolder = node.kind === 'folder'
            const mark = isFolder ? undefined : marks.files.get(path)
            const holdsChange = isFolder && marks.folders.has(path)
            const reading = isFolder && listed.reading.includes(path)
            // A folder with nothing in it (git lists none: it is only here because it was looked for).
            const hollow = isFolder && !node.lazy && !node.children?.length && naming?.dir !== path
            return (
              <div
                key={path}
                className={`${className}${node.ignored ? ' ed-row-ignored' : ''}${node.special ? ' ed-row-special' : ''}`}
                style={{ ...style, paddingLeft: 8 + depth * 14 }}
                role="treeitem"
                aria-expanded={isFolder ? r.row.open : undefined}
                aria-selected={isCurrent}
                title={node.special ? `${path} is a link: Adar does not follow one` : path}
                onClick={() => choose(r)}
                onContextMenu={(e) => menu(e, r)}
              >
                {isFolder ? (
                  <>
                    <span className="ed-row-twist">{r.row.open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</span>
                    {node.lazy && !node.ignored ? <FolderGit2 size={14} className="ed-row-icon" /> : r.row.open ? <FolderOpen size={14} className="ed-row-icon" /> : <Folder size={14} className="ed-row-icon" />}
                  </>
                ) : (
                  <>
                    <span className="ed-row-twist" />
                    {node.special ? <FileSymlink size={14} className="ed-row-icon" /> : <File size={14} className="ed-row-icon" />}
                  </>
                )}
                <span className="ed-row-name" style={mark ? { color: statusColor(mark) } : undefined}>
                  {node.name}
                </span>
                {reading && <Spinner size="sm" />}
                {isCurrent && unsaved && <span className="ed-row-unsaved" role="img" aria-label="Not saved" title="Not saved" />}
                {hollow && <span className="ed-row-hollow">empty</span>}
                {mark && (
                  <span className="ed-row-mark" style={{ color: statusColor(mark) }}>
                    {STATUS_LETTER[mark]}
                  </span>
                )}
                {holdsChange && <span className="ed-row-holds" title="Holds changes" />}
              </div>
            )
          })}
        </div>
        {listed.listing && !rows.some((r) => r.kind === 'node' || r.kind === 'found' || r.kind === 'naming') && <div className="ed-tree-note">{query ? (rows.length ? 'No file by that name' : 'Nothing by that name') : 'No files here yet'}</div>}
      </div>
      {listed.listing && (
        <div className="ed-tree-foot">
          {naming ? (
            <span className="ed-tree-doing">
              New {naming.what} in {naming.dir || 'the repository’s folder'} · {naming.problem ? 'Esc cancels' : 'Enter creates it'}
            </span>
          ) : (
            <>
              {count.toLocaleString()} {count === 1 ? 'file' : 'files'}
              {drafts.length > 0 && ` · ${drafts.length.toLocaleString()} ${drafts.length === 1 ? 'draft' : 'drafts'}`}
              {listed.listing.truncated && <span title="A very large repository: the tree shows the first files only. Find one by name in the palette."> · not all listed</span>}
            </>
          )}
        </div>
      )}
    </div>
  )
}

interface NameRowProps {
  what: Naming['what']
  label: string
  style: React.CSSProperties
  value: string
  wrong: boolean
  busy: boolean
  onChange(value: string): void
  onEnter(): void
  onCancel(): void
}

/** The row where the name of a new file or folder is typed: Enter makes it, Esc (or going elsewhere) gives it up. */
function NameRow({ what, label, style, value, wrong, busy, onChange, onEnter, onCancel }: NameRowProps) {
  const input = useRef<HTMLInputElement>(null)
  const since = useRef(Date.now())
  // The menu that asked for it closes first, and gives the keyboard back to where it was: the field takes it after.
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <div className={`ed-row ed-row-naming${wrong ? ' ed-row-wrong' : ''}`} style={style}>
      <span className="ed-row-twist" />
      {what === 'folder' ? <Folder size={14} className="ed-row-icon" /> : <File size={14} className="ed-row-icon" />}
      <input
        ref={input}
        className="ed-row-field"
        aria-label={label}
        aria-invalid={wrong}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        readOnly={busy}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // The tree's own keys (arrows, Enter on a row) are not this field's.
          e.stopPropagation()
          if (e.key === 'Enter') {
            e.preventDefault()
            onEnter()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onCancel()
          }
        }}
        onBlur={() => {
          // The keyboard taken away as the field appears (a menu closing) is taken back; later, going elsewhere gives up.
          if (Date.now() - since.current < 250) return void requestAnimationFrame(() => input.current?.focus())
          onCancel()
        }}
      />
      {busy && <Spinner size="sm" />}
    </div>
  )
}
