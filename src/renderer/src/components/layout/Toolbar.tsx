// Repository toolbar: repository & branch dropdowns, the one button that changes with what the branch needs
// (primaryAction.ts) and the few others as icons; the views and settings on the right. Empty space is a window drag region.

import { useState, type MouseEvent, type ReactNode } from 'react'
import {
  ArchiveRestore,
  ArrowDownToLine,
  ArrowUpFromLine,
  Archive,
  ChevronDown,
  Code,
  FileCode2,
  FolderOpen,
  GitBranchPlus,
  GitGraph,
  GitPullRequest,
  History,
  Inbox,
  Network,
  PanelBottom,
  Plus,
  Redo2,
  RefreshCw,
  Settings,
  SquareTerminal,
  Undo2,
  UserRound
} from 'lucide-react'
import { isMac } from '@renderer/api/client'
import { terminalsAvailable } from '@renderer/actions/terminal'
import { sectionOf, showSection, toggleBelow, type Section } from '@renderer/actions/view'
import { useEditor } from '@renderer/components/editor/editorStore'
import { ownerCount, ownerState } from '@renderer/components/terminal/model'
import { StateDot } from '@renderer/components/terminal/parts'
import { useTerminals } from '@renderer/components/terminal/terminalStore'
import * as git from '@renderer/actions/git'
import { openReflog } from '@renderer/actions/reflog'
import { selectPull, startPullRequest } from '@renderer/actions/pulls'
import { openInbox } from '@renderer/actions/review'
import { useNeedsYou } from '@renderer/components/pulls/InboxView'
import { PullChip } from '@renderer/components/pulls/PullChip'
import { anyPullsOn, canCreatePull, pullNounFor, repoHosting, usePullForRefs, usePulls } from '@renderer/components/pulls/pullStore'
import { Spinner } from '@renderer/components/common/Button'
import { showContextMenu, showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { getCommand, runCommand } from '@renderer/commands'
import { shortcutLabel } from '@renderer/lib/keys'
import { PullNoun } from '@renderer/lib/pulls'
import { currentBranch } from '@renderer/lib/refs'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import type { PullMode } from '@shared/types'
import { BranchDot } from './BranchDot'
import { BranchPicker } from './BranchPicker'
import { badgeCount, distinctParents, isBusyFor } from './chrome'
import { primaryAction, type PrimaryAction } from './primaryAction'
import { repoLifecycleItems } from './TabBar'
import './layout.css'

const PULL_MODE_LABEL: Record<PullMode, string> = {
  merge: 'Pull (fast-forward if possible)',
  'ff-only': 'Pull (fast-forward only)',
  rebase: 'Pull (rebase)'
}

/** "Label (⌘X)" using the shortcut registered for a command id. */
function withShortcut(text: string, commandId: string): string {
  const spec = getCommand(commandId)?.shortcut
  return spec ? `${text} (${shortcutLabel(spec)})` : text
}

function shortcutOf(commandId: string): string | undefined {
  const spec = getCommand(commandId)?.shortcut
  return spec ? shortcutLabel(spec) : undefined
}

interface ToolButtonProps {
  icon: ReactNode
  /** What it does, with its shortcut: the button shows only the icon. */
  title: string
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
  onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void
  disabled?: boolean
  busy?: boolean
  badge?: string
  className?: string
}

function ToolButton({ icon, title, onClick, onContextMenu, disabled, busy, badge, className }: ToolButtonProps) {
  return (
    <button className={`tb-util${className ? ' ' + className : ''}`} onClick={onClick} onContextMenu={onContextMenu} disabled={disabled} title={title} aria-label={title}>
      {busy ? <Spinner size="sm" /> : icon}
      {badge && !busy && <span className="tb-badge">{badge}</span>}
    </button>
  )
}

const PRIMARY_ICON: Record<PrimaryAction['kind'], ReactNode> = {
  pull: <ArrowDownToLine size={15} />,
  push: <ArrowUpFromLine size={15} />,
  'force-push': <ArrowUpFromLine size={15} />,
  'create-pull': <GitPullRequest size={15} />,
  fetch: <RefreshCw size={14} />,
  'add-remote': <Plus size={15} />
}

/** Undo's own menu: the last action, and the reflog for what Undo cannot bring back. */
function undoMenu(repo: string, last: string): MenuItem[] {
  return [
    { label: `Undo: ${last}`, icon: <Undo2 size={14} />, onClick: () => void git.undo(repo) },
    { type: 'separator' },
    { label: 'Recover lost commits…', icon: <History size={14} />, onClick: () => openReflog(repo, 'lost') }
  ]
}

/** The pull requests of every open repository, with how many need the user; hidden while pull requests are off everywhere. */
function ReviewsButton({ repo }: { repo: string }) {
  const count = useNeedsYou()
  const on = usePulls((s) => anyPullsOn(s))
  const shown = useApp((s) => s.tabs.find((t) => t.path === repo)?.center.kind === 'inbox')
  if (!on) return null
  return (
    <ToolButton
        icon={<Inbox size={16} />}
        title={withShortcut(count ? `${count === 1 ? 'One pull request needs' : `${count} pull requests need`} you: waiting for your review or changed since you looked` : 'Pull requests of every open repository', 'pull-requests')}
        badge={badgeCount(count)}
        className={shown ? 'tb-util-on' : undefined}
        onClick={() => (shown ? git.showGraph(repo) : openInbox())}
      />
  )
}

function ViewSwitch({ repo }: { repo: string }) {
  const view = useApp((s) => (terminalsAvailable ? (s.settings.terminalViews[repo] ?? 'graph') : 'graph'))
  const center = useApp((s) => s.tabs.find((t) => t.path === repo)?.center.kind ?? 'graph')
  const infos = useTerminals((s) => s.infos)
  const unsaved = useEditor((s) => Object.values(s.docs).some((d) => d.repo === repo && d.dirty))
  const count = ownerCount(infos, repo)
  const state = ownerState(infos, repo)
  const section = sectionOf(view, center)
  const seg = (to: Section, label: string, icon: ReactNode, title: string, extra?: ReactNode) => (
    <button aria-pressed={section === to} title={withShortcut(title, `view-${to}`)} aria-label={label} onClick={() => showSection(repo, to)}>
      {icon}
      <span className="tb-view-label">{label}</span>
      {extra}
    </button>
  )
  const running = count ? `${count === 1 ? 'One terminal' : `${count} terminals`} running` : 'A terminal in this repository'
  return (
    <>
      <div className="ui-seg ui-seg-lg tb-view" role="group" aria-label="What this tab shows">
        {terminalsAvailable &&
          seg(
            'terminal',
            'Terminal',
            <SquareTerminal size={14} />,
            running,
            // While the terminal is out of sight, what runs there shows here.
            view === 'graph' && count > 0 ? (
              <span className="tb-view-count">
                {state && <StateDot state={state} />}
                {count}
              </span>
            ) : null
          )}
        {seg('graph', 'Graph', <GitGraph size={14} />, 'The commit graph')}
        {seg(
          'files',
          'Files',
          <FileCode2 size={14} />,
          unsaved ? 'Edit this repository’s files (a file has changes that were not saved)' : 'Edit this repository’s files',
          unsaved ? <span className="tb-view-unsaved" /> : null
        )}
      </div>
      {terminalsAvailable && (
        <button
          className="tb-util tb-below"
          aria-pressed={view === 'both'}
          aria-label="Terminal below"
          title={view === 'both' ? 'Hide the terminal below' : `Keep the terminal below the ${center === 'files' ? 'files' : 'graph'}`}
          onClick={() => toggleBelow(repo)}
        >
          <PanelBottom size={16} />
        </button>
      )}
    </>
  )
}

export function Toolbar({ tab }: { tab: RepoTab }) {
  const repo = tab.path
  const busy = useApp((s) => s.busy)
  const defaultPullMode = useApp((s) => s.settings.defaultPullMode)
  const [branchAnchor, setBranchAnchor] = useState<HTMLElement | null>(null)

  const head = tab.refs?.head ?? tab.info?.head ?? null
  const cur = currentBranch(tab.refs)
  const pull = usePullForRefs(cur ? [cur] : [])
  const ahead = cur?.ahead ?? 0
  const behind = cur?.behind ?? 0
  const stashCount = tab.refs?.stashes.length ?? 0
  const lastUndo = tab.undoStack[tab.undoStack.length - 1]
  const lastRedo = tab.redoStack[tab.redoStack.length - 1]
  const status = tab.status
  const clean = !!status && status.staged.length === 0 && status.unstaged.length === 0 && status.conflicted.length === 0

  const fetching = isBusyFor(busy, 'fetch', repo)
  const pulling = isBusyFor(busy, 'pull', repo)
  const pushing = isBusyFor(busy, 'push', repo)
  const stashing = isBusyFor(busy, 'stash', repo)

  const branchLabel = head ? (head.branch ?? (head.detached ? 'detached HEAD' : 'no branch')) : '…'
  const branchTitle = head?.detached && head.sha ? `HEAD detached at ${head.sha.slice(0, 7)}` : head?.unborn ? `${branchLabel} (no commits yet)` : branchLabel

  const openRepoMenu = (el: HTMLElement) => {
    const s = useApp.getState()
    // Open tabs first (in case they are not in recents yet), then recent repos.
    const entries: Array<{ path: string; name: string }> = []
    const seen = new Set<string>()
    for (const r of [...s.tabs.map((t) => ({ path: t.path, name: t.name })), ...s.recent]) {
      if (seen.has(r.path)) continue
      seen.add(r.path)
      entries.push({ path: r.path, name: r.name })
    }
    const shown = entries.slice(0, 15)
    const hints = distinctParents(shown)
    const items: MenuItem[] = [{ type: 'header', label: 'Repositories' }]
    for (const e of shown) {
      const hint = hints.get(e.path)
      items.push({
        label: hint ? `${e.name} — ${hint}` : e.name,
        checked: e.path === repo,
        onClick: () => (e.path === repo ? undefined : git.openRepoAt(e.path))
      })
    }
    items.push(
      { type: 'separator' },
      ...repoLifecycleItems(),
      { type: 'separator' },
      { label: 'Manage Remotes…', icon: <Network size={14} />, onClick: () => s.openModal({ kind: 'remotes', repo }) },
      { label: 'Author Identity…', icon: <UserRound size={14} />, onClick: () => s.openModal({ kind: 'identity', repo }) },
      { label: isMac ? 'Reveal in Finder' : 'Show in Folder', icon: <FolderOpen size={14} />, shortcut: shortcutOf('open-in-finder'), onClick: () => git.showInFolder(repo) },
      { label: 'Open in Editor', icon: <Code size={14} />, onClick: () => git.openInEditor(repo) },
      { label: 'Refresh', icon: <RefreshCw size={14} />, shortcut: shortcutOf('refresh'), onClick: () => s.refresh(repo) }
    )
    showMenuBelow(el, items)
  }

  const act = primaryAction({
    branch: cur ?? null,
    hasCommits: !!head?.sha,
    hasRemotes: !!tab.info?.remotes.length,
    canCreatePull: usePulls(() => !!cur && canCreatePull(repo, cur)),
    inOperation: (tab.info?.state ?? 'none') !== 'none'
  })
  const noun = pullNounFor(repo)
  const commits = (n: number) => `${n} commit${n === 1 ? '' : 's'}`
  const PRIMARY: Record<PrimaryAction['kind'], { label: string; title: string; busy: boolean; run: () => void }> = {
    pull: { label: 'Pull', title: withShortcut(PULL_MODE_LABEL[defaultPullMode], 'pull') + ` — ${commits(behind)} behind ${cur?.upstream}`, busy: pulling || fetching, run: () => void git.pull(repo) },
    push: {
      label: 'Push',
      title: withShortcut('Push', 'push') + (act.count ? ` — ${commits(ahead)} ahead of ${cur?.upstream}` : ` — ${cur?.name} is not on the remote yet`),
      busy: pushing,
      run: () => void git.push(repo)
    },
    // Push itself asks before it replaces what is on the remote.
    'force-push': {
      label: 'Force push',
      title: withShortcut('Force push', 'push') + ` — ${cur?.name} was rewritten after it was pushed`,
      busy: pushing,
      run: () => void git.push(repo)
    },
    'create-pull': { label: `Create ${noun}`, title: `Create a ${noun} from ${cur?.name}`, busy: pushing, run: () => void startPullRequest(repo) },
    'add-remote': { label: 'Add remote', title: 'This repository has no remotes yet', busy: false, run: () => useApp.getState().openModal({ kind: 'remotes', repo }) },
    fetch: { label: 'Fetch', title: withShortcut('Fetch All', 'fetch'), busy: fetching, run: () => void git.fetchAll(repo) }
  }
  const primary = PRIMARY[act.kind]

  const openSyncMenu = (el: HTMLElement) => {
    const setDefault = (mode: PullMode) => void useApp.getState().updateSettings({ defaultPullMode: mode })
    const modes: PullMode[] = ['merge', 'ff-only', 'rebase']
    showMenuBelow(el, [
      { label: 'Fetch All', icon: <RefreshCw size={14} />, shortcut: shortcutOf('fetch'), disabled: fetching || !tab.info?.remotes.length, onClick: () => git.fetchAll(repo) },
      { type: 'separator' },
      ...modes.map<MenuItem>((m) => ({
        label: PULL_MODE_LABEL[m],
        // The default mode is what the Pull button and its shortcut run.
        shortcut: defaultPullMode === m ? (shortcutOf('pull') ?? 'default') : undefined,
        disabled: pulling,
        onClick: () => git.pull(repo, m)
      })),
      {
        label: 'Default Pull',
        submenu: modes.map<MenuItem>((m) => ({ label: PULL_MODE_LABEL[m], checked: defaultPullMode === m, onClick: () => setDefault(m) }))
      },
      { type: 'separator' },
      { label: 'Push', icon: <ArrowUpFromLine size={14} />, shortcut: shortcutOf('push'), disabled: pushing, onClick: () => git.push(repo) },
      { label: 'Force Push (with lease)…', disabled: pushing, onClick: () => git.push(repo, { force: 'with-lease' }) },
      ...(repoHosting(tab)
        ? [{ type: 'separator' } as MenuItem, { label: `Create ${PullNoun(repoHosting(tab)?.provider)}…`, icon: <GitPullRequest size={14} />, onClick: () => startPullRequest(repo) } as MenuItem]
        : [])
    ])
  }

  return (
    <div className="tb-toolbar">
      <div className="tb-toolbar-left">
        <button className="tb-dropdown" onClick={(e) => openRepoMenu(e.currentTarget)} title={repo}>
          <span className="tb-dropdown-value">
            <span className="tb-dropdown-text">{tab.name}</span>
            <ChevronDown size={13} />
          </span>
        </button>
        <span className="tb-dropdown-sep" aria-hidden="true">
          /
        </span>
        <button
          className={`tb-dropdown${branchAnchor ? ' tb-dropdown-open' : ''}`}
          onClick={(e) => setBranchAnchor(branchAnchor ? null : e.currentTarget)}
          title={branchTitle}
          aria-haspopup="dialog"
          aria-expanded={!!branchAnchor}
        >
          <span className="tb-dropdown-value">
            <BranchDot repo={tab.path} sha={head?.sha ?? null} />
            <span className={`tb-dropdown-text${head?.detached ? ' tb-detached' : ''}`}>{branchLabel}</span>
            <ChevronDown size={13} />
          </span>
        </button>
        {pull && <PullChip pr={pull} hash onClick={() => selectPull(repo, pull.number)} />}
        {branchAnchor && <BranchPicker tab={tab} anchor={branchAnchor} onClose={() => setBranchAnchor(null)} />}
        <div className={`tb-primary${act.main ? ' tb-primary-main' : ''}`}>
          <button className="tb-primary-btn" title={primary.title} aria-label={primary.title} aria-busy={primary.busy} onClick={() => !primary.busy && primary.run()}>
            {primary.busy ? <Spinner size="sm" /> : PRIMARY_ICON[act.kind]}
            <span className="tb-primary-label">{primary.label}</span>
            {act.count && <span className="tb-primary-count">{act.count}</span>}
          </button>
          <button className="tb-primary-caret" title="Fetch, pull and push" aria-label="Fetch, pull and push" onClick={(e) => openSyncMenu(e.currentTarget.parentElement ?? e.currentTarget)}>
            <ChevronDown size={13} />
          </button>
        </div>
        <ToolButton icon={<GitBranchPlus size={16} />} title={withShortcut('Create branch', 'create-branch')} onClick={() => void git.createBranch(repo)} />
        <ToolButton
          icon={<Archive size={16} />}
          title={clean ? 'No local changes to stash' : withShortcut('Stash changes', 'stash')}
          busy={stashing}
          disabled={clean}
          onClick={() => !stashing && void git.stash(repo)}
        />
        {stashCount > 0 && (
          <ToolButton
            icon={<ArchiveRestore size={16} />}
            title={withShortcut(`Pop stash@{0}${tab.refs?.stashes[0] ? ` — ${tab.refs.stashes[0].message}` : ''}`, 'pop-stash')}
            disabled={stashing}
            badge={stashCount > 1 ? badgeCount(stashCount) : undefined}
            onClick={() => void git.popStash(repo)}
          />
        )}
        {lastUndo && (
          <ToolButton
            icon={<Undo2 size={16} />}
            title={withShortcut(`Undo: ${lastUndo.label}`, 'undo')}
            onClick={() => void git.undo(repo)}
            onContextMenu={(e) => showContextMenu(e, undoMenu(repo, lastUndo.label))}
          />
        )}
        {lastRedo && <ToolButton icon={<Redo2 size={16} />} title={withShortcut(`Redo: ${lastRedo.label}`, 'redo')} onClick={() => void git.redo(repo)} />}
        <ReviewsButton repo={repo} />
      </div>

      <div className="tb-toolbar-right">
        <ViewSwitch repo={repo} />
        <ToolButton icon={<Settings size={16} />} title={withShortcut('Settings', 'settings')} onClick={() => useApp.getState().openModal({ kind: 'settings' })} />
      </div>
    </div>
  )
}
