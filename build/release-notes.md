### Improved
- **Changed files are easier to find your way in.** From eleven files on they are listed by folder everywhere: in Changes,
  a commit, a review and the card of what an agent changed. Until now the card and the review were always one long list.
- **You read the name first.** With a few files, each one shows its name and then its folder in grey. A folder with only
  one changed file no longer takes a line of its own.
- **The agent's card stays short.** A folder inside another one starts folded when it has more than ten files, and lights up
  when the agent changes something in it.
- **A review goes with you.** The arrow keys go through the files, the open one stays in sight, and with a filter typed the
  next file is the next one it finds.

### Fixed
- **Enter stages files in the order you see them.** With Changes and Staged in two lists by folder, it could skip one.
- **The agent's card shows sooner** when it has hundreds of files. The window could stop for seconds while it listed them.

If you had chosen **Paths** for your lists, choose it again in the **⋯** of Changes: it now counts for the review and the
card too.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.42.2-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.42.2-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.42.2-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.42.2-linux-amd64.deb` with `sudo apt install ./Adar-0.42.2-linux-amd64.deb`.

Requires Git 2.26 or newer.
