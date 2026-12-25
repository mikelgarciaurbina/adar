### Fixed
- **Pushing and pulling no longer turn the window black.** While either showed its progress, the whole window could go. If
  a part of the window ever fails, the rest now stays, and your terminals keep running.
- **A branch you start from `origin/main` is pushed as itself.** Its commits used to go straight to `main`. When a branch
  already tracks a main branch of another name, whatever your team calls it, Push asks where they should go.
- **What you did not mean to lose stays.** Apply, Pop and Delete act on the stash you chose, even if the list changed
  meanwhile. Removing a branch or a worktree asks first when it has commits that are nowhere else. Closing the window
  asks about text that was not saved.
- **Slow Git work is no longer cut short.** A commit whose hooks take more than two minutes finishes, and one that never
  ends can be stopped with **Cancel commit**, which keeps your changes and your message. A remote that does not answer no
  longer holds up your commits while you pull.
- **The automatic fetch asks for no passwords.** When it is not let in, the toolbar says **Fetch needs you**: click it to
  fetch and sign in.
- **Terminals**: reloading the window types nothing at your prompt, and closing a pane gives the keyboard to the one
  beside it.
- **Pull requests**: a review that failed half way repeats no comments, what you were writing is kept when you leave, and
  Adar asks before sending comments you wrote on an earlier version.
- **Files**: some Markdown documents froze Adar, and a draft that had text could be deleted as empty.
- **Updates**: a download that stops arriving says so after a minute, instead of waiting for ever.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.42.1-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.42.1-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.42.1-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.42.1-linux-amd64.deb` with `sudo apt install ./Adar-0.42.1-linux-amd64.deb`.

Requires Git 2.26 or newer.
