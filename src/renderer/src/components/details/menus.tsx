// Context menus of the right panel file lists.

import { ArchiveRestore, Ban, CircleCheck, ClipboardCopy, Copy, ExternalLink, Eye, FileDiff, FolderOpen, Minus, Plus, RotateCcwClock, ScanText, SquarePen, TriangleAlert, Undo2 } from 'lucide-react'
import * as actions from '@renderer/actions/git'
import { editFromDiff } from '@renderer/actions/editor'
import type { MenuItem } from '@renderer/components/common/ContextMenu'
import { markResolvedAndAdvance } from '@renderer/components/conflicts/resolveFlow'
import { openMarkdown } from '@renderer/components/markdown/markdownStore'
import { isMarkdownPath } from '@shared/markdown'
import { useApp } from '@renderer/store/appStore'
import type { ChangesLists, DiffTarget, FileChange } from '@shared/types'
import { escapeGitignore, ignoreOptions } from './ignore'
import { listViewItems } from './parts'
import { withRenameSources } from './targets'

const ICON = 14

/** A Markdown file that is in the working tree can be read as it looks. */
function previewItem(repo: string, file: FileChange): MenuItem[] {
  if (!isMarkdownPath(file.path) || file.status === 'deleted') return []
  return [{ label: 'Preview', icon: <Eye size={ICON} />, onClick: () => openMarkdown(actions.absPath(repo, file.path)) }]
}

/** Menu for files of a commit / stash / comparison. `rev` is the revision used for blame. */
export function readOnlyFileMenu(
  repo: string,
  file: FileChange,
  target: DiffTarget,
  siblings: DiffTarget[],
  rev: string | undefined
): MenuItem[] {
  return [
    { label: 'Open diff', icon: <FileDiff size={ICON} />, onClick: () => actions.openDiff(repo, target, siblings) },
    { type: 'separator' },
    { label: 'File history', icon: <RotateCcwClock size={ICON} />, onClick: () => actions.openFileHistory(repo, file.path) },
    { label: 'Blame', icon: <ScanText size={ICON} />, onClick: () => actions.openBlame(repo, file.path, rev) },
    { type: 'separator' },
    { label: 'Edit', icon: <SquarePen size={ICON} />, onClick: () => void editFromDiff(repo, file.path) },
    { label: 'Open in your editor', icon: <ExternalLink size={ICON} />, onClick: () => actions.openInEditor(actions.absPath(repo, file.path)) },
    { label: 'Show in folder', icon: <FolderOpen size={ICON} />, onClick: () => actions.showInFolder(actions.absPath(repo, file.path)) },
    { type: 'separator' },
    { label: 'Copy path', icon: <Copy size={ICON} />, onClick: () => actions.copyText(file.path, 'Path copied') },
    {
      label: 'Copy full path',
      icon: <ClipboardCopy size={ICON} />,
      onClick: () => actions.copyText(actions.absPath(repo, file.path), 'Full path copied')
    },
    { type: 'separator' },
    ...listViewItems()
  ]
}

export interface WipMenuContext {
  repo: string
  /** The right-clicked file. */
  file: FileChange
  /** Paths the bulk actions apply to (selection containing the file, or just the file). */
  paths: string[]
  /** Those of `paths` with something to stage, and with something staged: a file staged in part is in both. */
  stageable: string[]
  unstageable: string[]
  openDiff: () => void
  openStaged?: () => void
  stage: (paths: string[]) => void
  unstage: (paths: string[]) => void
}

function countLabel(n: number, one: string, many: string): string {
  return n === 1 ? one : many.replace('{n}', String(n))
}

export function changesMenu(repo: string, unstaged: number, staged: number, total: number): MenuItem[] {
  const { settings, updateSettings } = useApp.getState()
  const lists = (changesLists: ChangesLists) => ({ checked: settings.changesLists === changesLists, onClick: () => void updateSettings({ changesLists }) })
  return [
    { label: 'Stash changes', icon: <ArchiveRestore size={ICON} />, disabled: !total, onClick: () => actions.stash(repo) },
    { label: 'Stash with a message…', icon: <ArchiveRestore size={ICON} />, disabled: !total, onClick: () => actions.stash(repo, { askMessage: true }) },
    { label: 'Stash only what is staged', icon: <ArchiveRestore size={ICON} />, disabled: !staged, onClick: () => actions.stash(repo, { staged: true }) },
    { label: 'Discard unstaged changes…', icon: <Undo2 size={ICON} />, danger: true, disabled: !unstaged, onClick: () => actions.discardAll(repo) },
    { type: 'separator' },
    { label: 'One list', ...lists('one') },
    { label: 'Changes and Staged', ...lists('two') },
    { type: 'separator' },
    ...listViewItems()
  ]
}

/** Menu for a file of the staging area. */
export function wipFileMenu(ctx: WipMenuContext): MenuItem[] {
  const { repo, file, paths, stageable, unstageable } = ctx
  const n = paths.length
  const single = n === 1
  const tracked = file.status !== 'untracked' && file.status !== 'added'
  const items: MenuItem[] = [
    { label: 'Open diff', icon: <FileDiff size={ICON} />, onClick: ctx.openDiff },
    ...(ctx.openStaged ? [{ label: 'Show what is staged', icon: <FileDiff size={ICON} />, onClick: ctx.openStaged }] : []),
    { type: 'separator' }
  ]

  if (stageable.length) {
    items.push(
      { label: countLabel(stageable.length, 'Stage file', 'Stage {n} files'), icon: <Plus size={ICON} />, onClick: () => ctx.stage(stageable) },
      {
        label: countLabel(stageable.length, unstageable.length ? 'Discard unstaged changes…' : 'Discard changes…', 'Discard changes to {n} files…'),
        icon: <Undo2 size={ICON} />,
        danger: true,
        onClick: () => actions.discardFiles(repo, stageable)
      }
    )
  }
  if (unstageable.length) {
    items.push({ label: countLabel(unstageable.length, 'Unstage file', 'Unstage {n} files'), icon: <Minus size={ICON} />, onClick: () => ctx.unstage(unstageable) })
  }
  items.push({
    label: countLabel(n, 'Stash this file', 'Stash {n} files'),
    icon: <ArchiveRestore size={ICON} />,
    disabled: splitsRename(repo, paths),
    onClick: () => actions.stash(repo, { paths, message: single ? `Stash of ${file.path}` : undefined })
  })

  if (single && !unstageable.length) {
    const opts = ignoreOptions(file.path)
    if (opts.length) {
      items.push({ type: 'separator' }, {
        label: 'Ignore',
        icon: <Ban size={ICON} />,
        submenu: opts.map((o) => ({ label: o.label, onClick: () => actions.ignorePath(repo, o.pattern) }))
      })
    }
  }

  items.push(
    { type: 'separator' },
    ...previewItem(repo, file),
    { label: 'Edit', icon: <SquarePen size={ICON} />, disabled: file.status === 'deleted', onClick: () => void editFromDiff(repo, file.path) },
    {
      label: 'Open in your editor',
      icon: <ExternalLink size={ICON} />,
      disabled: file.status === 'deleted',
      onClick: () => actions.openInEditor(actions.absPath(repo, file.path))
    },
    { label: 'Show in folder', icon: <FolderOpen size={ICON} />, onClick: () => actions.showInFolder(actions.absPath(repo, file.path)) },
    { type: 'separator' },
    { label: 'File history', icon: <RotateCcwClock size={ICON} />, disabled: !tracked, onClick: () => actions.openFileHistory(repo, file.path) },
    { label: 'Blame', icon: <ScanText size={ICON} />, disabled: !tracked || file.status === 'deleted', onClick: () => actions.openBlame(repo, file.path) },
    { type: 'separator' },
    { label: 'Copy path', icon: <Copy size={ICON} />, onClick: () => actions.copyText(single ? file.path : paths.join('\n'), single ? 'Path copied' : 'Paths copied') },
    {
      label: 'Copy full path',
      icon: <ClipboardCopy size={ICON} />,
      onClick: () =>
        actions.copyText(single ? actions.absPath(repo, file.path) : paths.map((p) => actions.absPath(repo, p)).join('\n'), single ? 'Full path copied' : 'Full paths copied')
    }
  )
  return items
}

/** git stashes a staged rename only as a whole: given its new path alone, the old one stays staged as deleted. */
function splitsRename(repo: string, paths: string[]): boolean {
  const staged = useApp.getState().tabs.find((t) => t.path === repo)?.status?.staged ?? []
  return withRenameSources(paths, staged).length > paths.length
}

/** Menu for a folder row of the staging area tree view. */
export function wipDirMenu(opts: {
  repo: string
  dir: string
  paths: string[]
  stageable: string[]
  unstageable: string[]
  stage: (paths: string[]) => void
  unstage: (paths: string[]) => void
}): MenuItem[] {
  const { repo, dir, paths, stageable, unstageable } = opts
  // No header row: menu headers are upper-cased, which misrepresents case-sensitive paths.
  const items: MenuItem[] = []
  if (stageable.length) {
    items.push(
      { label: `Stage folder (${stageable.length})`, icon: <Plus size={ICON} />, onClick: () => opts.stage(stageable) },
      { label: 'Discard folder changes…', icon: <Undo2 size={ICON} />, danger: true, onClick: () => actions.discardFiles(repo, stageable) },
      { label: `Ignore folder ${dir}/`, icon: <Ban size={ICON} />, onClick: () => actions.ignorePath(repo, `/${escapeGitignore(dir)}/`) }
    )
  }
  if (unstageable.length) {
    items.push({ label: `Unstage folder (${unstageable.length})`, icon: <Minus size={ICON} />, onClick: () => opts.unstage(unstageable) })
  }
  items.push(
    { label: 'Stash folder changes', icon: <ArchiveRestore size={ICON} />, disabled: splitsRename(repo, paths), onClick: () => actions.stash(repo, { paths, message: `Stash of ${dir}/` }) },
    { type: 'separator' },
    { label: 'Show in folder', icon: <FolderOpen size={ICON} />, onClick: () => actions.showInFolder(actions.absPath(repo, dir)) },
    { label: 'Copy path', icon: <Copy size={ICON} />, onClick: () => actions.copyText(dir, 'Path copied') }
  )
  return items
}

/** Menu for a conflicted file. */
export function conflictMenu(repo: string, path: string): MenuItem[] {
  return [
    { label: 'Resolve conflict…', icon: <TriangleAlert size={ICON} />, onClick: () => actions.openConflict(repo, path) },
    { label: 'Mark as resolved', icon: <CircleCheck size={ICON} />, onClick: () => markResolvedAndAdvance(repo, path) },
    { type: 'separator' },
    { label: 'Open in your editor', icon: <ExternalLink size={ICON} />, onClick: () => actions.openInEditor(actions.absPath(repo, path)) },
    { label: 'Show in folder', icon: <FolderOpen size={ICON} />, onClick: () => actions.showInFolder(actions.absPath(repo, path)) },
    { label: 'File history', icon: <RotateCcwClock size={ICON} />, onClick: () => actions.openFileHistory(repo, path) },
    { type: 'separator' },
    { label: 'Copy path', icon: <Copy size={ICON} />, onClick: () => actions.copyText(path, 'Path copied') }
  ]
}
