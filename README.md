<p align="center">
  <img src="build/icon.png" width="128" height="128" alt="Adar logo">
</p>

<h1 align="center">Adar</h1>

<p align="center">
  <b>Your terminal, with the graph and the files beside it.</b><br>
  Adar is a free, open-source terminal for working with AI agents such as Claude Code and Codex, with a Git client and a file editor built in. For macOS, Windows and Linux.<br>
  GitHub, GitLab, Bitbucket, Azure DevOps or your own server.
</p>

<p align="center">
  <a href="https://github.com/mikelgarciaurbina/adar/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/mikelgarciaurbina/adar?label=download"></a>
  <a href="https://github.com/mikelgarciaurbina/adar/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/mikelgarciaurbina/adar/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

<p align="center"><a href="https://adargit.com">adargit.com</a> · <a href="https://adargit.com/roadmap">Roadmap</a> · <a href="README.es.md">Leer en castellano</a></p>

[Features](https://adargit.com/features) · [Pricing](https://adargit.com/pricing) · [Security and privacy](https://adargit.com/security) · [About Adar](https://adargit.com/about)

> *Adar* means **branch** — and **antler** — in Basque (euskara). The logo is a deer whose head is a terminal's `>`.

![Adar screenshot](docs/screenshot.png)

Adar drives the `git` already installed on your machine, so it works with exactly the same credentials you use in
the terminal — SSH keys, the macOS Keychain, `gh auth`, credential helpers, Git LFS and hooks. No accounts, no
proxy servers, no restrictions on which repositories you can open. When git needs a username, token or SSH
passphrase, Adar asks for it in a dialog and git stores it with your usual credential helper.

## Work on parallel branches

- [Create a Git worktree](https://adargit.com/git-worktrees) to fix a bug in another tab while your unfinished edits stay in place.
- [Run Claude Code or Codex](https://adargit.com/agents) in the built-in terminal and see when a session needs your input.
- [Review an agent's changes](https://adargit.com/review-ai-generated-code) before a pull request, copy line comments into the chat, then review only what changed.
- [Recover lost commits](https://adargit.com/recover-lost-commits) after a reset or branch deletion by creating a branch from the reflog.

## Features

### Terminal and agents

- **Your own shell, with a button for each agent**: Claude Code, Codex, Gemini CLI and Grok start in the project's folder with the
  account you already use. Split the terminal, add tabs, drop a screenshot on it.
- **Who needs you**: a dot on the tab of an agent that waits for your answer or has finished, and a notification that takes you to
  that terminal (Claude Code and an up-to-date Codex, on macOS and Linux).
- **What it changed**: over an agent's terminal, a small card with the files it left without a commit. Read their diffs
  there, ask about a line, or commit those files and nothing else. Fold it when it is in your way.
- **The page beside the agent**: ⌘-click an address in the terminal, such as the local server your agent just started, and it
  opens on the right, in Adar. With ⇧ too, in your browser.
- **Every agent in one place**: who needs your answer, who is working and who finished, across all your projects, with
  what each one has changed so far.
- **Terminals that come back**: quit Adar or update it, and its terminals open again where they were, with each Claude
  Code and Codex back in its own conversation (macOS and Linux).
- **Tab groups**: keep a project's repositories (say api, app and landing) together under a named, coloured chip;
  collapse them, and reopen the whole group in one click from the welcome screen, the **+** menu or the palette.
- **A colour and an icon for each project**: its own logo, one from a short list or your SVG or PNG, from the tab's menu.
- **From your phone**: [Adar for iPhone, iPad and Android](https://adargit.com/mobile) shows the agents running on your Mac. Answer
  them, read what they changed and commit it. On the [App Store](https://apps.apple.com/app/id6854216494) and
  [Google Play](https://play.google.com/store/apps/details?id=com.overlayon.adar). Needs Adar on macOS, and Tailscale on both devices.

### Git

- **Commit graph** with coloured lanes, avatars, branch/tag/remote labels, your uncommitted changes and stashes; one search
  for messages, authors, SHAs, branches and tags, and others for files and changed code; smooth scrolling through tens of thousands of commits.
- **Since your last visit**: back after a few hours, a line above the graph says what is new, how much of it an agent
  made and which pull requests wait for you.
- **Drag & drop** a branch onto another to merge, rebase, fast-forward or push.
- **Pull request reviews** on GitHub, GitLab, Bitbucket and Azure DevOps. Follow threads, mark files as viewed and
  see incoming reviews across open repositories in one inbox.
- **Your changes** in one list, where ticking a file stages it, or in two, Changes and Staged. By file, block or line, and a
  stash of everything, of some files or only of what is staged (Git 2.35 or newer).
- **Left panel**: local and remote branches grouped in folders, tags, stashes and submodules, with filtering,
  ahead/behind counters and hide/solo branches in the graph.
- **Staging** by file, hunk or individual lines; discard changes; ignore files.
- **Commits**: summary + description, amend, "stage all & commit", commit and push in one click, pre-filled merge messages, and **edit the message of
  any commit on your branch** in place (with a warning and a force-push shortcut when it was already pushed).
- **Diffs** unified or side by side, changed hunks or the full file, syntax highlighting and intra-line changes;
  image diffs; file history and blame. A commit's files read one after another, under the
  graph, and following it as you go from commit to commit.
- **Merge conflict tool** (each side, and the result you can edit) and a banner to continue, skip or abort merges, rebases,
  cherry-picks and reverts.
- **Visual interactive rebase**: pick, reword, edit, squash, fixup, drop and drag to reorder.
- **Remotes**: fetch (also in the background), pull (ff-only / merge / rebase), push with upstream, force-push with lease,
  remote management, clone with progress.
- **Undo / redo** for git actions (checkout, commits, merges, rebases, pulls, branches, tags, resets, stashes…).
- **What to do next**: one main button that changes with the repository — push, pull, create a pull request — and, with
  everything committed, the steps that make sense from there.
- **Safe by default**: destructive actions ask first and can be undone, and repositories whose configuration would make
  git run commands (hooks, `core.fsmonitor`, credential helpers…) are only opened after you trust them.

### Files and the rest

- **Markdown preview**: read a `.md` file as it will look — a plan your agent just wrote, a README — with its outline,
  tables, task lists and highlighted code, following the file while it is being written. Open one from the Finder
  (*Open With → Adar*), with `adar notes.md`, with ⌘-click on its path in Adar's terminal, or with *Preview* on a
  changed file's diff.
- **Edit files in Adar**: a quick fix, a `.env` your agent will not touch, a line you spotted while reviewing — without
  opening another editor. The *Files* view has the repository's tree on the left (ignored files included), the file
  in the middle and the changes panel on the right, so you edit, save, see it among the changes and commit. Open a
  file from *Edit* on its diff, by name in the palette (⌘P), with ⌘-click on a path your agent printed
  (`src/main/index.ts:120` opens at that line) or with *Open With → Adar* from the Finder. Syntax colours, find and
  replace, several cursors, and pictures shown as they are; a file an agent rewrites meanwhile is never written over without telling you. It is an
  editor, not an IDE: no completion, no language server.
- **Menu bar icon** (macOS): a dot when an agent needs you. Click it for your agents in every open project — who needs
  you, who has finished, who is working —, and for the projects with commits to push or pull, each with its button.
  Optional notifications when a fetch brings new commits to a branch.
- **Command palette** (⌘P), tabs for several repositories, dark and light themes,
  keyboard shortcuts.
- **In-app updates** from GitHub Releases (*Adar → Check for Updates…*).

Adar is an independent, clean-room project inspired by GitKraken's UX. It contains no GitKraken code, assets or
branding and is not affiliated with GitKraken or Axosoft. [Compare Adar and GitKraken Desktop](https://adargit.com/gitkraken-alternative).

## Download

Grab the build for your system from the [Releases page](https://github.com/mikelgarciaurbina/adar/releases/latest)
(or [adargit.com](https://adargit.com/#download)). The macOS app is signed and notarized by Apple; the Windows installer
is not signed yet, so on Windows the first launch takes one extra step.

### macOS

`Adar-<version>-arm64.dmg` (or `.zip`), built for **Apple Silicon Macs** (M1 and newer); Intel Macs are not supported.

Open the `.dmg` and drag **Adar** to **Applications**. Adar is signed with an Apple Developer ID and notarized, so the
first time macOS only asks whether to open an app downloaded from the Internet: click **Open**. After that, Adar keeps
itself up to date (*Adar → Check for Updates…*).

Adar requires a Mac with Apple Silicon, **macOS 13 Ventura or later** and Git 2.26+.
Install Git with `xcode-select --install` or `brew install git`.

### Windows

`Adar-<version>-win-x64.exe`, for 64-bit Windows 10 and 11. Run it: it installs Adar for your user (no administrator
rights needed) and adds it to the Start menu. The installer is not signed yet, so SmartScreen may say "Windows
protected your PC" the first time; click **More info**, then **Run anyway**.

Requirements: Git for Windows 2.26+ ([git-scm.com](https://git-scm.com/downloads/win) or `winget install Git.Git`).

### Linux

`Adar-<version>-linux-x86_64.AppImage` for most distributions, or `Adar-<version>-linux-amd64.deb` for Debian, Ubuntu
and their derivatives (x64 only). From the folder you downloaded it to:

```bash
chmod +x Adar-<version>-linux-x86_64.AppImage && ./Adar-<version>-linux-x86_64.AppImage
# or
sudo apt install ./Adar-<version>-linux-amd64.deb
```

Requirements: Git 2.26+ from your package manager (`sudo apt install git`…); the AppImage also needs FUSE 2
(`libfuse2`).

On Windows and Linux, Adar tells you when a new version is out, and its **Download** button opens the release page:
run the new installer, replace the AppImage or install the new `.deb`.

## Command line

Open a repository in Adar from your terminal, like `code .` or GitKraken's `gk`:

```bash
adar              # the repository of the current folder
adar ~/code/app   # any folder inside a repository
adar ~/code/shop  # a folder holding several repositories: opens them as a tab group
adar docs/plan.md # a Markdown file: shows its preview
adar src/app.ts   # any other file of text: opens it to edit
```

Install the command once from **Adar → Install Command Line Tool…** (or *Settings → General*). It links
`adar` into `/opt/homebrew/bin` or `/usr/local/bin` (asking for your password only if neither is writable). If Adar is
already running the repository opens in a new tab. You can also drop a folder on Adar's Dock icon
or on its tab bar; on a tab group there, it joins the group.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Command palette | ⌘P |
| Find in the graph, the terminal or the file in front | ⌘F |
| Open a project (twice: the system's dialog) | ⌘O |
| Last project used (hold ⌃ for the list) | ⌃Tab |
| Reopen the project just closed | ⇧⌘T |
| Fetch / pull / push | ⇧⌘F / ⇧⌘↓ / ⇧⌘↑ |
| Create branch | ⌘B |
| Stash / pop | ⇧⌘S / ⌥⌘S |
| Stage all | ⇧⌘A |
| Commit (from the message box) | ⌘↩ |
| Undo / redo git action | ⌘Z / ⇧⌘Z |
| Toggle left / right panel | ⌘J / ⌘K |
| Focus Mode: only the graph, the diff or the file | ⌘. |
| Next / previous change in a diff | N / P or ⌥↓ / ⌥↑ |
| Next / previous file in a diff | ] / [ |
| Terminal / graph / files / agents | ⌥⌘1 / ⌥⌘2 / ⌥⌘3 / ⌥⌘4 |
| Next agent that needs you | ⇧⌘J |
| Graph ↔ terminal | ⌘E |
| Show or hide Adar, from any app (macOS) | ⌃⌥⌘A |
| Every shortcut | ? |

## Development

[Adar Mobile](mobile/README.md) connects iOS, iPadOS and Android to Adar running on macOS. The optional service in Settings → Mobile listens on the Mac's private Tailscale address. Follow the [mobile build and test guide](mobile/docs/DESARROLLO.md) to run both ends locally.

```bash
git clone https://github.com/mikelgarciaurbina/adar.git
cd adar
npm install
npm run dev        # desktop app with hot reload
npm run web        # same UI in a browser: open the http://127.0.0.1:5898/#t=… URL it prints
npm run typecheck
npm run test:changed # tests affected by working tree and staged changes since HEAD
npm run test:related -- src/main/git/write/stash.ts  # tests affected by specific source files
npm run test:watch   # run the suite once, then rerun affected tests on save
npm test           # unit + integration tests against temporary git repositories
npm run dist       # build release/Adar-<version>-arm64.dmg and .zip
npm run dist:win   # Windows x64 installer (release/Adar-<version>-win-x64.exe)
npm run dist:linux # Linux x64 AppImage and .deb
```

Stack: Electron, React 19, TypeScript, zustand and Vite (electron-vite). The architecture, conventions and testing tools
(including scripted end-to-end runs of the real app) are documented in [AGENTS.md](AGENTS.md) — read it before sending
a pull request. See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow.

### Releasing

Pushing a `v*` tag builds the macOS, Windows and Linux apps on GitHub Actions and publishes a release; installed copies
pick it up through the in-app updater:

```bash
npm version 0.4.0   # bumps package.json and creates the v0.4.0 tag
git push origin main --tags
```

## Roadmap

See [ROADMAP.md](ROADMAP.md) for what has shipped and what's planned next.

## Contributing

Bug reports, ideas and pull requests are welcome — please read [CONTRIBUTING.md](CONTRIBUTING.md) and our
[Code of Conduct](CODE_OF_CONDUCT.md). Security issues: see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © Mikel García
