### Fixed
- **Claude Code no longer looks busy after a "No".** When you refuse a permission, its dot shows at once that it has
  stopped. Moving through its menu, or typing while the menu is open, no longer counts as an answer.
- Claude Code also shows whether it is working, waiting for you or done when you start it by its full path. Both changes
  are for macOS and Linux.

### Adar Mobile on macOS
- **Update the Mac and the phone.** The new mobile app needs this version to add a picture to an agent's message.
- **Write to an agent in its own terminal.** Tap the terminal and type. Return adds a line and **Send** sends it.
  Pictures and questions about a line go into the same message.
- **Everything the Mac tells the phone is now in English**, like the rest of Adar.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.43.3-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.43.3-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.43.3-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.43.3-linux-amd64.deb` with `sudo apt install ./Adar-0.43.3-linux-amd64.deb`.

Requires Git 2.26 or newer.
