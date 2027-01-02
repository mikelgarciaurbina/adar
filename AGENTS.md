# Adar — your terminal, with the graph and the files beside it

A desktop Git client for any repository, around the terminal where the user and their agents work.

Guide for contributors and coding agents. "Adar" means "branch" in Basque (the app was briefly called "Rama";
settings migrate from `~/Library/Application Support/Rama`).

Electron 44 + electron-vite 6 + React 19 + TypeScript 7 + zustand (terminals: xterm.js in the renderer, node-pty in the
main process; the file editor: CodeMirror 6, loaded the first time a file is opened). The backend shells out to the system `git`
binary, so it works with every repository the user's git can access (SSH keys, Keychain, credential helpers,
private hosts). Clean-room implementation: never copy GitKraken code, assets or branding. MIT licensed.

## Layout
- `mobile/` — Adar Mobile for iOS, iPadOS and Android (React Native, Expo development builds). Follow
  [mobile/AGENTS.md](mobile/AGENTS.md) and [the build guide](mobile/docs/DESARROLLO.md) as well.
  `mobile/design/` is the static reference. The working app is in `mobile/app/`, `mobile/src/` and
  `mobile/modules/`. Run `npm run typecheck` and `npm test` in both the root and `mobile/` when touching both.
- `packages/mobile-protocol/` — the versioned, validated mobile requests, grants, responses, events and
  terminal framing. Both endpoints import the same schemas. `packages/git-graph/` holds lane and row layout.
  `packages/core/` contains the pure helpers shared with the desktop.
- `src/main/mobile/` — opt-in, macOS only. Settings → Mobile in the main window manages consent, pairing,
  permissions per device and folder, revocation and idle sleep. Closing a window leaves Adar running on macOS.
  Quitting stops the server. No separate daemon or public service. The listener binds only to the verified
  Tailscale IPv4 on port 43871, authenticates the peer and device, and serves pinned HTTPS and WSS. Never
  publish a machine name, change Tailscale settings, expose `AdarApi` or route requests through the web bridge.
  Keep the service off until explicitly enabled. Tests use disposable profiles, fixtures and credentials.
- `src/shared/` — the contract: `types.ts` (domain types, settings), `api.ts` (`AdarApi`, the ONLY renderer↔backend
  API, plus `API_METHODS`), `errors.ts` (`AdarError`, `describeError`, `errorDetail`), `update.ts` (updater types and
  pure helpers), `patch.ts` (partial-staging patch builder), `menubar.ts` (the menu bar panel's calls and limits),
  `shortcuts.ts` (every command's keys, macOS's and the others', written only here: the registry, the native menu — `acceleratorFor` —
  and the page — `pageKeyFor` — read them; a test finds two commands with the same keys),
  `hosting.ts` (provider-neutral pull request types, GitHub's GraphQL query and the pure mapping of its answers),
  `agents.ts` (commits and pushes Adar did not make itself — `AgentEvent`, with the agent their Co-Authored-By trailers,
  branch prefix or folder name: `agentOf` — and `parseAgentNotice`),
  `terminal.ts` (terminals inside Adar: `TerminalInfo`, the launchers — "Claude Code" → `claude` —, the signals read from
  a terminal's output — `scanOutput`: bell, title, folder, the command a shell runs, OSC 9/777 notifications, an agent's own
  state (`OSC 7501;state=…:app=…`, as Codex and Claude Code send it: working, blocked for an approval, done, idle) and Adar's own
  `OSC 7717;adar;…` —, the rules that turn them into the state a tab's dot shows: `afterSignal`, `afterInput` (focus and
  mouse reports are nobody's typing: `typedOf`), `afterSeen`, `topState`,
  and what files dropped on a terminal type: `typedPaths`, their paths as its shell reads them back whole),
  `reminders.ts` (what an agent in a terminal has set for later — a reminder for a time, a task that repeats: Claude
  Code's CronCreate, ScheduleWakeup and /loop —, which lives in the agent's process and is lost with its terminal:
  `parseReminders` reads the list a hook passes on, `nextCronTime` says when a five-field cron expression next comes
  due in this machine's time, and `remindersText`, `reminderTitle`, `lostReminders`, `reminderLines` put it in words),
  `review.ts` (reviewing a pull request in Adar, whatever the service: threads, reviews, Viewed marks, the timeline,
  an agent's work before its pull request — `WorkReviewRange`, `WorkReviewMark`, `WORK_FEATURES` —,
  `ReviewFeatures` — what each service lets a review do: Viewed marks of its own or kept by Adar, comments on several
  lines, its suggested-change syntax, the verdicts —, GitHub's review query and changes, `parseReviewAction`/
  `parsePullNotice` for what the renderer sends, and `PullActivity`: the signed-in user's part in each open pull request,
  read by the list query (and by each provider for the others), for the blue dots and notifications),
  `bitbucket.ts` / `gitlab.ts` / `azure.ts` (pure mapping of Bitbucket Cloud and Data Center answers / of GitLab's merge
  requests / of Azure DevOps' pull requests, votes and branch policies; each also maps its review — `cloudReview`,
  `serverReview`, `gitlabReview`, `azureReview` — and its activity for the dots), `remoteUrl.ts` (remote URL → web page, provider;
  `hostingOf`/`pickHostingRemote` find GitHub — github.com, signed-in GitHub Enterprise servers and github.* hosts —,
  GitLab — gitlab.com, gitlab.* hosts and signed-in instances —, bitbucket.org, Data Center and Azure DevOps remotes —
  dev.azure.com, ssh.dev.azure.com and <org>.visualstudio.com, all as https://dev.azure.com/<org>), `markdown.ts` (the Markdown documents Adar
  previews: which files they are — `isMarkdownPath` — and what the main process reads of one), `files.ts` (the files
  Adar edits itself: what the main process lists of a repository — `FileListing` —, reads of one file — `TextFile`,
  with the version a save names — and is sent to save; `isGitInternal`, `splitPosition` for `index.ts:120:7`,
  `parsePathArgs`: the files Windows and Linux start Adar with; `checkNewPath`: why what was typed for a new file or
  folder cannot be its name; and the drafts — `DraftInfo`, `draftTitle`: a draft is named by its first line, cleaned;
  `draftFileName`: the file name offered when one is saved), `groupColor.ts` (custom tab group
  colours: hex parsing, HSV for the picker, and each theme's version of a colour — same hue and chroma in OKLCH, lightness
  moved into the range the Basoa group colours use, so names stay readable).
- `src/main/` — Electron main process.
  - `index.ts` window, native menu, IPC (`dispatch.ts`), dev/e2e hooks; `closeGuard.ts` asks the renderer before the window
    closes (on macOS only about what lives in the page, since Adar and its terminals go on; elsewhere it is quitting) and
    `reviveWindow.ts` loads the page again when its process dies; `quitGuard.ts` asks the renderer before quitting
    (and, with no window to ask in, shows a dialog of the system's own when an agent in a terminal has something set
    for later: `quitQuestion`); `summon.ts` is the one shortcut that works in every app (macOS, `FROM_ANY_APP`, `settings.globalShortcut`):
    it shows Adar, and hides it only while its window has the keyboard.
  - `backend.ts` composes the read side (`git/read/*`, parsers in `git/parsers/*`), the write side (`git/write/*`) and
    `hosting/` (pull requests).
  - `git/runner.ts` spawns git (argument arrays only, deterministic env); `git/context.ts` (`GitContext`: `git`,
    `gitNetwork`, `exclusive`, `gitDir`, `operationState`); `git/ops.ts` (read/write split). What writes files or runs hooks
    has no time limit (`defaultTimeout`). Only a commit, or a merge's, can be stopped (`cancelCommit`; `ctx.cancellable` and
    `ctx.cancel`), since it is made or not, while the others move files as they go: `stopTree` does as Ctrl-C does to git and
    all its hooks started, then harder, and the repository is free once nothing of it is left. The window offers it after
    some seconds (`stoppable` in `actions/git.tsx`). A mobile clone into a **new** directory also accepts a stop
    request. Its abort signal belongs to that job alone. Never cancel writes in an existing tree this way.
  - `git/wsl.ts` — Windows: repositories inside WSL (`\\wsl.localhost\<distro>\…` or `\\wsl$\…`) run the distribution's own
    git, `wsl.exe -d <distro> --cd <linux dir> --exec [env PATH=…] git …` (no shell; System32's wsl.exe). Only the
    variables Adar sets cross over (WSLENV), plus PATH and SSH_AUTH_SOCK from the user's login shell there (read once per
    distribution). `nativePath`/`gitPath` in `runner.ts` turn paths git prints into Windows ones and Windows paths into
    Linux ones (temp files are /mnt/c/…); credential prompts reach Adar through interop (`askpass-wsl.sh`); the git
    version is per distribution (`gitVersion(ctx, repo)`); the watcher only polls there (Windows hears no Linux file
    events); Open in Terminal opens a shell of the distribution. "Open Repository in WSL…" (Windows only) starts the
    picker in the default distribution's home (`wslHomeFolder`). Not testable on macOS beyond the pure helpers.
  - `system/` — settings/recents/trusted repos store, askpass bridge (credential prompts → UI), file watcher with
    polling fallback (it looks at Git's files every second, and every five once fs.watch has told of them and they have been
    quiet: `refPollDelay`), login-shell `PATH` fix. `activity.ts` is the commit tracker (`ActivityTracker`): for the
    folders and worktrees of the open tabs it keeps where HEAD and the upstream were (`git/read/activity.ts`, read-only
    with GIT_OPTIONAL_LOCKS=0), looks again whenever the tabs' watcher reports that refs changed (it has no watcher of
    its own) and sends the commits and pushes it finds as 'agents' events (`own` when they happen during or just after
    an operation Adar ran there: `backend.ts` wraps `exclusive` and `gitNetwork`); `watchAgents` and `notifyAgent` (a
    click sends 'open-agent').
  - `terminal/` — the terminals Adar runs: `manager.ts` (`TerminalManager`: a pseudo-terminal with the user's login shell
    per terminal, node-pty loaded on first use; a launcher's program runs first and the shell takes over when it ends;
    recent output is kept for a UI that starts drawing later and sent on in batches, held back when far ahead of the
    window; a program that draws the whole screen, once its first drawing is no longer kept, is made to draw it again:
    `redraw`, one row less for a moment; the output is read for signals and the state sent as 'terminal-info' events; Claude Code is started with
    `--settings <userData>/terminal/claude-hooks.json`, hooks that append a line to `<userData>/terminal/signals`
    (`$ADAR_SIGNALS`: a hook has no terminal to print to), which the manager watches (its Stop hook also passes on
    `session_crons`, what the session has set for later, without what each reminder will ask or anything else the hook
    was handed: `TerminalInfo.reminders`, each with the moment Adar first heard of it, emptied when the agent's program
    is gone), and Codex with its terminal
    notifications on (Gemini CLI and Grok put their state in their terminal's title, read only while that agent is the one
    started there: `titleState`; Codex also tells its state with OSC 7501, which is what the dot follows; its bell then counts
    for nothing; Claude Code tells it there only when the terminal answers its `OSC 7501;?`, which Adar does for it and for
    nothing else, never on Windows: with its hooks, only what they do not say is taken from it — that it has its answer, or is
    idle after a "No", so no key counts as the answer while it says it is blocked —, and without them, all of it; a launcher's tab keeps the program's name while the login shell starts it); a terminal's environment never carries an agent session Adar itself was started from), `shell.ts` (what Adar adds to zsh: `$ZDOTDIR` points at start-up files of
    Adar's own that run the user's first and give `$ZDOTDIR` back, then report the folder with OSC 7 and the command
    the shell runs (`OSC 7717;adar;command;…`, and `prompt;<status>` when it ended: shown without the variables set in front of it, and never a line that
    starts with a space), complete file and folder names in any case and start `claude` and `codex` typed by hand the way a launcher does (functions of the user's
    own win, and the `command claude` in them finds Adar's first on the PATH, `agentShims`: without its hooks an agent never says anything); history, key
    bindings and prompt stay the user's; `settings.terminalShellIntegration` off adds none of it), `files.ts` (the files a terminal links to: a picture read to show it,
    `terminalImage`, and `terminalOpenFile` — pictures, web pages and PDFs only, by the type of the real file behind
    any link, never a program or a script), `programs.ts` (`missingLaunchers`: which agents are on this computer, asked
    of the user's interactive login shell, since a program may be a function of theirs; names go as arguments, and a
    shell that does not answer hides nothing) and `ops.ts` (the `terminal*` API
    methods; none over the HTTP bridge).
    `run` types a launcher's command, from the settings, at an open terminal's prompt, only once its shell said
    it is there (`OSC 7717;adar;prompt`, zsh with Adar's start-up files) and nothing was typed since (what was typed ahead to a
    program that has ended is dropped): a shell's own
    `read` looks idle too. A shell that never says it (bash, fish, PowerShell) is typed nothing: while nobody typed into
    it either, `run` answers `unused` and a terminal of the launcher's takes its pane; any other terminal is left alone
    and a new tab opens. A new agent goes in `AGENT_NAMES` and `DEFAULT_TERMINAL_LAUNCHERS` (`src/shared/terminal.ts`), the menu
    commands and `LauncherIcon.tsx`; saved launchers get it once (`offerNewAgents`).
    Terminals outlive the window: they end when closed, when their shell exits or when Adar quits. `reopen.ts` is how
    they come back then, as after an update (`settings.terminalReopen`; not on Windows, whose agents have no hooks):
    what is open is kept in `<userData>/terminal/open.json` — each terminal's id, owner and folder and, where Claude
    Code or Codex is in a conversation, which one and the launcher that started it — written a moment after it changes
    and once more in `dispose()`, which from then on tells the window of no terminal that ends (it would take each one
    out of the stored layout). The first `terminalList` opens them again before it answers (`TerminalManager.reopen`),
    with the ids they had, so the window's layout, which is by id, finds them; only where the owner is still an open tab
    or a group and the folder is there. An agent is resumed by its own terminal's conversation, so two in one project
    each go back to theirs (`resumeCommand`: `claude --resume <id>`, `codex resume <id>`, with the launcher's options
    when they are only options); every other terminal gets a new shell, and nothing else that ran is run again. Claude
    Code's hooks say the conversation (`conversation <id>`, from `UserPromptSubmit` and a `SessionStart` that goes back
    to one: a new session has nothing to resume until something is asked, `-`); Codex says none, so Adar looks at the
    record its process keeps open (`rollout-…-<id>.jsonl`, with lsof or /proc) a moment after it says it works.
    `TerminalInfo.resumes` tells the window, and quitting or updating then asks only about what would really stop
    (`stoppedByQuitting` in `components/update/restart.tsx`: not an agent that waits in a conversation).
  - `menuBar.ts` — macOS menu bar extra: the tray icon (template images in `resources/tray`, drawn by
    `scripts/render-tray-icons.cjs`, with the logo's small drawing: at rest, a dot while an agent needs the user, four fetch-animation frames; a development build has "dev" beside it), the panel window
    (`src/renderer/menubar.html`), which is sent the terminals an agent runs in, without their command lines, and nothing of the others, and new-commit notifications after a fetch (every platform). The panel's window may
    only call `MENUBAR_METHODS` and `PANEL_API_METHODS` (`src/shared/menubar.ts`), and only on repositories Adar opened
    (`openRepo` and its trust check). A click on an agent shows its terminal in Adar (`menuBarOpenTerminal`): the panel never writes to one.
  - `notices.ts` — every notification Adar shows (new commits, pull requests, an agent's commits, terminals) goes
    through `Notices` (`showNotice` in `index.ts`; the menu bar asks for its own through `MenuBarDeps.notify`): never a
    bare `new Notification`, which is collected and then answers no click. They are kept while Adar runs, what a click
    opens (`NoticeTarget`) is written in the notification's identifier on macOS, and `restore()` picks up at start-up
    the ones an earlier run left in Notification Center. What a click shows in the window ('open-pull', 'open-agent',
    'open-terminal') goes through `WindowGate`: held until the page has asked for what waited for it
    (`cliTakeOpenRequests`), as a window made by the click itself hears nothing yet. A load that begins only pauses
    this and the open requests; 'did-navigate' (a new page) ends them, and a load that went nowhere (a navigation
    the window refuses) resumes them with the same page. Real notifications need a signed build: development ones
    are not delivered by macOS, so scripted runs log them and `{"clickNotice":true}` clicks the last.
  - `updater.ts` — in-app updates from GitHub Releases (check → download → verify → replace bundle → relaunch) on
    macOS: a release with no SHA-256 is not downloaded, and Adar puts an update in its place only once `verifyMacUpdate`
    says it is Adar, notarized and signed by its team (`TEAM_ID`; signing with another one would leave installed apps with
    no updates), the test app of `scripts/test-updater.sh` apart; what the user installs by hand is not checked so. Windows
    and Linux builds only check, and "Download" opens the release page. When only an administrator can change Adar's folder
    (a standard account and /Applications) it asks for the password first and only the bundle swap runs as root
    (`ADMIN_SWAP_SCRIPT`, inline); if that is cancelled, the renderer explains how to install by hand.
    `admin.ts` is the macOS password dialog (osascript), shared with `cli.ts`.
  - `hosting/` — pull requests on GitHub (github.com and GitHub Enterprise servers, their API under `/api`), GitLab
    (merge requests, gitlab.com and self-managed), Bitbucket Cloud, Bitbucket Data Center and Azure DevOps, each opt-in
    (`settings.githubAuth`, `githubServers`, `gitlabServers`, `bitbucketAuth` + `bitbucketEmail`, `bitbucketServers`,
    `azureServers`; a server's `auth` says how Adar signs in to it). `provider.ts` is the interface each one implements
    (`githubProvider.ts`, `gitlabProvider.ts`, `bitbucketCloud.ts`, `bitbucketServer.ts`, `azureProvider.ts`); `http.ts`
    the JSON client that only calls its own base address (and fetches pictures on its own host), and reads no answer over
    16 MB; `auth.ts` the GitHub
    and GitLab CLIs' sign-ins (`gh auth token`, `glab config get token` or `glab auth status --show-token`, asked each
    time, never stored) and the token files encrypted with Electron `safeStorage` (`PlatformAdapter.secrets`: GitHub,
    one per GitHub Enterprise server, one personal access token per GitLab instance, Bitbucket Cloud's API token, one
    HTTP access token per Data Center server, one per Azure DevOps organization). GitLab can also use the token git's
    credential helper keeps (`git credential fill` with every prompt off, never stored). `githubDevice.ts` signs in to
    github.com from the browser (OAuth device flow with Adar's OAuth app, `GITHUB_OAUTH_CLIENT_ID`; not offered while it
    is empty); the device code stays in the main process and the renderer polls `checkGithubSignIn`. `avatars.ts` maps
    what each provider knows about an author's picture (`getAuthorAvatars`: GitHub by commit, GitLab by public email,
    Bitbucket by commit; Azure DevOps none), returned as data: URLs and cached. `index.ts` picks the repository's remote and provider;
    the providers' `review`/`reviewAction` read and change a review (GitHub through GraphQL; GitLab's draft notes
    published together; Bitbucket Data Center's pending comments finished with `PUT …/review`; Bitbucket Cloud and Azure
    DevOps, which publish no drafts, comment by comment and then the verdict, taking back what a failure left), placing
    comments with the repository's own diff (`place.ts`: a line's number on both sides, whether it was added, removed
    or kept, a renamed file's old path — `ReviewRepo`), `preparePullReview` fetches a pull
    request's commits without making branches and says where its changes start and how it moved on since a commit (an
    ancestor, the same changes rebased — `git range-diff` —, rewritten, or only merges), and `notifyPullRequest` shows a
    notification through `PlatformAdapter.notify` (a click sends an `open-pull` event). `index.ts` also
    makes the local branch for checking a pull request out (forks: `pr/<n>` from `refs/pull/<n>/head` on GitHub or
    `refs/pull-requests/<n>/from` on Data Center, `mr/<n>` from `refs/merge-requests/<n>/head` on GitLab). Nothing talks
    to a service while its pull requests are off, and tokens never reach the renderer or the logs. The UI uses each
    provider's words (`lib/pulls.ts`: `pullNoun`, `pullRef` — "merge request !12" on GitLab, "!12" on Azure DevOps).
  - `webPages.ts` — what the web pages beside a terminal may do (`guardWebPages`): the window holds a `<webview>` only for
    an http(s) address in the session `WEB_PARTITION` (`src/shared/web.ts`, in memory only), sandboxed and with no preload.
  - `markdown.ts` — the Markdown preview's side of the API (the desktop app only, never the HTTP bridge):
    `readMarkdownFile` (a Markdown file by its full path, by the type of the real file behind any link; asked again with
    its version, an unchanged file is not read, which is how the preview follows a file being written), `markdownImage`
    (a picture beside the document, pictures only), `markdownLink` (where a link leads on this machine; `/docs/a.md` is
    read from the document's repository, as GitHub reads it), `pickMarkdownFile`, and on macOS the app Markdown files
    open with: `markdownDefaultApp` / `setMarkdownDefaultApp` (Launch Services through osascript, the installed app
    only — `PlatformAdapter.bundleId`). Adar is declared as an app that opens Markdown files in `electron-builder.yml`
    (macOS: `CFBundleDocumentTypes`, rank Alternate, so the Finder lists it under Open With; Linux: `mimeTypes`); a file
    opened with it arrives as an 'open-file' event (macOS) or a bare argument, goes through `openRequests.ts` like a
    folder, and the renderer shows its preview instead of opening a tab. Windows' installer registers nothing yet.
  - `projectIcons.ts` — a project's icon that is a picture (the desktop app only): the logo a repository carries
    (`findProjectLogo`, a fixed list of places, never through a link; only offered, never set by itself) or a file the user
    picks, SVG or PNG by what it holds and 1 MB at most, copied to `<userData>/icons/<hash>.<svg|png>`. The settings
    keep that name (`isIconFile`) or one of `PROJECT_ICONS` (`src/shared/projectIcon.ts`), never a path. A copy stays there when its project takes another icon.
  - `files.ts` — the files Adar edits itself (`createFileOps`): `listFiles` (a repository's working tree as git
    knows it: tracked files that are there, untracked ones, ignored files — a .env — and, by name only, ignored
    folders and repositories inside; and the folders with nothing in them, `empty`, which git lists none of: it
    names the folders it does not track, and which of those hold nothing is looked up, without following a link or
    going into another repository; a folder with no repository is walked up to a limit — `listPlain`, the rest in
    `unread`; git never runs there, whatever `.git` appears, until `openRepo` has checked its trust:
    `ctx.plainFolders` —, and the home folder or one above it never past its first level, since macOS asks the user
    about Documents and the like), `listFolder` (one of those folders, read when the tree opens it),
    `readTextFile` / `saveTextFile` (a file by its full path, anywhere, or inside the repository given as `root`;
    the desktop app only), `readImageFile` (a picture to show, `isPicturePath`, under the same rules and never a link), `pathKind` (what a path handed to Adar is: a folder, a Markdown document, another file)
    and `pickFile`. A version is `<hash>.<size>.<time>`: asked again with it, a file with the same size and time is
    not read; a save names the version it started from and is refused (CONFLICT) when the content is another one.
    Text is written in place (permissions stay) and only as UTF-8; a file that is not UTF-8 text is not opened. Adar
    is declared as an app that opens text and code in `electron-builder.yml` on macOS only (by content type for what
    the system knows as text, by extension for the rest — a .ts is a video to macOS —, rank Alternate, so it is listed
    under Open With and never takes a file from the app it opens with); Linux and Windows register nothing for them
    (on some Linux desktops the last app installed for text/plain becomes every text file's), and such a file
    arrives as a Markdown one does. It also makes what the tree asks for, `createFile` / `createFolder` (an empty
    file or a folder in the repository, with the folders on the way: `placeFor` — nothing is ever replaced, a
    folder on the way that is a link must still lead inside, and it waits its turn in `ctx.exclusive`), keeps the
    drafts (`listDrafts`, `createDraft`, `deleteDraft`: files with no place yet, one folder per repository under
    `<userData>/drafts/` named after the repository's path — `draftsFolder` —, never inside a repository; they are
    read and written by their path as any file is, and only a file named as Adar names its drafts, in that folder,
    is ever deleted) and asks where a draft is saved (`pickSaveFile`: the system's own dialog, which itself asks
    before replacing a file). All of it is the desktop app's.
  - `cli.ts` / `cliPath.ts` — install/uninstall the `adar` command (symlink to `resources/bin/adar`, shipped in the
    bundle as `Contents/Resources/bin/adar`; `adar <folder>` opens its repository, `adar <file>` the file itself);
    `openRequests.ts` queues folders and files to open from the CLI/Dock (`open-file`), `--open-repo=<path>` launch
    args and second instances until the renderer takes them (`openPath` in `actions/editor.tsx` opens each by what it is).
- `src/preload/` — exposes `window.adarBridge` (generic invoke/onEvent/setZoom, and `pathOf`: where a file dropped
  on the window is on disk). Context isolation + sandbox.
- `src/server/` — HTTP bridge so the renderer runs in a browser: `npm run web` → open the printed
  `http://127.0.0.1:5898/#t=<token>` URL (the token authenticates the bridge).
- `src/renderer/src/` — UI.
  - `api/client.ts` — `api` (typed AdarApi proxy), `updates`, `onAdarEvent`, `newOpId`, `isMac`.
  - `App.tsx` — each part of the window in its own `ErrorBoundary`, so one that fails leaves the rest; when all of it does,
    `components/layout/WindowFailed.tsx` offers to load it again. A zustand selector that makes a new object on each read
    ends in React's error 185 and takes the page with it: `test/stableSnapshots.ts` makes every renderer test fail on one.
  - `store/appStore.ts` — zustand `useApp`: tabs (`RepoTab`), selection, centre view, settings, undo/redo stacks.
    A close guard (`addCloseGuard`) answers false to keep a tab open, or what goes with it, run once all of them agreed.
    `store/panels.ts` (pure): whether the right panel shows. It is one switch for the graph and what opens over it, folded
    of its own in a file's history, a blame and the reflog (`asidePanel`), and another one in the Files view (`settings.filesPanel`).
    The left panel folds of its own in a window narrower than `NARROW_PX` until the user opens it (`leftHidden`); the tree of Files stays.
  - `actions/git.tsx` — user-level git actions (confirmations, toasts, busy state, refresh, undo entries). UI code calls
    these instead of `api` for anything that mutates a repository. What was on screen may have moved: a stash is named by its
    `sha`, never by its place alone, and deleting a branch, here or on a remote, says at which commit the user saw it
    (`expect`, `HEAD_MOVED` otherwise). A branch that tracks a main branch of another name (`mainItTracks` in `lib/refs.ts`:
    a usual name, the one the remote's HEAD names or the service's default) is asked about before it is pushed there. The
    automatic fetch (`silentFetch`) can ask for no password: when it is not let in, `RepoTab.fetchRefused` puts "Fetch needs
    you" on the toolbar, until a fetch works or the user has seen one fail. Deleting one branch (`deleteBranch`) lets git say
    first; "not fully merged" from git only means the branch is not in its upstream or, with none left, in HEAD, so
    Adar then asks only about commits that would be lost: none of its own (`getBranchOwnCommits`: in no other local
    branch and no remote branch, the count Clean up branches uses — `ownCommits` in `git/read/refs.ts`) or a pull
    request merged with that very commit (`mergedPullOf` in `lib/cleanup.ts`) and it goes without a second question;
    otherwise the question says how many.
  - `actions/cleanup.tsx` — "Clean up branches" (fetch with prune, then `getBranchCleanup`; delete with one undo entry for
    the local branches) and the count on the Local section; which branches can go and how they are grouped is pure, in
    `lib/cleanup.ts` (merged pull requests count as merged, so squash merges are found; environment names such as `pre`
    or `qa` are listed but never ticked). The dialog is `components/modals/BranchCleanupDialog.tsx`. Branches it never
    offers, here or on the remote: the base branch, `LONG_LIVED`, the repository's own names and patterns ("Never clean
    up", `keepBranch` → `git config adar.keepBranch` in the common config, read into `RepoInfo.keptBranches`) and, while
    pull requests are on, what the service protects (`getProtectedBranches`, `PullProvider.protectedBranches`; null when
    it would not say, as Bitbucket for non-admins). Their list is `components/modals/KeptBranchesDialog.tsx`.
  - `actions/reflog.tsx` — recovering lost commits: the reflog view (`components/reflog/ReflogView.tsx`, a centre view:
    *Lost commits* grouped by what left them behind — reset, deleted branch, detached HEAD, rewritten — and *Every move*
    of HEAD or a branch), moving a reset branch back (`fastForwardBranch`; Undo with `reset --keep` or `moveBranch`),
    restoring a deleted branch, a `recovered/…` branch for any lost commit. Backend: `git/read/reflog.ts` (`getReflog`,
    `getLostCommits`, `findDanglingCommits` with git fsck), the grouping is pure in `git/parsers/reflog.ts`. The other view, Look deeper and Read again are in its ⋯. Opened from
    Undo's menu, the Local section's menu, the palette and the Repository menu.
  - `actions/nextSteps.tsx` — what a repository could do next (push, make a pull request, bring the base in…): `stepsFor`,
    shown when everything is committed (`components/details/AllClear.tsx`) and first in the empty palette, after the agents
    that need an answer (their terminal, in its project's colour) and above what was
    used last (`components/palette/idle.ts`). The toolbar's one main button is pure in `components/layout/primaryAction.ts`
    (always grey: the accent is Commit's; never a push of a branch whose upstream is gone, and nothing that moves HEAD during a merge or a rebase). A branch
    behind its upstream is one of two things, told apart by `Ref.rewritten` (`getRefs`, for the branch checked out: what
    it lacks was in its own reflog, `branchHasContained`, the check a force push with lease makes): rewritten here by an
    amend, a rebase or a reset, and then the button is Force push, which asks first; or with commits of someone else's,
    and then it is Pull.
  - Undo: a git operation that moves HEAD says from where to where (`OperationResult.moved`), and its undo asks
    `api.reset` to `expect` that commit still there (`HEAD_MOVED` otherwise), so what happened outside Adar is never
    undone with it; amending and resetting ask the same of the HEAD the user saw. The toast of what was just done has Undo, and the toolbar shows it only with something to undo.
  - `actions/worktrees.tsx` — worktrees: each tab's list (`useWorktrees`, from `getWorktrees`), opening one as a tab in
    the group of the tab it came from, creating one (dialog `components/modals/NewWorktreeDialog.tsx`, or one click for a
    pull request), removing with undo, and `finishWorktree` after its pull request is merged. Local branches checked out
    in another worktree carry `Ref.worktree`; a linked worktree's tab has `RepoInfo.mainWorktree`. The other worktrees
    whose HEAD is detached are `RefsResult.worktreeHeads`: `git log --all` walks every worktree's HEAD, so the graph
    names each one at its commit (a dashed `HEAD · <folder>` pill) and draws the commits only a detached HEAD keeps —
    in no branch, remote branch or tag: `looseCommits` in `components/graph/model.ts` — with dashed lines and faded
    words; removing such a worktree says how many it alone keeps (git says: `getWorktreeOwnCommits`). Backend: `git/read/worktrees.ts`,
    `git/write/worktrees.ts`.
  - `actions/groups.tsx` — tab groups (open/close a group, group a folder's repositories, the grouping suggestion,
    forgetting one — `forgetGroup`: its own terminals end with it, so it asks first as closing a tab does);
    groups are saved in `settings.tabGroups`, pure helpers in `lib/tabGroups.ts`. A group's label opens its own view
    (terminals and repositories); its folder, or a double click, folds its tabs (`GroupChip`)
    (dragging a group's label, or Move Group Left/Right on its menu, moves the whole group).
    Tabs, groups and the terminals' tabs are dragged with the pointer, not with the browser's drag and drop: `useStripDrag`
    (`components/common`) follows it and `lib/stripPlace.ts` (pure) says where the dragged one goes; the bar is drawn as
    dropping it would leave it, and only the drop saves (`placeTabs`). Folders dropped from outside open as `actions/projects.tsx`
    says, in the group they were dropped on.
    A tab is as wide as its name (`tabWidth` in `components/layout/chrome.ts`) and shrinks only when they do not
    all fit; `.tb-tabbar-grip` always leaves room to take the window by. A tab in no group can have a colour of its own (`setTabColor`, `settings.tabColors` by path, kept while it is closed
    or in a group, whose colour is the one drawn). A project, in a group or not, and a group can have an icon (`settings.tabIcons` by path, `TabGroup.icon`;
    chosen with the colour in `LookPopover.tsx`, drawn everywhere by `common/ProjectIcon.tsx`): on a tab it carries the colour, so there is no
    line under it unless it is a picture of several colours, and the agents' dot is on its corner. A picture is only ever an `<img>` or a mask; one of a single colour takes the
    project's (`inkOf` in `lib/iconFiles.ts`). On the bar, colour only marks: a group's label and the line under its tabs, the
    line under a tab with a colour of its own, the dot of its agents' news, the name of the tab in front; and it is the whole window's accent while that tab or group is in front (`accentTokens`
    in `lib/colors.ts`, else `settings.accentColor`), which the current branch takes everywhere (the lane that had that colour takes the current branch's; draw a branch with `branchColor`, never
    `laneColor`). New groups take theirs from `NEW_GROUP_COLORS`.
  - `actions/pulls.tsx` — pull request actions (turn on, create after pushing, check out, merge, clean up, bring the base
    branch in); `components/pulls/` — the store and its sync (`pullStore.ts`: the active repository after each fetch, on
    focus, at most once a minute; every open one every three minutes), the chip on branch labels, the details panel and
    the dialogs; pure helpers in `lib/pulls.ts`.
  - `actions/star.tsx` — a star for Adar on GitHub, asked for once ever (`settings.starAsked`, set as soon as the toast
    shows: dismissing it is a no): right after github.com pull requests are turned on (`askForStar(true)` in the sign-in
    dialog) or, for those who had them on, the first time the sign-in is known (`useStarPrompt`); never when the
    sign-in has starred Adar already (`getAdarStar`) or GitHub would not say, and after any open dialog. Only a click
    stars it, with that sign-in (`starAdar`, `PUT /user/starred/…` in `hosting/index.ts`); without one, or when GitHub
    refuses, the repository's page opens instead. About keeps the button. Never star anything without the click.
  - `actions/workReview.tsx` — reviewing an agent's work before its pull request, in its worktree's tab (the worktree's menu, the
    palette, Review the changes on what an agent did — `reviewTurn`, which compares the turn's commits with what was there
    before them when they are in the base branch already —): `prepareWorkReview` (`git/read/workReview.ts`) compares the base
    branch's merge base with HEAD or, when there are changes not committed, a snapshot tree of the working tree made
    through a throwaway copy of the index (`git add --all` with `GIT_INDEX_FILE`: the worktree's index, HEAD and refs are
    never touched; the same files give the same tree). On the base branch itself there is no base to compare with: only what is
    not committed is reviewed (`baseRef` null). The review view's `work-review` mode (`ReviewId` 'work'), Adar's
    Viewed marks and notes on lines kept by `workKey` (worktree + branch), and `finishWorkReview`: the notes copied as one
    message for the agent's chat (`agentPrompt` in `components/review/model.ts`) and the version reviewed kept
    (`reviewed` in the review store), so the next round shows only what changed since. Right panel:
    `components/review/WorkReviewPanel.tsx`.
  - `actions/agents.tsx` — opening a folder or worktree on its changes or a commit (`showWorktree`), as a commit or push
    notification's click does. `components/agents/` — `agentStore.ts` (`useAgentSync`: which repositories the main
    process follows, and its events turned into notifications) and `model.ts` (pure: `noticesFor`, what each
    notification says — "Pushed 1 commit to origin/main", "Basoa › landing · with Claude" — and which are left out).
    `AgentsView.tsx` is every agent running in Adar's terminals, in any project (the robot on the tab bar,
    `AgentsButton.tsx`, whose number is how many need the user): `board.ts` (pure) sorts them by what they need, each
    with its repository's branch and changes and since when (`TerminalInfo.since`). It is in front instead of a tab
    as a group's view is (`groupView` is `AGENTS_VIEW`); a command that would act on the repository behind it only leaves
    the view (`runCommand`), as ⌘W and Esc do, and the palette does not offer it. Beside the list is the chosen agent's
    own terminal (`LoneTerminal`), where what it asks is answered, with its files and Review in its header while no card says them; the choice stays as the list moves, so the terminal
    never changes under who types. That terminal is one pane of a layout that is not on screen: ⌘K clears it, any other
    terminal command shows it in its project first, and it counts as looked at only with the keyboard (`terminalStore.ts`).
    What changed since an agent was last asked something is a *turn*: `turn.ts` (pure: the files written since then —
    by their time on disk, `getFileTimes`, so what was changed before is told apart —, the branch, commits and push of
    its repository, and a worktree made meanwhile), kept by `activityStore.ts` from the terminals' states and the tabs'
    refreshes. Adar sees what changes, not who changes it, so its words are never "by Claude". The files not committed
    yet go on to the next turn in the same repository (`startTurn`), while Adar runs, so finishing, typing or asking again takes none away; commits,
    branch and push are of the last turn only. They show in the terminal (`Activity.tsx`, `settings.terminalActivity`) on
    a card that floats in the pane's corner, in its project and in the agents view, and never changes the terminal's size:
    each file with its diff under it, Review, and Commit, whose message is written there. Only the user folds it, to a
    "3 files" button in the same corner, per terminal and kept in localStorage. A file keeps the place where it first came
    in, the newest first, until there are enough to list by folder, those of more than ten files folded (`bigFolders`); only a file
    that is read again as it changes says its lines (`followed`);
    what is new since the card was last seen is lit for a moment (`shown.ts`, pure), or the folded folder it is in. The keyboard stays in the terminal,
    and Esc there is the agent's. It commits the card's own files and nothing else that is staged
    (`toCommit`, `paths` and `reviewed` of `api.commit` → `commitReviewed`). It checks the branch even before the
    first commit, compares the full-index patches to a private Git index, and commits that snapshot with the
    repository's hooks. Other staged files stay in the user's index. It asks first when a
    line they add looks like a key (`commitChecked`; the card itself says it of the files it follows). That is a hint: a file
    git shows no lines of, binary or too long, is not looked into. One grey line says when a file is on another agent's
    card too, since what changed in it may be of either (`sharedWith`); no line does not mean it is all of one. Where a
    file is partly staged or a merge is under way the user chooses in the graph's changes instead. It is no notification.
    A line of that diff can be asked about (`ask.ts`; also a line of any diff, from its context menu, and the cursor's in Files, from the ⋯: `actions/askAgent.ts`): `path:line`
    and the question go into the agent's prompt, never sent, once it is neither at work nor showing a choice (until then they wait in the card).
    The main process looks again at what runs there before typing it (`terminalPut`); not on Windows, which does not say.
  - `components/since/` — the line above the graph after some hours away (`AWAY_MS`): the commits no branch had at the
    last visit (git says which: `getCommitsSince`; `newCommits` leaves the user's own out, except an agent's) and the pull requests that wait. A visit is
    what the user does in front of the repository, never a fetch (`useVisits`), and counts for its worktrees too; where its branches were is kept in
    localStorage, and Show them dims the rest of the graph (`marked`).
  - `actions/view.ts` — what a project's tab shows, on the toolbar's switch: Terminal, Graph or Files (`sectionOf`,
    `showSection`), and the button beside it that keeps the terminal below (`toggleBelow`, the 'both' of
    `settings.terminalViews`, read with `terminalViewOf`: a project opens on its terminal until another view is chosen;
    those an Adar before 0.39 knew keep the graph — `keepGraphs` in `src/main/system/settings.ts`).
    A folder with no repository opens as a tab too (`RepoInfo.plain`, `openRepo(path, { folder: true })` in the store,
    `openFolder` in the main process, the desktop app's): Terminal and Files, its path where the branch goes, never the
    graph (its centre view is always 'files') nor any git command (`hasRepo` in `commands.ts`; `hasTab` is any tab).
    Nothing watches it: `useFolderWatch` looks every few seconds, and once it has a `.git` the tab becomes a
    repository's, past the same trust check. Opening a folder that holds repositories still offers them as a group.
  - `actions/terminal.tsx` — terminals: what a project's tab shows (`settings.terminalViews`: graph, both, terminal),
    the terminal commands of the menu and the palette, and showing the terminal a notification was about.
    `components/terminal/` — `terminalStore.ts` (one xterm.js instance per terminal, kept while it lives and moved in
    and out of the page; each owner's terminal tabs and their panes — a repository's path or `group:<id>` —, focus,
    keyboard shortcuts, notifications; what a pane says — finished, a bell — is news until the user goes to that
    pane, its tab's focused one, so a pane on screen beside it keeps its dot; the layout survives a reload in
    localStorage), `layout.ts` (pure: the split
    tree, a pane moved to a side of another one — `movePane` — and a tab moved along the strip), `model.ts` (pure: what a terminal's tab says — `tabLabels`: an agent with the task its terminal title names,
    the command a shell runs, an idle shell's folder or name, numbered when two would read the same, and every pane of a split —, an owner's
    state, `noticeFor`), `TerminalView.tsx` (the panes, find, and the terminal tabs with their + and the menu beside it: in the
    toolbar, `TerminalBar`, in the Terminal view and a group's, and on a strip of their own, `TerminalStrip`, when docked below; a tab is dragged to another place on the strip and a pane by its header
    onto a side of another pane of its tab, both also on their menus; files dropped on a pane from outside type
    their paths there — `dropFiles` —, which is how an agent is handed a screenshot; a view of
    terminals opened with none starts the login shell — `ensureTerminal`, only then: when its last terminal closes or
    its shell ends, the view goes, `leaveTerminals` —, and so do ⌘T and a split (`splitFocused`: a split in the folder
    of the pane beside it). The launchers are buttons beside the tabs, in the toolbar only their marks where that says which it is (`markSays`): `runLauncher` turns the focused terminal into the
    launcher's (or puts one in its place, `into`, when its shell does not say it is at its prompt and nobody used it),
    or opens a tab when something runs or is half typed there; `offeredLaunchers` in `model.ts` says which
    are shown, by what `lookUpLaunchers` found on this computer; their marks are in `LauncherIcon.tsx`. A pane has a
    header only beside another one, since its tab says the rest; links — the web, hyperlinks a
    program prints (OSC 8) and the paths of pictures, web pages and PDFs in the text, `links.ts`, pure — show a picture
    over its link and, with ⌘-click, open it large in Adar (`LinkLayer.tsx`), a web page's file or a PDF with its app and the
    web beside the terminal (`components/web/`; with ⇧ too, in the browser); Adar takes that ⌘-click from the program, which keeps plain clicks; a letter held offers its accents as
    the Mac does in its text fields — `accents.ts`, pure: the Mac's lists and what each key does meanwhile; the letter
    typed first gives way to the one chosen — while the Mac's own press and hold is on, `AppInfo.pressAndHold`, and
    `settings.terminalPressAndHold` too), `commandMarks.ts` (the commands zsh ran, by the `OSC 7717` its start-up files print around each one, with how it
    ended: ⌘↑ and ⌘↓ go from one to another — `stepCommand` —, marked over the terminal with its time and Copy output),
    `GroupView.tsx` (a tab group's own view: its terminals in the folder its
    repositories share — `groupFolder`, or `TabGroup.folder` — with the group's repositories on the left) and
    `parts.tsx` (`StateDot`, in the accent or, on the tab bar, in each project's colour, whose shape says the state — a ring that turns at work, a dot
    when it has finished, one with a halo when it needs the user — and `ReminderMark`: the clock on a terminal's tab and in its pane's
    header while its agent has something set for later, with when). The tab bar, the toolbar's Terminal
    segment, a group's repositories and the worktrees section show only news (`useNews`: an agent that needs the user or finished in a terminal
    that is not in sight, and was not when it finished: `toldAfter`; never one at work). Closing a pane, a terminal tab, a project's tab or a group
    (`forgetGroup`) and quitting ask first about a program that runs there (`settings.terminalConfirmClose`) and,
    whatever that setting says, about what an agent set for later (`closeQuestion` in `model.ts`): nothing on screen
    shows a reminder going. The question says how it is had back (`claude --resume` restores a session's reminders,
    a single time only before it passed). While a terminal has the keyboard, ⌘K means clear (`commands.ts`:
    `IN_TERMINAL`), ⌘F finds in what the tab shows — its terminals, the open file, else the graph (`runCommand`) — and ⌘W closes its pane; elsewhere than macOS the native menu's shortcuts are turned
    off meanwhile (`terminalFocusChanged`), since Ctrl belongs to the shell. ⌘W is the terminals' in more places
    (`closeIsTerminals` in `actions/terminal.tsx`): wherever terminals are all there is in front — a tab's Terminal
    view, a group's view — whatever has the keyboard. It
    closes the pane in front and, with none left or none there, their view (`closeFocusedTerminal`: the tab shows its
    graph again, a group's view gives way to the tab behind), so a project's tab is only closed by ⌘W from where its
    graph shows. Close Tab picked by its name in the palette is the tab (`runCommand(id, true)`).
  - `components/web/` — a web page beside a terminal, from ⌘-click on its address there (the desktop app only; `openTerminalLink`):
    `webStore.ts` (one page for each owner of terminals, the width they share, what a failed load says) and `WebPane.tsx`
    (the bar over it; the page itself is a `<webview>` in `WebLayer`, at the root of the app and laid over `.web-slot`
    with CSS anchors, since one that moves in the document loads again). There are never three columns: beside a page
    only the focused pane shows, and in the agents view the page takes the place of the list. The terminal keeps the
    keyboard until the page is clicked; ⌘W closes the page that has it. It goes with the last terminal of its owner. What the main process refuses a page (a download, a pop-up window) comes as 'web-refused' and is offered in the browser.
    With the keyboard in a page `document.hasFocus()` is false: ask `userIsHere` (`lib/windowFocus.ts`).
  - `actions/review.tsx` — reviewing in Adar and keeping up: `openReview` (GitHub, GitLab, Bitbucket and Azure DevOps),
    `openInbox`, loading what the review shows, line comments kept for the review (`components/review/reviewStore.ts`,
    in localStorage until submitted, as the summary and verdict are), replies, resolve, Viewed marks (the service's on GitHub; elsewhere Adar's own,
    the head each file was viewed at, in localStorage — `settleReview` in `model.ts` says which changed since, and which
    threads a service kept on an earlier version's lines are now outdated), `submitReview`; `markSeen` and `setFollowing`
    (`settings.pullsSeen`, `pullsFollowed`, `pullsUnfollowed`). `components/review/` — the review view (a centre view:
    files with Viewed marks, all changes or since the last review, one file's diff with its threads in `ReviewDiff.tsx`,
    the conversation and the commits; the progress and the file filter only show with more than ten files, `MANY_FILES`; Esc goes back) and `ReviewPanel.tsx` (the right panel while reviewing: the kept
    comments, verdict, summary, Submit, reviewers, checks); pure helpers in `model.ts`. What changed since the user
    looked is pure in `lib/following.ts` (`pullNews`: the blue dot and its words); `components/pulls/InboxView.tsx` is
    the inbox of every open repository (a centre view; `inbox.ts` sorts it, `needsYou` is the toolbar's Reviews badge),
    `PullNews.tsx` the dot's chip in the left panel and on branch chips and the graph's marks (`useReviewMarks`), and
    `notices.ts` the notifications after each refresh while Adar is not in front (more than three become one).
  - `actions/markdown.tsx` — picking a Markdown file to preview and "Open Markdown Files with Adar by Default…".
    `components/markdown/` — the Markdown preview: `parse.ts` (pure, Adar's own parser, no dependency: GitHub's
    flavour into a tree — headings with their ids, nested and task lists, tables, fenced code, quotes and alerts,
    links and references, front matter, and the HTML READMEs are written with read into the same tree, never kept as
    HTML), `MarkdownView.tsx` (the tree drawn as React elements; code coloured with the diff's highlighter; links carry
    no href and pictures on the web are not fetched — the CSP would not let them — only named; what a link does and
    where a picture is read from is its `MarkdownHost`'s), `MarkdownReader.tsx` (a file read over the window, from
    `markdownStore.ts`: outline, Preview / Source, Edit — which gives way to Adar's editor —, links to other documents
    followed with Back, the file looked at again every second while it is open, Esc or ⌘W to leave) and `MarkdownPreview.tsx` (the diff view's Preview
    toggle for a changed Markdown file: the version the diff shows, with its pictures read from that revision —
    `paths.ts`, pure). Opened by: a Markdown file opened with Adar or `adar notes.md` (`useOpenRequests`), ⌘-click on
    its path in a terminal (`links.ts`: kind 'markdown'), File → Open Markdown File…, Preview on a file's menu.
  - `actions/editor.tsx` — editing files in Adar: a file of a repository open in a tab is edited in that tab's Files
    view (`editFile`, a centre view: `{ kind: 'files', path?, back? }`; the window's left panel gives way to the
    view's tree and the changes panel stays on the right), any other file in a sheet over the window (`openFile`,
    `FileSheet.tsx`); `openPath` opens what Adar is handed from outside by what it is; `settle` asks before text
    that was not saved is left for good (another file of the view, the sheet, the tab — a close guard —, quitting:
    `unsavedFileLines`), while leaving the Files view keeps its text. Opened by: Files on the toolbar's switch and
    ⌘⇧E, a file's name in the palette (`findFiles`), Edit on a diff (at the change in view: `lineOfChange`), on a
    file of the review of the worktree's own work (not of a pull request, whose branch may not be the one checked
    out) and on the file menus, ⌘-click on a path in a terminal (`links.ts`: kind 'code', with its `:line:column`), a file
    opened with Adar, File → Open File…, Edit in the Markdown reader. Show diff on a file (`showDiffOf`) opens what changed
    in it with the file as its `back`, so closing the diff goes back to the file.
    Drafts are here too: a file with no place yet (a note, a list of things to do), started with File → New Draft
    (⌘N), the tree's + or the palette (`newDraft`), shown in the Files view like a file (`openDraft`; the centre
    view is then `{ kind: 'files', draft }`, the draft's full path), kept by Adar as it is typed and listed above
    the tree of the tab it was started in, until it is saved (`saveDraftAs`: where the system's dialog says, after
    which it is a file like another and leaves the list) or discarded (`discardDraft`, which asks when it has
    text). Nothing is asked when a draft is left, since it is still there; one that says nothing is deleted when it
    is left (`tidyDraft`). `createInRepo` makes the file or folder the tree asked for, and lists the files again.
    `components/editor/` — `cm.ts` (all of CodeMirror that Adar uses, a lazy chunk: the state of a file's text, the
    theme and the token colours written with Adar's tokens — the diff's colours, `HighlightStyle` —, languages by
    file name from `@codemirror/language-data` plus Adar's own parser for KEY=value files, find and replace driven
    from `FindBar.tsx`; no completion, no linting: Adar edits text, it does not understand code), `editorStore.ts`
    (`useEditor`: what the page shows of each open file — `EditorDoc` — and, outside the store, its CodeMirror state,
    kept while the file is open whether or not it is on screen; `openDoc`, `saveDoc`, `checkDisk` — a file is looked
    at on disk every 1.5 s while shown: text without changes follows what an agent wrote, text with changes is kept
    and says the file changed under it, `keepMine` / `reloadDoc` —; line endings and a byte order mark are given
    back on save; text that was not saved lives in memory only, except a draft's — `EditorDoc.draft`, named by
    `title` —, which is written a moment after it was last typed in, `keepSoon`, and at once before it is left or
    Adar quits: `keepDraft`, `keepDrafts`), `drafts.ts` (which drafts each repository has: listed when its files are
    first shown, the ones that say nothing deleted that first time, an open one named by what is typed rather than
    by its file, which is a moment behind), `fileList.ts` (each repository's listing, listed
    again when the working tree gains or loses a file), `model.ts` (pure: the tree — `buildTree`, `visibleRows` —,
    the rows it shows — `shownRows`: the drafts under their heading, then the files, or what was found, and the row
    where a new name is typed; `folderFor`: where something new goes —, `findFiles`, `detectIndent`
    (in `packages/core/indent.ts`, which the phone reads too), `lineOfChange`, and what changed in the file for the marks in the gutter — `changedLines`), `FileTree.tsx` (the tree: it finds and opens, shows the drafts above the files, and makes a
    file or a folder whose name is typed where it goes — New File… / New Folder… on a row's menu, on the empty
    part of the tree and on the +; it does not rename, move or delete), `FilesView.tsx`, `FilesStart.tsx` (what it
    shows with no file open: the changed files, last written first, and the ones opened before — `startLists`, pure;
    `recent.ts` keeps their paths, never their text, in localStorage), `EditorPane.tsx` (one
    file, or one draft: its bar, what there is to say about it, the editor; a picture is shown instead, `Picture.tsx`
    and the phase 'picture' of its `EditorDoc`, looked at on disk as text is, and still looked for once it is gone; an
    .svg is text, with Preview on its bar) and `CodeEditor.tsx`. While an editor has the keyboard, ⌘F, ⌘D, ⌘] and ⌘[ are its own (CodeMirror takes
    them before the menu; `IN_EDITOR` in `commands.ts` is for when the menu does), and ⌘W closes the sheet or the
    Files view before the tab.
  - `actions/projects.tsx` — opening and closing projects: ⌘O is the palette with projects only (`paletteOpen: 'projects'`,
    `components/palette/projects.tsx`: open ones, recent ones, groups and the ways to open another folder), and ⌘O again the system's dialog;
    ⌘⇧T opens again the last one closed (`closed` in the store, while Adar runs), in its place, its group and its view.
    `store/recentTabs.ts` is ⌃Tab: projects by when they were last in front, with a list while ⌃ is held (`TabSwitcher.tsx`).
    ⌘⇧J (`nextAgent` in `actions/agents.tsx`) goes through the agents that need the user, the longest wait first, and back.
  - `commands.ts` — command registry shared by the native menu, shortcuts and the command palette. Focus Mode (⌘.,
    `toggleFocus` in the store) hides both side panels, and the Files view's tree, and puts back the ones that were there.
    A command's `shortcut` is what the shortcuts sheet lists (`?`, `modals/shortcuts.ts`) and what its button's
    tooltip says, never drawn on the button itself; its keys are in `src/shared/shortcuts.ts`.
  - `menubar/` — the menu bar panel (its own entry, `menubar.html`): `MenuBarPanel.tsx` (the agents by what they need, sorted
    as in the agents view — `buildBoard` —, and the open projects with something to push or pull), pure helpers in `model.ts`.
  - `components/` — `common` (Modal, which has the keyboard while it is open and gives it back — `modalFocus.ts`; a question
    starts on its main button, or on Cancel when it is `danger` or `startOnCancel` —, Button, dialogs, ContextMenu, toast, Avatar, Resizer, ErrorBoundary), `layout`
    (tabs, toolbar, the branch picker, welcome, logo; there is no status bar), `graph` (a commit's
    branches and tags go before its message, in no column of their own; its author is their picture, named once that
    column is widened), `sidebar`, `details` (commit details, staging, composer; `FileList.tsx` is the one list of changed
    files, here, in a review and on an agent's card: a file's name with its folder in grey after it and, from eleven on and until five
    are left, by folder, unless Paths or Folders was chosen: `viewMode.ts`; a folder of one changed file takes no row, staged or not (`among`), so that
    staging a file moves no other, `fileTree.ts`, pure;
    what is not committed is one list with a box per file — ticked is staged, whoever staged it, and half ticked is staged in
    part — or two, Changes and Staged, as whoever used Adar before 0.39 keeps them: `settings.changesLists`, `wipList.ts`, pure),
    `diff` (diff, blame, history; changed images in `ImageDiff.tsx`: side by side, swipe, onion skin and difference, with
    the changed pixels and areas found in `imageCompare.ts`;
    a file of a commit, a stash or a comparison opens in `ChangesView.tsx`, all of them one after another, generated and
    long ones folded: `changesModel.ts`; it shows under the graph, `GraphAndChanges.tsx` — `below` on its centre view —, and follows
    what is selected there, `selectedScope` in `details/selectedChanges.ts`, or takes the graph's place where both do not fit,
    `fitsBelow`, or when asked to; a commit of one file has that file on the bar), `conflicts`, `rebase`, `modals` (the settings have a
    section for each view — General for the whole app, Terminal, Graph, Files, Accounts —, and what a view can change itself is not repeated there, and a `SwitchRow` may stand for several settings), `palette`, `update`.
    A diff, a history, a blame, a reviewed file and the conflict tool share one bar (`FileBar` in `diff/parts.tsx`: the file,
    one or two buttons and a ⋯ with the rest) and `common/LineCounts.tsx` (+12 −3, a side with nothing says nothing).
    What a view can do beyond its main action is in its ⋯ and its context menu, not on the bar.
  - `components/sidebar/` — the left panel: `tree.ts` (pure: the sections and the order of their rows;
    a folder of one branch is that branch with its whole name), `storage.ts` (which sections
    are open, per repository: only Local until another one is opened).
  - `components/conflicts/` — `OperationBanner.tsx` ("Merging feature into main", with Skip, Abort and the one button that
    finishes, Continue; a merge's, Commit merge, is under its message in the changes panel, and here only while that is not in sight: `showsChanges`; the names come from the main process, `git/operationNames.ts` → `RepoInfo.operation`)
    and the conflict tool (`ConflictView.tsx`): the file itself in an editor, each conflict with both sides
    by the name of their branch, never ours and theirs, and Use main / Use feature / Use both over it. `merge.ts` is that
    editor (CodeMirror, lazy): git's markers stay in its text, hidden and protected (a conflict
    with a second `=======` shows them and is edited by hand), so undo brings a conflict back and
    what is saved is the text. The whole files side by side are in its ⋯. Mark resolved saves. Resolving the last one goes back to the graph, where the banner, or a merge's message, finishes.
  - The logo is `components/layout/Logo.tsx`, repeated as files: `build/icon.svg` (the macOS icon, 824 px in 1024;
    `scripts/render-icon.cjs` makes every PNG and the .icns), the tray icons and `site/public/assets`. At 32 px and below
    it is a heavier drawing (`build/icon-small.svg`, the favicon, the tray). `src/main/logo.test.ts` checks that the SVGs and the drawings in the code agree; run the scripts after changing them
    (`apple-touch-icon.png` and `og.jpg` in `site/public/assets` have none: make them again by hand).
  - `lib/` — lane colours, formatting, ref helpers, drag & drop, keyboard helpers; `providerAvatars.ts` batches the
    provider pictures `Avatar` asks for when Gravatar has none (`settings.providerAvatars`, only while pull requests are
    on for the active repository).
  - `styles/theme.css` — design tokens: the Basoa palette of the website mapped onto the app's names (dark = Gaua,
    light = Eguna), its greys without a tint so any accent sits on them. `--accent` is for lines, icons and text (deeper
    on light surfaces), fern until a colour is chosen; what must not follow it (danger, `--c-…`, `--state-needs-you-ink`,
    `--code-accent`, an open pull request) has a token of its own. Fills such as primary buttons use `--accent-fill` with `--accent-text` on top. Graph lanes are `--lane-1…6` (fern, moss, sea, heather,
    ember, sun) with `-ink` variants for text on their wash; tab groups use the same palette plus bone and mist, or a
    custom #rrggbb drawn through `lib/groupColors.ts` (`groupLine`/`groupInk`: `light-dark()` of the two theme versions;
    the picker is `components/common/ColourPicker.tsx`, the group's popover `components/layout/GroupColourPopover.tsx`).
    ALWAYS use CSS variables; dark and light themes must both work.
  - `assets/fonts/` — Geist, Geist Mono (OFL, same files as `site/src/fonts`), bundled so the app makes no font
    requests. Geist frames: tabs, bars, lists, menus, dialogs. Geist Mono (`--font-mono`, or `--font-name`, cut to sit
    beside Geist at the same size) is for what is in the middle: code, terminals, SHAs, the branches on the graph, the path
    over a file's text. The word "adar" of the brand is neither: it is Outfit, drawn (`AdarWord` in `Logo.tsx`, the site's lockups).
- `site/` — the project website (https://adargit.com): a separate npm project (Astro, static output) deployed by
  Cloudflare Pages from this repository (root directory `site`, `npm run build`, output `dist`), and rebuilt after each
  release through the deploy hook in `release.yml` (secret `CLOUDFLARE_DEPLOY_HOOK`). `src/views/` has the landing
  (`Home.astro`, in this order: the hero, the app's window — terminal, graph, files —, the agents and why not another
  terminal, Adar on the phone, what the name means, the rest of Git; the 3D scene, for the hero and the name, is hand-written WebGL2 in
  `src/scripts/branches.js`), `Agents.astro` (running AI
  coding agents in Adar's terminal, the reminders Claude Code sets there, reading their work, the editor for the small
  fix and the pull request, in that order; only what Adar already does. For the reminders, a terminal drawn as the
  landing's cards are — `.tmx` — with the app's own words), `Roadmap.astro` (renders the repository's `ROADMAP.md`, what
  comes next first, and the GitHub Releases at build time, folded but the last — `src/lib/roadmap.ts`,
  `src/lib/releases.ts`) and
  `Design.astro` (the Basoa design system; `src/lib/appTokens.ts` reads the app's own tokens from its `theme.css`), `Mobile.astro` (Adar Mobile: what it does, what it
  needs and how to link it; its pictures are those of `mobile/store/source/captures`, the stores' addresses are in `src/lib/url.ts` and their
  badges, in `public/assets/stores`, are Apple's and Google's own artwork: `Stores.astro` says the rules they come with) and `Privacy.astro` (Adar Mobile's
  privacy policy, which the stores and the app link to: change it with what the app handles, and its date); `src/pages/404.astro` is the trilingual not-found page. Shared layout/nav/footer/icon in `src/layouts` and
  `src/components`; tokens in `src/styles/tokens.css` (also published as `/tokens.css`); fonts self-hosted; build
  telemetry off; a page makes no request to anyone else. The website counts views and download clicks
  without cookies (`site/src/scripts/metrics.js`, `site/functions/metrics.js`, production-only Analytics Engine binding,
  `site/README.md`). Keep all other routes static. In `site/` run `npm run build` then `npm test`. On Cloudflare Pages (`CF_PAGES=1`) a build that
  cannot read the releases fails, so the live site keeps its downloads (`src/lib/releases.ts`; a `GITHUB_TOKEN` variable in
  the Pages project avoids the anonymous rate limit of its shared build machines). Separate from the app's own `theme.css`.
  Always link with `url()` from `src/lib/url.ts` (respects the base).
  The site is in English (root), Spanish (`/es`) and Basque (`/eu`) with localized slugs and anchors (`src/i18n/config.ts`:
  routes from `routes.ts`, anchors, `pageUrl()`). Pages in `src/pages/` are thin wrappers around the templates in `src/views/`; all copy lives
  in `src/i18n/` (`ui.ts` shared, `home.ts`, `agents.ts`, `guides.ts`, `alternatives.ts`, `comparisons.ts`, `clients.ts`, `platforms.ts`, `roadmap.ts`, `design.ts`, `mobile.ts`, `privacy.ts`).
  An address that goes away is redirected: `MOVED` in `routes.ts` and `public/_redirects` say the same.
  Adar is presented as a terminal for working with AI agents with a Git client and a file editor inside, in that order;
  only the pages people reach looking for a Git client keep that name for it. Do not say that other terminals lack what
  they have (iTerm2 and Warp also show an agent's state): check their documentation, as `tutorials/terminals.ts` cites it.
  What the site keeps to, checked by `tests/structure.test.mjs`: one language per page (in English and Spanish, Basque
  is only where the home page explains the name, translated, and in the design system's own names), the serif only for Basque words (`lang="eu"`) and the end of the home page's title, no small
  headings in capitals over a title, one button to download in a page besides the bar's, a screenshot of its own for each
  guide, twelve links in the footer, and GitKraken named only where products are compared, with the notice about trademarks.
  Guide copy also feeds the static Markdown editions under `/markdown/` and the experimental `/llms.txt` index.
  Strings for scripts reach the views through the
  layout's `#i18n` JSON (`t()` in `site.js`). Add every new string in all three languages. Illustrations of the app stay in
  English (its interface is English); ROADMAP.md items and release notes are shown as written.

## Conventions
- CSS class prefixes per module: `app-` shell, `ui-` common, `tb-`/`wl-` toolbar, tabs, welcome, `sb-` left
  panel, `gr-` graph, `det-` right panel, `diff-` diff/blame/history, `cf-` conflicts, `rb-` rebase, `md-` modals,
  `pal-` palette, `up-` updates, `mb-` menu bar panel, `pr-` pull requests, `rl-` reflog, `rv-` review, `ib-` pull
  request inbox, `tm-` terminals, `doc-` Markdown documents, `ed-` the file editor and its tree,
  `ag-` the agents view, `web-` a web page beside a terminal, `since-` the line since the last visit. Each module imports
  its own `.css` file.
- Interface rules (documented for people in the *App interface* chapter of the Basoa page, whose values are read from
  `theme.css`; `src/main/styles.test.ts` enforces what it can): radii come from the `--radius…` tokens, and a box
  inside a rounded one takes the outer radius minus the gap; interface text is `--fs-xs/-sm/-md/-lg` and never under
  11px (an avatar's initials scale with it); anything rounded has a real `border`, inset shadows are for straight marks; focus is a 2px `--focus` ring,
  inside in bars and lists, outside for a button on its own (`.ui-btn`); three levels of text (`--text-0…2`, the last one 4.5:1
  on every background) and four backgrounds (`--bg-0` content and tab strip, `--bg-2` bars and dialogs, `--bg-3` hover,
  `--bg-4` selected); what is selected gets that one grey fill everywhere, the accent being for the project in front, the
  current branch, the main action, links and a toggle that is on, never for decoration nor for the terminal that has the
  keyboard; a number is not shown when it is one and says nothing; a shortcut is said in a button's tooltip, the menus,
  the palette and the `?` sheet, never drawn on the page; a choice out of a few is `.ui-seg` (`.ui-seg-lg` in a main bar; the chosen one by its ARIA state), a name or a
  state is `.ui-tag`, grey unless it tells of an exception (`--tag`, `--tag-ink`), and pills are only for counts; heights
  are `--control-h`, `--control-h-row`, `--count-h` and `--field-h`; a colour behind or around something is a named share
  of it (`--tint`, `--wash`, `--wash-strong`, `--edge`, `--halo`); nothing is written in capitals
  nor heavier than 600; the toolbar and the
  terminal's bars start their content at `--bar-gutter`. `--bg-0` is repeated in
  `src/main/windowTheme.ts` for the native window's background (`nativeTheme` follows the theme setting).
- Tooltips are Adar's own (`components/common/Tooltip.tsx`, one `TooltipHost` per window; `tip.ts` is its pure part): an
  element says its own with `data-tip`, never with `title` (`styles.test.ts` checks it). The first line is the name, a
  shortcut in brackets at its end is drawn apart (`Settings (⌘,)`) and the lines after it are the detail. One that only
  repeats what its element reads shows when that text is cut. A person's is their `Avatar`'s (`data-tip-person`). An
  icon alone still needs its `aria-label`.
- Icons: `lucide-react`. Virtualised lists: `@tanstack/react-virtual`. Syntax highlighting: `highlight.js`.
- Do not add npm dependencies without discussing it first. `dependencies` holds only what the main process loads from
  `node_modules` when the app runs (node-pty): electron-builder copies every entry there into the app as it is.
  Whatever Vite bundles, which is every library of the renderer (React, zustand, xterm.js, CodeMirror, highlight.js,
  lucide), goes in `devDependencies`; listed as a dependency it would travel twice.

## Safety rules (keep them when changing code)
- Spawn git only through `GitContext` with argument arrays — never a shell. Reject user-supplied names/refs that start
  with `-`. Use `--pathspec-from-file` + `GIT_LITERAL_PATHSPECS` for path lists, except where git runs the user's hooks
  (`commit`): they would inherit it, so there each path goes as `:(literal)<path>`.
- Absolute paths handed to git (arguments, `GIT_INDEX_FILE`, sh lines) go through `gitPath(repo, p)` / `shellPath(p, repo)`,
  and absolute paths git prints through `nativePath(repo, p)`: inside WSL git only knows Linux paths.
- Mutating operations per repo run inside `ctx.exclusive(repo, …)`.
- Untrusted repositories: `openRepo` refuses (`UNTRUSTED_REPO`) repos whose local config runs commands until the user
  trusts them (Settings → General lists them and takes the trust back: `revokeTrust`, for the next time it is opened; a
  worktree has its main repository's); never execute files from a repository (see `openInEditor`), never write through
  symlinks, validate that paths stay inside the repo.
- Destructive actions confirm first (`confirm({ danger: true })`) and, where possible, push an undo entry. Undo/redo
  entries record HEAD and refuse to run when the repository changed since.
- Only a page's main frame may call the main process (`ipcMain.handle` in `index.ts`), never one inside it.
- Never log or persist credentials; redact `user:token@` in URLs.
- Terminals are the user's own shell. Of the renderer windows, only the main window may start or write to one
  (never the menu bar panel or the HTTP bridge). The separate mobile service may delegate terminal actions only
  to a linked device with the required grants on that folder. Observe without attaching to the renderer's
  stream. Require an exclusive current lease for typing. Local input takes priority. Never replay a keystroke.
  A launcher's command comes from the settings and nowhere else, and nothing read from a repository
  or from a terminal's output is ever run or typed (signals only change a dot or a tab's words; their text is cleaned
  before it is shown, and a command line is never logged or saved, not even to open a terminal again: only the settings'
  launcher is). The one thing of an agent's that reaches a command line is the id of its conversation, to resume it when
  Adar opens again, and only as a strict UUID (`isConversationId`, checked when it is heard and when it is read back);
  what was asked in it never leaves the hook. Of what an agent set for later Adar keeps when and
  whether it repeats: what the reminder will ask, and the agent's last message beside it in the hook's input, never
  leave the hook. A question about a line types that file's path in an agent's prompt (`askText`): only while an agent
  runs there, never in a shell, on one line with no control characters, never starting with what an agent reads as a
  command, and never with a line end: the user sends it. Files the user drops on a terminal type their
  paths and nothing else: quoted for its shell, never a line end, and not at all when a path has control characters.
  A link in a terminal only ever shows a picture, opens a web page, a PDF or a picture with its app, shows a Markdown
  document's preview, opens a file of text in Adar's editor, a page of the web beside it, or shows a file in its folder
  (`terminal/files.ts`): never runs anything.
- Web pages beside a terminal (`src/main/webPages.ts`) are untrusted: only the user's click opens one, never what a
  program prints; http and https only, wherever the page goes next; no preload, Node, files, downloads, certificates or
  permissions but copying text; a session of their own, never saved, where nobody is signed in. Nothing of a page is
  run or typed anywhere, and its address is never logged.
- Files edited in Adar (`src/main/files.ts`): only a regular file is read or written, never through a link (a link
  is refused and names the file it leads to; the folders above it may be links, and with a repository given the real
  file must still be inside it); Git's own files — anything inside a `.git` folder, hooks and config included — are
  never opened; a save is refused when the file is no longer the version the editor started from, and nothing is
  written over without the editor having seen it. The HTTP bridge and menu bar cannot read or save files.
  The opt-in mobile service must also verify the authorized root, device permissions and file version.
  Never accept an arbitrary path on the Mac from a mobile device. A file's text is never logged, and text that was not saved is never written anywhere
  (localStorage included): a .env is a file like another. The editor shows and writes text: it never runs a file.
  The one text written without being saved is a draft's, which is what a draft is for: a file the user started
  with no place yet, kept in Adar's own folder (`<userData>/drafts/…`), never inside a repository and never in
  localStorage. The unsaved changes of any real file stay in memory only, as before. A draft's text is not logged
  either, and its name (its first line) is cleaned of control characters before it is shown.
  What the tree makes in a repository (`createFile`, `createFolder`) is made inside it and replaces nothing: the
  name is checked on both sides (`checkNewPath`: no `..`, no full path, nothing of Git's own), a folder on the
  way that is a link must still lead inside the repository, and a file is made only where nothing is. Only a draft
  is ever deleted from here, and only from the folder Adar keeps them in.

- Markdown documents are untrusted text: the preview is built from Adar's own tree (`parse.ts`), never from the
  document's HTML (no `dangerouslySetInnerHTML`), a link never becomes an `href` (the web opens in the browser, another
  Markdown file in the preview, any other file is only shown in its folder: never opened or run), and only Markdown
  files and pictures are read for one, by the type of the real file.

## Testing
- During an edit, use `npm run test:changed` for tests affected by changes since HEAD, or keep `npm run test:watch`
  running for feedback on each save. To check just the source files touched in the current edit, use
  `npm run test:related -- <source paths>`. For a specific suite, use `npx vitest run <path>`. Run the full suite with
  `npm test` and typecheck with `npm run typecheck`. Backend tests create temporary repositories. UI logic has unit
  and server-side render tests.
- Real app, scripted: `scripts/e2e.sh <workdir> <steps.json> [--no-build]` builds into `<workdir>/out` (parallel-safe),
  launches Electron with `<workdir>/ud` as user data, never the system's keychain (`--use-mock-keychain`: with another `HOME` macOS asks about a missing one), and saves screenshots to `<workdir>/shots`. Steps: `{"size":[w,h]}`,
  `{"wait":ms}`, `{"js":"expr"}`, `{"jsFile":"/abs/file.js"}`, `{"shot":"name"}`, `{"drop":{"files":["/abs/file"],"on":"selector"}}`
  (files dragged in from outside and dropped on the middle of an element, with their real paths; `"hold":true` leaves
  them over it), `{"cdp":[{"method":"Input.dispatchKeyEvent","params":{…},"wait":ms}]}` (DevTools protocol commands in
  order: keys as the keyboard sends them, `autoRepeat` for a held one, and the mouse; `"at":"expr"` adds the {x, y} an
  expression in the page returns, such as where a link is), `{"menu":"close-tab"}` (a command of the native menu, as
  its item or its shortcut sends it: keys sent through `cdp` never reach the menu, which on macOS takes ⌘W, ⌘D and the
  like before the page); the menu bar panel: `{"panel":true}` opens
  it, `{"panelJs":"expr"}` runs in it, `{"panelShot":"name"}` captures it. Notifications are only logged
  (`[capture] notify …`); `{"clickNotice":true}` clicks the last one. A step can stub `document.hasFocus = () => false`
  so pull request notifications are sent. Load `scripts/e2e-helpers.js` first for
  `window.e2e` (click/type/key/drag/contextMenu/menuItem/waitFor/state/errors). `window.__adar = { store, api, updates,
  terminals, term, editor, editorText, editorView }` (`term(id)` is a terminal's xterm.js instance: its buffer, cols
  and rows; `editor` is the files open to edit — `useEditor` —, `editorText(path)` a file's text as the editor has it
  and `editorView(path)` its CodeMirror view, by the file's full path).
  Seed `<workdir>/ud/settings.json` with `{"openTabs":["/abs/repo"],"activeTab":"/abs/repo","autoFetchMinutes":0}`.
- Terminals in a scripted run: a view of terminals starts a shell by itself; `.tm-launcher` are the launchers'
  buttons; `window.__adar.api.terminalList()` / `terminalWrite(id, 'echo hi\\r')` drive a
  terminal (it runs the developer's own login shell); appending `"$ADAR_TERMINAL" working` (or `asks <text>`, `notify <text>`,
  `finished`, `idle`, `reminders [{"id":"a1","schedule":"0 9 * * *","recurring":false}]` for what the session has set
  for later: the whole list each time, `[]` for none; `conversation <uuid>` for the one it is in, `-` for none) as a line to
  `"$ADAR_SIGNALS"` there is what Claude Code's hooks do. Quitting and opening again is two runs on the same `<workdir>/ud`,
  the second with other steps and the same `settings.json` (`openTabs` decides which terminals come back). Started from inside an agent's
  session, a scripted run cannot sign the agents in its terminals in: check their hooks with the hooks file and a clean
  environment instead. A build made outside the project finds node-pty in the working
  directory. `npm install` runs `scripts/fix-node-pty.cjs`, which restores the execute bit node-pty's macOS prebuilds lack.
- The Markdown preview in a scripted run: `E2E_OPEN=/abs/file.md scripts/e2e.sh …` starts the app with that file, as
  when it is opened with Adar (`.doc-sheet` is the reader, `.doc-body` the document); the diff's Preview is
  in its ⋯ (`.diff-more-btn`, then `e2e.menuItem('Preview')`). The Finder's Open With and the default-app command need an installed build.
- The file editor in a scripted run: `setCenter(repo, { kind: 'files', path: 'src/a.ts' })` on the store (or the
  toolbar's Files and a click on an `.ed-row`) shows a file; `E2E_OPEN=/abs/file.json` starts the app with a
  file that is in no open repository, which opens in the sheet (`.ed-sheet`). Give the editor the keyboard with
  `editorView(path).focus()`, then type with `Input.insertText` and press keys (⌘S: `"modifiers":4`) through `cdp`
  steps; `.ed-find` is the find bar, `.ed-notice` what the file says (it changed on disk), `.ed-bar-dot` text that
  was not saved. `api.saveTextFile` from a step stands in for an agent writing the file. A run keeps the settings
  it ends with: a step that closes the tab leaves the next run without one, so seed `settings.json` again.
  Drafts and new files: `.ed-tree-new` is the tree's + (then `e2e.menuItem('New Draft')`), `.ed-row-draft` a
  draft's row and `.ed-row-drop` its ×, `.ed-row-field` the field a new name is typed in (`Input.insertText`, then
  Enter through a `cdp` step) and `.ed-row-problem` what is wrong with it; `api.listDrafts(repo)` says what is on
  disk. Nobody answers the system's save dialog in a scripted run: `ADAR_CAPTURE_SAVE_AS=/abs/file` is its answer
  (unset, it is cancelled). `window.__adarConfirmQuit()` is what quitting asks, drafts written first.
- Fixtures: `scripts/make-fixture-repo.sh <dir> [--conflict]` (demo repo + bare origin),
  `node scripts/make-big-repo.mjs <dir> [commits] [branches]` (performance).
- Speed of the graph's layout and of comparing file listings: `node --import tsx scripts/bench-graph.mjs`.
- Website: `cd site && npm install && npm run dev` (http://localhost:4321/), or `npm run build && npm run preview`
  to check the static output. Add `?capture` to a URL to keep WebGL frames readable by screenshot tools.
- The website's screenshots of the app (`site/src/assets`, at double resolution; `docs/screenshot.png` is the same file
  as `terminal.png`) are the real app in a scripted run on a demo repository: run `scripts/e2e.sh` with
  `HOME=<workdir>/home`, the repository at `<workdir>/home/Projects/<name>`, a `.zshrc` there for a short prompt and
  `E2E_OPEN=--force-device-scale-factor=2`. `screenshot.png`, `terminal.png` and `files.png` are the three views of the
  home page's window and share one size, 1440 x 880 and several projects open, in groups,
  each view from a project of another colour; the notes over them are placed by `NOTES` in `Home.astro`, so look at
  them after taking one again. `public/assets/og.jpg` (1200 x 630) shows `board.png`, the agents view. Any other is taken in a window of the size its subject needs
  (`{"size":[1200,700]}`), or cut to the dialog it shows. Agents in them are stand-ins: `terminalLaunchers` in the seeded
  settings pointing at scripts named `claude` and `codex` that print a session, set the terminal's title and append
  `"$ADAR_TERMINAL" working` or `asks <text>` to `"$ADAR_SIGNALS"`, then wait (`exec cat`). Never the real programs.
  `scripts/screenshots/` (macOS) does this for most of them: `projects.sh <workdir>` takes the ones with agents and
  `guides.sh <workdir>` eleven of the guides'. Look at them, then `projects-install.py` or `guides-install.py` puts them in place.
- Pull requests without touching GitHub, GitLab, Bitbucket or Azure DevOps: unpackaged builds send API calls to
  `ADAR_GITHUB_API=http://127.0.0.1:<port>` / `ADAR_BITBUCKET_API=http://127.0.0.1:<port>` / `ADAR_GITLAB_URL=http://127.0.0.1:<port>`
  (gitlab.com's stand-in; its API under `/api/v4`) / `ADAR_AZURE_URL=http://127.0.0.1:<port>` (dev.azure.com's stand-in;
  organizations under it) when set (a fake API server), and `ADAR_HOSTING_LOOPBACK=1` lets a GitLab instance, GitHub
  Enterprise or Data Center server be `http://127.0.0.1:<port>`. Signing in from the browser: `ADAR_GITHUB_WEB` (github.com's
  `/login/device/code` and `/login/oauth/access_token`) and `ADAR_GITHUB_CLIENT_ID` (any id, before Adar has its own); in
  scripted runs `openExternal` only logs the address, so the developer's browser never opens. For GitHub put a fake `gh`
  first on `PATH` (it must print a token for `gh auth token`, or exit 1 to be signed out) and point `GH_CONFIG_DIR` at a
  `hosts.yml` with `user:`; the same for `glab`. Run the app's git with `GIT_CONFIG_GLOBAL=<file>` and `GIT_CONFIG_NOSYSTEM=1`
  so the developer's credential helpers are never asked (a `credential.helper = store --file=<file>` there stands in for
  one). Serve the `git@github.com:…`,
  `git@gitlab.com:…`, `git@bitbucket.org:…` or `ssh://git@<host>:7999/…` origin from a local bare repository through
  `GIT_SSH_COMMAND` (name the script `ssh` so git passes the port; `url.<x>.insteadOf` would change what
  `git remote -v` shows).
- Updater end to end with packaged builds: `scripts/test-updater.sh <workdir>` (must print `UPDATER TEST PASSED`);
  `--admin-sim` takes the administrator path without the dialog, `--admin` makes the folder read-only and needs a person
  to type an administrator's password.

## Commands
- `npm run dev` (desktop app with hot reload, beside the installed one: its data is in `.adar-dev`, or `ADAR_USER_DATA`; a change
  in the main process needs it started again, or `-- --watch`, which ends its terminals each time), `npm run web` (browser), `npm run build`, `npm run dist` (local .dmg/.zip),
  `npm run dist:win` / `npm run dist:linux` (x64 NSIS installer / AppImage + .deb; best built on their own system).
- Release: bump the version (`npm version x.y.z`), push the tag; `.github/workflows/release.yml` builds macOS, Windows
  and Linux on their own runners, uploads everything to a draft release, verifies the assets and publishes it. Installed
  apps pick it up through the in-app updater. macOS assets keep their arch-only names (`Adar-<v>-arm64.zip`), which
  installed apps look for; Windows/Linux assets name their system and are never .zip/.dmg.
- Release notes: write `build/release-notes.md` in the release commit, together with the version bump. It is the GitHub
  release body and is also bundled into the app, whose What's new panel (`components/update/WhatsNew.tsx`) shows it,
  without its Install section, the first time a newer version runs (`settings.lastRunVersion`). A test checks that it
  names the version's assets (`Adar-<v>-…`).
