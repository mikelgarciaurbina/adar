// Small presentational pieces shared by the diff, history and blame views.

import type { ReactNode } from 'react'
import { Copy, Ellipsis, ExternalLink } from 'lucide-react'
import * as git from '@renderer/actions/git'
import { IconButton, Spinner } from '@renderer/components/common/Button'
import { showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { LineCounts } from '@renderer/components/common/LineCounts'
import { basename, dirname, STATUS_LETTER, statusColor } from '@renderer/lib/format'
import type { FileStatusCode } from '@shared/types'
import { CONTEXT_CHOICES, setContextLines, setDiffMode, setFullFile, setIgnoreWhitespace, useDiffPrefs, type DiffPrefs } from './prefs'

const STATUS_WORD: Record<FileStatusCode, string> = {
  added: 'Added',
  modified: 'Modified',
  deleted: 'Deleted',
  renamed: 'Renamed',
  copied: 'Copied',
  untracked: 'Untracked',
  typechange: 'Type changed',
  conflicted: 'Conflicted'
}

export function StatusBadge({ status }: { status: FileStatusCode }) {
  return (
    <span className="diff-status" style={{ color: statusColor(status) }} data-tip={STATUS_WORD[status]}>
      {STATUS_LETTER[status]}
    </span>
  )
}

/** "src/components/" dimmed + "File.tsx" bold. The slash is its own piece, so a folder cut short still reads "src/comp…/File.tsx". */
export function PathLabel({ path }: { path: string }) {
  const dir = dirname(path)
  return (
    <span className="diff-path selectable" data-tip={path}>
      {dir && (
        <>
          <span className="diff-path-dir">{dir}</span>
          <span className="diff-path-sep">/</span>
        </>
      )}
      <span className="diff-path-name">{basename(path)}</span>
    </span>
  )
}

export function FileBar({ status, path, oldPath, what, stats, loading, children }: {
  status?: FileStatusCode
  path: string
  oldPath?: string
  what?: string
  stats?: { additions?: number; deletions?: number } | null
  loading?: boolean
  children?: ReactNode
}) {
  return (
    <div className="diff-bar">
      {status && <StatusBadge status={status} />}
      <PathLabel path={path} />
      {oldPath && oldPath !== path && (
        <span className="diff-renamed" data-tip={`Renamed from ${oldPath}`}>
          ← {oldPath}
        </span>
      )}
      {what && <span className="diff-what">{what}</span>}
      {stats && <LineCounts additions={stats.additions} deletions={stats.deletions} />}
      {loading && <Spinner size="sm" />}
      <span className="diff-spacer" />
      {children}
    </div>
  )
}

export interface DiffMenu {
  repo: string
  path: string
  exists: boolean
  first?: MenuItem[]
  last?: MenuItem[]
  textual?: boolean
}

export type DiffMenuPrefs = Pick<DiffPrefs, 'mode' | 'fullFile' | 'ignoreWhitespace' | 'contextLines'>

const SEPARATOR: MenuItem = { type: 'separator' }

export function diffViewItems({ mode, fullFile, ignoreWhitespace, contextLines }: DiffMenuPrefs, whole = false): MenuItem[] {
  return [
    { label: 'Side by side', checked: mode === 'split', onClick: () => setDiffMode(mode === 'split' ? 'unified' : 'split') },
    ...(whole ? [{ label: 'Whole file', shortcut: 'F', checked: fullFile, onClick: () => setFullFile(!fullFile) }] : []),
    { label: 'Ignore whitespace', checked: ignoreWhitespace, onClick: () => setIgnoreWhitespace(!ignoreWhitespace) },
    ...(whole && fullFile
      ? []
      : [{ label: 'Context lines', submenu: CONTEXT_CHOICES.map((n) => ({ label: `${n} lines`, checked: contextLines === n, onClick: () => setContextLines(n) })) }])
  ]
}

export function diffMenuItems({ repo, path, exists, first, last, textual }: DiffMenu, prefs: DiffMenuPrefs): MenuItem[] {
  return [
    ...(first?.length ? [...first, SEPARATOR] : []),
    ...(textual ? [...diffViewItems(prefs, true), SEPARATOR] : []),
    { label: 'Open in your editor', icon: <ExternalLink size={14} />, disabled: !exists, onClick: () => git.openInEditor(git.absPath(repo, path)) },
    { label: 'Copy path', icon: <Copy size={14} />, onClick: () => git.copyText(path, 'Path copied') },
    ...(last?.length ? [SEPARATOR, ...last] : [])
  ]
}

/** "⋯" button with a subtle dot while whitespace changes are hidden. */
export function DiffMoreButton(props: DiffMenu) {
  const prefs = useDiffPrefs()
  const hidden = !!props.textual && prefs.ignoreWhitespace
  return (
    <IconButton
      size="sm"
      label={hidden ? 'More · Whitespace changes hidden' : 'More'}
      className="diff-more-btn"
      aria-haspopup="menu"
      onClick={(e) => showMenuBelow(e.currentTarget, diffMenuItems(props, prefs))}
    >
      <Ellipsis size={15} />
      {hidden && <span className="diff-more-dot" aria-hidden />}
    </IconButton>
  )
}
