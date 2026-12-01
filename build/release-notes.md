### New
- **Drafts.** Press ⌘N (Ctrl+N on Windows and Linux; *File → New Draft*) in a project's tab and write: a note, the
  things left to do, a command to keep for a while. A draft is a file with no place yet. Adar keeps it as you type,
  in a folder of its own outside the repository, so it never shows among your changes and is still there when you
  open Adar again. Your drafts are listed above the file tree, each named by its first line.
- **Save a draft where it belongs.** ⌘S, or *Save…*, asks where with the system's own dialog, starting in the
  project's folder. Once saved it is a file like another: it shows in the tree and among the changes, and leaves
  the drafts.
- **New files and folders from the tree.** *New File…* and *New Folder…* are on a folder's menu, on the empty part
  of the tree and on its **+**. The name is typed where it goes, and a name with a slash (`notes/todo.md`) makes the
  folders on the way.

### Changed
- A folder with nothing in it now shows in the file tree, marked *empty*. Git lists no empty folder, so until now
  the tree did not either.
- The tree's field also finds a draft, by the words of its first line.

### Good to know
- Until now Adar wrote nothing to disk that you had not saved. That still holds for every file of yours: changes
  you have not saved stay in memory. Drafts are the exception, because keeping them is what they are for. They are
  plain text files in `~/Library/Application Support/Adar/drafts` (`%APPDATA%\Adar\drafts` on Windows,
  `~/.config/Adar/drafts` on Linux): do not put in one what you would not put in a file.
- A draft belongs to the tab it was started in (a repository, or one of its worktrees). Discarding one deletes it
  for good, and Adar asks first when it has text. One you leave without writing anything goes away by itself.
- Nothing made from the tree replaces anything: a name that is taken is refused. When you save a draft over a file
  that is there, it is the system's dialog that asks.
- Adar makes nothing inside `.git`, nor in the folders the tree does not list (an ignored one such as
  `node_modules`, another repository inside this one). Renaming, moving and deleting are still not done from the tree.
- Tried in the app on macOS by script, in both themes: across a restart, quitting right after typing, saving into
  the repository, discarding, and the names that are refused. The system's save dialog was answered by the script,
  and ⌘N and ⌘S were not pressed as real keys. On Windows and Linux this has only passed its automated tests so far.

### Install
**macOS** (Apple Silicon): download `Adar-0.33.0-arm64.dmg` and drag Adar to Applications. The first time, macOS asks
whether to open an app downloaded from the Internet: click **Open**.

**Windows** (64-bit): download `Adar-0.33.0-win-x64.exe` and run it. The installer is not signed yet, so SmartScreen
may say "Windows protected your PC"; click **More info**, then **Run anyway**. Needs Git for Windows (repositories
inside WSL use the git of their distribution).

**Linux** (64-bit): download `Adar-0.33.0-linux-x86_64.AppImage`, make it executable (`chmod +x`) and run it (it needs
`libfuse2`), or install `Adar-0.33.0-linux-amd64.deb` with `sudo apt install ./Adar-0.33.0-linux-amd64.deb`.

Already using Adar on a Mac? Use **Adar → Check for Updates…**. Requires Git 2.26 or newer.
