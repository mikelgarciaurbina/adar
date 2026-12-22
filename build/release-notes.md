### New
- **Every agent in one place.** The robot at the top right opens all the agents running in Adar's terminals, in any
  project: who needs you, who is working and who has finished, each with what it has changed. Its number is how many
  are waiting for you.
- **Since you asked.** While an agent works, a small card over its terminal says what has changed in the project since
  you last asked it something: files, commits, a new branch, a push or another worktree.
- **Since your last visit.** Back after four hours or more, a line above the graph says what is new and which pull
  requests wait for you.
- **What to do next.** With everything committed, the right panel offers the next step, such as push, create a pull
  request or bring the base branch in. The toolbar has one main button that changes with it, and the rest are in its
  menu.
- **Commit and push** in one click, or ⌥⌘↩.
- **Undo in more places.** Merges, rebases, pulls, cherry-picks, reverts and deleted tags can be undone too, and the
  message that says something is done has an Undo button.
- **All the files of a commit, one after another.** Scroll through them, or use `[` and `]`.
- **In the editor**, marks beside the lines you changed, and **Show diff** on the open file.
- **Find a setting by typing it**, and press `?` for every keyboard shortcut.
- **Focus Mode** (⌘.) hides the side panels. ⌥⌘1, ⌥⌘2 and ⌥⌘3 show the terminal, the graph and the files.

### Changed
- A lighter look: the graph, the left panel, the tabs and the status bar show less at once.
- Your uncommitted changes say how many files they are in the graph, instead of `// WIP`.
- The commit column with SHAs is hidden by default. Turn it on from the graph's menu.
- The toolbar shows Undo only when there is something to undo, and Worktrees appears in the left panel once there is a
  second one. To make the first, right-click **Local** and choose **New worktree…**.

### Fixed
- After amending or rebasing a branch you had already pushed, the main button offers a force push, not a pull that would
  bring the old commits back.
- **Review the changes** shows all of an agent's work since you asked, not only its last commit.
- The review of a worktree no longer misses a file changed just after the worktree was made.
- Closing a diff opened from the editor takes you back to the file.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.38.0-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.38.0-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.38.0-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.38.0-linux-amd64.deb` with `sudo apt install ./Adar-0.38.0-linux-amd64.deb`.

Requires Git 2.26 or newer.
