// What to do next in a repository (lib/nextSteps.ts) with how to do it: the right panel's clear ending and the palette.

import { ArrowDownToLine, ArrowUpFromLine, Check, FileWarning, GitPullRequest, Inbox, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { buildInboxNow } from '@renderer/components/pulls/InboxView'
import { needsYou } from '@renderer/components/pulls/inbox'
import { canCreatePull, pullNounFor } from '@renderer/components/pulls/pullStore'
import { nextSteps, type Situation, type Step, type StepKind } from '@renderer/lib/nextSteps'
import { currentBranch } from '@renderer/lib/refs'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { openBranchCleanup, useSafeToDelete } from './cleanup'
import * as git from './git'
import { startPullRequest } from './pulls'
import { openInbox } from './review'

export const STEP_ICON: Record<StepKind, ReactNode> = {
  resolve: <FileWarning size={14} />,
  commit: <Check size={14} />,
  pull: <ArrowDownToLine size={14} />,
  push: <ArrowUpFromLine size={14} />,
  'create-pull': <GitPullRequest size={14} />,
  review: <Inbox size={14} />,
  'clean-up': <Trash2 size={14} />
}

export function situationOf(tab: RepoTab): Situation | null {
  if (!tab.refs) return null
  const repo = tab.path
  const branch = currentBranch(tab.refs) ?? null
  const st = tab.status
  const conflicts = new Set(st?.conflicted.map((c) => c.path))
  return {
    branch,
    hasCommits: !!tab.refs.head.sha,
    hasRemotes: !!tab.info?.remotes.length,
    canCreatePull: !!branch && canCreatePull(repo, branch),
    inOperation: (tab.info?.state ?? 'none') !== 'none',
    noun: pullNounFor(repo),
    staged: st?.staged.filter((f) => !conflicts.has(f.path)).length ?? 0,
    unstaged: st?.unstaged.filter((f) => !conflicts.has(f.path)).length ?? 0,
    conflicted: conflicts.size,
    cleanable: tab.lastFetch ? (useSafeToDelete.getState().safe[repo]?.length ?? 0) : 0,
    waiting: needsYou(buildInboxNow())
  }
}

export function stepsFor(tab: RepoTab): Step[] {
  const s = situationOf(tab)
  return s ? nextSteps(s) : []
}

export function runStep(repo: string, kind: StepKind): void {
  const store = useApp.getState()
  switch (kind) {
    case 'resolve': {
      const first = store.tabs.find((t) => t.path === repo)?.status?.conflicted[0]
      store.select(repo, { kind: 'wip' })
      if (first) git.openConflict(repo, first.path)
      return
    }
    case 'commit':
      git.focusCommit(repo)
      return
    case 'pull':
      return void git.pull(repo)
    case 'push':
      return void git.push(repo)
    case 'create-pull':
      return void startPullRequest(repo)
    case 'review':
      return openInbox()
    case 'clean-up':
      return void openBranchCleanup(repo)
  }
}
