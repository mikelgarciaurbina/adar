### New
- **Connect to Adar on your Mac from a phone or tablet.** Open **Settings → Mobile** on macOS, connect both
  devices to Tailscale, then scan the QR code or enter the details by hand. Compare the six digits and choose
  which projects the device can see and what it can do. Access starts off. You can revoke it on the Mac at any time.
- **Take a project with you.** Follow the graph, read diffs, review pull requests and see when an agent needs
  you. With permission, you can also edit files, work with Git and type in a terminal on the Mac. Keep Adar
  running on an awake Mac. Closing the window is fine. Quitting ends the connection.

The [mobile client for iPhone, iPad and Android](https://github.com/mikelgarciaurbina/adar/tree/v0.43.0/mobile)
is available as a local build from source. This release includes the desktop installers.

### Improved
- **See when two agents touched the same files.** Their cards point out the overlap and warn you before
  committing added lines that look like keys or tokens.
- **Large graphs and file lists take less work to draw.** Adar also checks Git less often in quiet repositories.
- **Manage trusted repositories** in Settings → General. On macOS, Adar checks the publisher of an update before installing it.

### Fixed
- A commit from an agent's card checks the branch even for the first commit and stops if the files have changed
  since the check. Other staged files stay staged.
- A quiet fetch no longer hides a branch change that Git's file watcher missed.
- Adar keeps the outcome of an accepted comment or a refused sign-in when a server sends too much data.
  If GitHub's answer to a change is cut short, Adar asks you to check before trying again.
- File names stay readable in narrow lists, and long review comments keep their buttons in view.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.43.0-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.43.0-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.43.0-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.43.0-linux-amd64.deb` with `sudo apt install ./Adar-0.43.0-linux-amd64.deb`.

Requires Git 2.26 or newer.
