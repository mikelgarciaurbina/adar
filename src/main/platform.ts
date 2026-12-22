// Host capabilities that differ between Electron and the browser dev bridge.
// The git backend only talks to the host through this interface.

import type { AgentNotice } from '@shared/agents'
import type { PullNotice } from '@shared/review'
import type { TerminalNotice } from '@shared/terminal'
import type { SecretBox } from './hosting/auth'

export interface PlatformAdapter {
  isElectron: boolean
  appVersion: string
  /** Directory for settings.json / recents.json. */
  userDataDir: string
  pickDirectory(opts?: { title?: string; defaultPath?: string }): Promise<string | null>
  /** Native picker for one file; absent where there is none (browser). */
  pickFile?(opts: { title: string; defaultPath?: string; filters: Array<{ name: string; extensions: string[] }> }): Promise<string | null>
  /** The system's dialog to choose where something is saved (it asks before replacing a file); absent in the browser. */
  pickSaveFile?(opts: { title: string; defaultPath?: string }): Promise<string | null>
  /** macOS: the bundle id of the installed app, which the system can open files with; absent in development builds and elsewhere. */
  bundleId?: string
  openExternal(url: string): Promise<void>
  showInFolder(path: string): Promise<void>
  /** Open a file with its own app (the browser for a web page); absent where there is none (browser). */
  openFile?(path: string): Promise<void>
  /** A system notification about a pull request of `repo`; a click opens it in Adar. Absent where there are none (browser). */
  notify?(repo: string, notice: PullNotice): void
  /** A system notification about a commit or push Adar did not make; a click sends an 'open-agent' event. */
  notifyAgent?(notice: AgentNotice): void
  /** A system notification about a terminal; a click sends an 'open-terminal' event. */
  notifyTerminal?(notice: TerminalNotice): void
  launchersFound?(ids: string[]): void
  /** HTTP client for web APIs (Electron's net.fetch follows the system proxy). Default: the global fetch. */
  fetch?: (input: string, init?: RequestInit) => Promise<Response>
  /** Encryption with a key the operating system protects, for tokens kept on disk; absent when unsupported. */
  secrets?: SecretBox
  /** Development only: a stand-in for https://api.github.com on 127.0.0.1 (ADAR_GITHUB_API, unpackaged builds). */
  githubApi?: string
  /** Development only: a stand-in for https://github.com's sign-in pages on 127.0.0.1 (ADAR_GITHUB_WEB). */
  githubWeb?: string
  /** Development only: an OAuth app to sign in from the browser with, before Adar has its own (ADAR_GITHUB_CLIENT_ID). */
  githubClientId?: string
  /** Development only: a stand-in for https://api.bitbucket.org/2.0 on 127.0.0.1 (ADAR_BITBUCKET_API). */
  bitbucketApi?: string
  /** Development only: a stand-in for https://gitlab.com on 127.0.0.1 (ADAR_GITLAB_URL; its API under /api/v4). */
  gitlabCom?: string
  /** Development only: a stand-in for https://dev.azure.com on 127.0.0.1 (ADAR_AZURE_URL; organizations under it). */
  azureDevOps?: string
  /** Development only: accept http://127.0.0.1 Bitbucket and GitLab servers (ADAR_HOSTING_LOOPBACK=1, unpackaged builds). */
  allowLoopbackServers?: boolean
}
