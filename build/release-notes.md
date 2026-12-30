### Adar Mobile on macOS
- **Before updating**, save any edits on your phone or tablet and update Adar Mobile too. This release changes
  how the Mac recognizes shared folders after a restart.
- **Reconnect to the same projects.** When you reopen a shared folder on the Mac, Adar restores its existing
  permissions. The updated mobile app can recover pending results and keep unsaved edits while it reconnects.
- **Follow busy terminals.** Adar sends the last lines before a session ends. If some output is missing,
  the mobile app tells you.
- **Check Git changes before they run.** The Mac rechecks the branch and commit you chose for a merge.
  You can still stop the commit that finishes a merge.

### Fixed
- Adar checks the creation time of Git metadata to distinguish a replacement repository in a shared folder.
- Cancelling a new link from one phone still works if another device has just connected.
- The toolbar keeps the count of connected devices when you switch tabs.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.43.2-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.43.2-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.43.2-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.43.2-linux-amd64.deb` with `sudo apt install ./Adar-0.43.2-linux-amd64.deb`.

Requires Git 2.26 or newer.
