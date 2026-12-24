# Adar roadmap

Where Adar is heading. Priorities can change with feedback: open an issue to discuss an item, vote with 👍 on existing
issues, or pick something up (see [CONTRIBUTING.md](CONTRIBUTING.md)). Items marked *(good first issue)* are small and
self-contained.

**Guiding principles**

- **Works with every repository.** Adar drives the user's own `git` and credentials; no accounts, no lock-in.
- **Fast on big repos.** Every feature must stay smooth with 100k+ commits and thousands of refs.
- **Safe by default.** Destructive operations are confirmed and, whenever possible, undoable.
- **Private by default.** No telemetry. Anything that talks to a third-party service is opt-in.

---

## Shipped in 0.1

Commit graph with lanes, avatars, ref labels, WIP and stash nodes · drag & drop merge/rebase/fast-forward/push ·
branches, remotes, tags, stashes and submodules panel · staging by file, hunk and line · commit/amend · unified and
split diffs, hunks or full file · file history and blame · merge-conflict tool · visual interactive rebase ·
fetch/pull/push with upstream handling · undo/redo of git actions · command palette · tabs ·
dark/light themes · credential prompts for HTTPS tokens and SSH passphrases · in-app updates from GitHub Releases ·
`adar` command-line tool (open the current repository from a terminal) · edit the message of existing commits in place ·
tab groups (a project's repositories together, reopened in one click) · the Basoa look of adargit.com in the app (night
and day themes, six lane colours, tab groups as trays) · Fetch All for a tab group · branches keep their lane colour in
the left panel · change markers on the diff's scrollbar · tabs shrink to share the bar · Windows and Linux builds
(beta since 0.6.0: x64 installer, AppImage and .deb), with the tests run on macOS, Windows and Linux · the macOS app
signed with an Apple Developer ID and notarized (since 0.6.1) · the antlers in the macOS menu bar: a panel with the
agents, the ones that need you first, and the projects with commits to push or pull · notifications when a fetch
brings new commits to the checked-out branch · a "What's new" panel with the release notes after each update · GitHub
pull requests (opt-in, signed in through the GitHub CLI or a token): on branch labels and in the left panel with their
checks and reviews, created from a branch (pushed first), checked out (forks too), merged and cleaned up · the same for
Bitbucket Cloud (API token) and Bitbucket Data Center (HTTP access token), with builds, tasks and Bitbucket's merge
strategies and merge checks · and for GitLab merge requests (gitlab.com and self-managed, personal access token), with
their pipelines, approvals and GitLab's merge status · clean up branches in bulk: local branches already in main
(squash-merged pull requests included) or gone from the remote, and merged branches on the remote, with undo ·
worktrees: a section in the left panel, new worktrees for a branch or a pull request opened as tabs in the same group,
a branch checked out in another worktree opens that worktree instead of failing, and once its pull request is merged
the worktree and its branch go in one step · any colour for a tab group (a picker or a hex value), drawn lighter in the
night theme and deeper in the day theme so its name stays readable · branches that are never cleaned up: environment
branches (`pre`, `int`, `qa`…) are listed but never ticked, *Never clean up* keeps a branch or a pattern (`env/*`) out
for good, here and on the remote, and branches protected on GitHub, GitLab or Bitbucket count too when pull requests
are on · changed images compared four ways (side by side, swipe, onion skin and difference, which paints the changed
pixels), at Fit or 1:1, with N / P going through the areas that changed · recover lost commits: what a reset, a
deleted branch, a detached HEAD or a rewrite left behind, grouped from the reflog, with a way back for each (move the
branch back, restore the branch, or a new branch), every move of HEAD or a branch in words, and a deeper search for
dropped stashes · Azure DevOps pull requests (a personal access token per organization), with their checks, votes and
branch policies · GitHub Enterprise servers, through the GitHub CLI or a token · GitLab through `glab` or the token git
already keeps for it, before asking for one · authors' pictures from GitHub, GitLab or Bitbucket when Gravatar has none ·
GitHub pull requests reviewed in Adar (GitHub Enterprise too): the files with GitHub's Viewed marks, only what changed
since your review (a rebase with the same changes or a merge of main told apart), line comments, replies and suggested
changes, approve or request changes, the conversation and the commits, with the agents that co-wrote them · an inbox of
the pull requests of every open repository (waiting for your review, the ones you follow, yours), a blue dot on what
changed since you looked, also in the left panel and on the branch where the commit you reviewed is marked, and
notifications for review requests, new commits or replies, and reviews or failed checks on yours · notifications when
an agent commits or pushes, in a repository's folder or a worktree, with which agent (Co-Authored-By trailers, the
branch prefix or the folder) · moving a whole tab group, by its label or from its menu · pull requests reviewed in Adar on GitLab, Bitbucket (Cloud and Data Center) and Azure
DevOps too, with their own reviews (GitLab's draft notes, Bitbucket Data Center's pending comments), approvals or votes,
threads to resolve, suggested changes where the service has them and Viewed marks Adar keeps where it has none; and
their activity (reviews, comments, pushes) for the inbox's blue dots and the notifications · an agent's work reviewed
before its pull request: its commits and its changes not committed against the base branch, with Viewed marks and
notes on lines copied as one message for the agent's chat, and on the next round only what changed since · on Windows,
repositories inside WSL run the distribution's own git (its SSH keys, credential helpers and hooks), opened from
**Open Repository in WSL…** or any `\\wsl.localhost\…` folder · terminals inside Adar: a project's tab shows the graph,
a terminal or both, with terminal tabs and panes split right or down, a terminal of its own for each tab group in the
folder its repositories share, launchers for Claude Code and Codex, and a dot on the tab that says whether the agent
there is working, needs you or has finished, with a notification for the last two (it takes the place of the Agents
view of 0.20), and terminal tabs that say what goes on in them: an agent with its task, the command a shell runs or
the folder it is in · terminal tabs reordered by dragging, and a pane moved by its header to a side of another one ·
files dropped on a terminal type their paths there, which is how an agent is handed a screenshot · a terminal
opens with your shell, and a button turns it into an agent found on the computer (Claude Code, Codex, Gemini CLI, Grok)
or a launcher of yours · pictures shown over their
links and opened large with ⌘-click, web pages and PDFs opened with their app · accents with a held key, as elsewhere on
the Mac · Codex's own working, waiting and finished states on the dot · new-commit notifications after a fetch for every
local branch that tracks a remote · a Markdown preview: a `.md` file read as it will look, with its outline, following
the file while an agent writes it, opened from the Finder (Open With), `adar notes.md`, ⌘-click on its path in a
terminal or Preview on a changed file's diff · an editor for the small fix: a Files view with the repository's tree
(ignored files too), the file and the changes panel, opened from Edit on a diff, a file's name in the palette, ⌘-click
on a path in a terminal (at the line written after it) or the Finder's Open With; it follows what an agent writes and
never writes over it without telling, and it is an editor, not an IDE · a clock on the terminal where Claude Code has a
reminder or a repeating task set ("tomorrow morning, look at the build"), with when, and a question before closing that
terminal or quitting loses it · drafts: a note or a file with no place yet, started with ⌘N, kept by Adar outside the
repository (never among the changes, still there when Adar is opened again) until it is saved into the project or
discarded · new files and folders made from the file tree, their name typed where they go · terminals that come back
when Adar opens again, as after an update: the same tabs and splits in their folders, with each Claude Code and Codex
in the conversation it was in · every agent running in Adar's terminals in one view, by what it needs from you, with what
each has changed since you asked · what an agent changed and is not committed yet, on a card over its terminal · a web page beside the
terminal it was printed in, with ⌘-click · an icon for each project and group · settings by view, with a font for the file editor · what is new since
your last visit, above the graph · one main button that changes with the repository, and the next steps once everything
is committed · commit and push in one click · undo for merges, rebases, pulls, cherry-picks and reverts · all the files
of a commit read one after another, generated and long ones folded · a search in the settings · Focus Mode · a terminal
first: Terminal, Graph and Files are the views of a project's tab, and any folder opens as one, with or without a
repository · an agent answered, and its changes read and committed, from its terminal, and asked about a line of them ·
from one command to another in the terminal · conflicts resolved in the text itself · a commit's changes under the
graph · pictures in the Files view · uncommitted changes in one list, or in Changes and Staged · a stash of only what
is staged · a finder for projects and groups, the project just closed opened again, and the projects by when they were
last used · the next agent that needs an answer, one key away · tabs, groups and terminal tabs that move as they are
dragged, and folders dropped on the tab bar · Adar shown or hidden from any app with one shortcut (macOS).

---

## Next (0.21 – 0.24)

### Supervise AI agents and the team
Code and commits are more and more written by AI agents. Adar is where people see what the agents did, review it,
and keep up with their colleagues' branches and pull requests.
- [ ] **AI-authored commits**: recognise `Co-Authored-By` trailers (Claude, Copilot, Codex, Cursor…) and show a badge in
      the graph and the commit details, with a human / AI filter.
- [ ] **Review a conflict resolution**: for a merge commit, show only what the resolution changed compared with git's
      own automatic merge (`git show --remerge-diff`).
- [ ] **After a force push**: compare the old and the new version of a branch an agent or a colleague rewrote
      (`git range-diff`, from the remote-tracking branch's reflog).
- [ ] **Team view** for a tab group: each repository's branch, changes and ahead/behind, colleagues' remote branches by
      author with their last activity, open pull requests, and what reached main since yesterday; batch pull.
- [ ] Notifications for every branch with an upstream (not only the checked-out one), and when a pull request is merged.
- [ ] **Blame → pull request**: from a line to the pull request that brought it in, with its conversation.

### Diffs and history
- [ ] Compare any two refs or files ("Compare with…"), and browse the repository tree at any commit.
- [ ] **Commit signing** (GPG / SSH) and "verified" badges in the graph and commit details: who, or what, made each
      commit.
- [ ] Word-wrap toggle and keyboard line cursor for line staging. *(good first issue)*
- [ ] Blame: honour `.git-blame-ignore-revs`, "blame previous revision", paging for very long file histories.

### Localization (i18n)
- [ ] Lightweight translation layer (`t()` + JSON catalogs, `Intl` for plurals, dates and numbers); a test that flags
      missing keys.
- [ ] **English, Spanish (castellano) and Basque (euskara)** as the first languages.
- [ ] Follow the macOS language by default, with a language selector in Settings.
- [ ] Per-language glossary for git terms (commit, branch, merge, rebase, stash…), which most localized tools keep
      in English or translate consistently.
- [ ] Contributor guide for adding a language through a pull request.

### Hosting integrations (opt-in)
- [ ] GitHub: sign in from the browser (device flow; built, waiting for Adar's OAuth app).

---

## Later

### Platforms
Windows and Linux builds shipped in 0.6.0 as a beta. Still to do:
- [ ] **Windows**: sign the installer (for example through SignPath's free signing for open source) so SmartScreen
  stops warning; check `.cmd` editors and the Git for Windows askpass on real machines; an arm64 build.
- [ ] **Windows**: check repositories inside WSL on real machines (opened from `\\wsl.localhost\…` or **Open Repository
  in WSL…**, git runs inside the distribution with its keys, credential helpers and hooks): speed with one `wsl.exe` per
  git command, credential prompts through interop, changes found by polling, and an `adar` command inside WSL.
- [ ] **Linux**: an `.rpm` package and arm64 builds; check file watching, askpass and terminal integration on real
  desktops (GNOME, KDE).
- [ ] **Windows and Linux**: install updates from inside the app (today **Download** opens the release page), and the
  `adar` command-line tool (macOS only for now).

### Git workflow
Less pressing now that agents make most commits, merges and stashes themselves.
- [ ] Partial stash (selected files or hunks), rename stash, compare a stash with the working tree.
- [ ] Readable output for failing hooks (pre-commit, commit-msg) instead of a raw error.
- [ ] Tags: sort by date, folder grouping, release-style annotated tag editor. *(good first issue)*
- [ ] Clone dialog options: shallow, single branch, partial clone, sparse checkout; cancel a running clone.
- [ ] Merge tool: line-level selection, optional base (ancestor) pane, syntax highlighting in the output editor.
- [ ] External diff / merge tools (VS Code, Kaleidoscope, FileMerge, Beyond Compare).

### Power features
- [ ] **Bisect UI**: mark good / bad / skip from the graph, show the remaining range.
- [ ] **Git LFS**: file status, lock/unlock, pointer-file awareness in diffs.
- [ ] Submodules: init/update per submodule, open a submodule in its own tab, show its diff as a commit range.
- [ ] Patch workflow: export (`format-patch`), apply (`am`), copy a diff as a patch.
- [ ] Multiple identities: per-folder profiles (`includeIf`), SSH key helper.

### Scale and performance
- [ ] Graph layout and log parsing in a worker, incremental layout when paging; use git's commit-graph file for 500k+ commit
      repositories.
- [ ] Watch the working tree respecting `.gitignore` (or use `core.fsmonitor`) to avoid refresh noise from build output.
- [ ] Faster status for huge monorepos (untracked cache, partial status).

### Experience
- [ ] Customizable keyboard shortcuts.
- [ ] Custom themes (theme files), font and density options, high-contrast theme.
- [ ] App menu: once the `adar` command is installed, show **Uninstall Command Line Tool…** instead of *Install…*
  (rebuild the menu after installing or uninstalling, and check at startup). Today uninstalling is only in
  Settings → Integrations and the command palette. *(good first issue)*
- [ ] Accessibility pass: screen-reader labels, full keyboard navigation, reduced motion.
- [ ] First-run tour.

### Project and quality
- [ ] DOM interaction tests (Testing Library) and end-to-end tests of the packaged app in CI, with screenshot diffs.
- [ ] Project website with screenshots, docs and a changelog.
- [ ] Extension API (custom commands, panels, hosting providers).
- [ ] Opt-in crash reports (no telemetry).

### Distribution
- [ ] Delta updates (smaller downloads).
- [ ] The updater checks that a downloaded macOS update is signed with Adar's Developer ID (the same team as the
      running app) before replacing it.
- [ ] Sign update archives with an offline maintainer key (ed25519) and verify them in the updater, on top of today's
      GitHub digest, host, bundle-identity and version checks.

---

## Known limitations in 0.1

- macOS on Apple Silicon only (no Intel builds); Windows and Linux on x64 only, in beta. The Windows installer is not
  signed yet (see *Platforms*).
- The interface is English-only (see *Localization*).
- Conflict resolution works per conflict chunk, not per line; there is no base pane.
- Line staging is mouse-only; untracked, added, deleted and binary files can only be staged whole.
- File history shows up to 2000 commits and older paths across renames are resolved best-effort.
- Clones cannot be cancelled once started.
- When macOS file events are unavailable, Adar falls back to polling: changes show up after 1–2 s instead of instantly.
- An interactive rebase started outside Adar (e.g. in a terminal) is shown as a plain "Rebase in progress".
- A stash whose base commit is not loaded in the graph appears only in the left panel.
- Paging through very long histories recomputes the whole graph layout (about 100 ms per page at 20k commits).
