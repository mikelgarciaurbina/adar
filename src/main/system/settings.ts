// Persistent app settings (<userDataDir>/settings.json), recent repositories
// (<userDataDir>/recents.json) and trusted repositories (<userDataDir>/trusted.json).
// Writes are atomic (tmp file + rename) and serialised.

import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { agentOfCommand, DEFAULT_TERMINAL_LAUNCHERS, MAX_TERMINAL_LAUNCHERS, sanitizeTerminalLaunchers, TERMINAL_CURSORS, TERMINAL_VIEWS, type TerminalViewMode } from '@shared/terminal'
import type { HostingServer, ServerAuth } from '@shared/hosting'
import { normalizeHexColor } from '@shared/groupColor'
import { isProjectIcon } from '@shared/projectIcon'
import {
  DEFAULT_SETTINGS,
  LEGACY_GROUP_COLORS,
  MAX_PULLS_SEEN,
  TAB_GROUP_COLORS,
  type AppSettings,
  type PullSeen,
  type CustomGroupColor,
  type GroupColor,
  type RecentRepo,
  type TabGroup,
  type TabGroupColor
} from '@shared/types'
import { UNRECORDED_VERSION } from '@shared/update'

export const MAX_RECENTS = 30
export const MAX_TAB_GROUPS = 100
export const MAX_RECENT_GROUP_COLORS = 8
const MAX_GROUP_NAME = 80
/** Trusted repositories kept (most recently trusted first). */
export const MAX_TRUSTED = 1000

/** Allowed values for enum-like string settings (anything else is ignored). */
const ENUMS: Partial<Record<keyof AppSettings, readonly string[]>> = {
  theme: ['dark', 'light', 'system'],
  defaultPullMode: ['ff-only', 'merge', 'rebase'],
  diffViewMode: ['unified', 'split'],
  imageDiffMode: ['side', 'swipe', 'onion', 'difference'],
  githubAuth: ['', 'gh', 'token', 'browser'],
  bitbucketAuth: ['', 'token'],
  terminalCursor: TERMINAL_CURSORS,
  changesLists: ['one', 'two']
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** A saved group colour: a current one, a custom #rrggbb, an older name mapped to its Basoa colour, or mist. */
function groupColor(raw: unknown): GroupColor {
  if (typeof raw !== 'string') return 'mist'
  if ((TAB_GROUP_COLORS as readonly string[]).includes(raw)) return raw as TabGroupColor
  if (raw.startsWith('#')) return normalizeHexColor(raw) ?? 'mist'
  return Object.hasOwn(LEGACY_GROUP_COLORS, raw) ? LEGACY_GROUP_COLORS[raw] : 'mist'
}

function knownColor(raw: unknown): GroupColor | null {
  if ((TAB_GROUP_COLORS as readonly unknown[]).includes(raw)) return raw as TabGroupColor
  return typeof raw === 'string' && raw.startsWith('#') ? normalizeHexColor(raw) : null
}

/** Recent custom group colours: well-formed, without repeats, at most MAX_RECENT_GROUP_COLORS. */
function sanitizeRecentGroupColors(raw: unknown): CustomGroupColor[] | null {
  if (!Array.isArray(raw)) return null
  const colors = raw.map(normalizeHexColor).filter((c): c is CustomGroupColor => c !== null)
  return [...new Set(colors)].slice(0, MAX_RECENT_GROUP_COLORS)
}

/** Well-formed groups only: known colours, absolute paths, each repository in one group, unique ids. */
export function sanitizeTabGroups(raw: unknown): TabGroup[] | null {
  if (!Array.isArray(raw)) return null
  const out: TabGroup[] = []
  const ids = new Set<string>()
  const taken = new Set<string>()
  for (const g of raw) {
    if (!isPlainObject(g) || typeof g.id !== 'string' || !g.id || g.id.length > 64 || ids.has(g.id) || !Array.isArray(g.repos)) continue
    const repos = g.repos.filter((p): p is string => typeof p === 'string' && path.isAbsolute(p) && !taken.has(p))
    const unique = [...new Set(repos)]
    if (!unique.length) continue
    ids.add(g.id)
    for (const p of unique) taken.add(p)
    out.push({
      id: g.id,
      name: typeof g.name === 'string' ? g.name.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_GROUP_NAME) : '',
      color: groupColor(g.color),
      repos: unique,
      collapsed: g.collapsed === true,
      ...(typeof g.folder === 'string' && path.isAbsolute(g.folder) && g.folder.length <= 4096 ? { folder: g.folder } : {}),
      ...(isProjectIcon(g.icon) ? { icon: g.icon } : {})
    })
    if (out.length >= MAX_TAB_GROUPS) break
  }
  return out
}

/** A Bitbucket, GitLab or Azure DevOps server's web address: https (no credentials, query or fragment), without a trailing slash; null if not one. */
export function normalizeServerUrl(raw: unknown, allowLoopbackHttp = false): string | null {
  if (typeof raw !== 'string') return null
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  const loopback = allowLoopbackHttp && u.protocol === 'http:' && u.hostname === '127.0.0.1'
  if ((u.protocol !== 'https:' && !loopback) || u.username || u.password || u.search || u.hash) return null
  return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}`
}

const SERVER_AUTH: readonly ServerAuth[] = ['token', 'gh', 'glab', 'git']

/** Well-formed Bitbucket, GitLab, GitHub Enterprise and Azure DevOps servers: a valid address, lower-case hosts, how Adar signs in, no duplicates. */
export function sanitizeServers(raw: unknown): HostingServer[] | null {
  if (!Array.isArray(raw)) return null
  const out: HostingServer[] = []
  for (const s of raw) {
    if (!isPlainObject(s)) continue
    const url = normalizeServerUrl(s.url, true)
    if (!url || out.some((x) => x.url === url)) continue
    const hosts = Array.isArray(s.hosts) ? s.hosts.filter((h): h is string => typeof h === 'string' && /^[a-z0-9.-]+(:\d+)?$/i.test(h)).map((h) => h.toLowerCase()) : []
    const auth = typeof s.auth === 'string' && SERVER_AUTH.includes(s.auth as ServerAuth) ? (s.auth as ServerAuth) : undefined
    out.push({ url, hosts: [...new Set(hosts)].slice(0, 20), ...(auth && auth !== 'token' ? { auth } : {}) })
    if (out.length >= 50) break
  }
  return out
}

/**
 * Keep only known keys whose value has the same shape as the default.
 * Unknown keys and wrongly-typed values are ignored (the default/current value wins).
 */
/** "host/owner/name#12" (GitLab groups may nest: owner has slashes). */
const PULL_KEY = /^[a-z0-9.:-]{1,200}\/[^\s#]{1,400}#\d{1,9}$/i

/** Pull requests last looked at: valid keys and marks only, the most recent MAX_PULLS_SEEN. */
export function sanitizePullsSeen(raw: unknown): Record<string, PullSeen> | null {
  if (!isPlainObject(raw)) return null
  const marks: Array<[string, PullSeen]> = []
  for (const [key, v] of Object.entries(raw)) {
    if (!PULL_KEY.test(key) || !isPlainObject(v)) continue
    const { head, at } = v as Record<string, unknown>
    if (typeof head !== 'string' || !/^[0-9a-f]{7,40}$/i.test(head) || typeof at !== 'string' || Number.isNaN(Date.parse(at))) continue
    marks.push([key, { head: head.toLowerCase(), at }])
  }
  marks.sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at))
  return Object.fromEntries(marks.slice(0, MAX_PULLS_SEEN))
}

const MAX_TERMINAL_VIEWS = 300
const MAX_TAB_COLORS = 300
/** Number settings kept inside a range. */
const NUMBER_RANGES: Record<string, readonly [number, number]> = {
  editorFontSize: [8, 32],
  terminalFontSize: [8, 32],
  terminalDockHeight: [120, 2000]
}

export function sanitizeSettings(base: AppSettings, rawPatch: unknown): AppSettings {
  const out: AppSettings = structuredClone(base)
  if (!isPlainObject(rawPatch)) return out
  let patch: Record<string, unknown> = rawPatch
  // Legacy diff modes (before layout and full-file were separate settings).
  // 'hunk' showed only the changed hunks, 'inline' the whole file.
  if (patch.diffViewMode === 'hunk' || patch.diffViewMode === 'inline') {
    const legacy = patch.diffViewMode
    patch = { ...patch, diffViewMode: 'unified', ...('diffFullFile' in patch ? {} : { diffFullFile: legacy === 'inline' }) }
  }
  const target = out as unknown as Record<string, unknown>
  const defaults = DEFAULT_SETTINGS as unknown as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!(key in patch)) continue
    const value = patch[key]
    const def = defaults[key]
    if (key === 'activeTab') {
      if (value === null || typeof value === 'string') target[key] = value
      continue
    }
    if (key === 'tabGroups') {
      const groups = sanitizeTabGroups(value)
      if (groups) target[key] = groups
      continue
    }
    if (key === 'tabColors') {
      if (isPlainObject(value)) {
        const colors: Record<string, GroupColor> = {}
        for (const [repo, raw] of Object.entries(value).slice(-MAX_TAB_COLORS)) {
          const color = knownColor(raw)
          if (path.isAbsolute(repo) && color) colors[repo] = color
        }
        target[key] = colors
      }
      continue
    }
    if (key === 'tabIcons') {
      if (isPlainObject(value)) {
        const icons = Object.entries(value).filter((e): e is [string, string] => path.isAbsolute(e[0]) && isProjectIcon(e[1]))
        target[key] = Object.fromEntries(icons.slice(-MAX_TAB_COLORS))
      }
      continue
    }
    if (key === 'accentColor') {
      target[key] = knownColor(value) ?? target[key]
      continue
    }
    if (key === 'recentGroupColors') {
      const colors = sanitizeRecentGroupColors(value)
      if (colors) target[key] = colors
      continue
    }
    if (key === 'pullsSeen') {
      const seen = sanitizePullsSeen(value)
      if (seen) target[key] = seen
      continue
    }
    if (key === 'pullsFollowed' || key === 'pullsUnfollowed') {
      if (Array.isArray(value)) target[key] = [...new Set(value.filter((v): v is string => typeof v === 'string' && PULL_KEY.test(v)))].slice(-MAX_PULLS_SEEN)
      continue
    }
    if (key === 'terminalLaunchers') {
      const launchers = sanitizeTerminalLaunchers(value)
      if (launchers) target[key] = launchers
      continue
    }
    if (key === 'terminalAgentsOffered') {
      if (Array.isArray(value)) target[key] = DEFAULT_TERMINAL_LAUNCHERS.map((l) => l.id).filter((id) => value.includes(id))
      continue
    }
    if (key === 'terminalViews') {
      if (isPlainObject(value)) {
        const views: Record<string, TerminalViewMode> = {}
        for (const [repo, view] of Object.entries(value).slice(-MAX_TERMINAL_VIEWS)) {
          if (path.isAbsolute(repo) && (TERMINAL_VIEWS as readonly unknown[]).includes(view)) views[repo] = view as TerminalViewMode
        }
        target[key] = views
      }
      continue
    }
    if (key in NUMBER_RANGES) {
      const [min, max] = NUMBER_RANGES[key]
      if (typeof value === 'number' && Number.isFinite(value)) target[key] = Math.min(max, Math.max(min, Math.round(value)))
      continue
    }
    if (key === 'bitbucketServers' || key === 'gitlabServers' || key === 'azureServers' || key === 'githubServers') {
      const servers = sanitizeServers(value)
      if (servers) target[key] = servers
      continue
    }
    if (Array.isArray(def)) {
      if (Array.isArray(value) && value.every((v) => typeof v === 'string')) target[key] = [...value]
      continue
    }
    if (isPlainObject(def)) {
      if (isPlainObject(value)) {
        const merged: Record<string, unknown> = { ...(target[key] as Record<string, unknown>) }
        for (const sub of Object.keys(def)) {
          if (sub in value && typeof value[sub] === typeof def[sub]) merged[sub] = value[sub]
        }
        target[key] = merged
      }
      continue
    }
    if (typeof def === 'number') {
      if (typeof value === 'number' && Number.isFinite(value)) target[key] = value
      continue
    }
    const allowed = ENUMS[key as keyof AppSettings]
    if (allowed) {
      if (typeof value === 'string' && allowed.includes(value)) target[key] = value
      continue
    }
    if (typeof value === typeof def) target[key] = value
  }
  return out
}

function sanitizeRecents(raw: unknown): RecentRepo[] {
  if (!Array.isArray(raw)) return []
  const out: RecentRepo[] = []
  const seen = new Set<string>()
  for (const r of raw) {
    if (!isPlainObject(r) || typeof r.path !== 'string' || !r.path || seen.has(r.path)) continue
    seen.add(r.path)
    out.push({
      path: r.path,
      name: typeof r.name === 'string' && r.name ? r.name : path.basename(r.path),
      lastOpened: typeof r.lastOpened === 'number' && Number.isFinite(r.lastOpened) ? r.lastOpened : 0,
      ...(r.plain === true ? { plain: true } : {})
    })
  }
  out.sort((a, b) => b.lastOpened - a.lastOpened)
  return out.slice(0, MAX_RECENTS)
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch (err) {
    // The next save writes over it: what could not be read stays beside it.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') await fs.copyFile(file, `${file}.bad`).catch(() => undefined)
    return undefined
  }
}

function sanitizeTrusted(raw: unknown): string[] {
  const list = isPlainObject(raw) && Array.isArray(raw.repos) ? raw.repos : []
  return [...new Set(list.filter((p): p is string => typeof p === 'string' && path.isAbsolute(p)))].slice(0, MAX_TRUSTED)
}

/** Write JSON atomically: mkdir -p, write a sibling tmp file, rename over the target. */
export async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    await fs.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
    await fs.rename(tmp, file)
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined)
    throw err
  }
}

/** Launchers saved by an Adar that knew fewer agents get the new ones, once. */
export function offerNewAgents(settings: AppSettings, saved: unknown): void {
  if (!isPlainObject(saved) || !Array.isArray(saved.terminalLaunchers)) return
  const offered = Array.isArray(saved.terminalAgentsOffered) ? settings.terminalAgentsOffered : ['claude', 'codex']
  const has = settings.terminalLaunchers
  const added = DEFAULT_TERMINAL_LAUNCHERS.filter((l) => !offered.includes(l.id) && !has.some((h) => h.id === l.id || agentOfCommand(h.command) === l.id))
  settings.terminalLaunchers = [...has, ...added.map((l) => ({ ...l }))].slice(0, MAX_TERMINAL_LAUNCHERS)
  settings.terminalAgentsOffered = [...DEFAULT_SETTINGS.terminalAgentsOffered]
}

/** Until 0.38 a project showed its graph unless told otherwise, and only the others were saved: those known then keep it. */
export function keepGraphs(settings: AppSettings, saved: unknown, known: readonly string[]): void {
  if (!isPlainObject(saved) || !('graphPageSize' in saved)) return
  const views = new Map<string, TerminalViewMode>()
  // Only the last MAX_TERMINAL_VIEWS are kept: `known` goes from the least to the most likely to be opened.
  for (const [p, view] of [...known.map((k) => [k, 'graph'] as const), ...Object.entries(settings.terminalViews)]) {
    views.delete(p)
    views.set(p, view)
  }
  settings.terminalViews = Object.fromEntries([...views].slice(-MAX_TERMINAL_VIEWS))
}

/** Until 0.38 the changes were always in two lists: whoever used it keeps them. */
export function keepLists(settings: AppSettings, saved: unknown): void {
  if (isPlainObject(saved) && 'graphPageSize' in saved && !('changesLists' in saved)) settings.changesLists = 'two'
}

export class SettingsStore {
  private readonly settingsFile: string
  private readonly recentsFile: string
  private readonly trustedFile: string
  private settings: AppSettings | null = null
  private recents: RecentRepo[] | null = null
  private trusted: string[] | null = null
  private loading: Promise<void> | null = null
  private writeChain: Promise<void> = Promise.resolve()

  constructor(userDataDir: string) {
    this.settingsFile = path.join(userDataDir, 'settings.json')
    this.recentsFile = path.join(userDataDir, 'recents.json')
    this.trustedFile = path.join(userDataDir, 'trusted.json')
  }

  private load(): Promise<void> {
    if (!this.loading) {
      this.loading = (async () => {
        const [s, r, t] = await Promise.all([readJson(this.settingsFile), readJson(this.recentsFile), readJson(this.trustedFile)])
        this.settings = sanitizeSettings(DEFAULT_SETTINGS, s)
        offerNewAgents(this.settings, s)
        keepLists(this.settings, s)
        // Saved by an Adar that did not record lastRunVersion yet (Adar writes every setting, unlike hand-written seeds
        // such as the e2e ones): this run follows an update, so What's new shows once.
        if (isPlainObject(s) && !('lastRunVersion' in s) && 'skippedUpdateVersion' in s) this.settings.lastRunVersion = UNRECORDED_VERSION
        this.recents = sanitizeRecents(r)
        const firstRun = t === undefined && !(await fs.stat(this.trustedFile).then(() => true, () => false))
        if (firstRun) {
          // The trust gate is new: repositories the user already opened in Adar (open tabs, recents) stay trusted.
          const known = [...this.settings.openTabs, ...this.recents.map((x) => x.path)]
          this.trusted = sanitizeTrusted({ repos: known })
          void this.persist(this.trustedFile, { version: 1, repos: this.trusted }).catch(() => undefined)
        } else {
          // A corrupt file trusts nothing (fail closed); it is rewritten on the next trustRepo().
          this.trusted = sanitizeTrusted(t)
        }
        const { tabGroups, tabColors, openTabs } = this.settings
        keepGraphs(this.settings, s, [
          ...[...this.trusted].reverse(),
          ...Object.keys(tabColors),
          ...tabGroups.flatMap((g) => g.repos),
          ...this.recents.map((x) => x.path).reverse(),
          ...openTabs
        ])
      })()
    }
    return this.loading
  }

  /** Queue a write after previous ones; failures are swallowed so the chain survives. */
  private persist(file: string, data: unknown): Promise<void> {
    const next = this.writeChain.then(() => writeJsonAtomic(file, data))
    this.writeChain = next.catch(() => undefined)
    return next
  }

  async getSettings(): Promise<AppSettings> {
    await this.load()
    return structuredClone(this.settings!)
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    await this.load()
    this.settings = sanitizeSettings(this.settings!, patch)
    const snapshot = structuredClone(this.settings)
    await this.persist(this.settingsFile, snapshot)
    return structuredClone(snapshot)
  }

  async getRecentRepos(): Promise<RecentRepo[]> {
    await this.load()
    return this.recents!.map((r) => ({ ...r }))
  }

  async addRecentRepo(repoPath: string, name = path.basename(repoPath), plain = false): Promise<void> {
    await this.load()
    const now = Math.max(Date.now(), (this.recents![0]?.lastOpened ?? 0) + 1)
    const list = this.recents!.filter((r) => r.path !== repoPath)
    list.unshift({ path: repoPath, name, lastOpened: now, ...(plain ? { plain } : {}) })
    this.recents = list.slice(0, MAX_RECENTS)
    await this.persist(this.recentsFile, this.recents)
  }

  async removeRecentRepo(repoPath: string): Promise<void> {
    await this.load()
    const before = this.recents!.length
    this.recents = this.recents!.filter((r) => r.path !== repoPath)
    if (this.recents.length !== before) await this.persist(this.recentsFile, this.recents)
  }

  /** True when any of `repoPaths` (worktree roots / bare git dirs as git reports them) was trusted. */
  async isTrustedRepo(repoPaths: readonly string[]): Promise<boolean> {
    await this.load()
    return repoPaths.some((p) => this.trusted!.includes(p))
  }

  async trustedRepos(): Promise<string[]> {
    await this.load()
    return [...this.trusted!]
  }

  async revokeTrust(repoPath: string): Promise<void> {
    await this.load()
    this.trusted = this.trusted!.filter((p) => p !== repoPath)
    await this.persist(this.trustedFile, { version: 1, repos: this.trusted })
  }

  /** Remember a repository as trusted: openRepo() then skips the repo-config check for it. */
  async trustRepo(repoPath: string): Promise<void> {
    await this.load()
    if (!path.isAbsolute(repoPath)) return
    if (this.trusted![0] === repoPath) return
    this.trusted = [repoPath, ...this.trusted!.filter((p) => p !== repoPath)].slice(0, MAX_TRUSTED)
    await this.persist(this.trustedFile, { version: 1, repos: this.trusted })
  }

  /** Wait for pending writes (used on dispose). */
  async flush(): Promise<void> {
    await this.writeChain
  }
}
