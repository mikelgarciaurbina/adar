// Pull request state for the UI: the GitHub, GitLab, Bitbucket and Azure DevOps sign-ins and each repository's pull
// requests, refreshed when a repository is shown, after every fetch and when the window comes
// back (at most once a minute unless forced). Nothing is asked while they are off for its provider.

import { useEffect } from 'react'
import { create } from 'zustand'
import { api } from '@renderer/api/client'
import { indexPulls, pullForRef, pullNoun, type PullIndex } from '@renderer/lib/pulls'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import type { AzureConnections, BitbucketConnections, GithubConnection, GitlabConnections, KnownServers, PullRequest, RepoPullRequests } from '@shared/hosting'
import { pickHostingRemote, type RemoteHosting } from '@shared/remoteUrl'
import { noticePulls } from './notices'
import type { AppSettings, Commit, Ref, RefsResult } from '@shared/types'

/** Pull requests are asked for again after this long when nothing forces it. */
const STALE_MS = 60_000
/** Every open repository's pull requests are refreshed this often in the background (the inbox, its badge, notifications). */
const BACKGROUND_MS = 3 * 60_000

export interface RepoPulls {
  data: RepoPullRequests | null
  error: string | null
  loading: boolean
  /** When the last answer arrived (ms). */
  at: number
}

interface PullsState {
  /** GitHub's sign-in (null until known). */
  connection: GithubConnection | null
  /** Bitbucket Cloud's and the Data Center servers' sign-ins (null until known). */
  bitbucket: BitbucketConnections | null
  /** The GitLab instances' sign-ins (null until known). */
  gitlab: GitlabConnections | null
  /** The Azure DevOps organizations' sign-ins (null until known). */
  azure: AzureConnections | null
  repos: Record<string, RepoPulls>
  /** detectGh: also ask whether the GitHub CLI is signed in (only the sign-in dialog needs it), to `server`'s host when given. */
  loadConnection(detectGh?: boolean, server?: string): Promise<GithubConnection | null>
  setConnection(connection: GithubConnection): void
  loadBitbucket(): Promise<BitbucketConnections | null>
  setBitbucket(connections: BitbucketConnections): void
  /** detect: also ask whether glab or git's credential helper has a token for that server (only the sign-in dialog needs it). */
  loadGitlab(detect?: string): Promise<GitlabConnections | null>
  setGitlab(connections: GitlabConnections): void
  loadAzure(): Promise<AzureConnections | null>
  setAzure(connections: AzureConnections): void
  load(repo: string, opts?: { force?: boolean }): Promise<RepoPullRequests | null>
}

/** A repository's remote with a supported hosting. */
export type RepoHosting = RemoteHosting & { remote: string }

/** The servers pull requests are on for, from the settings. */
export const knownServers = (s: Pick<AppSettings, 'bitbucketServers' | 'gitlabServers' | 'githubServers'>): KnownServers => ({
  bitbucket: s.bitbucketServers,
  gitlab: s.gitlabServers,
  github: s.githubServers
})

/** Where a repository tab's pull requests live (its remotes and the known servers), or null. */
export function repoHosting(tab: Pick<RepoTab, 'info'> | undefined | null, servers: KnownServers = knownServers(useApp.getState().settings)): RepoHosting | null {
  const remotes = tab?.info?.remotes.map((r) => ({ name: r.name, url: r.fetchUrl || r.pushUrl || '' })) ?? []
  return pickHostingRemote(remotes, servers)
}

type Connections = Pick<PullsState, 'connection' | 'bitbucket' | 'gitlab' | 'azure'>

/** Pull requests are on for this hosting's provider (and, on GitLab and Data Center, for its server). */
export function hostingOn(h: RepoHosting | null, s: Connections = usePulls.getState()): boolean {
  if (!h) return false
  if (h.provider === 'github') return h.server ? !!s.connection?.servers.some((x) => x.url === h.server) : !!s.connection?.method
  if (h.provider === 'gitlab') return !!s.gitlab?.servers.some((x) => x.url === h.server)
  if (h.provider === 'azure') return !!s.azure?.organizations.some((x) => x.url === h.server)
  if (h.provider === 'bitbucket-cloud') return !!s.bitbucket?.cloud
  return !!s.bitbucket?.servers.some((x) => x.url === h.server)
}

/** Adar knows whether pull requests are on for this hosting (its sign-ins have loaded). */
export function hostingKnown(h: RepoHosting | null, s: Connections = usePulls.getState()): boolean {
  if (!h) return false
  if (h.provider === 'github') return s.connection !== null
  if (h.provider === 'azure') return s.azure !== null
  return (h.provider === 'gitlab' ? s.gitlab : s.bitbucket) !== null
}

const tabAt = (path: string) => useApp.getState().tabs.find((t) => t.path === path)

/** "merge request" for a GitLab repository, "pull request" otherwise. */
export const pullNounFor = (repo: string) => pullNoun(repoHosting(tabAt(repo))?.provider)

const inFlight = new Map<string, Promise<RepoPullRequests | null>>()
const afterRunning = new Map<string, Promise<RepoPullRequests | null>>()
/** Changes with each sign-in or sign-out: what was asked before it is not shown after. */
let signIn = 0
const signInChanged = () => {
  signIn++
  inFlight.clear()
  return { repos: {} }
}

export const usePulls = create<PullsState>()((set, get) => ({
  connection: null,
  bitbucket: null,
  gitlab: null,
  azure: null,
  repos: {},

  async loadConnection(detectGh = false, server) {
    try {
      const connection = await api.getGithubConnection({ detectGh, ...(server ? { server } : {}) })
      set({ connection })
      return connection
    } catch {
      return null
    }
  },

  setConnection(connection) {
    // Signing out (or in as someone else, here or on an Enterprise server) invalidates every list.
    const who = (c: GithubConnection | null) => JSON.stringify([c?.method, c?.login, c?.servers.map((x) => [x.url, x.login])])
    set((s) => ({ connection, ...(who(connection) !== who(s.connection) && signInChanged()) }))
  },

  async loadBitbucket() {
    try {
      const bitbucket = await api.getBitbucketConnections()
      set({ bitbucket })
      return bitbucket
    } catch {
      return null
    }
  },

  setBitbucket(bitbucket) {
    set({ bitbucket, ...signInChanged() })
  },

  async loadGitlab(detect) {
    try {
      const gitlab = await api.getGitlabConnections(detect ? { detect } : undefined)
      set({ gitlab })
      return gitlab
    } catch {
      return null
    }
  },

  setGitlab(gitlab) {
    set({ gitlab, ...signInChanged() })
  },

  async loadAzure() {
    try {
      const azure = await api.getAzureConnections()
      set({ azure })
      return azure
    } catch {
      return null
    }
  },

  setAzure(azure) {
    set({ azure, ...signInChanged() })
  },

  load(repo, opts = {}) {
    const running = inFlight.get(repo)
    if (running && !opts.force) return running
    // Asked before what was just done: its answer may not have it.
    if (running) {
      const next = afterRunning.get(repo) ?? running.then(() => (afterRunning.delete(repo), get().load(repo, opts)))
      afterRunning.set(repo, next)
      return next
    }
    const prev = get().repos[repo]
    if (!hostingOn(repoHosting(tabAt(repo)), get())) return Promise.resolve(null)
    if (!opts.force && prev && !prev.error && Date.now() - prev.at < STALE_MS) return Promise.resolve(prev.data)
    const EMPTY: RepoPulls = { data: null, error: null, loading: false, at: 0 }
    const patch = (p: Partial<RepoPulls>) => set((s) => ({ repos: { ...s.repos, [repo]: { ...(s.repos[repo] ?? EMPTY), ...p } } }))
    patch({ loading: true })
    const asked = signIn
    const run = api
      .getPullRequests(repo)
      .then((data) => {
        if (asked !== signIn) return null
        patch({ data, error: null, loading: false, at: Date.now() })
        if (data) noticePulls(repo, data, !prev?.data)
        return data
      })
      .catch((err) => {
        if (asked !== signIn) return null
        // Keep the last list; the panel shows why it is not fresh.
        patch({ error: describeError(err), loading: false, at: Date.now() })
        if ((err as { code?: string }).code === 'AUTH_FAILED') {
          void get().loadConnection()
          void get().loadBitbucket()
          void get().loadGitlab()
          void get().loadAzure()
        }
        return get().repos[repo]?.data ?? null
      })
      .finally(() => void (inFlight.get(repo) === run && inFlight.delete(repo)))
    inFlight.set(repo, run)
    return run
  }
}))

// Index per (pull requests, refs) pair: every graph row looks its branch up in the same one.
const indexCache = new WeakMap<object, WeakMap<object, PullIndex>>()
const EMPTY_REFS = {}

export function pullIndexOf(data: RepoPullRequests | null | undefined, refs: RefsResult | null): PullIndex {
  if (!data) return indexPulls(null, refs)
  let byRefs = indexCache.get(data)
  if (!byRefs) indexCache.set(data, (byRefs = new WeakMap()))
  const key = refs ?? EMPTY_REFS
  let index = byRefs.get(key)
  if (!index) byRefs.set(key, (index = indexPulls(data, refs)))
  return index
}

/** Pull requests of a repository tab, indexed by branch (re-renders when either changes). */
export function usePullIndex(tab: Pick<RepoTab, 'path' | 'refs'> | null): { index: PullIndex; data: RepoPullRequests | null; state: RepoPulls | null } {
  const state = usePulls((s) => (tab ? (s.repos[tab.path] ?? null) : null))
  const data = state?.data ?? null
  return { index: pullIndexOf(data, tab?.refs ?? null), data, state }
}

/** The first pull request among some branch labels of the active repository (local branches, then remote ones). */
export function usePullForRefs(refs: readonly Pick<Ref, 'name' | 'type'>[]): PullRequest | undefined {
  const repo = useApp((s) => s.activePath)
  const all = useApp((s) => s.tabs.find((t) => t.path === s.activePath)?.refs ?? null)
  const data = usePulls((s) => (repo ? (s.repos[repo]?.data ?? null) : null))
  if (!refs.length || !data) return undefined
  const index = pullIndexOf(data, all)
  for (const r of refs) {
    const pr = pullForRef(index, r)
    if (pr) return pr
  }
  return undefined
}

/** Whether pull requests are on for the active repository (re-renders when that changes). */
export function useActiveHostingOn(): boolean {
  // A string key keeps the selector's answer stable between renders.
  const key = useApp((s) => {
    const h = repoHosting(s.tabs.find((t) => t.path === s.activePath), knownServers(s.settings))
    return h ? `${h.provider}\0${h.server ?? ''}` : ''
  })
  return usePulls((s) => !!key && hostingOn(repoHosting(tabAt(useApp.getState().activePath ?? '')), s))
}

/** Pull requests are on for at least one service or server. */
export const anyPullsOn = (s: Connections = usePulls.getState()) =>
  !!s.connection?.method || !!s.connection?.servers.length || !!s.gitlab?.servers.length || !!s.bitbucket?.cloud || !!s.bitbucket?.servers.length || !!s.azure?.organizations.length

/** Keeps the active repository's pull requests fresh, and every open one's in the background (App mounts it once). */
export function usePullRequestSync(): void {
  const activePath = useApp((s) => s.activePath)
  const lastFetch = useApp((s) => s.tabs.find((t) => t.path === s.activePath)?.lastFetch ?? null)
  const on = useActiveHostingOn()
  const anyOn = usePulls((s) => anyPullsOn(s))
  const tabCount = useApp((s) => s.tabs.length)

  useEffect(() => {
    if (!anyOn) return
    const loadAll = () => {
      for (const t of useApp.getState().tabs) if (hostingOn(repoHosting(t))) void usePulls.getState().load(t.path)
    }
    loadAll()
    const timer = setInterval(loadAll, BACKGROUND_MS)
    window.addEventListener('focus', loadAll)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', loadAll)
    }
  }, [anyOn, tabCount])

  useEffect(() => {
    void usePulls.getState().loadConnection()
    void usePulls.getState().loadBitbucket()
    void usePulls.getState().loadGitlab()
    void usePulls.getState().loadAzure()
  }, [])
  useEffect(() => {
    if (on && activePath) void usePulls.getState().load(activePath)
  }, [on, activePath])
  useEffect(() => {
    if (on && activePath && lastFetch) void usePulls.getState().load(activePath, { force: true })
    // Only a new fetch forces a reload; switching tabs goes through the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastFetch])
  useEffect(() => {
    const onFocus = () => {
      const path = useApp.getState().activePath
      if (path && hostingOn(repoHosting(tabAt(path)))) void usePulls.getState().load(path)
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])
}

/** Whether pushing `branch` should offer to create a pull request (pull requests on, none open for it yet). */
export function shouldOfferPullRequest(repo: string, branch: string): boolean {
  const tab = tabAt(repo)
  const data = usePulls.getState().repos[repo]?.data ?? null
  if (!hostingOn(repoHosting(tab)) || !data || branch === data.defaultBranch) return false
  const pr = pullIndexOf(data, tab?.refs ?? null).byLocal.get(branch)
  return !pr || (pr.state !== 'open' && pr.state !== 'draft')
}

const answers = new WeakMap<readonly Commit[], Map<string, boolean>>()

/** Whether `sha` is in the history of `tip`, as far as the graph has loaded it. */
export function contains(commits: readonly Commit[], tip: string, sha: string): boolean {
  let known = answers.get(commits)
  if (!known) answers.set(commits, (known = new Map()))
  const key = `${tip} ${sha}`
  const cached = known.get(key)
  if (cached !== undefined) return cached
  const parents = new Map(commits.map((c) => [c.sha, c.parents]))
  const seen = new Set([tip])
  for (const at of seen) for (const p of at === sha ? [] : (parents.get(at) ?? [])) seen.add(p)
  known.set(key, seen.has(sha))
  return seen.has(sha)
}

/** Whether the toolbar offers a pull request for a branch that is on the remote: it never had one, and has commits of its own. */
export function canCreatePull(repo: string, branch: Pick<Ref, 'name' | 'sha'>): boolean {
  const refs = tabAt(repo)?.refs ?? null
  const data = usePulls.getState().repos[repo]?.data
  if (!data || !shouldOfferPullRequest(repo, branch.name) || pullIndexOf(data, refs).byLocal.has(branch.name)) return false
  const base = refs?.remotes.find((r) => r.name === `${data.remote}/${data.defaultBranch}`)
  return !base || !contains(tabAt(repo)?.commits ?? [], base.sha, branch.sha)
}

/** A pull request for dropping branch `source` on `target`: head and base on the hosting's remote, or null. */
export function pullRequestForDrop(repo: string, source: Pick<Ref, 'name' | 'type'>, target: Pick<Ref, 'name' | 'type'>): { head: string; base: string } | null {
  const tab = tabAt(repo)
  const hosting = repoHosting(tab)
  if (source.type !== 'branch' || !hosting) return null
  const remote = usePulls.getState().repos[repo]?.data?.remote ?? hosting.remote
  const refs = tab?.refs ?? null
  let base: string | null = null
  if (target.type === 'remote') base = target.name.startsWith(remote + '/') ? target.name.slice(remote.length + 1) : null
  else if (target.type === 'branch') {
    const up = refs?.branches.find((b) => b.name === target.name)?.upstream
    base = up?.startsWith(remote + '/') ? up.slice(remote.length + 1) : null
  }
  if (!base || base === source.name || !refs?.remotes.some((r) => r.name === `${remote}/${base}`)) return null
  return { head: source.name, base }
}
