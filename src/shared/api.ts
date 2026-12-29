// The single contract between the renderer and the backend.
// Implemented in src/main/backend.ts, exposed via Electron IPC (src/main/index.ts)
// or HTTP (src/server/devServer.ts), and consumed via src/renderer/src/api/client.ts.
//
// Conventions:
//  - `repo` is always the absolute worktree root returned by openRepo().
//  - Methods reject with a AdarError (see errors.ts) on failure.
//  - Operations that may stop on conflicts (merge, rebase, cherry-pick, revert,
//    pull, stash apply, continue) resolve with an OperationResult instead of
//    rejecting when the only problem is conflicts.
//  - `opId` (optional) lets the renderer correlate 'progress' events.

import type { AgentNotice } from './agents'
import type { TerminalAttach, TerminalImage, TerminalInfo, TerminalNotice, TerminalOpen, TerminalPut, TerminalRun } from './terminal'
import type {
  AppInfo,
  AppSettings,
  BlameLine,
  BranchCleanupInfo,
  Commit,
  CommitDetails,
  CommitPage,
  ConflictResolution,
  ConflictVersions,
  ContentRev,
  DanglingCommit,
  DiffOptions,
  DiffTarget,
  FileContent,
  FileDiff,
  FilePaths,
  ForcePushMode,
  FoundRepo,
  Identity,
  LogOptions,
  LostCommits,
  OperationResult,
  PullMode,
  RebaseTodoItem,
  RecentRepo,
  ReflogEntry,
  RefsResult,
  ReviewedPath,
  RepoInfo,
  ResetMode,
  RewordInfo,
  RewordResult,
  WorkingStatus,
  Worktree,
  HeadSnapshot
} from './types'
import type {
  AuthorAsk,
  AzureConnections,
  BitbucketConnections,
  CreatePullOptions,
  GithubAuthMethod,
  GithubConnection,
  GithubDeviceCode,
  GitlabConnections,
  MergeChecks,
  MergeMethod,
  PullCommit,
  PullRequest,
  RepoPullRequests
} from './hosting'
import type { PullNotice, PullReviewData, ReviewAction, ReviewRange, WorkReviewRange } from './review'
import type { MarkdownFile, MarkdownLink } from './markdown'
import type { DraftInfo, FileListing, FolderEntry, ImageFile, PathKind, SavedFile, TextFile, TextFileSave } from './files'

export interface AdarApi {
  // ── App / system ────────────────────────────────────────────────────────
  getAppInfo(): Promise<AppInfo>
  /** Native folder picker. Resolves null when cancelled. */
  pickDirectory(opts?: { title?: string; defaultPath?: string }): Promise<string | null>
  /**
   * Windows: the home folder of WSL's default distribution as Windows reaches it
   * (\\wsl.localhost\Ubuntu\home\me), where "Open Repository in WSL…" starts. Null elsewhere, or
   * when WSL is not installed or has no distribution.
   */
  wslHomeFolder(): Promise<string | null>
  openExternal(url: string): Promise<void>
  /** Reveal a path in Finder / Explorer. */
  showInFolder(path: string): Promise<void>
  openInTerminal(path: string): Promise<void>
  /** Open a file or folder with settings.editorCommand (or the OS default app). */
  openInEditor(path: string): Promise<void>
  getSettings(): Promise<AppSettings>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  getRecentRepos(): Promise<RecentRepo[]>
  removeRecentRepo(path: string): Promise<void>
  /** Git repositories directly inside a folder (sorted by name, at most 100), e.g. a project's api/app/landing. */
  findRepositories(path: string): Promise<FoundRepo[]>
  /** Reply to a 'credential-request' event. null cancels the git command. */
  answerCredentialRequest(id: string, value: string | null): Promise<void>

  // ── Files edited in Adar ────────────────────────────────────────────────
  /** The files of a repository's working tree, for the file tree and the palette: tracked, untracked and ignored. */
  listFiles(repo: string): Promise<FileListing>
  /** What is in a folder of the repository whose content `listFiles` does not give (an ignored one). */
  listFolder(repo: string, dir: string): Promise<FolderEntry[]>
  /**
   * A file to edit, by its full path (the desktop app only). Null when `unless` is still its version: the editor asks
   * again to notice what something else writes. With `root`, the file must be inside that repository. Rejects for a
   * link, Git's own files, and whatever is not UTF-8 text.
   */
  readTextFile(path: string, opts?: { root?: string; unless?: string }): Promise<TextFile | null>
  /** A picture to show, by its full path (the desktop app only): `root`, `unless` and what is refused as in `readTextFile`. */
  readImageFile(path: string, opts?: { root?: string; unless?: string }): Promise<ImageFile | null>
  /**
   * Write a file's text back (the desktop app only). Rejects with CONFLICT when the file is no longer the version the
   * editor started from, unless the save says to write over it.
   */
  saveTextFile(path: string, save: TextFileSave): Promise<SavedFile>
  /** What a path handed to Adar is (the desktop app only): a folder, a Markdown document, another file, or nothing. */
  pathKind(path: string): Promise<PathKind>
  /** Native picker for any file, to open it in Adar (the desktop app only). Null when cancelled. */
  pickFile(opts?: { defaultPath?: string }): Promise<string | null>
  /**
   * The system's own dialog to choose where a text is saved (the desktop app only): it starts at `defaultPath` and
   * asks itself before a file that is there is replaced. Null when cancelled.
   */
  pickSaveFile(opts?: { defaultPath?: string }): Promise<string | null>
  /**
   * Make an empty file in a repository's working tree, with the folders on the way (the desktop app only). `path` is
   * relative to the repository. Rejects when something is there already, for Git's own files and for a place a link
   * leads out of the repository to.
   */
  createFile(repo: string, path: string): Promise<void>
  /** Make a folder in a repository's working tree, with the folders on the way (the desktop app only). */
  createFolder(repo: string, path: string): Promise<void>
  /**
   * The drafts of a repository (the desktop app only): files with no place yet, kept in Adar's own folder and never
   * inside the repository, oldest first. They are read and written as any file is, by their path.
   */
  listDrafts(repo: string): Promise<DraftInfo[]>
  /** Start a draft for a repository: an empty file in Adar's folder. */
  createDraft(repo: string): Promise<DraftInfo>
  /** Delete a draft of a repository, by its path (only a draft: nothing else is ever deleted this way). */
  deleteDraft(repo: string, path: string): Promise<void>

  // ── A project's icon (the desktop app only) ─────────────────────────────
  /** The logo a project carries (a favicon, a logo.svg…), as a data: URL to offer; null when none is found. */
  findProjectLogo(repo: string): Promise<string | null>
  /** Keep a copy of that logo in Adar's folder; the name to put in the settings. */
  keepProjectLogo(repo: string): Promise<string | null>
  /** Ask for an SVG or PNG and keep a copy of it; the name to put in the settings, null when cancelled. */
  pickProjectIcon(opts?: { defaultPath?: string }): Promise<string | null>
  /** A picture kept that way, as a data: URL; null when it is gone. */
  readProjectIcon(name: string): Promise<string | null>

  // ── Markdown documents (the desktop app only) ───────────────────────────
  /**
   * A Markdown file to preview, by its full path. Null when `unless` is still its version: the preview asks again to
   * follow a file that is being written. Rejects for anything that is not a Markdown file.
   */
  readMarkdownFile(path: string, opts?: { unless?: string }): Promise<MarkdownFile | null>
  /** A picture the document at `doc` shows, by the address it gives, as a data: URL; null when there is none to show. */
  markdownImage(doc: string, src: string): Promise<string | null>
  /** Where a link of the document at `doc` leads, when it is a file or folder on this machine; null otherwise. */
  markdownLink(doc: string, href: string): Promise<MarkdownLink | null>
  /** Native file picker for a Markdown file. Resolves null when cancelled. */
  pickMarkdownFile(opts?: { defaultPath?: string }): Promise<string | null>
  /** macOS, installed app: whether Markdown files open with Adar by default; null where Adar cannot tell or change it. */
  markdownDefaultApp(): Promise<boolean | null>
  /** macOS, installed app: make Adar the app Markdown files open with (what the Finder's "Change All…" does). */
  setMarkdownDefaultApp(): Promise<void>

  // ── Repository lifecycle ────────────────────────────────────────────────
  /**
   * Resolve the worktree root for any path inside a repo, start watching it, add to recents.
   * Rejects with code UNTRUSTED_REPO (details = the offending config entries) when a repository Adar has not
   * seen before carries repo-local config that makes git run commands (core.fsmonitor, core.sshCommand,
   * credential helpers, filters, hooksPath…). Call trustRepo() after the user agrees, then openRepo() again.
   */
  openRepo(path: string): Promise<RepoInfo>
  /** Desktop app: a folder with no repository. Rejects when git has one there. */
  openFolder(path: string): Promise<RepoInfo>
  trustedRepos(): Promise<string[]>
  revokeTrust(path: string): Promise<void>
  /** Mark a repository (any path inside it) as trusted so openRepo() stops refusing it. */
  trustRepo(path: string): Promise<void>
  /** Stop watching. */
  closeRepo(repo: string): Promise<void>
  initRepo(path: string, opts?: { initialBranch?: string }): Promise<RepoInfo>
  /** Clone into parentDir/dirName (dirName defaults to the repo name from the URL). */
  cloneRepo(
    url: string,
    parentDir: string,
    opts?: { dirName?: string; depth?: number; opId?: string }
  ): Promise<RepoInfo>
  getRepoInfo(repo: string): Promise<RepoInfo>

  // ── History ─────────────────────────────────────────────────────────────
  /** Commits of all refs (excluding refs/stash) in --date-order, paginated. */
  getLog(repo: string, opts?: LogOptions): Promise<CommitPage>
  getRefs(repo: string): Promise<RefsResult>
  /**
   * Branches for "Clean up branches": every local branch and every branch of `remote`, whether it is in `base`
   * (locally or on the remote) and, for local branches whose upstream is gone, how many commits only they have.
   */
  getBranchCleanup(repo: string, opts: { base: string; remote: string | null }): Promise<BranchCleanupInfo>
  /**
   * How many commits only the local branch `name` has: in no other local branch and in no remote branch, so deleting
   * it loses them. What a delete asks about when git calls a branch not fully merged, which only says that it is
   * not in its upstream or, with none left, in HEAD.
   */
  getBranchOwnCommits(repo: string, name: string): Promise<number>
  /** Commits of the branches and HEAD that none of `tips` reached; null when no tip is left to compare with. */
  getCommitsSince(repo: string, tips: string[]): Promise<string[] | null>
  /** Moves of HEAD (ref null) or of a local branch, newest first, from its reflog. */
  getReflog(repo: string, ref: string | null): Promise<ReflogEntry[]>
  /** Commits no branch, tag or HEAD reaches any more, found in the reflogs and grouped by what left them behind. */
  getLostCommits(repo: string): Promise<LostCommits>
  /** Commits that no reflog remembers either (git fsck): dropped stashes, branches deleted without being checked out. */
  findDanglingCommits(repo: string): Promise<DanglingCommit[]>
  /** The repository's worktrees (the main one first), with their branch and changed files. */
  getWorktrees(repo: string): Promise<Worktree[]>
  /** How many commits only the detached HEAD of the worktree at `path` keeps: removing it loses them. */
  getWorktreeOwnCommits(repo: string, path: string): Promise<number>
  /**
   * Follow the folders and worktrees of these repositories (the open tabs) for commits and pushes Adar did not make;
   * they come as 'agents' events. An empty list stops.
   */
  watchAgents(repos: string[]): Promise<void>
  /** A system notification about such a commit or push; clicking it sends an 'open-agent' event. */
  notifyAgent(notice: AgentNotice): Promise<void>
  /**
   * Terminals (desktop app only, see terminal.ts). Start one in a folder, with the user's login shell or a launcher's
   * program; it runs until closed, its shell exits or Adar quits.
   */
  terminalOpen(opts: TerminalOpen): Promise<TerminalInfo>
  /** Start drawing a terminal: its output so far; what follows comes as 'terminal-data' events. */
  terminalAttach(id: string): Promise<TerminalAttach>
  /** What the user typed or pasted. */
  terminalWrite(id: string, data: string): Promise<void>
  /** One line for the prompt of the agent that runs there, never sent: nothing is typed unless it says 'put'. */
  terminalPut(id: string, text: string, paste: boolean): Promise<TerminalPut>
  /** Start a launcher at an open terminal's prompt; nothing is typed there unless it says 'runs'. */
  terminalRun(id: string, launcher: string): Promise<TerminalRun>
  /** The ids of the agents' launchers whose program is not on this computer. */
  terminalMissing(): Promise<string[]>
  terminalResize(id: string, cols: number, rows: number): Promise<void>
  /** This much output was drawn (a terminal far ahead of its window is held back). */
  terminalAck(id: string, chars: number): Promise<void>
  /** The user looked at it: "finished" and bells are news only until then. */
  terminalSeen(id: string): Promise<void>
  terminalClose(id: string): Promise<void>
  /** Every running terminal, with the program in front of each right now. */
  terminalList(): Promise<TerminalInfo[]>
  /** A system notification about a terminal; clicking it sends an 'open-terminal' event. */
  notifyTerminal(notice: TerminalNotice): Promise<void>
  /** A picture a terminal links to (full path), to show it: null when it is none, missing or too large. */
  terminalImage(path: string): Promise<TerminalImage | null>
  /** Open a file a terminal links to with its own app: a picture, a web page or a PDF (never a program or a script). */
  terminalOpenFile(path: string): Promise<void>
  /**
   * A worktree's work as one comparison with its base branch: its branch's own commits and its changes not committed
   * (a snapshot tree; the worktree's index, HEAD and branches are left as they are), and how it moved on since the
   * version last reviewed.
   */
  prepareWorkReview(repo: string, opts?: { since?: { head: string; tip: string } | null }): Promise<WorkReviewRange>
  getCommitDetails(repo: string, sha: string): Promise<CommitDetails>
  /** Files changed between two revisions (from..to). */
  getCompareFiles(repo: string, from: string, to: string): Promise<CommitDetails['files']>
  /** History of one file, following renames. */
  getFileHistory(repo: string, path: string, opts?: { maxCount?: number }): Promise<Commit[]>
  getFilePaths(repo: string, path: string, opts?: { maxCount?: number }): Promise<FilePaths>
  getBlame(repo: string, path: string, rev?: string): Promise<BlameLine[]>
  getFileContent(repo: string, path: string, rev: ContentRev): Promise<FileContent>

  // ── Working tree & index ────────────────────────────────────────────────
  getStatus(repo: string): Promise<WorkingStatus>
  /** When each file was last written (ms), by path; without the ones that are not there. */
  getFileTimes(repo: string, paths: string[]): Promise<Record<string, number>>
  getDiff(repo: string, target: DiffTarget, opts?: DiffOptions): Promise<FileDiff>
  stageFiles(repo: string, paths: string[]): Promise<void>
  stageAll(repo: string): Promise<void>
  unstageFiles(repo: string, paths: string[]): Promise<void>
  unstageAll(repo: string): Promise<void>
  /** Revert working-tree changes for these paths; untracked files are deleted. */
  discardFiles(repo: string, paths: string[]): Promise<void>
  /** Revert ALL unstaged changes and delete untracked files (index is kept). */
  discardAll(repo: string): Promise<void>
  /** git apply [--cached] [--reverse] with the given unified-diff patch (stdin). */
  applyPatch(repo: string, patch: string, opts?: { cached?: boolean; reverse?: boolean }): Promise<void>
  /** Returns the new commit sha. `paths`: these files as they are on disk and nothing else, whatever is staged. */
  commit(
    repo: string,
    opts: { message: string; amend?: boolean; allowEmpty?: boolean; noVerify?: boolean; signoff?: boolean; expect?: HeadSnapshot; paths?: string[]; reviewed?: ReviewedPath[] }
  ): Promise<string>
  /** Stop the commit that is being made (or a merge's), with its hooks: it ends as CANCELLED. False when there is none. */
  cancelCommit(repo: string): Promise<boolean>
  /** Full message of HEAD (for amend prefill); '' on unborn branch. */
  getHeadMessage(repo: string): Promise<string>
  /** Prepared message of an in-progress merge/cherry-pick/revert (.git/MERGE_MSG, comments stripped); '' when none. */
  getMergeMessage(repo: string): Promise<string>
  /** Append a pattern to .gitignore (creating it if needed). */
  addToGitignore(repo: string, pattern: string): Promise<void>

  // ── Branches & HEAD ─────────────────────────────────────────────────────
  /**
   * Checkout a branch, tag, or sha. When `ref` is a remote branch ("origin/x") and no
   * local branch exists, a local tracking branch is created automatically.
   */
  checkout(repo: string, ref: string, opts?: { force?: boolean }): Promise<void>
  createBranch(repo: string, name: string, startPoint?: string, opts?: { checkout?: boolean }): Promise<void>
  /** `expect`: refuse (HEAD_MOVED) unless the branch is still at that commit. */
  deleteBranch(repo: string, name: string, opts?: { force?: boolean; expect?: string }): Promise<void>
  /** Point a branch that is not checked out at `to`, if it still points at `from` (undo, recovering lost commits). */
  moveBranch(repo: string, branch: string, to: string, from: string): Promise<void>
  /**
   * Add a worktree at `path` (absolute, not existing yet) with `branch` checked out; with `from`, `branch` is created
   * there first (tracking `from` with `track`). Resolves to the worktree's real path.
   */
  addWorktree(repo: string, opts: { path: string; branch: string; from?: string; track?: boolean }): Promise<string>
  /** Remove a linked worktree (its folder); refused with DIRTY_WORKTREE when it has changes, unless forced. */
  removeWorktree(repo: string, worktree: string, opts?: { force?: boolean }): Promise<void>
  setWorktreeLocked(repo: string, worktree: string, locked: boolean): Promise<void>
  /** Forget the worktrees whose folder is gone. */
  pruneWorktrees(repo: string): Promise<void>
  renameBranch(repo: string, oldName: string, newName: string): Promise<void>
  /** upstream like "origin/main"; null unsets. */
  setUpstream(repo: string, branch: string, upstream: string | null): Promise<void>
  /** Fast-forward a local branch that is NOT checked out to `to` (fails if not a fast-forward). */
  fastForwardBranch(repo: string, branch: string, to: string): Promise<void>
  merge(
    repo: string,
    ref: string,
    opts?: { noFf?: boolean; ffOnly?: boolean; squash?: boolean; message?: string }
  ): Promise<OperationResult>
  rebase(repo: string, onto: string): Promise<OperationResult>
  cherryPick(repo: string, shas: string[], opts?: { noCommit?: boolean; selectionOrder?: boolean; mainline?: number }): Promise<OperationResult>
  revert(repo: string, sha: string, opts?: { noCommit?: boolean; mainline?: number }): Promise<OperationResult>
  /** `expect`: refuse (HEAD_MOVED) unless HEAD is there when the reset runs, after whatever was waiting before it. */
  reset(repo: string, target: string, mode: ResetMode, expect?: HeadSnapshot): Promise<void>
  /** Continue the in-progress merge/rebase/cherry-pick/revert. */
  continueOperation(repo: string, opts?: { message?: string }): Promise<OperationResult>
  abortOperation(repo: string): Promise<void>
  skipOperation(repo: string): Promise<OperationResult>

  // ── Interactive rebase ──────────────────────────────────────────────────
  /** Can this commit's message be edited in place? Also lists the branches and tags that already contain it. */
  getRewordInfo(repo: string, sha: string): Promise<RewordInfo>
  /**
   * Change the message of a commit on the checked-out branch (HEAD or older). The commit and those after it
   * are recreated with the same trees, authors and merges, and HEAD moves once: the index, the working tree
   * and untracked or ignored files are never touched. Runs the commit-msg hook (git >= 2.36).
   */
  rewordCommit(repo: string, sha: string, message: string): Promise<RewordResult>
  /** Commits in base..HEAD, OLDEST first (the order of a rebase todo list). */
  getRebaseCommits(repo: string, base: string): Promise<Commit[]>
  /** Number of merge commits in base..HEAD: an interactive rebase would flatten them (and drop merge-only changes). */
  getRebaseMergeCount(repo: string, base: string): Promise<number>
  /**
   * Runs `git rebase -i base` non-interactively with the given todo list. Refuses (INVALID_ARGUMENT) when the
   * range contains merge commits unless opts.flattenMerges is true.
   */
  interactiveRebase(repo: string, base: string, todo: RebaseTodoItem[], opts?: { flattenMerges?: boolean }): Promise<OperationResult>

  // ── Conflicts ───────────────────────────────────────────────────────────
  getConflictVersions(repo: string, path: string): Promise<ConflictVersions>
  /** Write the resolution and stage the file. */
  resolveConflict(repo: string, path: string, resolution: ConflictResolution): Promise<void>
  /** Stage files as resolved as-is. */
  markResolved(repo: string, paths: string[]): Promise<void>

  // ── Tags ────────────────────────────────────────────────────────────────
  /** Lightweight tag unless message is given (annotated). */
  createTag(repo: string, name: string, sha: string, opts?: { message?: string }): Promise<void>
  deleteTag(repo: string, name: string, expected?: string): Promise<void>
  pushTag(repo: string, remote: string, name: string, expected?: string): Promise<void>
  deleteRemoteTag(repo: string, remote: string, name: string, expected?: string): Promise<void>

  // ── Stash ───────────────────────────────────────────────────────────────
  stashSave(
    repo: string,
    opts?: { message?: string; includeUntracked?: boolean; keepIndex?: boolean; paths?: string[]; staged?: boolean }
  ): Promise<string>
  /** Apply (or pop) stash@{index}, or the one whose commit is `sha`, wherever it is by now. */
  stashApply(repo: string, index: number, opts?: { pop?: boolean; restoreIndex?: boolean; sha?: string }): Promise<OperationResult>
  stashDrop(repo: string, index: number, sha?: string): Promise<void>
  /** Files of a stash, including untracked files stored in its third parent. */
  getStashDetails(repo: string, index: number, sha?: string): Promise<CommitDetails>

  // ── Remotes ─────────────────────────────────────────────────────────────
  /** `background`: nobody asked for it, so it fails instead of asking for a password. */
  fetch(repo: string, opts?: { remote?: string; all?: boolean; prune?: boolean; opId?: string; background?: boolean }): Promise<void>
  /** Pull the current branch from its upstream. */
  pull(repo: string, opts?: { mode?: PullMode; opId?: string }): Promise<OperationResult>
  /**
   * Push `branch` (default: current) to `remote` (default: upstream remote or "origin").
   * setUpstream adds -u. Rejects with code 'GIT_FAILED' and a "rejected" stderr when non-fast-forward.
   */
  push(
    repo: string,
    opts?: {
      remote?: string
      branch?: string
      remoteBranch?: string
      setUpstream?: boolean
      force?: ForcePushMode
      /** An explicit force-with-lease from a reviewed remote-tracking ref. */
      expectedRemote?: string
      /** Push this object exactly, even if another tool moves the branch during the network operation. */
      expectedSource?: string
      tags?: boolean
      opId?: string
    }
  ): Promise<void>
  /** `expect`: refuse (HEAD_MOVED) unless the remote still has it at that commit. */
  deleteRemoteBranch(repo: string, remote: string, branch: string, opts?: { expect?: string }): Promise<void>
  addRemote(repo: string, name: string, url: string): Promise<void>
  removeRemote(repo: string, name: string): Promise<void>
  renameRemote(repo: string, oldName: string, newName: string): Promise<void>
  setRemoteUrl(repo: string, name: string, url: string): Promise<void>

  // ── Config / identity ───────────────────────────────────────────────────
  /** Effective user.name/email for repo (or global when repo is null). */
  getIdentity(repo: string | null): Promise<Identity>
  /**
   * Set user.name/email locally for repo, or globally when repo is null or scope is 'global' (the global
   * config of the git that runs repo: a repository inside WSL has the distribution's own).
   */
  setIdentity(repo: string | null, name: string, email: string, scope?: 'local' | 'global'): Promise<void>
  /**
   * Keep a branch name or pattern ("env/*") out of Clean up branches, here and on the remote, or stop keeping it.
   * Saved in the repository's own git config (adar.keepBranch, shared by its worktrees); RepoInfo.keptBranches lists them.
   */
  keepBranch(repo: string, name: string, keep: boolean): Promise<void>

  // ── Submodules ──────────────────────────────────────────────────────────
  updateSubmodules(repo: string, opts?: { init?: boolean; recursive?: boolean }): Promise<void>

  // ── Pull requests (opt-in, see hosting.ts): GitHub, GitLab, Bitbucket Cloud and Data Center ──
  /**
   * How Adar signs in to GitHub and its GitHub Enterprise servers. Talks to GitHub only when pull requests are on; asks
   * gh whether it is signed in only with detectGh (the sign-in dialog; for `server`'s host when given) or when gh is the sign-in.
   */
  getGithubConnection(opts?: { detectGh?: boolean; server?: string }): Promise<GithubConnection>
  /**
   * Turn pull requests on with gh's sign-in or a personal access token (checked first, then kept encrypted): for
   * github.com, or for a GitHub Enterprise server (its address, and the host of the remote that asked).
   */
  connectGithub(method: GithubAuthMethod, token?: string, server?: { url: string; remoteHost?: string }): Promise<GithubConnection>
  /** Turn pull requests off (for github.com, or a GitHub Enterprise server) and forget a stored token. */
  disconnectGithub(server?: string): Promise<GithubConnection>
  /**
   * Authors' pictures from the provider of a repository whose pull requests are on (GitHub, GitLab, Bitbucket), as
   * data: URLs by lower-case email; authors it has none for are left out. Nothing is asked while pull requests are off.
   */
  getAuthorAvatars(repo: string, authors: AuthorAsk[]): Promise<Record<string, string>>
  /** Sign in to github.com from the browser: a code to type on GitHub's page (OAuth device flow). */
  startGithubSignIn(): Promise<GithubDeviceCode>
  /**
   * Whether the code was entered and approved: the connection once it was (pull requests are then on, the token kept
   * encrypted), null while it is still waiting. Asking more often than GitHub allows just answers null.
   */
  checkGithubSignIn(id: string): Promise<GithubConnection | null>
  cancelGithubSignIn(id: string): Promise<void>
  /**
   * Whether the github.com sign-in has starred Adar's own repository: null while GitHub pull requests are off or when
   * GitHub would not say. Asked by the one-time star prompt and by About, never on a timer.
   */
  getAdarStar(): Promise<boolean | null>
  /**
   * Star Adar's own repository with the github.com sign-in, after the user clicked to. False when it could not be done
   * from Adar (pull requests off, a token without that permission, GitHub out of reach): the page is opened instead.
   */
  starAdar(): Promise<boolean>
  /** Bitbucket Cloud and the Bitbucket Data Center servers pull requests are on for, and who is signed in to each. */
  getBitbucketConnections(): Promise<BitbucketConnections>
  /**
   * Turn Bitbucket pull requests on: Cloud with the Atlassian account email and an API token, or a Data Center server
   * (its web address, the host of the remote that asked) with an HTTP access token. Checked first, then kept encrypted.
   */
  connectBitbucket(
    opts: { kind: 'cloud'; email: string; token: string } | { kind: 'server'; url: string; token: string; remoteHost?: string }
  ): Promise<BitbucketConnections>
  disconnectBitbucket(target: { kind: 'cloud' } | { kind: 'server'; url: string }): Promise<BitbucketConnections>
  /**
   * The GitLab instances merge requests are on for (gitlab.com included), and who is signed in to each; with `detect`
   * (a server's address, from the sign-in dialog), whether glab or git's credential helper has a token for it.
   */
  getGitlabConnections(opts?: { detect?: string }): Promise<GitlabConnections>
  /**
   * Turn GitLab merge requests on for an instance (its web address, the host of the remote that asked): with a
   * personal access token (checked first, then kept encrypted), or with glab's sign-in or the token git's credential
   * helper keeps for it (asked for each time, never stored).
   */
  connectGitlab(opts: { url: string; method?: 'token' | 'glab' | 'git'; token?: string; remoteHost?: string }): Promise<GitlabConnections>
  disconnectGitlab(url: string): Promise<GitlabConnections>
  /** The Azure DevOps organizations pull requests are on for, and who is signed in to each. */
  getAzureConnections(): Promise<AzureConnections>
  /** Turn Azure DevOps pull requests on for an organization (https://dev.azure.com/<org>) with a personal access token: checked, then kept encrypted. */
  connectAzure(opts: { url: string; token: string }): Promise<AzureConnections>
  disconnectAzure(url: string): Promise<AzureConnections>
  /** Pull requests of the repository's remote; null when it has no supported one or pull requests are off for it. */
  getPullRequests(repo: string): Promise<RepoPullRequests | null>
  /** A pull request's commits as the provider has them (at most 100, newest first). */
  getPullRequestCommits(repo: string, number: number): Promise<PullCommit[]>
  /** What would stop a merge now, when the provider says it (Bitbucket Data Center, GitLab); null otherwise. */
  getPullRequestMergeChecks(repo: string, number: number): Promise<MergeChecks | null>
  /**
   * Names and patterns ("release/*") of the branches the repository's service protects, for Clean up branches;
   * null when it would not say to this sign-in (Bitbucket tells only repository admins). Refused when pull requests are off.
   */
  getProtectedBranches(repo: string): Promise<string[] | null>
  /** Open a pull request on the repository's remote (the head branch must be pushed there already). */
  createPullRequest(repo: string, opts: CreatePullOptions): Promise<PullRequest>
  /** Merge a pull request on its provider; refused when its head is no longer `headSha` (full or abbreviated). */
  mergePullRequest(repo: string, number: number, opts: { method: MergeMethod; headSha: string }): Promise<void>
  /**
   * Make the local branch for a pull request, without checking it out: its own branch tracking the remote,
   * or pr/<number> (GitLab: mr/<number>) for one from a fork (created or fast-forwarded). Resolves to the branch name.
   */
  pullRequestBranch(repo: string, number: number): Promise<string>
  /** What the review view shows of a pull request: Viewed marks, line comment threads, reviews, the conversation (GitHub). */
  getPullReview(repo: string, number: number): Promise<PullReviewData>
  /** Comment, reply, resolve a thread, mark a file viewed or submit a review on the pull request's service. */
  pullReviewAction(repo: string, number: number, action: ReviewAction): Promise<void>
  /**
   * Make sure the repository has the pull request's commits (fetching them if needed, without creating branches) and
   * say where its changes start (`baseSha`: the base branch's last commit on the service, fetched when missing);
   * with `since` (the commit last reviewed), how the pull request moved on from it.
   */
  preparePullReview(repo: string, number: number, opts: { head: string; baseRef: string; baseSha?: string | null; since?: string | null }): Promise<ReviewRange>
  /** A system notification about a pull request; clicking it opens the pull request in Adar (an 'open-pull' event). */
  notifyPullRequest(repo: string, notice: PullNotice): Promise<void>
}

export type AdarApiMethod = keyof AdarApi

/** Runtime list of callable methods — the IPC/HTTP layers reject anything else. */
export const API_METHODS = [
  'getAppInfo',
  'pickDirectory',
  'wslHomeFolder',
  'openExternal',
  'showInFolder',
  'openInTerminal',
  'openInEditor',
  'getSettings',
  'updateSettings',
  'getRecentRepos',
  'removeRecentRepo',
  'findRepositories',
  'answerCredentialRequest',
  'listFiles',
  'listFolder',
  'readTextFile',
  'readImageFile',
  'saveTextFile',
  'pathKind',
  'pickFile',
  'pickSaveFile',
  'createFile',
  'createFolder',
  'listDrafts',
  'createDraft',
  'deleteDraft',
  'findProjectLogo',
  'keepProjectLogo',
  'pickProjectIcon',
  'readProjectIcon',
  'readMarkdownFile',
  'markdownImage',
  'markdownLink',
  'pickMarkdownFile',
  'markdownDefaultApp',
  'setMarkdownDefaultApp',
  'openRepo',
  'openFolder',
  'trustedRepos',
  'revokeTrust',
  'trustRepo',
  'closeRepo',
  'initRepo',
  'cloneRepo',
  'getRepoInfo',
  'getLog',
  'getRefs',
  'getBranchCleanup',
  'getBranchOwnCommits',
  'getCommitsSince',
  'getReflog',
  'getLostCommits',
  'findDanglingCommits',
  'getWorktrees',
  'getWorktreeOwnCommits',
  'watchAgents',
  'notifyAgent',
  'terminalOpen',
  'terminalAttach',
  'terminalWrite',
  'terminalPut',
  'terminalRun',
  'terminalMissing',
  'terminalResize',
  'terminalAck',
  'terminalSeen',
  'terminalClose',
  'terminalList',
  'terminalImage',
  'terminalOpenFile',
  'notifyTerminal',
  'prepareWorkReview',
  'getCommitDetails',
  'getCompareFiles',
  'getFileHistory',
  'getFilePaths',
  'getBlame',
  'getFileContent',
  'getStatus',
  'getFileTimes',
  'getDiff',
  'stageFiles',
  'stageAll',
  'unstageFiles',
  'unstageAll',
  'discardFiles',
  'discardAll',
  'applyPatch',
  'commit',
  'cancelCommit',
  'getHeadMessage',
  'getMergeMessage',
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
  'getStashDetails',
  'fetch',
  'pull',
  'push',
  'deleteRemoteBranch',
  'addRemote',
  'removeRemote',
  'renameRemote',
  'setRemoteUrl',
  'getIdentity',
  'setIdentity',
  'keepBranch',
  'updateSubmodules',
  'getGithubConnection',
  'connectGithub',
  'disconnectGithub',
  'startGithubSignIn',
  'checkGithubSignIn',
  'cancelGithubSignIn',
  'getAdarStar',
  'starAdar',
  'getAuthorAvatars',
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
  'createPullRequest',
  'mergePullRequest',
  'pullRequestBranch',
  'getPullReview',
  'pullReviewAction',
  'preparePullReview',
  'notifyPullRequest'
] as const satisfies readonly AdarApiMethod[]

// Compile-time check that API_METHODS lists every AdarApi method.
type _Missing = Exclude<AdarApiMethod, (typeof API_METHODS)[number]>
const _exhaustive: _Missing extends never ? true : _Missing = true
void _exhaustive

export const IPC_INVOKE_CHANNEL = 'adar:invoke'
export const IPC_EVENT_CHANNEL = 'adar:event'

/** Envelope used over IPC/HTTP so structured errors survive serialisation. */
export type InvokeResponse<T = unknown> =
  | { ok: true; value: T }
  | { ok: false; error: import('./types').AdarErrorPayload }
