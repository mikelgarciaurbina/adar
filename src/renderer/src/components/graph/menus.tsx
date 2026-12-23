// Context menus of the commit graph (commit rows, multi-selection, ref pills,
// stash rows, the WIP row and the column header). Every mutating entry goes
// through the user-level actions in actions/git.tsx.

import {
  Archive,
  ArchiveRestore,
  Cherry,
  CircleDot,
  Cloud,
  Copy,
  Crosshair,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCompare,
  ListOrdered,
  Pencil,
  Plus,
  RotateCcw,
  Tag,
  Trash,
  Undo2
} from 'lucide-react'
import * as git from '@renderer/actions/git'
import { forgetMissingWorktrees, openWorktree, removeWorktreeAt, useWorktrees } from '@renderer/actions/worktrees'
import { branchOrTagMenu } from '@renderer/components/sidebar/menus'
import type { MenuItem } from '@renderer/components/common/ContextMenu'
import { useMessageEdit } from '@renderer/lib/messageEdit'
import { currentBranch } from '@renderer/lib/refs'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import type { Commit, Stash } from '@shared/types'
import { isAncestor, oldestFirst, pillText, type Pill } from './model'

const I = 14
const store = () => useApp.getState()
const tabOf = (repo: string): RepoTab | undefined => store().tabs.find((t) => t.path === repo)
const short = (sha: string) => sha.slice(0, 7)

function pillIcon(p: Pill) {
  switch (p.kind) {
    case 'remote':
      return <Cloud size={I} />
    case 'tag':
      return <Tag size={I} />
    case 'detached':
      return <CircleDot size={I} />
    case 'worktree':
      return <FolderGit2 size={I} />
    default:
      return <GitBranch size={I} />
  }
}

function fullMessage(c: Commit): string {
  return c.body.trim() ? `${c.subject}\n\n${c.body.trim()}` : c.subject
}

// ── Ref pills ──────────────────────────────────────────────────────────────

export function refMenu(repo: string, pill: Pill): MenuItem[] {
  const tab = tabOf(repo)
  const refs = tab?.refs ?? null
  const ref = pill.ref
  if (pill.kind === 'detached') {
    return [
      { type: 'header', label: `HEAD (detached at ${short(ref.sha)})` },
      { label: 'Create branch here…', icon: <GitBranch size={I} />, onClick: () => git.createBranch(repo, ref.sha) },
      { label: 'Copy commit SHA', icon: <Copy size={I} />, onClick: () => git.copyText(ref.sha, 'Copied commit SHA') }
    ]
  }
  if (pill.kind === 'worktree' && pill.worktree) {
    const w = pill.worktree
    const locked = !!useWorktrees.getState().lists[repo]?.find((x) => x.path === w.path)?.locked
    return [
      { type: 'header', label: `HEAD of ${w.name} (detached at ${short(ref.sha)})` },
      { label: 'Open in a new tab', icon: <ExternalLink size={I} />, disabled: w.missing, onClick: () => void openWorktree(repo, w.path) },
      { label: 'Create branch here…', icon: <GitBranch size={I} />, onClick: () => git.createBranch(repo, ref.sha) },
      { label: 'Copy commit SHA', icon: <Copy size={I} />, onClick: () => git.copyText(ref.sha, 'Copied commit SHA') },
      { type: 'separator' },
      w.missing
        ? { label: 'Forget missing worktrees', icon: <Trash size={I} />, onClick: () => void forgetMissingWorktrees(repo) }
        : { label: 'Remove worktree…', icon: <Trash size={I} />, danger: true, disabled: locked, onClick: () => void removeWorktreeAt(repo, w.path) }
    ]
  }
  if (!refs) return []
  return branchOrTagMenu({ repo, refs, remotes: tab?.info?.remotes ?? [], hidden: new Set(tab?.hiddenRefs), soloRef: tab?.soloRef ?? null }, ref)
}

// ── Commits ────────────────────────────────────────────────────────────────

export function commitMenu(repo: string, commit: Commit, pills: readonly Pill[] | undefined): MenuItem[] {
  const tab = tabOf(repo)
  const head = tab?.refs?.head ?? tab?.info?.head ?? null
  const headSha = head?.sha ?? null
  const isHead = headSha === commit.sha
  const isMerge = commit.parents.length > 1
  const curLabel = currentBranch(tab?.refs ?? null)?.name ?? 'HEAD'
  const items: MenuItem[] = []

  if (pills?.length) {
    for (const p of pills.slice(0, 8)) items.push({ label: pillText(p), icon: pillIcon(p), submenu: refMenu(repo, p) })
    items.push({ type: 'separator' })
  }

  if (!(isHead && head?.detached)) {
    items.push({ label: 'Checkout this commit (detached HEAD)', icon: <Crosshair size={I} />, onClick: () => void git.checkout(repo, commit.sha) })
  }
  items.push(
    { label: 'Create branch here…', icon: <GitBranch size={I} />, onClick: () => git.createBranch(repo, commit.sha) },
    { label: 'Create tag here…', icon: <Tag size={I} />, onClick: () => git.createTag(repo, commit.sha) },
    { type: 'separator' }
  )
  if (!isHead && headSha) {
    items.push({
      label: isMerge ? 'Cherry-pick merge commit (mainline 1)' : 'Cherry-pick commit',
      icon: <Cherry size={I} />,
      onClick: () => git.cherryPick(repo, [commit.sha])
    })
  }
  items.push({ label: 'Revert commit', icon: <Undo2 size={I} />, onClick: () => git.revert(repo, commit.sha, isMerge) })

  if (headSha) {
    items.push(
      { type: 'separator' },
      {
        label: `Reset ${curLabel} to this commit`,
        icon: <RotateCcw size={I} />,
        submenu: [
          { label: 'Soft — keep all changes staged', onClick: () => git.reset(repo, commit.sha, 'soft') },
          { label: 'Mixed — keep changes unstaged', onClick: () => git.reset(repo, commit.sha, 'mixed') },
          { label: 'Hard — discard all changes', danger: true, onClick: () => git.reset(repo, commit.sha, 'hard') }
        ]
      }
    )
    const inHistory = !!tab && isAncestor(tab.commits, commit.sha, headSha)
    // Messages of commits on the checked-out branch can be edited in place (HEAD or older).
    if (isHead || inHistory) {
      items.push({
        label: 'Edit commit message…',
        icon: <Pencil size={I} />,
        onClick: () => {
          const st = store()
          st.select(repo, { kind: 'commit', sha: commit.sha })
          st.showRight()
          useMessageEdit.getState().start(repo, commit.sha)
        }
      })
    }
    // "From here" edits the commits after this one; a root commit has no parent to
    // use as the base, so it gets its own entry that includes it (git rebase -i --root).
    if (!isHead && inHistory) {
      items.push({
        label: `Interactive rebase ${curLabel} from here…`,
        icon: <ListOrdered size={I} />,
        onClick: () => git.startInteractiveRebase(repo, commit.sha)
      })
    }
    if (commit.parents.length === 0 && inHistory) {
      items.push({
        label: `Interactive rebase ${curLabel} from root…`,
        icon: <ListOrdered size={I} />,
        onClick: () => git.startInteractiveRebase(repo, 'ROOT')
      })
    }
  }

  items.push(
    { type: 'separator' },
    { label: 'Copy commit SHA', icon: <Copy size={I} />, onClick: () => git.copyText(commit.sha, 'Copied commit SHA') },
    { label: 'Copy commit message', icon: <Copy size={I} />, onClick: () => git.copyText(fullMessage(commit), 'Copied commit message') }
  )
  return items
}

export function multiCommitMenu(repo: string, shas: readonly string[]): MenuItem[] {
  const tab = tabOf(repo)
  if (!tab) return []
  const selected = oldestFirst(tab.commits, shas)
  const n = selected.length
  const anyMerge = selected.some((c) => c.parents.length > 1)
  const items: MenuItem[] = [
    { type: 'header', label: `${n} commits selected` },
    {
      label: anyMerge ? `Cherry-pick ${n} commits (merges use mainline 1)` : `Cherry-pick ${n} commits`,
      icon: <Cherry size={I} />,
      disabled: n === 0,
      onClick: () => git.cherryPick(repo, selected.map((c) => c.sha))
    }
  ]
  if (n === 2) {
    items.push({
      label: `Compare ${short(selected[0].sha)} ↔ ${short(selected[1].sha)}`,
      icon: <GitCompare size={I} />,
      onClick: () => {
        store().showRight()
      }
    })
  }
  items.push(
    { type: 'separator' },
    {
      label: 'Copy commit SHAs',
      icon: <Copy size={I} />,
      onClick: () => git.copyText(selected.map((c) => c.sha).join('\n'), `Copied ${n} SHAs`)
    }
  )
  return items
}

// ── Stash & WIP ────────────────────────────────────────────────────────────

export function stashMenu(repo: string, stash: Stash): MenuItem[] {
  return [
    { type: 'header', label: stash.ref },
    { label: 'Apply stash', icon: <ArchiveRestore size={I} />, onClick: () => git.applyStash(repo, stash.index) },
    { label: 'Pop stash', icon: <Archive size={I} />, onClick: () => git.popStash(repo, stash.index) },
    { type: 'separator' },
    { label: 'Create branch here…', icon: <GitBranch size={I} />, onClick: () => git.createBranch(repo, stash.baseSha) },
    { label: 'Copy stash message', icon: <Copy size={I} />, onClick: () => git.copyText(stash.message, 'Copied stash message') },
    { type: 'separator' },
    { label: 'Delete stash…', icon: <Trash size={I} />, danger: true, onClick: () => git.dropStash(repo, stash.index) }
  ]
}

export function wipMenu(repo: string): MenuItem[] {
  const tab = tabOf(repo)
  const st = tab?.status
  const hasUnstaged = !!st?.unstaged.length
  const hasStaged = !!st?.staged.length
  return [
    { label: 'Stage all changes', icon: <Plus size={I} />, disabled: !hasUnstaged, onClick: () => git.stageAll(repo) },
    { label: 'Unstage all changes', icon: <Undo2 size={I} />, disabled: !hasStaged, onClick: () => git.unstageAll(repo) },
    { type: 'separator' },
    { label: 'Stash all changes', icon: <Archive size={I} />, onClick: () => git.stash(repo) },
    { label: 'Stash with message…', icon: <Archive size={I} />, onClick: () => git.stash(repo, { askMessage: true }) },
    { type: 'separator' },
    { label: 'Discard all unstaged changes…', icon: <Trash size={I} />, danger: true, disabled: !hasUnstaged, onClick: () => git.discardAll(repo) }
  ]
}


export function viewMenu(repo: string, onResetWidths: () => void): MenuItem[] {
  const s = store()
  const { graphColumns: cols, graphShowRemotes, graphShowTags, graphShowStashes } = s.settings
  const toggleCol = (k: keyof typeof cols) => void s.updateSettings({ graphColumns: { ...cols, [k]: !cols[k] } })
  return [
    { type: 'header', label: 'Columns' },
    { label: 'Author', checked: cols.author, onClick: () => toggleCol('author') },
    { label: 'Date', checked: cols.date, onClick: () => toggleCol('date') },
    { label: 'SHA', checked: cols.hash, onClick: () => toggleCol('hash') },
    { type: 'separator' },
    { type: 'header', label: 'Show in graph' },
    {
      label: 'Remote branches',
      checked: graphShowRemotes,
      onClick: async () => {
        await s.updateSettings({ graphShowRemotes: !graphShowRemotes })
        void store().refresh(repo, ['log'])
      }
    },
    { label: 'Tags', checked: graphShowTags, onClick: () => void s.updateSettings({ graphShowTags: !graphShowTags }) },
    { label: 'Stashes', checked: graphShowStashes, onClick: () => void s.updateSettings({ graphShowStashes: !graphShowStashes }) },
    { type: 'separator' },
    { label: 'Reset column widths', onClick: onResetWidths }
  ]
}
