### Fixed
- **Deleting a merged branch no longer asks twice.** A branch merged on the remote and deleted there still asked
  "… is not fully merged", with a *Force delete* button, whenever your `main` had not been pulled yet or you were on
  another branch, although every one of its commits was already in `origin/main`. Adar now looks for itself: when every
  commit of the branch is in another branch, here or on the remote, it is deleted after the first question.
- A branch whose pull request was merged with a squash or a rebase goes without the second question too, as *Clean up
  branches* already let it, and Adar says which pull request that was. This needs pull requests turned on for the
  repository.
- When commits really would be lost, the question says how many.
- The first question no longer says "The remote branch … is not deleted" about a remote branch that is already gone.

### Good to know
- A tag does not count as a branch: commits that only a tag reaches still make Adar ask.
- Tried in the app on macOS by script. The pull request case has only passed its automated tests so far.

### Install
**macOS** (Apple Silicon): download `Adar-0.34.1-arm64.dmg` and drag Adar to Applications. The first time, macOS asks
whether to open an app downloaded from the Internet: click **Open**.

**Windows** (64-bit): download `Adar-0.34.1-win-x64.exe` and run it. The installer is not signed yet, so SmartScreen
may say "Windows protected your PC"; click **More info**, then **Run anyway**. Needs Git for Windows (repositories
inside WSL use the git of their distribution).

**Linux** (64-bit): download `Adar-0.34.1-linux-x86_64.AppImage`, make it executable (`chmod +x`) and run it (it needs
`libfuse2`), or install `Adar-0.34.1-linux-amd64.deb` with `sudo apt install ./Adar-0.34.1-linux-amd64.deb`.

Already using Adar on a Mac? Use **Adar → Check for Updates…**. Requires Git 2.26 or newer.
