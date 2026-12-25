// Split of the AdarApi between the two backend modules:
//  - write/ (createWriteOps): everything that mutates a repository, plus the
//    rebase/conflict reads that belong to those flows.
//  - read side + system (createReadOps, implemented next to backend.ts): history,
//    status, diffs, content, lifecycle, settings, system integration.

import type { AdarApi } from '@shared/api'

export const WRITE_METHODS = [
  'stageFiles',
  'stageAll',
  'unstageFiles',
  'unstageAll',
  'discardFiles',
  'discardAll',
  'applyPatch',
  'commit',
  'cancelCommit',
  'addToGitignore',
  'checkout',
  'createBranch',
  'deleteBranch',
  'moveBranch',
  'addWorktree',
  'removeWorktree',
  'setWorktreeLocked',
  'pruneWorktrees',
  'renameBranch',
  'setUpstream',
  'fastForwardBranch',
  'merge',
  'rebase',
  'cherryPick',
  'revert',
  'reset',
  'continueOperation',
  'abortOperation',
  'skipOperation',
  'getRewordInfo',
  'rewordCommit',
  'getRebaseCommits',
  'getRebaseMergeCount',
  'interactiveRebase',
  'getConflictVersions',
  'resolveConflict',
  'markResolved',
  'createTag',
  'deleteTag',
  'pushTag',
  'deleteRemoteTag',
  'stashSave',
  'stashApply',
  'stashDrop',
  'fetch',
  'pull',
  'push',
  'deleteRemoteBranch',
  'addRemote',
  'removeRemote',
  'renameRemote',
  'setRemoteUrl',
  'setIdentity',
  'keepBranch',
  'updateSubmodules'
] as const satisfies readonly (keyof AdarApi)[]

export type WriteMethod = (typeof WRITE_METHODS)[number]

/** Pull requests (src/main/hosting): calls to GitHub, GitLab and Bitbucket, plus the branch for a pull request. */
export const HOSTING_METHODS = [
  'getGithubConnection',
  'connectGithub',
  'disconnectGithub',
  'startGithubSignIn',
  'checkGithubSignIn',
  'cancelGithubSignIn',
  'getAdarStar',
  'starAdar',
  'getBitbucketConnections',
  'connectBitbucket',
  'disconnectBitbucket',
  'getGitlabConnections',
  'connectGitlab',
  'disconnectGitlab',
  'getAzureConnections',
  'connectAzure',
  'disconnectAzure',
  'getPullRequests',
  'getPullRequestCommits',
  'getPullRequestMergeChecks',
  'getProtectedBranches',
  'getAuthorAvatars',
  'createPullRequest',
  'mergePullRequest',
  'pullRequestBranch',
  'getPullReview',
  'pullReviewAction',
  'preparePullReview',
  'notifyPullRequest'
] as const satisfies readonly (keyof AdarApi)[]

export type HostingMethod = (typeof HOSTING_METHODS)[number]
export type WriteOps = Pick<AdarApi, WriteMethod>
export type HostingOps = Pick<AdarApi, HostingMethod>
export type ReadOps = Omit<AdarApi, WriteMethod | HostingMethod>
