### New
- **A new logo.** A deer whose head is a terminal's prompt, in the app, the menu bar and the website.
- **Terminal, Graph and Files** are the three views of a project. New projects open on their terminal; the ones you
  already had keep their graph.
- **Open any folder**, with or without a repository, for its terminals and files.
- **Answer an agent from the list of agents.** Its own terminal is beside the list.
- **Read and commit an agent's changes from its terminal.** It says how many files changed since you asked, and opens
  their diffs. Commit takes those files and nothing else.
- **Ask an agent about a line.** Pick it in a diff or in Files: its path and your question go into the agent's prompt,
  and you send it.
- **From one command to another** in zsh, with ⌘↑ and ⌘↓. Each says how long it took and has a button to copy its output.
- **A commit's changes under the graph.** Choose a file and go through the commits: the changes follow.
- **Your changes in one list.** Tick a file to stage it. Prefer Changes and Staged apart? Choose it in the panel's ⋯ or in
  Settings → Git. If you already use Adar, you keep your two lists.
- **Stash only what is staged**, from the same ⋯ (Git 2.35 or newer).
- **Resolve conflicts in the text itself**, with both sides called by the name of their branch.
- **Pictures** open in the Files view, which starts with the files that changed.

### Changed
- A calmer look: neutral greys, the colour of the project in front as the accent, and no status bar.
- Terminal tabs are in the toolbar, and a tab group opens from its label.
- Branches and tags go before the commit's message, and its author is a picture. Widen the column to see the names.
- Settings are four sections: General, Terminal, Git and Accounts. The options no longer there work as they did by
  default; Adar's zsh integration can still be turned off.
- The left panel folds in a narrow window.

### Fixed
- Agents started through a function or an alias of your own in zsh now tell Adar when they finish or need you.
- A branch folder shows only when it holds several branches.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.39.0-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.39.0-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.39.0-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.39.0-linux-amd64.deb` with `sudo apt install ./Adar-0.39.0-linux-amd64.deb`.

Requires Git 2.26 or newer.
