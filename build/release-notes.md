### New
- **The page beside your agent**. ⌘-click an address in a terminal (Ctrl-click on Windows and Linux), such as the local
  server your agent just started, and it opens on the right, in Adar. With ⇧ too, in your browser. Pages run apart from
  everything else: they see nothing of Adar, no session is kept, and they cannot download or open windows.
- **An icon for each project and group**, beside its colour: the logo in its repository, one from a short list or your own
  SVG or PNG. Right-click its tab.
- **A font and a size for the file editor**, in Settings → Files.

### Changed
- **What an agent changed stays in sight until you commit it**. The files are on a card in the corner of its terminal, where
  you read their diffs, ask about a line and commit. It takes the place of Since you asked. Fold it to a button when it is
  in your way.
- Settings are sorted by view: General, Terminal, Graph, Files and Accounts.
- The external editor is chosen from a list. Other… takes a command, and the one you had stays.

### Fixed
- In full screen on a Mac with a notch, the tabs start at the edge.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.42.0-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.42.0-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.42.0-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.42.0-linux-amd64.deb` with `sudo apt install ./Adar-0.42.0-linux-amd64.deb`.

Requires Git 2.26 or newer.
