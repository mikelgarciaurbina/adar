### New
- **Show or hide Adar from any app** (macOS), with ⌃⌥⌘A. It comes to the front even when it is minimised, hidden or its
  window is closed. Press it in Adar and you are back in the app you were in. While Adar is open no other app gets those
  keys: turn it off in Settings → General → Shortcut from any app.

### Fixed
- Opening the menu bar panel no longer takes Adar out of the Dock and ⌘Tab or hides its menu.
- A click on Adar's Dock icon opens its window again when it was closed after using the menu bar panel.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.41.0-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.41.0-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.41.0-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.41.0-linux-amd64.deb` with `sudo apt install ./Adar-0.41.0-linux-amd64.deb`.

Requires Git 2.26 or newer.
