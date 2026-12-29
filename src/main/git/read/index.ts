// Read side of the backend: every AdarApi method that does not mutate a repository.

import type { GitContext } from '../context'
import type { ReadOps } from '../ops'
import type { SystemServices } from '../../system'
import { createAppOps } from './app'
import { createContentOps } from './content'
import { createDiffOps } from './diff'
import { createHistoryOps } from './history'
import { createReflogOps } from './reflog'
import { createRefsOps } from './refs'
import { createWorktreeReadOps } from './worktrees'
import { createAgentOps } from '../../system/activity'
import { createTerminalOps } from '../../terminal/ops'
import { createMarkdownOps } from '../../markdown'
import { createFileOps } from '../../files'
import { createProjectIconOps } from '../../projectIcons'
import { createRepoOps, type FolderRepoOps } from './repo'
import { createStatusOps } from './status'
import { createWorkReviewOps } from './workReview'

/**
 * Read commands run with GIT_OPTIONAL_LOCKS=0: `git status` / `git diff` would otherwise
 * opportunistically rewrite .git/index (refreshed stat data), which races with mutating
 * operations and makes the watcher report an 'index' change for a pure read — a refresh loop.
 */
function readOnlyContext(ctx: GitContext): GitContext {
  return {
    ...ctx,
    git: (repo, args, opts) => ctx.git(repo, args, { ...opts, env: { GIT_OPTIONAL_LOCKS: '0', ...opts?.env } })
  }
}

export function createReadOps(ctx: GitContext, services: SystemServices): ReadOps & FolderRepoOps {
  const rctx = readOnlyContext(ctx)
  const ops: ReadOps & FolderRepoOps = {
    ...createAppOps(ctx, services),
    ...createRepoOps(rctx, services),
    ...createHistoryOps(rctx),
    ...createRefsOps(rctx),
    ...createReflogOps(rctx),
    ...createWorktreeReadOps(rctx),
    ...createAgentOps(services),
    ...createTerminalOps(services),
    ...createMarkdownOps(ctx.platform),
    ...createFileOps(ctx),
    ...createProjectIconOps(ctx),
    ...createWorkReviewOps(rctx),
    ...createStatusOps(rctx),
    ...createDiffOps(rctx),
    ...createContentOps(rctx)
  }
  return ops
}
