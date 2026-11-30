### New
- **A reminder you can see.** Tell Claude Code in one of Adar's terminals "tomorrow morning, look at the build" and it
  sets a reminder inside that session: at its time it runs there, in the same conversation, and Adar tells you when it
  has finished as it does for a prompt of yours. That terminal now carries a clock on its tab, and its header says
  when: *tomorrow at 9:00*. The same for a task that repeats (`/loop`).
- **Adar asks before you lose it.** A reminder lives in its terminal: close it, or quit Adar, and it does not run.
  Closing the pane, the terminal tab or the project's tab, and quitting or restarting to update, now say what would be
  lost and how to have it back: resume that session (`claude --resume`) before its time.

### Changed
- *Ungroup* asks first when a program runs in the group's own terminal, as closing a tab does. It used to close that
  terminal without a word.
- The question about a reminder is asked even with *Ask before closing a terminal with a program running* turned off:
  a program is seen running, a reminder is not.

### Good to know
- Adar hears what a session has set for later from Claude Code, each time a turn ends. A session you resume shows its
  clock again once its first turn ends, and `/clear` keeps its reminders.
- Adar keeps when a reminder is due and whether it repeats. What it will ask stays with Claude Code.
- A reminder needs its terminal, Adar and the computer running at its time. What happens to one the computer slept
  through was not tried. Claude Code may run one set on the hour or the half hour up to a minute and a half early.
- What you schedule in the Claude or Codex apps is theirs: it runs there and Adar does not see it. Codex's command
  line sets no reminders.
- The clock and the questions were tried in the app with a stand-in for Claude Code, and Adar's hooks with the real
  Claude Code 2.1.332 outside it. A Claude Code that does not say what its session has set for later marks nothing.
- With no window open, quitting asks in a dialog of the system's own. That dialog was not tried in a real run.
- macOS and Linux only: on Windows Adar does not hear from Claude Code's hooks. Built and tried on macOS; on Linux
  this has only passed its automated tests so far.

### Install
**macOS** (Apple Silicon): download `Adar-0.32.0-arm64.dmg` and drag Adar to Applications. The first time, macOS asks
whether to open an app downloaded from the Internet: click **Open**.

**Windows** (64-bit): download `Adar-0.32.0-win-x64.exe` and run it. The installer is not signed yet, so SmartScreen
may say "Windows protected your PC"; click **More info**, then **Run anyway**. Needs Git for Windows (repositories
inside WSL use the git of their distribution).

**Linux** (64-bit): download `Adar-0.32.0-linux-x86_64.AppImage`, make it executable (`chmod +x`) and run it (it needs
`libfuse2`), or install `Adar-0.32.0-linux-amd64.deb` with `sudo apt install ./Adar-0.32.0-linux-amd64.deb`.

Already using Adar on a Mac? Use **Adar → Check for Updates…**. Requires Git 2.26 or newer.
