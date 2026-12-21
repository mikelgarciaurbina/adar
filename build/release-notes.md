### Fixed
- **Adar's terminals can reach devices on your local network.** macOS treats everything that runs in Adar's
  terminals, and the Git that Adar runs, as Adar when it decides which apps may connect to your local network. Adar
  never gave macOS the sentence it shows when it asks for that permission, so connecting to another computer on your
  network (an `ssh` to a machine at home or in the office, a dev server on another laptop, a NAS) could fail with
  "No route to host". Now, the first time something in Adar reaches your local network, macOS asks you and explains
  why.

### Good to know
- You can change your answer at any time in **System Settings → Privacy & Security → Local Network**.
- This affects macOS only. Nothing changes on Windows or Linux.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.35.1-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.35.1-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.35.1-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.35.1-linux-amd64.deb` with `sudo apt install ./Adar-0.35.1-linux-amd64.deb`.

Requires Git 2.26 or newer.
