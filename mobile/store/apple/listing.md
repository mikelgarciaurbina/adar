# App Store Connect: texts to paste

Made by `source/listings.py` from `source/texts.json`. Text in [BRACKETS] is for you to fill in.

## App name (28 of 30 characters)

```text
Adar: Agents, Terminal & Git
```

## Subtitle (28 of 30 characters)

```text
Your coding agents, anywhere
```

## Promotional text (164 of 170 characters)

```text
Your agents keep working on your Mac. See which one needs you, answer from your iPhone, read every line they changed and commit it before you are back at your desk.
```

## Keywords (99 of 100 bytes)

```text
developer,code,diff,commit,branch,pull,request,merge,review,repository,remote,shell,worktree,editor
```

## Description (2411 of 4000 characters)

```text
Adar puts the coding agents that run on your Mac in your pocket. Leave them working, step away from the desk and carry on from your iPhone or iPad: see who is busy, who has finished and who is waiting for you.

Nothing moves to the cloud. Your files, your terminals and Git stay on your Mac. Adar on your iPhone or iPad is a window onto that work, through a private link that you approve yourself.

ANSWER YOUR AGENTS
• One list with every agent, in every project, sorted by what it needs from you
• When Claude Code asks for permission, read the exact command and allow it once or reject it
• Write to an agent, or attach a picture, in the same session you left open
• See which files changed since you last asked for something

USE THE REAL TERMINAL
• The same terminals as on your Mac, live, not a summary of them
• Start Claude Code, Codex or a plain shell in any project
• Esc, Tab, Ctrl and the arrows one tap away, and hardware keyboard shortcuts
• Whoever is at the Mac always has priority over the keyboard

UNDERSTAND YOUR REPOSITORY
• A commit graph with branches, tags, merges and worktrees
• Diffs with syntax colors, side by side when there is room
• Stage a file, or only the part you want
• Commit, push, pull, merge, rebase and solve conflicts
• Open a file, fix it and save it

REVIEW PULL REQUESTS
• GitHub, GitLab, Bitbucket and Azure DevOps, with the accounts already set up on your Mac
• Checks, threads, files and commits in one place
• Comment, approve, ask for changes or merge

MADE FOR EVERY SCREEN
• One hand on iPhone, both sides of the fold on iPhone Duo, and up to three panels on iPad
• Light and dark themes

PRIVATE BY DESIGN
• Your device talks to your Mac over your own Tailscale network
• No Adar account and no Adar server in between
• You check a code on both screens before a device is linked
• You choose what each device may do in each project, and can take it back at any time
• No ads, no tracking, no analytics

WHAT YOU NEED
• A Mac with Adar installed, turned on and with mobile access enabled in Settings
• Tailscale on both the Mac and this device, signed in to the same private network
• Adar for Mac is open source

Adar shows its alerts while the app is open. It does not send push notifications.

Claude Code, Codex, GitHub, GitLab, Bitbucket, Azure DevOps and Tailscale belong to their owners. Adar is an independent project and is not affiliated with them.
```

## Copyright (17 of 200 characters)

```text
2026 Mikel García
```

## Support URL

```text
https://github.com/mikelgarciaurbina/adar/issues
```

## Marketing URL (optional)

```text
https://adargit.com
```

## Privacy policy URL

```text
https://adargit.com/privacy
```

## Notes for App Review (2247 of 4000 bytes)

```text
WHAT THE APP IS
Adar is the companion of Adar for Mac, a free and open source terminal with a Git client (https://github.com/mikelgarciaurbina/adar). It shows and controls the terminals and repositories of a Mac that belongs to the user. It is not a client for a cloud service, it sells nothing and it has no store.

GUIDELINE 4.2.7
- The app connects only to a Mac that the user owns, after that Mac approves it.
- The connection goes over the user's own private network (Tailscale). There is no server of ours.
- All software runs on the Mac. The app receives text and structured data and draws its own native interface. It does not mirror the Mac's screen.
- There is no account to create, in the app or elsewhere.

WHY THERE IS NO DEMO ACCOUNT
There are no accounts. The app needs a Mac to connect to. This video shows the whole flow on a real device, from linking to a commit: [LINK TO THE VIDEO]

HOW TO TEST IT (about ten minutes, with one Mac)
1. On the Mac, install Tailscale and sign in. Install Adar from https://adargit.com and open it.
2. On the device, install Tailscale and sign in with the same account.
3. In Adar for Mac, open any folder with a Git repository (File > Open Repository).
4. In Adar for Mac, open Settings > Mobile, enable access and press Show QR code.
5. In the app, press Scan QR code and point at the code. No camera? Press Use code and type the address, fingerprint and code shown on the Mac.
6. Check that the six digits match and accept on the Mac. Choose Select all projects.
7. In the app: Projects > your project > Graph, Changes, Files or Terminal.
Claude Code and Codex are optional. A plain shell works without them.

PERMISSIONS
- Camera: only to read the QR code. Pictures are not kept.
- Photos: only the picture the user picks to attach.
- Local network: to reach the user's Mac.
- Face ID: optional lock for the app.

WEB PAGES
An HTTPS link in a terminal, a document or a pull request can be opened inside the app after a tap. There is no address field, and opening another site from a page asks first. The age rating declares unrestricted web access for this reason.

ENCRYPTION
Only standard TLS from the system, to talk to the user's Mac.

CONTACT
[NAME, PHONE AND EMAIL OF THE REVIEW CONTACT]
```
