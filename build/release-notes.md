### New
- **Your agents in the menu bar** (macOS). The panel lists the agents in every open project, the ones that need you first,
  and a click goes to their terminal. Below are the projects with commits to push or pull, each with its button.
- **The next agent that needs you**, with ⇧⌘J. Press it again for the one after, and once more to go back to where you were.
- **Find a project** with ⌘O: the open ones, the recent ones and your groups. ⌘O again opens the system's dialog.
- **Reopen the project you just closed**, in its place, its group and its view: ⇧⌘T on a Mac, or Reopen in the message.
- **Tabs move as you drag them**, and so do groups and terminal tabs. Esc puts them back.
- **Drop a folder on the tab bar** to open it, or on a group to add it there.

### Changed
- ⌃Tab goes through your projects by when you last used them. Hold ⌃ for the list.
- The dot on the menu bar icon now means that an agent needs you. Notifications of new commits stay as they were.
- The menu bar panel no longer has the small graph or the project switcher.
- Clone Repository, Init Repository and Open in External Terminal have no shortcut any more. They are in the menus and
  the palette.

### Fixed
- Taking the last tab out of a group from its menu asks first when a program runs in the group's terminals.
- Dates in the graph are no longer cut.
- Commit merge says how many conflicts are left.

### Install
**macOS** (Apple Silicon, macOS 13 Ventura or later) — Download `Adar-0.40.0-arm64.dmg` and drag Adar to Applications.
If you already use Adar, choose **Adar → Check for Updates…**.

**Windows** (64-bit) — Download and run `Adar-0.40.0-win-x64.exe`. The installer is unsigned and may trigger a
SmartScreen warning. Install Git for Windows for local repositories. Repositories in WSL use the distribution's Git.

**Linux** (64-bit) — Download `Adar-0.40.0-linux-x86_64.AppImage`, make it executable with `chmod +x` and run it
(requires `libfuse2`), or install `Adar-0.40.0-linux-amd64.deb` with `sudo apt install ./Adar-0.40.0-linux-amd64.deb`.

Requires Git 2.26 or newer.
