// Domain types shared by the main process (git backend), the dev HTTP bridge
// and the renderer. Everything here must be JSON-serialisable.

import type { WebRefusal } from './web'
import type { ProjectIcon } from './projectIcon'
import type { AgentEvent, AgentOpen } from './agents'
import type { TerminalCursor, TerminalInfo, TerminalLauncher, TerminalViewMode } from './terminal'
import { DEFAULT_TERMINAL_LAUNCHERS } from './terminal'
import type { AzureOrganization, BitbucketServer, GithubServer, GitlabServer } from './hosting'

/** Unix timestamp in seconds (as git reports it). */
export type UnixSeconds = number

export type RepoOperationState =
  | 'none'
  | 'merge'
  | 'rebase'
  | 'rebase-interactive'
  | 'cherry-pick'
  | 'revert'
  | 'bisect'
  | 'am'

export interface HeadInfo {
  /** Commit HEAD points at; null on an unborn branch (fresh repo). */
  sha: string | null
  /** Short branch name ("main") or null when detached. */
  branch: string | null
  detached: boolean
  /** True when the current branch has no commits yet. */
  unborn: boolean
}

export interface RemoteInfo {
  name: string
  fetchUrl: string
  pushUrl: string
}

export interface RepoOperation {
  what: string | null
  onto: string | null
}

export interface RepoInfo {
  /** Absolute path of the worktree root (git rev-parse --show-toplevel). */
  path: string
  /** basename(path) */
  name: string
  /** Absolute path of the .git directory. */
  gitDir: string
  isBare: boolean
  head: HeadInfo
  state: RepoOperationState
  operation?: RepoOperation
  remotes: RemoteInfo[]
  /** A linked worktree: the main worktree's root; null for the main one (or a repository without worktrees). */
  mainWorktree?: string | null
  /** Branch names and patterns ("env/*") Clean up branches never offers (git config adar.keepBranch). */
  keptBranches?: string[]
  /** Not a repository: a folder opened for its terminal and its files. */
  plain?: true
  /** Windows: a repository inside WSL, run by its distribution's git (`gitVersion`: `git version` there, '' if unknown). */
  wsl?: { distro: string; gitVersion: string }
}

/** A worktree of the repository (getWorktrees). */
export interface Worktree {
  /** Absolute path of its folder. */
  path: string
  /** Folder name. */
  name: string
  /** Checked-out branch, or null (detached HEAD, bare). */
  branch: string | null
  sha: string | null
  /** The repository's own folder (the first worktree git lists). */
  isMain: boolean
  /** The worktree the request was made from. */
  isCurrent: boolean
  detached: boolean
  /** Locked: git keeps it even when its folder is unreachable (git worktree lock). */
  locked: boolean
  /** Its folder is gone: git would forget it on prune. */
  missing: boolean
  /** Files with changes, or null when not read (missing, bare). */
  changes: number | null
  /** The first few changed files, by path. */
  changedFiles: string[]
}

/** A branch as "Clean up branches" sees it (getBranchCleanup). */
export interface CleanupBranch {
  /** Local branch name, or the branch's name on the remote ("feat/x", not "origin/feat/x"). */
  name: string
  sha: string
  /** All its commits are in the base branch (the local one or the remote's). */
  merged: boolean
  /** Local branches whose upstream is gone: commits that are in no other local or remote branch (0 otherwise). */
  unique: number
  /** Its last commit. */
  subject: string
  /** Committer date of its last commit (unix seconds). */
  date: number
}

export interface BranchCleanupInfo {
  /** The branch everything is compared with ("main"). */
  base: string
  /** The refs the base was found as ("refs/heads/main", "refs/remotes/origin/main"); empty when it exists nowhere. */
  baseRefs: string[]
  local: Array<CleanupBranch & { upstream: string | null; upstreamGone: boolean; isHead: boolean; worktree?: string | null }>
  /** Branches of `remote` (its HEAD left out). */
  remote: CleanupBranch[]
  remoteName: string | null
}

/** What a reflog entry did, from git's own words for it. */
export type ReflogKind = 'commit' | 'amend' | 'reset' | 'checkout' | 'merge' | 'rebase' | 'pull' | 'cherry-pick' | 'revert' | 'branch' | 'other'

/** One move of HEAD or of a branch, newest first (getReflog). */
export interface ReflogEntry {
  /** The commit the move led to. */
  sha: string
  /** When the move happened (unix seconds). */
  date: number
  kind: ReflogKind
  /** git's words for the move after its kind: "moving to HEAD~3", "moving from feat to main". */
  detail: string
  /** The commit's subject and author. */
  subject: string
  author: string
  /** No branch, tag or HEAD reaches the commit any more. */
  lost: boolean
}

/** A commit no branch, tag or HEAD reaches any more. */
export interface LostCommit {
  sha: string
  parents: string[]
  subject: string
  author: string
  email: string
  /** Committer date (unix seconds). */
  date: number
}

/**
 * Lost commits left behind together: by a reset, a deleted branch, work on a detached HEAD, a rewrite
 * (amend, rebase), or something else.
 */
export interface LostGroup {
  kind: 'reset' | 'deleted' | 'detached' | 'rewritten' | 'other'
  /** The branch that was reset or deleted. */
  branch: string | null
  /** When the commits were left behind (unix seconds). */
  date: number
  /** git's words for that move ("reset: moving to HEAD~3"), or '' when no reflog says. */
  move: string
  /** Where the move went. */
  to: string | null
  /** Newest first; the first is the one the branch or HEAD was on. */
  commits: LostCommit[]
  /** Days before git may forget them, or null when it never does. */
  daysLeft: number | null
  /** Reset: the branch can go back to the first commit without losing any (it is an ancestor of it). */
  canMoveBack: boolean
  /** Deleted: no branch has that name now, so it can come back as it was. */
  canRestore: boolean
}

export interface LostCommits {
  groups: LostGroup[]
  /** How long git keeps lost commits in the reflog (gc.reflogExpireUnreachable), or null: forever. */
  expireDays: number | null
}

/** A commit that no reflog remembers either (findDanglingCommits). */
export interface DanglingCommit {
  sha: string
  subject: string
  author: string
  date: number
  /** Looks like a dropped stash ("WIP on main: …"). */
  stash: boolean
}

export interface Ref {
  /** Short name: "main", "origin/main", "v1.0.0". */
  name: string
  /** Full name: "refs/heads/main", "refs/remotes/origin/main", "refs/tags/v1.0.0". */
  fullName: string
  type: 'branch' | 'remote' | 'tag'
  /** Commit the ref points at (annotated tags are peeled to their commit). */
  sha: string
  /** Branches: when their last commit was made (Unix seconds). */
  date?: number
  /** Local branches: true when it is the checked-out branch. */
  isHead?: boolean
  /** Local branches: short upstream name, e.g. "origin/main". */
  upstream?: string
  /** Local branches: upstream configured but the remote branch no longer exists. */
  upstreamGone?: boolean
  /** Local branches checked out in another worktree: that worktree's path. */
  worktree?: string
  /** Local branches: commits ahead of / behind upstream. */
  ahead?: number
  behind?: number
  /**
   * The checked-out branch, behind its upstream: everything it lacks was in it once, so it was rewritten here (an
   * amend, a rebase, a reset) and nobody else pushed. What it needs is a force push, not a pull.
   */
  rewritten?: boolean
  /** Remote branches: remote name ("origin"). */
  remote?: string
  /** Remote branches: true for "origin/HEAD" style symbolic refs. */
  isSymbolic?: boolean
  /** Symbolic remote refs: the branch they point to, e.g. "origin/main" (the remote's default branch). */
  target?: string
  /** Tags */
  annotated?: boolean
  /** Annotated tags: the tag object itself, to bring a deleted one back whole. */
  object?: string
  tagMessage?: string
}

export interface Stash {
  /** 0 for stash@{0} */
  index: number
  /** "stash@{0}" */
  ref: string
  sha: string
  /** Commit the stash was created on top of (first parent). */
  baseSha: string
  message: string
  /** Branch name parsed from "WIP on <branch>:" / "On <branch>:" when available. */
  branch?: string
  date: UnixSeconds
}

export interface Submodule {
  path: string
  url: string
  sha: string | null
  status: 'initialized' | 'uninitialized' | 'modified' | 'conflict'
}

/**
 * Another worktree whose HEAD is detached. `git log --all` walks every worktree's HEAD, so the commits
 * it is on show in the graph even when no branch holds them: the graph names it at that commit.
 */
export interface WorktreeHead {
  /** Absolute path of its folder. */
  path: string
  /** Folder name. */
  name: string
  sha: string
  /** Its folder is gone (git still keeps its HEAD until the worktree is pruned). */
  missing: boolean
}

export interface RefsResult {
  head: HeadInfo
  branches: Ref[]
  remotes: Ref[]
  tags: Ref[]
  stashes: Stash[]
  submodules: Submodule[]
  /** Other worktrees whose HEAD is detached; absent when there are none. */
  worktreeHeads?: WorktreeHead[]
}

export interface Commit {
  sha: string
  shortSha: string
  parents: string[]
  authorName: string
  authorEmail: string
  authorDate: UnixSeconds
  committerName: string
  committerEmail: string
  committerDate: UnixSeconds
  /** First line of the message. */
  subject: string
  /** Remainder of the message (may be empty). */
  body: string
}

export interface LogOptions {
  /** Default 2000. */
  maxCount?: number
  skip?: number
  /** Restrict to these revisions instead of --all. */
  revisions?: string[]
  /** Only commits touching this path (follows renames when a single file). */
  path?: string
  /** Search filter. */
  search?: CommitSearch
}

export interface CommitSearch {
  text: string
  /** all: message, author or sha; message: --grep, author: --author, sha: prefix match, content: -G (pickaxe regex), path: -- <path> */
  mode: 'all' | 'message' | 'author' | 'sha' | 'content' | 'path'
}

export interface CommitPage {
  commits: Commit[]
  /** True when more commits are available past this page. */
  hasMore: boolean
}

export type FileStatusCode =
  | 'added'
  | 'modified'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'untracked'
  | 'typechange'
  | 'conflicted'

export interface FileChange {
  /** Path relative to repo root (new path for renames). */
  path: string
  /** Previous path for renames/copies. */
  oldPath?: string
  status: FileStatusCode
  additions?: number
  deletions?: number
  binary?: boolean
}

export type ConflictKind =
  | 'both-modified'
  | 'both-added'
  | 'both-deleted'
  | 'added-by-us'
  | 'added-by-them'
  | 'deleted-by-us'
  | 'deleted-by-them'

export interface ConflictFile {
  path: string
  kind: ConflictKind
}

export interface WorkingStatus {
  staged: FileChange[]
  /** Unstaged modifications AND untracked files (status 'untracked'). */
  unstaged: FileChange[]
  conflicted: ConflictFile[]
  branch: string | null
  upstream: string | null
  ahead: number
  behind: number
}

export interface CommitDetails {
  commit: Commit
  files: FileChange[]
  additions: number
  deletions: number
}

export type DiffLineType = 'context' | 'add' | 'del'

export interface DiffLine {
  type: DiffLineType
  /** Line text WITHOUT the leading +/-/space marker and without trailing newline. */
  content: string
  oldLine: number | null
  newLine: number | null
  /** True when git printed "\ No newline at end of file" right after this line. */
  noNewline?: boolean
  /** The original line ended with "\r\n"; `content` excludes the "\r" (patch builders must re-add it). */
  crlf?: boolean
}

export interface DiffHunk {
  /** Full "@@ -a,b +c,d @@ section" header line. */
  header: string
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  lines: DiffLine[]
}

export interface FileDiff {
  path: string
  /** Digest of the full-index patch checked by the agent card, including binary object IDs. */
  reviewVersion?: string
  oldPath?: string
  status: FileStatusCode
  binary: boolean
  /** Set for common image extensions so the UI can render an image diff via getFileContent. */
  isImage: boolean
  hunks: DiffHunk[]
  oldMode?: string
  newMode?: string
  /** True when the diff was too large and hunks were omitted. */
  tooLarge?: boolean
  /** The diff text was not valid UTF-8 (legacy encodings): line-level staging is disabled to avoid corrupting bytes. */
  encodingLossy?: boolean
  additions: number
  deletions: number
}

export type DiffTarget =
  /** Working tree vs index. */
  | { kind: 'unstaged'; path: string; forCommit?: boolean }
  /** Index vs HEAD. */
  | { kind: 'staged'; path: string; forCommit?: boolean }
  /** Commit vs its first parent (or empty tree for root commits). */
  | { kind: 'commit'; sha: string; path: string; oldPath?: string }
  /** Arbitrary comparison between two revisions. */
  | { kind: 'compare'; from: string; to: string; path: string; oldPath?: string }
  /** Stash vs its base commit (untracked files included). */
  | { kind: 'stash'; index: number; path: string; sha?: string }

export interface DiffOptions {
  /** Lines of context (default 3). */
  context?: number
  ignoreWhitespace?: boolean
}

export interface ReviewedPath {
  path: string
  staged: boolean
  version: string
}

/** Revision selector for getFileContent: a commit-ish, the index, or the working tree. */
export type ContentRev = string | 'INDEX' | 'WORKTREE'

export interface FileContent {
  path: string
  rev: ContentRev
  exists: boolean
  binary: boolean
  /** UTF-8 text when !binary. */
  text?: string
  /** Base64 data for binary files up to 10 MB (images). */
  base64?: string
  size: number
}

export interface BlameLine {
  lineNo: number
  content: string
  sha: string
  authorName: string
  authorEmail: string
  authorDate: UnixSeconds
  summary: string
  /** Line number in the commit that introduced it. */
  origLineNo: number
}

/** For binary conflicts (binary: true) base/ours/theirs/merged are '' when that version exists and null when absent. */
export interface ConflictVersions {
  path: string
  /** A non-default conflict-marker-size attribute for this path. */
  markerSize?: number
  /** Distinguish binary revisions even though no bytes are sent to the editor. */
  binaryVersion?: string
  kind: ConflictKind
  /** Stage 1 (common ancestor); null when absent. */
  base: string | null
  /** Stage 2 (current branch / HEAD). */
  ours: string | null
  /** Stage 3 (incoming). */
  theirs: string | null
  /** Current working-tree content (with conflict markers). */
  merged: string | null
  /** Human labels, e.g. "main" and "feature/x". */
  oursLabel: string
  theirsLabel: string
  binary: boolean
  /** Text that is not valid UTF-8 (binary is also true): only whole-side resolutions are safe. */
  nonUtf8?: boolean
  /** A side is a symbolic link (binary is also true): only whole-side resolutions are safe. */
  symlink?: boolean
}

export type ConflictResolution =
  | { kind: 'ours' }
  | { kind: 'theirs' }
  /** expected = the working-tree text the editor started from; the backend refuses if the file changed since. */
  | { kind: 'content'; content: string; expected?: string | null }
  | { kind: 'delete' }

/** Result of operations that may stop on conflicts instead of failing. */
export interface OperationResult {
  ok: boolean
  /** A direct commit or amend failed while the sequencer was paused. */
  commitRefused?: boolean
  /** Paths left in conflict (empty when ok). */
  conflicts: string[]
  /** Combined git output, useful for toasts. */
  message: string
  /** Repo operation state after the command ran. */
  state: RepoOperationState
  /** The checked-out branch went from one commit to another, and only by this operation: what can be undone. */
  moved?: { from: string; to: string; branch: string }
}

export interface HeadSnapshot {
  sha: string | null
  /** null when HEAD is detached. */
  branch: string | null
}

export type RebaseAction = 'pick' | 'reword' | 'edit' | 'squash' | 'fixup' | 'drop'

export interface RebaseTodoItem {
  action: RebaseAction
  sha: string
  subject: string
  /**
   * reword: the new full message. squash: the final message of the combined commit (when several
   * squash items of one run carry a message the last one wins; when none does, messages are combined
   * automatically). Ignored for pick/edit/fixup/drop. The todo must list EVERY commit returned by
   * getRebaseCommits (use 'drop' to remove one).
   */
  message?: string
}

/** Whether (and how) a commit's message can be edited in place (see AdarApi.rewordCommit). */
export interface RewordInfo {
  editable: boolean
  /** Why it cannot be edited (when editable is false). */
  reason: string | null
  /** The commit is HEAD. */
  isHead: boolean
  /** The full current message. */
  message: string
  /** Commits that get recreated: the edited one and every commit after it up to HEAD. */
  rewritten: number
  /** The checked-out branch (null when HEAD is detached). */
  branch: string | null
  /** The checked-out branch's upstream (e.g. origin/main) when it already contains the commit: a force push is needed. */
  upstream: string | null
  /** Other local branches containing the commit: they keep the original commits. */
  localBranches: string[]
  /** Other remote-tracking branches containing the commit (besides `upstream`): they keep the original commits. */
  remoteBranches: string[]
  /** Tags containing the commit: they keep pointing at the original commits. */
  tags: string[]
}

/** Result of rewordCommit. */
export interface RewordResult extends OperationResult {
  /** New sha of the edited commit (when ok). */
  newSha: string | null
  /** HEAD before the change (for undo). */
  previousHead: string | null
  /** The branch and where it is now. */
  head?: HeadSnapshot
}

export type PullMode = 'ff-only' | 'merge' | 'rebase'
/** keep: like hard, but keeps local changes (and refuses when one is in the way). */
export type ResetMode = 'soft' | 'mixed' | 'hard' | 'keep'
export type ForcePushMode = false | 'with-lease' | 'force'

export interface Identity {
  name: string
  email: string
  /** Where the effective value comes from. */
  scope: 'local' | 'global' | 'system' | 'none'
}

export interface RecentRepo {
  path: string
  name: string
  /** Milliseconds since epoch. */
  lastOpened: number
  /** A folder with no repository. */
  plain?: boolean
}

export type ChangesLists = 'one' | 'two'

/** Colours a tab group can take: the Basoa lanes plus bone and mist (theme tokens --group-<colour>). */
export const TAB_GROUP_COLORS = ['fern', 'moss', 'sea', 'heather', 'ember', 'sun', 'bone', 'mist'] as const
export type TabGroupColor = (typeof TAB_GROUP_COLORS)[number]
/** A colour picked by hand, as lower-case #rrggbb (each theme draws it lighter or deeper: shared/groupColor.ts). */
export type CustomGroupColor = `#${string}`
/** A tab group's colour: a Basoa one by name, or a custom one. */
export type GroupColor = TabGroupColor | CustomGroupColor

/** Group colours saved by Adar 0.4 and earlier, mapped to the closest Basoa colour. */
export const LEGACY_GROUP_COLORS: Readonly<Record<string, TabGroupColor>> = {
  grey: 'mist',
  blue: 'sea',
  red: 'ember',
  yellow: 'sun',
  green: 'fern',
  pink: 'heather',
  purple: 'heather',
  cyan: 'moss',
  orange: 'ember'
}

/** A named set of repositories shown together in the tab bar (e.g. a project's api, app and landing). */
export interface TabGroup {
  id: string
  name: string
  color: GroupColor
  /** Repository paths (as opened), in tab order. A repository belongs to one group at most; the group is
   *  kept when its tabs are closed, so the whole set can be reopened at once. */
  repos: string[]
  /** Only the group's chip (and its active tab) is shown. */
  collapsed: boolean
  /** Where the group's own terminals start; the folder its repositories share when absent. */
  folder?: string
  icon?: ProjectIcon
}

/** A Git repository found directly inside a folder (see AdarApi.findRepositories). */
export interface FoundRepo {
  path: string
  name: string
}

export type ThemeSetting = 'dark' | 'light' | 'system'
/** unified = one column with +/- lines; split = old and new side by side. */
export type DiffViewMode = 'unified' | 'split'
/** How a changed image is compared: next to each other, cut by a line, faded one into the other, or only what changed. */
export type ImageDiffMode = 'side' | 'swipe' | 'onion' | 'difference'

export interface AppSettings {
  theme: ThemeSetting
  /** Auto-fetch interval in minutes; 0 disables. */
  autoFetchMinutes: number
  defaultPullMode: PullMode
  /** Load Gravatar avatars (needs network). Initials are used otherwise. */
  gravatar: boolean
  /** Authors' pictures from GitHub, GitLab or Bitbucket for repositories whose pull requests are on (after Gravatar). */
  providerAvatars: boolean
  diffViewMode: DiffViewMode
  /** Show the whole file instead of only the changed hunks (applies to both layouts). */
  diffFullFile: boolean
  /** The way changed images open: the one used last. */
  imageDiffMode: ImageDiffMode
  /** Image comparison leaves out anti-aliased edges (they differ between machines). */
  imageDiffIgnoreAntialiasing: boolean
  diffIgnoreWhitespace: boolean
  diffContextLines: number
  /** UI zoom factor (1 = 100%). */
  zoom: number
  /** Shell command used for "Open in editor", e.g. "code" or "cursor". Empty = system default. */
  editorCommand: string
  /** "Terminal", "iTerm", "Warp"... (Open in External Terminal). */
  terminalApp: string
  /** Terminals inside Adar: the programs a new terminal can start with, besides the shell. */
  terminalLaunchers: TerminalLauncher[]
  /** The agents whose launcher was offered once: one removed by the user is not added again. */
  terminalAgentsOffered: string[]
  /** The file editor's font; '' is Geist Mono. */
  editorFontFamily: string
  editorFontSize: number
  /** The terminals' font; '' is Geist Mono, the bundled one. */
  terminalFontFamily: string
  terminalFontSize: number
  terminalCursor: TerminalCursor
  /** macOS: Option sends Meta (Alt) instead of typing its characters. */
  terminalOptionAsMeta: boolean
  /** macOS: holding a letter offers its accents, as in the Mac's text fields (while the Mac's own is on); off, it repeats. */
  terminalPressAndHold: boolean
  terminalCopyOnSelect: boolean
  /** Start zsh with Adar's own start-up files after the user's (src/main/terminal/shell.ts); off, zsh starts as in any other terminal. */
  terminalShellIntegration: boolean
  /** Ask before closing a terminal with a program running in it. */
  terminalConfirmClose: boolean
  /** What changes in the repository while an agent works, over its terminal. */
  terminalActivity: boolean
  /** Open the terminals there were when Adar starts, with Claude Code and Codex back in their conversations; see src/main/terminal/reopen.ts. */
  terminalReopen: boolean
  /** Height of the terminal docked under the graph (the "Both" view). */
  terminalDockHeight: number
  terminalViews: Record<string, TerminalViewMode>
  /** A notification when an agent in a terminal asks something or waits for an answer. */
  notifyTerminalNeedsYou: boolean
  /** A notification when an agent in a terminal ends its turn. */
  notifyTerminalFinished: boolean
  /** Repos open as tabs, restored on launch. */
  openTabs: string[]
  activeTab: string | null
  /** Tab groups, also when none of their tabs is open. */
  tabGroups: TabGroup[]
  /** Colours of single tabs (repository path → colour); inside a group the group's colour is drawn instead. */
  tabColors: Record<string, GroupColor>
  /** Icons of single projects (repository path → icon), in a group or not. */
  tabIcons: Record<string, ProjectIcon>
  /** The accent where no project's or group's own colour is in front. */
  accentColor: GroupColor
  /** Custom group colours picked lately, newest first (the colour picker's Recent row). */
  recentGroupColors: CustomGroupColor[]
  /** Folders whose "group these repositories?" suggestion the user turned off. */
  groupSuggestionsDismissed: string[]
  leftPanelWidth: number
  filesPanel: boolean
  /** The changes in one list with a box for each file, or in two: Changes and Staged. */
  changesLists: ChangesLists
  rightPanelWidth: number
  /** Show remote branches in the graph. */
  graphShowRemotes: boolean
  graphShowTags: boolean
  graphShowStashes: boolean
  /** Column visibility in the graph (`hash` is the SHA: `sha`, on by default until 0.37, is no longer read). */
  graphColumns: { author: boolean; date: boolean; hash: boolean }
  /** Check GitHub Releases for new Adar versions in the background. */
  checkForUpdates: boolean
  /** macOS: the icon in the menu bar, with a panel for the agents and the projects to push or pull. */
  menuBarIcon: boolean
  /** macOS: a shortcut that shows Adar from any app, and hides it from Adar. */
  globalShortcut: boolean
  /** A system notification when a fetch brings new commits to the upstream of a local branch (any that tracks a remote). */
  notifyNewCommits: boolean
  /** A notification when someone asks for the user's review (or asks again). */
  notifyReviewRequests: boolean
  /** A notification when a pull request the user follows gets commits after their review or comment, or a reply. */
  notifyFollowedPulls: boolean
  /** A notification when the user's own pull request is reviewed or commented on, fails a check or can be merged. */
  notifyOwnPulls: boolean
  /** Follow the pull requests the user reviews or comments on (else only those followed with the bell). */
  followParticipated: boolean
  /** Pull requests followed with the bell ("host/owner/name#12"). */
  pullsFollowed: string[]
  /** Pull requests the user stopped following ("host/owner/name#12"). */
  pullsUnfollowed: string[]
  /** What the user last looked at in each pull request: its head then, and when ("host/owner/name#12" → mark). */
  pullsSeen: Record<string, PullSeen>
  /** A notification when a commit or a push happens that Adar did not make (an agent's, in a terminal or a worktree). */
  notifyAgentCommits: boolean
  /** Version the user chose to skip ('' = none). */
  skippedUpdateVersion: string
  /** Adar version that last ran with these settings ('' = none recorded): a newer one shows What's new once. */
  lastRunVersion: string
  /** Adar asked once for a star on GitHub (or knows it has one): it never asks again. */
  starAsked: boolean
  /** GitHub pull requests: off (''), with the GitHub CLI's sign-in ('gh') or a stored personal access token. */
  githubAuth: '' | 'gh' | 'token' | 'browser'
  /** GitHub Enterprise servers pull requests are on for (auth: the GitHub CLI's sign-in or a stored token). */
  githubServers: GithubServer[]
  /** Bitbucket Cloud pull requests: off ('') or on with an API token stored encrypted ('token'). */
  bitbucketAuth: '' | 'token'
  /** The Atlassian account email Bitbucket Cloud's API token goes with. */
  bitbucketEmail: string
  /** Bitbucket Data Center servers pull requests are on for (their HTTP access tokens are stored encrypted). */
  bitbucketServers: BitbucketServer[]
  /** GitLab instances merge requests are on for, gitlab.com included (their personal access tokens are stored encrypted). */
  gitlabServers: GitlabServer[]
  /** Azure DevOps organizations pull requests are on for (their personal access tokens are stored encrypted). */
  azureServers: AzureOrganization[]
}

/** A pull request as the user last looked at it in Adar (its review, or Mark as seen). */
export interface PullSeen {
  head: string
  /** ISO time. */
  at: string
}

/** Pull requests remembered as seen at most (the oldest are forgotten). */
export const MAX_PULLS_SEEN = 400

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  autoFetchMinutes: 5,
  defaultPullMode: 'ff-only',
  gravatar: false,
  providerAvatars: true,
  diffViewMode: 'unified',
  diffFullFile: false,
  imageDiffMode: 'side',
  imageDiffIgnoreAntialiasing: true,
  diffIgnoreWhitespace: false,
  diffContextLines: 3,
  zoom: 1,
  editorCommand: '',
  terminalApp: 'Terminal',
  terminalLaunchers: DEFAULT_TERMINAL_LAUNCHERS.map((l) => ({ ...l })),
  terminalAgentsOffered: DEFAULT_TERMINAL_LAUNCHERS.map((l) => l.id),
  editorFontFamily: '',
  editorFontSize: 13,
  terminalFontFamily: '',
  terminalFontSize: 13,
  terminalCursor: 'block',
  terminalOptionAsMeta: true,
  terminalPressAndHold: true,
  terminalCopyOnSelect: false,
  terminalShellIntegration: true,
  terminalConfirmClose: true,
  terminalActivity: true,
  terminalReopen: true,
  terminalDockHeight: 340,
  terminalViews: {},
  notifyTerminalNeedsYou: true,
  notifyTerminalFinished: true,
  openTabs: [],
  activeTab: null,
  tabGroups: [],
  tabColors: {},
  tabIcons: {},
  accentColor: 'fern',
  recentGroupColors: [],
  groupSuggestionsDismissed: [],
  leftPanelWidth: 260,
  filesPanel: false,
  changesLists: 'one',
  rightPanelWidth: 380,
  graphShowRemotes: true,
  graphShowTags: true,
  graphShowStashes: true,
  graphColumns: { author: true, date: true, hash: false },
  checkForUpdates: true,
  menuBarIcon: true,
  globalShortcut: true,
  notifyNewCommits: true,
  notifyReviewRequests: true,
  notifyFollowedPulls: true,
  notifyOwnPulls: true,
  followParticipated: true,
  pullsFollowed: [],
  pullsUnfollowed: [],
  pullsSeen: {},
  notifyAgentCommits: true,
  skippedUpdateVersion: '',
  lastRunVersion: '',
  starAsked: false,
  githubAuth: '',
  bitbucketAuth: '',
  bitbucketEmail: '',
  bitbucketServers: [],
  gitlabServers: [],
  azureServers: [],
  githubServers: []
}

export interface AppInfo {
  version: string
  platform: NodeJSPlatform
  gitVersion: string
  homeDir: string
  /** false when running in the browser dev bridge. */
  isElectron: boolean
  /** macOS: holding a letter offers its accents (the Mac's press and hold: on, unless turned off). */
  pressAndHold: boolean
}

export type NodeJSPlatform = 'darwin' | 'win32' | 'linux' | string

export interface HistoryPathEntry {
  status: FileStatusCode
  path: string
  oldPath?: string
}

export type FilePaths = Record<string, HistoryPathEntry>

/** Serialised error crossing the IPC / HTTP boundary. */
export interface AdarErrorPayload {
  message: string
  /** Machine-readable code, see AdarErrorCode. */
  code: AdarErrorCode
  /** The git command that failed (without credentials). */
  command?: string
  stderr?: string
  exitCode?: number
  /** Extra structured information, e.g. the command-running config keys for UNTRUSTED_REPO. */
  details?: string[]
}

export type AdarErrorCode =
  | 'GIT_FAILED'
  | 'NOT_A_REPO'
  | 'AUTH_FAILED'
  | 'NETWORK'
  | 'CONFLICT'
  /** The repository is no longer where the caller saw it (reset with `expect`). */
  | 'HEAD_MOVED'
  | 'DIRTY_WORKTREE'
  | 'NOT_FOUND'
  | 'INVALID_ARGUMENT'
  | 'CANCELLED'
  | 'GIT_NOT_INSTALLED'
  | 'UNTRUSTED_REPO'
  | 'UNKNOWN'

/** Events pushed from the backend to the renderer. */
export type AdarEvent =
  | { type:'mobile-tab'; id:string; path:string; mode:'inspect'|'open'|'close'; plain:boolean; expires:number; sessions:string[]; device?:string }
  | { type: 'mobile-status'; online: number; controlling: number }
  | { type: 'mobile-terminal-opened'; info: TerminalInfo }
  | { type: 'mobile-terminal-grid'; id: string; cols: number; rows: number; temporary: boolean }
  | {
      type: 'repo-changed'
      repoPath: string
      /** worktree: files changed; index: staging changed; refs: branches/tags/HEAD/stash changed. */
      scopes: Array<'worktree' | 'index' | 'refs'>
    }
  | {
      type: 'progress'
      opId: string
      repoPath?: string
      /** Latest progress line from git (e.g. "Receiving objects: 45% (450/1000)"). */
      message: string
      percent?: number
      done?: boolean
    }
  | {
      type: 'credential-request'
      id: string
      /** The prompt git/ssh printed, e.g. "Password for 'https://user@github.com':". */
      prompt: string
      kind: 'username' | 'password' | 'passphrase' | 'yesno' | 'other'
      secret: boolean
    }
  | {
      type: 'credential-expired'
      id: string
    }
  | {
      /** Native menu item clicked; command ids are listed in MENU_COMMANDS. */
      type: 'menu'
      command: MenuCommand
    }
  | {
      /** In-app updater state changed (see src/shared/update.ts). */
      type: 'update-status'
      status: import('./update').UpdateStatus
    }
  | {
      /** Open this folder in a tab (from the `adar` CLI, the Dock or a second instance). */
      type: 'open-repo-request'
      path: string
    }
  | {
      /** The main process changed settings (e.g. from the menu bar panel's menu): merge them into the UI's copy. */
      type: 'settings-changed'
      patch: Partial<AppSettings>
    }
  | {
      /** Sent to the menu bar panel each time it opens, so it reloads its project. */
      type: 'menubar-shown'
    }
  | {
      type: 'menubar-terminals'
      terminals: TerminalInfo[]
    }
  | {
      /** A pull request notification was clicked: show the pull request (its review or conversation) or the inbox. */
      type: 'open-pull'
      repo: string
      number: number
      view: 'review' | 'conversation' | 'inbox'
    }
  | {
      /** Commits and pushes Adar did not make, in the open repositories (see agents.ts). */
      type: 'agents'
      events: AgentEvent[]
    }
  | ({
      /** A commit or push notification was clicked: open that folder's tab on its changes or the commit. */
      type: 'open-agent'
    } & AgentOpen)
  | {
      /** Output of a terminal the UI is drawing (see src/shared/terminal.ts). */
      type: 'terminal-data'
      id: string
      data: string
    }
  | {
      /** A terminal changed: the program in front, its title, what its agent is doing. */
      type: 'terminal-info'
      info: TerminalInfo
    }
  | {
      /** A terminal's shell ended. */
      type: 'terminal-exit'
      id: string
      code: number
      signal: number
    }
  | {
      /** A terminal notification was clicked: show that terminal. */
      type: 'open-terminal'
      owner: string
      id: string
    }
  | WebRefusal
  | {
      type: 'window-focus'
      focused: boolean
    }
  | {
      type: 'window-fullscreen'
      fullscreen: boolean
    }

export const MENU_COMMANDS = [
  'open-repo',
  'clone-repo',
  'init-repo',
  'close-tab',
  'reopen-tab',
  'next-tab',
  'prev-tab',
  'settings',
  'command-palette',
  'search-commits',
  'fetch',
  'pull',
  'push',
  'create-branch',
  'stash',
  'pop-stash',
  'undo',
  'redo',
  'recover-lost-commits',
  'show-reflog',
  'pull-requests',
  'review-pull-request',
  'toggle-terminal',
  'view-graph',
  'view-both',
  'view-terminal',
  'terminal-new',
  'terminal-claude',
  'terminal-codex',
  'terminal-gemini',
  'terminal-grok',
  'terminal-split-right',
  'terminal-split-down',
  'terminal-zoom',
  'terminal-equalize',
  'terminal-next-pane',
  'terminal-prev-pane',
  'terminal-next-tab',
  'terminal-prev-tab',
  'terminal-find',
  'terminal-clear',
  'terminal-close',
  'refresh',
  'toggle-left-panel',
  'toggle-right-panel',
  'toggle-focus',
  'show-agents',
  'next-agent',
  'zoom-in',
  'zoom-out',
  'zoom-reset',
  'open-in-terminal',
  'open-in-finder',
  'check-for-updates',
  'install-cli',
  'uninstall-cli',
  'focus-branch-filter',
  'open-repo-wsl',
  'open-markdown',
  'stage-all',
  'commit',
  'about',
  'shortcuts',
  'view-files',
  'whats-new',
  'show-files',
  'open-file',
  'new-draft'
] as const

export type MenuCommand = (typeof MENU_COMMANDS)[number]
