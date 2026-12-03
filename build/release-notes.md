### Changed
- **⌘D asks what to start.** Splitting a terminal (⌘D to the right, ⌘⇧D down, the split buttons or a pane's menu)
  used to start a shell in the new pane straight away. Now the new pane offers what an empty terminal view offers:
  the shell, Claude Code, Codex and your own launchers. Nothing starts until you choose. Enter starts the shell, so
  ⌘D then Enter is still the quick way to a shell; 1–9 start an option and the arrows move between them. What you
  choose starts in the folder of the pane you split from.
- **So does ⌘T.** A new terminal tab (⌘T, *New Terminal* in the menu and the palette) offers the same choice, in the
  project's folder.
- **Changed your mind?** Esc, ⌘W or the pane's × close it without starting anything, and you are back in the
  terminal you came from.

### Good to know
- On Windows and Linux the shortcuts are Ctrl+Shift+D and Ctrl+Shift+T.
- The strip's **+** still lists the shell and the launchers, and *New Terminal: Claude Code* and *New Terminal: Codex*
  in the palette still start them right away.
- A pane still waiting for your choice is not kept when the window reloads.
- Tried in the app on macOS by script, with stand-ins for Claude Code and Codex. On Windows and Linux this has only
  passed its automated tests so far.

### Install
**macOS** (Apple Silicon): download `Adar-0.34.0-arm64.dmg` and drag Adar to Applications. The first time, macOS asks
whether to open an app downloaded from the Internet: click **Open**.

**Windows** (64-bit): download `Adar-0.34.0-win-x64.exe` and run it. The installer is not signed yet, so SmartScreen
may say "Windows protected your PC"; click **More info**, then **Run anyway**. Needs Git for Windows (repositories
inside WSL use the git of their distribution).

**Linux** (64-bit): download `Adar-0.34.0-linux-x86_64.AppImage`, make it executable (`chmod +x`) and run it (it needs
`libfuse2`), or install `Adar-0.34.0-linux-amd64.deb` with `sudo apt install ./Adar-0.34.0-linux-amd64.deb`.

Already using Adar on a Mac? Use **Adar → Check for Updates…**. Requires Git 2.26 or newer.
