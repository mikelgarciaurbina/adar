// Opening a repository's folder or worktree on its changes or on a commit: from a commit or push notification
// (components/agents), and from the worktrees section.

import type { AgentOpen } from '@shared/agents'
import { goToCommit } from '@renderer/components/details/CommitPanel'
import { revealWorkingTree } from '@renderer/components/diff/nav'
import { AGENTS_VIEW, useApp } from '@renderer/store/appStore'
import { runLauncher } from '@renderer/components/terminal/terminalStore'
import type { Item, Turn } from '@renderer/components/agents/turn'
import { openDiff } from './git'
import { setTerminalView, viewOf } from './terminal'
import { openWorktree } from './worktrees'

const store = () => useApp.getState()

/** Switch to a worktree's tab, opening it in the group of its repository's tab when it has none; false when it could not be opened. */
export async function focusWorktree(path: string, repo?: string): Promise<boolean> {
  if (!store().tabs.some((t) => t.path === path)) {
    const from = store().tabs.find((t) => t.path === repo || t.info?.mainWorktree === repo)?.path ?? store().activePath ?? repo ?? path
    if (!(await openWorktree(from, path))) return false
  } else store().setActive(path)
  return true
}

/** Switch to a worktree's tab (see focusWorktree) on its graph, its changes or a commit. */
export async function showWorktree(path: string, repo: string, view: 'changes' | 'commit' | 'graph' = 'graph', sha?: string): Promise<void> {
  if (!(await focusWorktree(path, repo))) return
  // The graph side has to be on screen for any of these: beside the terminal when only that was showing.
  if (viewOf(path) === 'terminal') setTerminalView(path, 'both')
  if (view === 'changes') revealWorkingTree(path)
  else if (view === 'commit' && sha) goToCommit(path, sha)
  else store().setCenter(path, { kind: 'graph' })
}

export async function showActivity(turn: Turn, item: Item): Promise<void> {
  const { repo, away } = turn
  if (item.kind === 'commit') return showWorktree(repo, repo, 'commit', item.sha)
  if (item.kind === 'away') return showWorktree(away?.path ?? repo, repo, 'changes')
  if (item.kind !== 'file' && item.kind !== 'files') return showWorktree(repo, repo)
  if (item.committed) return showWorktree(repo, repo, 'commit', item.committed)
  if (item.away) return showWorktree(away?.path ?? repo, repo, 'changes')
  await showWorktree(repo, repo, 'changes')
  if (item.kind === 'files' || item.status === 'conflicted') return
  const unstaged = store().tabs.find((t) => t.path === repo)?.status?.unstaged
  openDiff(repo, { kind: unstaged?.some((f) => f.path === item.path) ? 'unstaged' : 'staged', path: item.path })
}

export function toggleAgents(): void {
  store().setGroupView(store().groupView === AGENTS_VIEW ? null : AGENTS_VIEW)
}

/** Start an agent in a project, with its terminal in front. */
export function startAgent(path: string, launcher: string): void {
  if (!store().tabs.some((t) => t.path === path)) return
  store().setActive(path)
  // Before the view shows: a view with no terminal starts a shell of its own.
  void runLauncher(path, path, launcher)
  setTerminalView(path, 'terminal')
}

/** A commit or push notification was clicked. */
export function openFromAgentNotice(open: AgentOpen): void {
  void showWorktree(open.path, open.repo, open.view, open.sha)
}
