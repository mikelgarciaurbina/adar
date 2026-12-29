### Improved
- **Share several projects at once on macOS.** In **Settings → Mobile**, choose **Select all projects** or
  **By group**. New links start with nothing selected. Each project you select starts with status and history.
  Projects you open later stay private.
- **Choose what your phone or tablet can do.** Use **Read**, **Edit** and **Run & publish** for the selected
  projects. Adar asks once before enabling command execution across a selection. Use **Custom** to adjust
  individual permissions and **Review access** to check what you’re sharing before you save.

### Fixed
- Settings keeps the same width when you switch sections, including Mobile.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.43.1-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.43.1-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.43.1-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.43.1-linux-amd64.deb` with `sudo apt install ./Adar-0.43.1-linux-amd64.deb`.

Requires Git 2.26 or newer.
