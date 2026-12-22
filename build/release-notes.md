### New
- **Your terminals come back when Adar opens again**, after an update too: the same tabs and splits, in the same folders.
  Claude Code and Codex go back to the conversation each one was in, even with several open in the same project.
- **A new look, with your project's colour.** Give a tab or a group a colour and the whole window takes it as its accent
  while it is in front, on greys without a tint. The logo and the app icon are redrawn too.
- **Terminal, Graph and Files in one switch** on the toolbar, and a button beside it that keeps the terminal below.
- **Launchers for Gemini CLI and Grok**, next to Claude Code and Codex. Only the agents installed on your computer show.
- **One search for the whole graph**: messages, authors, commits, branches and tags from a single field.

### Changed
- A new terminal starts your shell right away, and a button turns it into an agent. The question about what to start is gone.
- ⌘F finds in what is in front of you: the terminal, the open file or the graph.
- Quitting or updating no longer asks about an agent that is waiting for you, because its conversation comes back.
- The Git console is gone. Adar's own terminals take its place.

### Fixed
- In a split, an agent's button starts it in that pane with bash, fish and other shells too, not only with zsh.

### Good to know
- **This update still closes the terminals you have open**, because the version you are leaving does not remember them.
  In the same folder, `claude --resume` and `codex resume` let you pick the conversation. From the next one on, it is
  automatic.
- Only Claude Code and Codex are started again. Any other program that was running stops, and its terminal opens with a
  new shell in its folder.
- Terminals do not come back on Windows yet.
- To turn it off, see **Settings → Terminal → Reopen terminals when Adar opens**.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.37.0-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.37.0-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.37.0-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.37.0-linux-amd64.deb` with `sudo apt install ./Adar-0.37.0-linux-amd64.deb`.

Requires Git 2.26 or newer.
