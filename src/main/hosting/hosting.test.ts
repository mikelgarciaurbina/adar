// Pull requests: sign-in, reading, creating and merging against fake GitHub, Bitbucket and GitLab APIs,
// and the local branch for a pull request against real repositories ("github.com" is rewritten
// to a bare repository on disk with url.<path>.insteadOf).

import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AdarError } from '@shared/errors'
import type { PlatformAdapter } from '../platform'
import { createGitContext } from '../git/context'
import { cleanupTmp, commitFile, git, head, initRepo, isolateGitConfig, tmpDir } from '../git/write/__tests__/helpers'
import { SettingsStore, normalizeServerUrl, sanitizeServers } from '../system/settings'
import { ghConfigDir, ghUserFromHosts, glabStatusToken, isPlausibleToken, TokenStore, type SecretBox } from './auth'
import { cloudForkUrl } from './bitbucketCloud'
import { pickHostingRemote } from '@shared/remoteUrl'
import { createHostingOps, parseRemoteUrls } from './index'

const TOKEN = 'ghp_' + 'a'.repeat(36)
const GH_TOKEN = 'gho_' + 'b'.repeat(36)

/** Reversible stand-in for safeStorage: the file must never hold the token as written. */
const box: SecretBox = {
  available: () => true,
  encrypt: (t) => Buffer.from([...Buffer.from(t)].reverse()),
  decrypt: (b) => Buffer.from([...b].reverse()).toString()
}

interface Call {
  method: string
  url: string
  auth: string | null
  body: unknown
}

function fakeGithub(routes: Record<string, (body: unknown) => { status?: number; json: unknown }>) {
  const calls: Call[] = []
  const fetchFn = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, url, auth: new Headers(init?.headers).get('authorization'), body })
    const route = routes[`${method} ${url.replace('https://api.github.com', '')}`]
    if (!route) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })
    const { status = 200, json } = route(body)
    return new Response(status === 204 ? null : JSON.stringify(json), { status })
  }
  return { calls, fetchFn }
}

function setup(routes: Parameters<typeof fakeGithub>[0], opts: { ghToken?: string | null } = {}) {
  const userData = tmpDir('adar-hosting-ud-')
  const gh = fakeGithub(routes)
  const platform: PlatformAdapter = {
    isElectron: false,
    appVersion: 'test',
    userDataDir: userData,
    pickDirectory: async () => null,
    openExternal: async () => undefined,
    showInFolder: async () => undefined,
    fetch: gh.fetchFn,
    secrets: box
  }
  const ctx = createGitContext(platform, () => undefined)
  const settings = new SettingsStore(userData)
  const ghCli = { token: async () => opts.ghToken ?? null, login: async () => (opts.ghToken ? 'mikel' : null), forget: () => undefined }
  const ops = createHostingOps(ctx, { ready: Promise.resolve(), settings }, { gh: ghCli })
  return { ops, calls: gh.calls, userData, settings }
}

const userRoute = { 'GET /user': () => ({ json: { login: 'mikel' } }) }

function githubRepo(url = 'git@github.com:acme/widgets.git'): string {
  const repo = initRepo()
  commitFile(repo, 'a.txt', 'a\n', 'first')
  git(repo, ['remote', 'add', 'origin', url])
  return repo
}

beforeAll(() => isolateGitConfig())
afterAll(() => cleanupTmp())

describe('GitHub sign-in helpers', () => {
  it('reads the token glab keeps in the keychain from its status, never a masked one', () => {
    const token = 'glpat-' + 'k'.repeat(26)
    const status = (line: string) => ({ stdout: '', stderr: `gitlab.example.com\n  ✓ Logged in to gitlab.example.com as mikel (keyring)\n  ${line}\n` })
    expect(glabStatusToken(status(`✓ Token: ${token}`))).toBe(token)
    expect(glabStatusToken(status(`✓ Token found: ${token}`))).toBe(token)
    expect(glabStatusToken(status('✓ Token: **************************'))).toBeNull()
    expect(glabStatusToken({ stdout: '', stderr: 'x No token provided in configuration file.' })).toBeNull()
  })

  it('reads gh’s github.com user from hosts.yml', () => {
    const yaml = 'gitlab.com:\n    user: other\ngithub.com:\n    users:\n        mikel:\n    git_protocol: ssh\n    user: mikel\n'
    expect(ghUserFromHosts(yaml)).toBe('mikel')
    expect(ghUserFromHosts('gitlab.com:\n    user: other\n')).toBeNull()
    expect(ghUserFromHosts('"github.example.com":\n    user: ane\ngithub.com:\n    user: mikel\n', 'github.example.com')).toBe('ane')
    expect(ghUserFromHosts('')).toBeNull()
    expect(ghConfigDir({ GH_CONFIG_DIR: '/x' }, 'darwin', '/home/me')).toBe('/x')
    expect(ghConfigDir({}, 'linux', '/home/me')).toBe(path.join('/home/me', '.config', 'gh'))
    expect(isPlausibleToken(TOKEN)).toBe(true)
    expect(isPlausibleToken('ghp_short')).toBe(false)
    expect(isPlausibleToken(`${TOKEN} x`)).toBe(false)
  })

  it('keeps the token encrypted, and refuses to store it without protected storage', async () => {
    const dir = tmpDir('adar-token-')
    const store = new TokenStore(dir, box)
    await store.write(TOKEN)
    expect(fs.readFileSync(path.join(dir, 'github-token.json'), 'utf8')).not.toContain(TOKEN)
    expect(await store.read()).toBe(TOKEN)
    await store.clear()
    expect(await store.read()).toBeNull()
    const none = new TokenStore(dir, { ...box, available: () => false })
    await expect(none.write(TOKEN)).rejects.toThrow(/protected storage/)
    expect(new TokenStore(dir, undefined).available()).toBe(false)
  })

  it('picks the remote pull requests live on', () => {
    const pick = (lines: string, preferred?: string) => pickHostingRemote(parseRemoteUrls(lines), {}, preferred)
    const lines = 'remote.fork.url git@github.com:me/widgets.git\nremote.origin.url https://github.com/acme/widgets.git\nremote.lab.url git@gitlab.com:x/y.git'
    expect(pick(lines)).toMatchObject({ remote: 'origin', provider: 'github', owner: 'acme', name: 'widgets' })
    expect(pick(lines, 'fork')).toMatchObject({ remote: 'fork', owner: 'me', name: 'widgets' })
    expect(pick('remote.up.stream.url git@github.com-work:acme/widgets')).toMatchObject({ remote: 'up.stream', owner: 'acme', name: 'widgets' })
    expect(pick('remote.origin.url git@gitlab.com:x/y.git')).toMatchObject({ remote: 'origin', provider: 'gitlab', owner: 'x', name: 'y', server: 'https://gitlab.com' })
    expect(pick('remote.origin.url git@codeberg.org:x/y.git')).toBeNull()
    expect(pick('remote.-x.url git@github.com:a/b.git')).toBeNull()
  })
})

describe('GitHub pull requests', () => {
  it('stays off, and silent, until turned on', async () => {
    const { ops, calls } = setup({})
    const repo = githubRepo()
    expect(await ops.getPullRequests(repo)).toBeNull()
    expect(await ops.getGithubConnection()).toMatchObject({ method: null, login: null, ghLogin: null, canStoreToken: true })
    expect(await ops.getGithubConnection({ detectGh: true })).toMatchObject({ method: null, ghLogin: null })
    await expect(ops.createPullRequest(repo, { head: 'x', base: 'main', title: 'T', body: '', draft: false })).rejects.toThrow(/off/)
    expect(calls).toEqual([])
  })

  it('signs in with a token (checked, then stored encrypted) or with gh, and signs out', async () => {
    const { ops, calls, userData, settings } = setup(userRoute, { ghToken: GH_TOKEN })
    await expect(ops.connectGithub('token', 'nope')).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    // gh is only asked when the sign-in dialog wants to know, or when it is the sign-in.
    expect((await ops.getGithubConnection()).ghLogin).toBeNull()
    expect((await ops.getGithubConnection({ detectGh: true })).ghLogin).toBe('mikel')
    const conn = await ops.connectGithub('token', TOKEN)
    expect(conn).toMatchObject({ method: 'token', login: 'mikel', error: null, ghLogin: null })
    expect(calls.at(-1)).toMatchObject({ method: 'GET', url: 'https://api.github.com/user', auth: `Bearer ${TOKEN}` })
    expect((await settings.getSettings()).githubAuth).toBe('token')
    expect(fs.readFileSync(path.join(userData, 'github-token.json'), 'utf8')).not.toContain(TOKEN)

    expect(await ops.connectGithub('gh')).toMatchObject({ method: 'gh', login: 'mikel' })
    expect(calls.at(-1)?.auth).toBe(`Bearer ${GH_TOKEN}`)
    // Switching to gh forgets the stored token.
    expect(fs.existsSync(path.join(userData, 'github-token.json'))).toBe(false)

    expect(await ops.disconnectGithub()).toMatchObject({ method: null, login: null })
    expect((await settings.getSettings()).githubAuth).toBe('')
  })

  it('reports a revoked sign-in instead of failing silently', async () => {
    let revoked = false
    const answer = (json: unknown) => () => (revoked ? { status: 401, json: { message: 'Bad credentials' } } : { json })
    const { ops } = setup({ 'GET /user': answer({ login: 'mikel' }), 'POST /graphql': answer({ data: null }) })
    const repo = githubRepo()
    await ops.connectGithub('token', TOKEN)
    revoked = true
    await expect(ops.getPullRequests(repo)).rejects.toMatchObject({ code: 'AUTH_FAILED' })
    expect(await ops.getGithubConnection()).toMatchObject({ method: 'token', login: null, error: expect.stringMatching(/did not accept/) })
  })

  it('reads the pull requests of the GitHub remote', async () => {
    const node = {
      number: 42,
      title: 'Workspaces',
      url: 'https://github.com/acme/widgets/pull/42',
      state: 'OPEN',
      isDraft: false,
      headRefName: 'feat/workspaces',
      headRefOid: 'a'.repeat(40),
      isCrossRepository: false,
      baseRefName: 'main',
      author: { login: 'mikel' },
      reviewDecision: 'APPROVED',
      mergeable: 'MERGEABLE',
      commits: { totalCount: 3, nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS', contexts: { nodes: [] } } } }] }
    }
    const { ops, calls } = setup({
      ...userRoute,
      'POST /graphql': () => ({
        json: {
          data: {
            viewer: { login: 'mikel' },
            repository: {
              url: 'https://github.com/acme/widgets',
              viewerPermission: 'WRITE',
              squashMergeAllowed: true,
              mergeCommitAllowed: false,
              rebaseMergeAllowed: true,
              defaultBranchRef: { name: 'main' },
              open: { nodes: [node] },
              done: { nodes: [] }
            }
          }
        }
      })
    })
    const repo = githubRepo()
    await ops.connectGithub('token', TOKEN)
    const res = await ops.getPullRequests(repo)
    expect(calls.at(-1)?.body).toMatchObject({ variables: { owner: 'acme', name: 'widgets' } })
    expect(res).toMatchObject({ owner: 'acme', name: 'widgets', remote: 'origin', canMerge: true, mergeMethods: ['squash', 'rebase'] })
    expect(res?.pulls).toEqual([expect.objectContaining({ number: 42, state: 'open', checks: 'passed', review: 'approved', mergeable: 'clean', commitCount: 3, viewerIsAuthor: true })])
    // Not a GitHub repository: nothing to ask.
    const plain = initRepo()
    expect(await ops.getPullRequests(plain)).toBeNull()
  })

  it('creates and merges pull requests with validated input', async () => {
    const created = {
      number: 43,
      html_url: 'https://github.com/acme/widgets/pull/43',
      state: 'open',
      draft: true,
      title: 'Dashboard',
      user: { login: 'mikel' },
      head: { ref: 'feat/dash', sha: 'c'.repeat(40), repo: { full_name: 'acme/widgets' } },
      base: { ref: 'main', repo: { full_name: 'acme/widgets' } }
    }
    const { ops, calls } = setup({
      ...userRoute,
      'POST /repos/acme/widgets/pulls': () => ({ status: 201, json: created }),
      'GET /repos/acme/widgets/pulls/43/commits?per_page=100': () => ({ json: [{ sha: 'c'.repeat(40), commit: { message: 'Dashboard\n\nMore', author: { name: 'Ana' } } }] }),
      'PUT /repos/acme/widgets/pulls/43/merge': (body) =>
        (body as { sha: string }).sha === 'c'.repeat(40) ? { json: { merged: true } } : { status: 409, json: { message: 'Head branch was modified. Review and try the merge again.' } }
    })
    const repo = githubRepo('https://github.com/acme/widgets')
    await ops.connectGithub('token', TOKEN)
    const base = { head: 'feat/dash', base: 'main', title: '  Dashboard ', body: 'Body', draft: true }
    await expect(ops.createPullRequest(repo, { ...base, title: ' ' })).rejects.toThrow(/title/)
    await expect(ops.createPullRequest(repo, { ...base, head: '--upload-pack=x' })).rejects.toThrow(/branch/)
    await expect(ops.createPullRequest(repo, { ...base, head: 'main' })).rejects.toThrow(/different/)
    const pr = await ops.createPullRequest(repo, base)
    expect(calls.at(-1)).toMatchObject({ method: 'POST', body: { title: 'Dashboard', head: 'feat/dash', base: 'main', body: 'Body', draft: true } })
    expect(pr).toMatchObject({ number: 43, state: 'draft', headRef: 'feat/dash', headFork: null })

    expect(await ops.getPullRequestCommits(repo, 43)).toEqual([{ sha: 'c'.repeat(40), subject: 'Dashboard', author: 'Ana' }])
    await ops.mergePullRequest(repo, 43, { method: 'squash', headSha: 'c'.repeat(40) })
    expect(calls.at(-1)).toMatchObject({ method: 'PUT', body: { merge_method: 'squash', sha: 'c'.repeat(40) } })
    await expect(ops.mergePullRequest(repo, 43, { method: 'squash', headSha: 'd'.repeat(40) })).rejects.toThrow(/changed on GitHub/)
    await expect(ops.mergePullRequest(repo, 43, { method: 'octopus' as never, headSha: 'c'.repeat(40) })).rejects.toThrow(/method/)
  })

  it('makes the local branch of a pull request, from the same repository or from a fork', async () => {
    // "GitHub": a bare repository with feat/x and a fork's pull request at refs/pull/7/head.
    const work = initRepo()
    const base = commitFile(work, 'a.txt', 'a\n', 'first')
    git(work, ['checkout', '-q', '-b', 'feat/x'])
    const featSha = commitFile(work, 'b.txt', 'b\n', 'feature')
    git(work, ['checkout', '-q', '-b', 'fork-work', base])
    const forkSha = commitFile(work, 'c.txt', 'c\n', 'from a fork')
    const bare = path.join(tmpDir('adar-hosting-gh-'), 'widgets.git')
    git(work, ['init', '-q', '--bare', bare])
    git(work, ['push', '-q', bare, 'main', 'feat/x'])
    git(work, ['push', '-q', bare, `${forkSha}:refs/pull/7/head`])

    const pull = (number: number, ref: string, sha: string, fork: string) => ({
      json: {
        number,
        html_url: `https://github.com/acme/widgets/pull/${number}`,
        state: 'open',
        user: { login: 'ane' },
        head: { ref, sha, repo: { full_name: fork } },
        base: { ref: 'main', repo: { full_name: 'acme/widgets' } }
      }
    })
    const { ops } = setup({
      ...userRoute,
      'GET /repos/acme/widgets/pulls/5': () => pull(5, 'feat/x', featSha, 'acme/widgets'),
      'GET /repos/acme/widgets/pulls/7': () => pull(7, 'fix', forkSha, 'ane/widgets')
    })
    const repo = tmpDir('adar-hosting-clone-')
    git(repo, ['clone', '-q', bare, '.'])
    git(repo, ['remote', 'set-url', 'origin', 'https://github.com/acme/widgets.git'])
    git(repo, ['config', `url.${bare}.insteadOf`, 'https://github.com/acme/widgets.git'])
    await ops.connectGithub('token', TOKEN)

    expect(await ops.pullRequestBranch(repo, 5)).toBe('feat/x')
    expect(head(repo, 'feat/x')).toBe(featSha)
    expect(git(repo, ['rev-parse', '--abbrev-ref', 'feat/x@{upstream}']).trim()).toBe('origin/feat/x')
    // Again: the branch is there already.
    expect(await ops.pullRequestBranch(repo, 5)).toBe('feat/x')

    expect(await ops.pullRequestBranch(repo, 7)).toBe('pr/7')
    expect(head(repo, 'pr/7')).toBe(forkSha)
    // Checked out and behind the pull request: fast-forwarded.
    git(repo, ['checkout', '-q', 'pr/7'])
    git(repo, ['reset', '-q', '--hard', base])
    expect(await ops.pullRequestBranch(repo, 7)).toBe('pr/7')
    expect(head(repo)).toBe(forkSha)
    // Local commits that are not in the pull request are never overwritten.
    git(repo, ['checkout', '-q', 'main'])
    git(repo, ['branch', '-f', 'pr/7', base])
    git(repo, ['config', 'user.name', 'T'])
    await expect(ops.pullRequestBranch(repo, 7)).resolves.toBe('pr/7') // fast-forward from base is fine
    git(repo, ['checkout', '-q', 'pr/7'])
    git(repo, ['config', 'user.email', 't@example.com'])
    git(repo, ['commit', '-q', '--allow-empty', '-m', 'mine'])
    git(repo, ['checkout', '-q', 'main'])
    await expect(ops.pullRequestBranch(repo, 7)).rejects.toThrow(AdarError)
  })
})

// ── Bitbucket ──────────────────────────────────────────────────────────────

type Route = (body: unknown) => { status?: number; json?: unknown; text?: string; headers?: Record<string, string> }

function fakeHttp(routes: Record<string, Route>) {
  const calls: Call[] = []
  const fetchFn = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, url, auth: new Headers(init?.headers).get('authorization'), body })
    const route = routes[`${method} ${url}`]
    if (!route) return new Response(JSON.stringify({ errors: [{ message: `No route for ${method} ${url}` }] }), { status: 404 })
    const { status = 200, json, text, headers } = route(body)
    return new Response(text ?? JSON.stringify(json ?? null), { status, headers })
  }
  return { calls, fetchFn }
}

function setupBitbucket(routes: Record<string, Route>, opts: { glab?: { token: (host: string) => Promise<string | null>; forget: () => void } } = {}) {
  const userData = tmpDir('adar-bb-ud-')
  const http = fakeHttp(routes)
  const platform: PlatformAdapter = {
    isElectron: false,
    appVersion: 'test',
    userDataDir: userData,
    pickDirectory: async () => null,
    openExternal: async () => undefined,
    showInFolder: async () => undefined,
    fetch: http.fetchFn,
    secrets: box
  }
  const ctx = createGitContext(platform, () => undefined)
  const settings = new SettingsStore(userData)
  const ghCli = { token: async () => null, login: async () => null, forget: () => undefined }
  return { ops: createHostingOps(ctx, { ready: Promise.resolve(), settings }, { gh: ghCli, glab: opts.glab }), calls: http.calls, settings, userData }
}

const API = 'https://api.bitbucket.org/2.0'
const REPO_API = `${API}/repositories/acme/widgets`
const BB_TOKEN = 'ATATT' + 'x'.repeat(60)
const sha40 = (c: string) => c.repeat(40)

describe('Bitbucket server addresses', () => {
  it('keeps https addresses without credentials, and well-formed servers only', () => {
    expect(normalizeServerUrl('https://Bitbucket.Example.com/context/')).toBe('https://bitbucket.example.com/context')
    expect(normalizeServerUrl('http://bitbucket.example.com')).toBeNull()
    expect(normalizeServerUrl('https://user:pw@bitbucket.example.com')).toBeNull()
    expect(normalizeServerUrl('https://bitbucket.example.com/?x=1')).toBeNull()
    expect(normalizeServerUrl('http://127.0.0.1:7990')).toBeNull()
    expect(normalizeServerUrl('http://127.0.0.1:7990', true)).toBe('http://127.0.0.1:7990')
    expect(
      sanitizeServers([
        { url: 'https://a.example.com/', hosts: ['A.example.com', 'ssh.example.com:7999', 'bad host'] },
        { url: 'https://a.example.com' },
        { url: 'ftp://b.example.com', hosts: [] },
        'junk'
      ])
    ).toEqual([{ url: 'https://a.example.com', hosts: ['a.example.com', 'ssh.example.com:7999'] }])
    expect(cloudForkUrl('git@bitbucket.org:acme/widgets.git', 'ane/widgets')).toBe('git@bitbucket.org:ane/widgets.git')
    expect(cloudForkUrl('https://bitbucket.org/acme/widgets.git', 'ane/widgets')).toBe('https://bitbucket.org/ane/widgets.git')
    expect(cloudForkUrl('https://bitbucket.org/acme/widgets.git', '../x')).toBeNull()
  })
})

describe('Bitbucket Cloud pull requests', () => {
  const prJson = (state = 'OPEN', hash = 'abcdef123456') => ({
    id: 128,
    title: 'Saved cards',
    state,
    author: { display_name: 'Ane', uuid: '{ane}' },
    source: { branch: { name: 'feat/cards' }, commit: { hash }, repository: { full_name: 'acme/widgets' } },
    destination: { branch: { name: 'main', merge_strategies: ['merge_commit', 'squash'], default_merge_strategy: 'merge_commit' }, repository: { full_name: 'acme/widgets' } },
    links: { html: { href: 'https://bitbucket.org/acme/widgets/pull-requests/128' } },
    updated_on: '2026-10-25T10:00:00Z',
    task_count: 1,
    participants: [{ user: { display_name: 'Jon', uuid: '{jon}' }, approved: true, state: 'approved' }],
    reviewers: [{ display_name: 'Jon', uuid: '{jon}' }]
  })
  let merges = 0
  const routes: Record<string, Route> = {
    [`GET ${API}/user`]: () => ({ json: { display_name: 'Mikel Garcia', uuid: '{me}', account_id: 'acc-me' } }),
    [`GET ${REPO_API}`]: () => ({ json: { mainbranch: { name: 'main' } } }),
    [`GET ${REPO_API}/pullrequests?state=OPEN&pagelen=50`]: () => ({ json: { values: [{ ...prJson(), participants: undefined, reviewers: undefined }] } }),
    [`GET ${REPO_API}/pullrequests?state=MERGED&state=DECLINED&state=SUPERSEDED&sort=-updated_on&pagelen=30`]: () => ({ json: { values: [{ ...prJson('DECLINED'), id: 120 }] } }),
    [`GET ${API}/user/permissions/repositories?q=${encodeURIComponent('repository.full_name="acme/widgets"')}`]: () => ({ json: { values: [{ permission: 'write' }] } }),
    [`GET ${REPO_API}/pullrequests/128`]: () => ({ json: prJson() }),
    [`GET ${REPO_API}/pullrequests/128/statuses?pagelen=50`]: () => ({ json: { values: [{ name: 'test', state: 'SUCCESSFUL' }] } }),
    [`GET ${REPO_API}/pullrequests/128/commits?pagelen=100`]: () => ({ json: { values: [{ hash: sha40('c'), message: 'Saved cards' }] } }),
    [`POST ${REPO_API}/pullrequests`]: () => ({ status: 201, json: { ...prJson(), id: 129, title: 'Search' } }),
    [`POST ${REPO_API}/pullrequests/128/merge`]: () => {
      merges++
      return { status: 202, json: {}, headers: { location: `${REPO_API}/pullrequests/128/merge/task-status/t1` } }
    },
    [`GET ${REPO_API}/pullrequests/128/merge/task-status/t1`]: () => ({ json: { task_status: 'SUCCESS' } })
  }

  it('signs in with the email and an API token, then reads, creates and merges', async () => {
    const { ops, calls, settings, userData } = setupBitbucket(routes)
    const repo = githubRepo('git@bitbucket.org:acme/widgets.git')
    expect(await ops.getPullRequests(repo)).toBeNull()
    expect(calls).toEqual([])
    await expect(ops.connectBitbucket({ kind: 'cloud', email: 'nope', token: BB_TOKEN })).rejects.toThrow(/email/)
    const conn = await ops.connectBitbucket({ kind: 'cloud', email: 'mikel@example.com', token: BB_TOKEN })
    expect(conn.cloud).toEqual({ email: 'mikel@example.com', login: 'Mikel Garcia', error: null })
    expect(calls.at(-1)?.auth).toBe(`Basic ${Buffer.from(`mikel@example.com:${BB_TOKEN}`).toString('base64')}`)
    expect((await settings.getSettings()).bitbucketAuth).toBe('token')
    expect(fs.readFileSync(path.join(userData, 'bitbucket-token.json'), 'utf8')).not.toContain(BB_TOKEN)

    const res = await ops.getPullRequests(repo)
    expect(res).toMatchObject({ provider: 'bitbucket-cloud', host: 'bitbucket.org', defaultBranch: 'main', canMerge: true, reportsConflicts: false, mergeMethods: ['merge', 'squash'] })
    expect(res?.pulls.map((p) => [p.number, p.state, p.checks, p.openTasks, p.approvedBy.join()])).toEqual([
      [128, 'open', 'passed', 1, 'Jon'],
      [120, 'closed', 'none', 1, 'Jon']
    ])
    expect(await ops.getPullRequestCommits(repo, 128)).toEqual([{ sha: sha40('c'), subject: 'Saved cards', author: '' }])
    expect(await ops.getPullRequestMergeChecks(repo, 128)).toBeNull()

    const created = await ops.createPullRequest(repo, { head: 'feat/search', base: 'main', title: 'Search', body: 'B', draft: true })
    expect(created.number).toBe(129)
    expect(calls.find((c) => c.method === 'POST' && c.url === `${REPO_API}/pullrequests`)?.body).toEqual({
      title: 'Search',
      description: 'B',
      source: { branch: { name: 'feat/search' } },
      destination: { branch: { name: 'main' } },
      draft: true,
      close_source_branch: false
    })

    // The full sha of the abbreviated head is accepted; another commit is refused before merging.
    await expect(ops.mergePullRequest(repo, 128, { method: 'squash', headSha: sha40('9') })).rejects.toThrow(/changed on Bitbucket/)
    await expect(ops.mergePullRequest(repo, 128, { method: 'rebase', headSha: 'abcdef123456' + '0'.repeat(28) })).rejects.toThrow(/does not allow/)
    await ops.mergePullRequest(repo, 128, { method: 'squash', headSha: 'abcdef123456' + '0'.repeat(28) })
    expect(merges).toBe(1)
    expect(calls.find((c) => c.url.endsWith('/pullrequests/128/merge'))?.body).toEqual({ merge_strategy: 'squash', close_source_branch: false })

    expect((await ops.disconnectBitbucket({ kind: 'cloud' })).cloud).toBeNull()
    expect(await ops.getPullRequests(repo)).toBeNull()
  })
})

describe('Bitbucket Data Center pull requests', () => {
  const SERVER = 'https://bitbucket.example.com'
  const R = `${SERVER}/rest/api/1.0/projects/WEB/repos/widgets`
  const pr = (id: number, from: string, project = 'WEB', state = 'OPEN') => ({
    id,
    version: 4,
    title: `PR ${id}`,
    state,
    fromRef: { displayId: id === 57 ? 'fix/rounding' : 'fix', latestCommit: from, repository: { slug: 'widgets', project: { key: project } } },
    toRef: { displayId: 'main', latestCommit: sha40('b'), repository: { slug: 'widgets', project: { key: 'WEB' } } },
    author: { user: { name: 'ane', displayName: 'Ane' } },
    reviewers: [{ user: { name: 'mikel', displayName: 'Mikel' }, status: 'UNAPPROVED' }],
    properties: { openTaskCount: 1, mergeResult: { outcome: 'CLEAN' } }
  })

  it('signs in with an HTTP access token, reads, checks and merges, and checks out a fork’s pull request', async () => {
    // "The server": a bare repository with the pull request refs Bitbucket keeps.
    const work = initRepo()
    const base = commitFile(work, 'a.txt', 'a\n', 'first')
    git(work, ['checkout', '-q', '-b', 'fork'])
    const forkSha = commitFile(work, 'f.txt', 'f\n', 'from a fork')
    const bare = path.join(tmpDir('adar-bb-server-'), 'widgets.git')
    git(work, ['init', '-q', '--bare', bare])
    git(work, ['push', '-q', bare, `${base}:refs/heads/main`, `${forkSha}:refs/pull-requests/58/from`])
    const repo = tmpDir('adar-bb-clone-')
    git(repo, ['clone', '-q', bare, '.'])
    git(repo, ['remote', 'set-url', 'origin', `${SERVER}/scm/web/widgets.git`])
    git(repo, ['config', `url.${bare}.insteadOf`, `${SERVER}/scm/web/widgets.git`])

    let version = 4
    const { ops, calls, settings } = setupBitbucket({
      [`GET ${SERVER}/rest/api/1.0/application-properties`]: () => ({ json: { version: '8.19.0' }, headers: { 'x-ausername': 'mikel' } }),
      [`GET ${R}/pull-requests?state=OPEN&limit=50`]: () => ({ json: { values: [pr(57, sha40('a')), pr(58, forkSha, '~ANE')] } }),
      [`GET ${R}/pull-requests?state=MERGED&order=NEWEST&limit=20`]: () => ({ json: { values: [] } }),
      [`GET ${R}/pull-requests?state=DECLINED&order=NEWEST&limit=10`]: () => ({ json: { values: [] } }),
      [`GET ${R}/settings/pull-requests`]: () => ({ json: { mergeConfig: { defaultStrategy: { id: 'no-ff' }, strategies: [{ id: 'no-ff' }, { id: 'squash' }] } } }),
      [`GET ${R}/default-branch`]: () => ({ json: { displayId: 'main' } }),
      [`GET ${SERVER}/rest/build-status/1.0/commits/${sha40('a')}`]: () => ({ json: { values: [{ name: 'ci', state: 'FAILED' }] } }),
      [`GET ${SERVER}/rest/build-status/1.0/commits/${forkSha}`]: () => ({ json: { values: [] } }),
      [`GET ${R}/pull-requests/57/merge`]: () => ({ json: { canMerge: false, conflicted: false, vetoes: [{ summaryMessage: 'Requires 2 approvals' }] } }),
      [`GET ${R}/pull-requests/57`]: () => ({ json: { ...pr(57, sha40('a')), version } }),
      [`POST ${R}/pull-requests/57/merge?version=4`]: () => ({ json: { state: 'MERGED' } }),
      [`GET ${R}/pull-requests/58`]: () => ({ json: pr(58, forkSha, '~ANE') })
    })
    await expect(ops.connectBitbucket({ kind: 'server', url: 'http://bitbucket.example.com', token: BB_TOKEN })).rejects.toThrow(/https/)
    const conn = await ops.connectBitbucket({ kind: 'server', url: `${SERVER}/`, token: BB_TOKEN, remoteHost: 'bitbucket.example.com' })
    expect(conn.servers).toEqual([{ url: SERVER, host: 'bitbucket.example.com', login: 'mikel', error: null }])
    expect(calls.at(-1)?.auth).toBe(`Bearer ${BB_TOKEN}`)
    expect((await settings.getSettings()).bitbucketServers).toEqual([{ url: SERVER, hosts: ['bitbucket.example.com'] }])

    const res = await ops.getPullRequests(repo)
    expect(res).toMatchObject({ provider: 'bitbucket-server', host: 'bitbucket.example.com', viewer: 'mikel', mergeMethods: ['merge', 'squash'], mergeChecks: true, reportsConflicts: true })
    expect(res?.pulls.map((p) => [p.number, p.checks, p.reviewRequested, p.headFork, p.url])).toEqual([
      [57, 'failed', true, null, `${SERVER}/projects/WEB/repos/widgets/pull-requests/57`],
      [58, 'none', true, '~ane/widgets', `${SERVER}/projects/WEB/repos/widgets/pull-requests/58`]
    ])
    expect(await ops.getPullRequestMergeChecks(repo, 57)).toEqual({ blocked: true, reasons: ['Requires 2 approvals'], conflicts: false })

    await ops.mergePullRequest(repo, 57, { method: 'merge', headSha: sha40('a') })
    expect(calls.at(-1)).toMatchObject({ method: 'POST', url: `${R}/pull-requests/57/merge?version=4`, body: { strategyId: 'no-ff' } })
    await expect(ops.mergePullRequest(repo, 57, { method: 'merge', headSha: sha40('e') })).rejects.toThrow(/changed on Bitbucket/)

    expect(await ops.pullRequestBranch(repo, 58)).toBe('pr/58')
    expect(head(repo, 'pr/58')).toBe(forkSha)

    expect((await ops.disconnectBitbucket({ kind: 'server', url: SERVER })).servers).toEqual([])
    expect(await ops.getPullRequests(repo)).toBeNull()
  })
})

// ── GitLab ─────────────────────────────────────────────────────────────────

describe('GitLab merge requests', () => {
  const SERVER = 'https://gitlab.example.com'
  const P = `${SERVER}/api/v4/projects/${encodeURIComponent('web/shop/widgets')}`
  const GL_TOKEN = 'glpat-' + 'g'.repeat(26)
  const mr = (iid: number, sha: string, extra: Record<string, unknown> = {}) => ({
    iid,
    title: `MR ${iid}`,
    description: 'Body',
    state: 'opened',
    draft: false,
    author: { username: 'ane', name: 'Ane' },
    source_branch: iid === 12 ? 'fix/rounding' : 'fix',
    target_branch: 'main',
    sha,
    source_project_id: iid === 13 ? 99 : 7,
    target_project_id: 7,
    reviewers: [{ username: 'mikel', name: 'Mikel' }, { username: 'jon', name: 'Jon' }],
    detailed_merge_status: 'mergeable',
    has_conflicts: false,
    updated_at: '2026-10-26T10:00:00Z',
    ...extra
  })

  it('identifies a new CLI user once per mobile provider session even when the previous token still works',async()=>{
    const repo=initRepo()
    git(repo,['remote','add','origin',SERVER+'/web/shop/widgets.git'])
    let token=GL_TOKEN
    const alternate='glpat-'+'q'.repeat(26)
    const glab={token:async()=>token,forget:()=>undefined}
    const {ops,calls}=setupBitbucket({
      [`GET ${SERVER}/api/v4/user`]:()=>({json:{username:calls.at(-1)?.auth==='Bearer '+alternate?'second':'first'}}),
      [`GET ${P}`]:()=>({json:{default_branch:'main'}}),
      [`GET ${P}/merge_requests?state=opened&order_by=updated_at&sort=desc&per_page=50`]:()=>({json:[]}),
      [`GET ${P}/merge_requests?state=merged&order_by=updated_at&sort=desc&per_page=20`]:()=>({json:[]}),
      [`GET ${P}/merge_requests?state=closed&order_by=updated_at&sort=desc&per_page=10`]:()=>({json:[]})
    },{glab})
    await ops.connectGitlab({url:SERVER,method:'glab',remoteHost:'gitlab.example.com'})
    expect((await ops.getPullRequests(repo))?.viewer).toBe('first')
    const count=()=>calls.filter(c=>c.url.endsWith('/user')).length
    const before=count()
    token=alternate
    await ops.withProvider(repo,async()=>{
      expect((await ops.getPullRequests(repo))?.viewer).toBe('second')
      token=GL_TOKEN
      expect((await ops.getPullRequests(repo))?.viewer).toBe('second')
      expect(count()).toBe(before+1)
    })
    expect((await ops.withProvider(repo,()=>ops.getPullRequests(repo)))?.viewer).toBe('first')
    expect(count()).toBe(before+2)
  })

  it('signs in with a personal access token, reads, checks, creates and merges, and checks out a fork’s merge request', async () => {
    // "The instance": a bare repository with the merge request refs GitLab keeps.
    const work = initRepo()
    const base = commitFile(work, 'a.txt', 'a\n', 'first')
    git(work, ['checkout', '-q', '-b', 'fork'])
    const forkSha = commitFile(work, 'f.txt', 'f\n', 'from a fork')
    const bare = path.join(tmpDir('adar-gl-server-'), 'widgets.git')
    git(work, ['init', '-q', '--bare', bare])
    git(work, ['push', '-q', bare, `${base}:refs/heads/main`, `${forkSha}:refs/merge-requests/13/head`])
    const repo = tmpDir('adar-gl-clone-')
    git(repo, ['clone', '-q', bare, '.'])
    git(repo, ['remote', 'set-url', 'origin', `${SERVER}/web/shop/widgets.git`])
    git(repo, ['config', `url.${bare}.insteadOf`, `${SERVER}/web/shop/widgets.git`])

    const { ops, calls, settings, userData } = setupBitbucket({
      [`GET ${SERVER}/api/v4/user`]: () => ({ json: { username: 'mikel', name: 'Mikel Garcia' } }),
      [`GET ${P}`]: () => ({ json: { default_branch: 'main', merge_method: 'merge', squash_option: 'default_on', permissions: { project_access: { access_level: 30 }, group_access: null } } }),
      [`GET ${P}/merge_requests?state=opened&order_by=updated_at&sort=desc&per_page=50`]: () => ({ json: [mr(12, sha40('a')), mr(13, forkSha)] }),
      [`GET ${P}/merge_requests?state=merged&order_by=updated_at&sort=desc&per_page=20`]: () => ({ json: [mr(10, sha40('c'), { state: 'merged', merged_at: '2026-10-25T10:00:00Z' })] }),
      [`GET ${P}/merge_requests?state=closed&order_by=updated_at&sort=desc&per_page=10`]: () => ({ json: [] }),
      [`GET ${P}/merge_requests/12`]: () => ({
        json: { ...mr(12, sha40('a'), { detailed_merge_status: 'ci_still_running' }), head_pipeline: { id: 500, project_id: 7, status: 'running' }, user: { can_merge: true } }
      }),
      [`GET ${P}/merge_requests/12/approvals`]: () => ({ json: { approved_by: [{ user: { username: 'jon', name: 'Jon' } }] } }),
      [`GET ${SERVER}/api/v4/projects/7/pipelines/500/jobs?per_page=100`]: () => ({
        json: [
          { name: 'test', status: 'running' },
          { name: 'lint', status: 'success' },
          { name: 'flaky', status: 'failed', allow_failure: true }
        ]
      }),
      [`GET ${P}/merge_requests/13`]: () => ({ json: mr(13, forkSha) }),
      [`GET ${P}/merge_requests/13/approvals`]: () => ({ json: { approved_by: [] } }),
      [`GET ${SERVER}/api/v4/projects/99`]: () => ({ json: { path_with_namespace: 'ane/widgets' } }),
      [`GET ${P}/merge_requests/12/commits?per_page=100`]: () => ({ json: [{ id: sha40('a'), title: 'Round prices', author_name: 'Ane' }] }),
      [`POST ${P}/merge_requests`]: (body) => ({ status: 201, json: { ...mr(14, sha40('d')), title: (body as { title: string }).title, draft: true } }),
      [`PUT ${P}/merge_requests/12/merge`]: () => ({ json: { state: 'merged' } })
    })
    expect(await ops.getPullRequests(repo)).toBeNull()
    expect(calls).toEqual([])
    await expect(ops.connectGitlab({ url: 'http://gitlab.example.com', token: GL_TOKEN })).rejects.toThrow(/https/)
    const conn = await ops.connectGitlab({ url: `${SERVER}/`, token: GL_TOKEN, remoteHost: 'gitlab.example.com' })
    expect(conn.servers).toEqual([{ url: SERVER, host: 'gitlab.example.com', method: 'token', login: 'Mikel Garcia', error: null }])
    expect(calls.at(-1)?.auth).toBe(`Bearer ${GL_TOKEN}`)
    expect((await settings.getSettings()).gitlabServers).toEqual([{ url: SERVER, hosts: ['gitlab.example.com'] }])
    expect(fs.readdirSync(userData).filter((f) => f.startsWith('gitlab-')).map((f) => fs.readFileSync(path.join(userData, f), 'utf8')).join()).not.toContain(GL_TOKEN)

    const res = await ops.getPullRequests(repo)
    expect(res).toMatchObject({
      provider: 'gitlab',
      host: 'gitlab.example.com',
      owner: 'web/shop',
      viewer: 'mikel',
      webUrl: `${SERVER}/web/shop/widgets`,
      mergeMethods: ['squash', 'merge'],
      canMerge: true,
      mergeChecks: true,
      reportsConflicts: true
    })
    expect(res?.pulls.map((p) => [p.number, p.state, p.checks, p.checkRuns.length, p.approvedBy.join(), p.reviewRequested, p.headFork, p.url])).toEqual([
      [12, 'open', 'running', 3, 'Jon', true, null, `${SERVER}/web/shop/widgets/-/merge_requests/12`],
      [13, 'open', 'none', 0, '', true, 'ane/widgets', `${SERVER}/web/shop/widgets/-/merge_requests/13`],
      [10, 'merged', 'none', 0, '', false, null, `${SERVER}/web/shop/widgets/-/merge_requests/10`]
    ])
    expect(await ops.getPullRequestMergeChecks(repo, 12)).toEqual({ blocked: true, reasons: ['The pipeline is still running'], conflicts: false })
    expect(await ops.getPullRequestCommits(repo, 12)).toEqual([{ sha: sha40('a'), subject: 'Round prices', author: 'Ane' }])

    const created = await ops.createPullRequest(repo, { head: 'feat/search', base: 'main', title: 'Search', body: 'B', draft: true })
    expect(created).toMatchObject({ number: 14, state: 'draft', title: 'Draft: Search' })
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ source_branch: 'feat/search', target_branch: 'main', title: 'Draft: Search', description: 'B', remove_source_branch: false })

    await expect(ops.mergePullRequest(repo, 12, { method: 'squash', headSha: sha40('e') })).rejects.toThrow(/merge request changed on GitLab/)
    await expect(ops.mergePullRequest(repo, 12, { method: 'fast-forward', headSha: sha40('a') })).rejects.toThrow(/does not allow/)
    await ops.mergePullRequest(repo, 12, { method: 'squash', headSha: sha40('a') })
    expect(calls.at(-1)).toMatchObject({ method: 'PUT', url: `${P}/merge_requests/12/merge`, body: { sha: sha40('a'), squash: true, should_remove_source_branch: false } })

    expect(await ops.pullRequestBranch(repo, 13)).toBe('mr/13')
    expect(head(repo, 'mr/13')).toBe(forkSha)

    expect((await ops.disconnectGitlab(SERVER)).servers).toEqual([])
    expect(await ops.getPullRequests(repo)).toBeNull()
  })
  it('signs in through the GitLab CLI or the token git keeps, and never stores either', async () => {
    const GLAB_TOKEN = 'glpat-' + 'l'.repeat(26)
    const GIT_TOKEN = 'glpat-' + 't'.repeat(26)
    let glabToken: string | null = GLAB_TOKEN
    const glab = { token: async (host: string) => (host === 'gitlab.example.com' ? glabToken : null), forget: () => undefined }
    const accepted = new Set([`Bearer ${GLAB_TOKEN}`, `Bearer ${GIT_TOKEN}`])
    const h = setupBitbucket(
      {
        [`GET ${SERVER}/api/v4/user`]: () =>
          accepted.has(h.calls.at(-1)?.auth ?? '') ? { json: { username: 'mikel', name: 'Mikel Garcia' } } : { status: 401, json: { message: '401 Unauthorized' } }
      },
      { glab }
    )
    const { ops, calls, settings, userData } = h
    // What git's credential helper keeps: git's own "store" helper, with a file of its own.
    const creds = path.join(tmpDir('adar-gl-creds-'), 'credentials')
    const keep = (secret: string) => fs.writeFileSync(creds, `https://oauth2:${secret}@gitlab.example.com\n`)
    const repo = initRepo()
    const helperKey = `credential.${SERVER}.helper`
    try {
      expect((await ops.getGitlabConnections({ detect: SERVER })).found).toEqual({ glab: true, git: false })
      expect((await ops.getGitlabConnections()).found).toBeNull()
      keep(GIT_TOKEN)
      git(repo, ['config', '--global', helperKey, `store --file=${creds.replace(/\\/g, '/')}`])
      expect((await ops.getGitlabConnections({ detect: `${SERVER}/` })).found).toEqual({ glab: true, git: true })

      const viaGlab = await ops.connectGitlab({ url: SERVER, method: 'glab', remoteHost: 'gitlab.example.com' })
      expect(viaGlab.servers).toEqual([{ url: SERVER, host: 'gitlab.example.com', method: 'glab', login: 'Mikel Garcia', error: null }])
      expect(calls.at(-1)?.auth).toBe(`Bearer ${GLAB_TOKEN}`)
      expect((await settings.getSettings()).gitlabServers).toEqual([{ url: SERVER, hosts: ['gitlab.example.com'], auth: 'glab' }])
      expect(fs.readdirSync(userData).filter((f) => f.startsWith('gitlab-'))).toEqual([])
      // Signed out of glab: the server says so instead of failing quietly.
      glabToken = null
      expect((await ops.getGitlabConnections()).servers[0]).toMatchObject({ method: 'glab', login: null, error: expect.stringMatching(/GitLab CLI is not signed in to gitlab\.example\.com/) })
      await expect(ops.connectGitlab({ url: SERVER, method: 'glab' })).rejects.toThrow(/not signed in/)

      const viaGit = await ops.connectGitlab({ url: SERVER, method: 'git' })
      expect(viaGit.servers).toEqual([{ url: SERVER, host: 'gitlab.example.com', method: 'git', login: 'Mikel Garcia', error: null }])
      expect(calls.at(-1)?.auth).toBe(`Bearer ${GIT_TOKEN}`)
      // The hosts it was turned on with are kept when the method changes.
      expect((await settings.getSettings()).gitlabServers).toEqual([{ url: SERVER, hosts: ['gitlab.example.com'], auth: 'git' }])
      expect(fs.readdirSync(userData).filter((f) => f.startsWith('gitlab-'))).toEqual([])

      // An account password git keeps for pushing over https is not a token GitLab's API takes.
      keep('my-account-password-1234')
      await expect(ops.connectGitlab({ url: SERVER, method: 'git' })).rejects.toThrow(/not a token GitLab accepts/)
      fs.rmSync(creds)
      await expect(ops.connectGitlab({ url: SERVER, method: 'git' })).rejects.toThrow(/Git has no saved token for gitlab\.example\.com/)
      await expect(ops.connectGitlab({ url: SERVER, method: 'password' as 'git' })).rejects.toThrow(/Unknown sign-in method/)
    } finally {
      git(repo, ['config', '--global', '--unset-all', helperKey])
    }
  })
})

describe('Protected branches (kept by Clean up branches)', () => {
  it('asks GitHub for its protected branches, only once pull requests are on', async () => {
    let answer: { status?: number; json: unknown } = { json: [{ name: 'main', protected: true }, { name: 'release/4.2' }, { name: '-x' }, { name: 'main' }] }
    const { ops, calls } = setup({ ...userRoute, 'GET /repos/acme/widgets/branches?protected=true&per_page=100': () => answer })
    const repo = githubRepo()
    await expect(ops.getProtectedBranches(repo)).rejects.toThrow(/off/)
    expect(calls).toEqual([])
    await ops.connectGithub('token', TOKEN)
    expect(await ops.getProtectedBranches(repo)).toEqual(['main', 'release/4.2'])
    answer = { status: 403, json: { message: 'Resource not accessible by personal access token' } }
    expect(await ops.getProtectedBranches(repo)).toBeNull()
    answer = { status: 500, json: { message: 'Oops' } }
    await expect(ops.getProtectedBranches(repo)).rejects.toMatchObject({ code: 'NETWORK' })
  })

  it('reads GitLab’s protected branches and patterns, or nothing when the role may not see them', async () => {
    const SERVER = 'https://gitlab.example.com'
    const P = `${SERVER}/api/v4/projects/${encodeURIComponent('web/widgets')}`
    let status = 200
    const { ops } = setupBitbucket({
      [`GET ${SERVER}/api/v4/user`]: () => ({ json: { username: 'mikel', name: 'Mikel' } }),
      [`GET ${P}/protected_branches?per_page=100`]: () => (status === 200 ? { json: [{ name: 'main' }, { name: 'release/*' }, { name: 'a b' }] } : { status, json: { message: '403 Forbidden' } })
    })
    const repo = githubRepo(`${SERVER}/web/widgets.git`)
    await ops.connectGitlab({ url: SERVER, token: 'glpat-' + 'g'.repeat(26), remoteHost: 'gitlab.example.com' })
    expect(await ops.getProtectedBranches(repo)).toEqual(['main', 'release/*'])
    status = 403
    expect(await ops.getProtectedBranches(repo)).toBeNull()
  })

  it('asks Bitbucket Cloud only when the sign-in administers the repository', async () => {
    let permission = 'write'
    const { ops, calls } = setupBitbucket({
      [`GET ${API}/user`]: () => ({ json: { display_name: 'Mikel', uuid: '{me}' } }),
      [`GET ${API}/user/permissions/repositories?q=${encodeURIComponent('repository.full_name="acme/widgets"')}`]: () => ({ json: { values: [{ permission }] } }),
      [`GET ${REPO_API}/branch-restrictions?pagelen=100`]: () => ({
        json: {
          values: [
            { kind: 'push', branch_match_kind: 'glob', pattern: 'main' },
            { kind: 'delete', branch_match_kind: 'glob', pattern: 'env/*' },
            { kind: 'push', branch_match_kind: 'branching_model', branch_type: 'release' }
          ]
        }
      })
    })
    const repo = githubRepo('git@bitbucket.org:acme/widgets.git')
    await ops.connectBitbucket({ kind: 'cloud', email: 'mikel@example.com', token: BB_TOKEN })
    expect(await ops.getProtectedBranches(repo)).toBeNull()
    expect(calls.some((c) => c.url.includes('branch-restrictions'))).toBe(false)
    permission = 'admin'
    expect(await ops.getProtectedBranches(repo)).toEqual(['main', 'env/*'])
  })

  it('reads Bitbucket Data Center’s branch permissions, or nothing for someone who is not an admin', async () => {
    const SERVER = 'https://bitbucket.example.com'
    const RESTRICTIONS = `${SERVER}/rest/branch-permissions/2.0/projects/WEB/repos/widgets/restrictions?limit=100`
    let status = 200
    const { ops } = setupBitbucket({
      [`GET ${SERVER}/rest/api/1.0/application-properties`]: () => ({ json: {}, headers: { 'x-ausername': 'mikel' } }),
      [`GET ${RESTRICTIONS}`]: () =>
        status === 200
          ? {
              json: {
                values: [
                  { type: 'no-deletes', matcher: { id: 'refs/heads/pre', type: { id: 'BRANCH' }, active: true } },
                  { type: 'read-only', matcher: { id: 'release/*', type: { id: 'PATTERN' }, active: true } },
                  { type: 'read-only', matcher: { id: 'production', type: { id: 'MODEL_BRANCH' }, active: true } }
                ]
              }
            }
          : { status, json: { errors: [{ message: 'You are not permitted to access this resource' }] } }
    })
    const repo = githubRepo(`${SERVER}/scm/web/widgets.git`)
    await ops.connectBitbucket({ kind: 'server', url: SERVER, token: BB_TOKEN, remoteHost: 'bitbucket.example.com' })
    expect(await ops.getProtectedBranches(repo)).toEqual(['pre', 'release/*'])
    status = 401
    expect(await ops.getProtectedBranches(repo)).toBeNull()
  })
})

describe('Azure DevOps pull requests', () => {
  const ORG = 'https://dev.azure.com/contoso'
  const R = `${ORG}/Web/_apis/git/repositories/widgets`
  const AZ_TOKEN = 'a'.repeat(52)
  const v = (path: string) => `${path}${path.includes('?') ? '&' : '?'}api-version=7.1`
  const pr = (id: number, status = 'active', extra: Record<string, unknown> = {}) => ({
    pullRequestId: id,
    status,
    title: `PR ${id}`,
    description: 'Body',
    createdBy: { id: 'u-ane', displayName: 'Ane', uniqueName: 'ane@contoso.com' },
    creationDate: '2026-11-01T10:00:00Z',
    sourceRefName: 'refs/heads/feat/cards',
    targetRefName: 'refs/heads/main',
    lastMergeSourceCommit: { commitId: sha40('a') },
    mergeStatus: 'succeeded',
    reviewers: [{ id: 'u-me', displayName: 'Mikel', vote: 0 }],
    ...extra
  })

  it('signs in with a personal access token per organization, then reads, creates, checks and completes', async () => {
    let completed = false
    const evaluations = {
      value: [{ status: 'rejected', configuration: { isEnabled: true, isBlocking: true, type: { displayName: 'Minimum number of reviewers' } } }]
    }
    const { ops, calls, settings, userData } = setupBitbucket({
      [`GET ${ORG}/_apis/connectionData`]: () => ({ json: { authenticatedUser: { id: 'u-me', providerDisplayName: 'Mikel Garcia', properties: { Account: { $value: 'mikel@contoso.com' } } } } }),
      [`GET ${v(R)}`]: () => ({ json: { id: 'r1', defaultBranch: 'refs/heads/main', project: { id: 'p1', name: 'Web' } } }),
      [`GET ${v(`${R}/pullrequests?searchCriteria.status=active&$top=50`)}`]: () => ({ json: { value: [pr(12)] } }),
      [`GET ${v(`${R}/pullrequests?searchCriteria.status=completed&$top=20`)}`]: () => ({ json: { value: [pr(10, 'completed', { closedDate: '2026-10-30T10:00:00Z' })] } }),
      [`GET ${v(`${R}/pullrequests?searchCriteria.status=abandoned&$top=10`)}`]: () => ({ json: { value: [] } }),
      [`GET ${v(`${ORG}/Web/_apis/policy/configurations`)}`]: () => ({
        json: { value: [{ isEnabled: true, isBlocking: true, type: { displayName: 'Build' }, settings: { scope: [{ refName: 'refs/heads/main', matchKind: 'Exact', repositoryId: 'r1' }] } }] }
      }),
      [`GET ${v(`${R}/pullRequests/12/statuses`)}`]: () => ({ json: { value: [{ state: 'succeeded', context: { genre: 'ci', name: 'tests' } }] } }),
      [`GET ${ORG}/Web/_apis/policy/evaluations?artifactId=${encodeURIComponent('vstfs:///CodeReview/CodeReviewId/p1/12')}&api-version=7.1-preview.1`]: () => ({ json: evaluations }),
      [`GET ${v(`${R}/pullrequests/12`)}`]: () => ({ json: pr(12, completed ? 'completed' : 'active') }),
      [`GET ${v(`${R}/pullRequests/12/commits?$top=100`)}`]: () => ({ json: { value: [{ commitId: sha40('c'), comment: 'Saved cards', author: { name: 'Ane' } }] } }),
      [`POST ${v(`${R}/pullrequests`)}`]: () => ({ status: 201, json: pr(13, 'active', { title: 'Search', isDraft: true }) }),
      [`PATCH ${v(`${R}/pullrequests/12`)}`]: () => {
        completed = true
        return { json: pr(12) }
      }
    })
    const repo = githubRepo('git@ssh.dev.azure.com:v3/contoso/Web/widgets')
    expect(await ops.getPullRequests(repo)).toBeNull()
    expect(calls).toEqual([])

    await expect(ops.connectAzure({ url: 'https://example.com/contoso', token: AZ_TOKEN })).rejects.toThrow(/organization/)
    const conn = await ops.connectAzure({ url: 'https://dev.azure.com/Contoso/', token: AZ_TOKEN })
    expect(conn.organizations).toEqual([{ url: ORG, name: 'contoso', login: 'mikel@contoso.com', error: null }])
    expect(calls.at(-1)?.auth).toBe(`Basic ${Buffer.from(`:${AZ_TOKEN}`).toString('base64')}`)
    expect((await settings.getSettings()).azureServers).toEqual([{ url: ORG, hosts: ['dev.azure.com', 'ssh.dev.azure.com', 'contoso.visualstudio.com'] }])
    expect(fs.readdirSync(userData).filter((f) => f.startsWith('azure-')).map((f) => fs.readFileSync(path.join(userData, f), 'utf8')).join()).not.toContain(AZ_TOKEN)

    const res = await ops.getPullRequests(repo)
    expect(res).toMatchObject({ provider: 'azure', host: 'dev.azure.com', owner: 'Web', name: 'widgets', viewer: 'mikel@contoso.com', defaultBranch: 'main', mergeChecks: true })
    expect(res?.pulls.map((p) => [p.number, p.state, p.checks, p.mergeBlocked, p.reviewRequested, p.url])).toEqual([
      [12, 'open', 'passed', true, true, 'https://dev.azure.com/contoso/Web/_git/widgets/pullrequest/12'],
      [10, 'merged', 'none', false, false, 'https://dev.azure.com/contoso/Web/_git/widgets/pullrequest/10']
    ])
    expect(await ops.getPullRequestCommits(repo, 12)).toEqual([{ sha: sha40('c'), subject: 'Saved cards', author: 'Ane' }])
    expect(await ops.getPullRequestMergeChecks(repo, 12)).toEqual({ blocked: true, reasons: ['It needs more approvals'], conflicts: false })
    expect(await ops.getProtectedBranches(repo)).toEqual(['main'])

    const created = await ops.createPullRequest(repo, { head: 'feat/search', base: 'main', title: 'Search', body: 'B', draft: true })
    expect(created).toMatchObject({ number: 13, state: 'draft' })
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ sourceRefName: 'refs/heads/feat/search', targetRefName: 'refs/heads/main', title: 'Search', description: 'B', isDraft: true })

    await expect(ops.mergePullRequest(repo, 12, { method: 'squash', headSha: sha40('9') })).rejects.toThrow(/changed on Azure DevOps/)
    await expect(ops.mergePullRequest(repo, 12, { method: 'fast-forward', headSha: sha40('a') })).rejects.toThrow(/fast-forwarding/)
    await ops.mergePullRequest(repo, 12, { method: 'squash', headSha: sha40('a') })
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      status: 'completed',
      lastMergeSourceCommit: { commitId: sha40('a') },
      completionOptions: { mergeStrategy: 'squash', deleteSourceBranch: false }
    })

    expect((await ops.disconnectAzure(ORG)).organizations).toEqual([])
    expect(await ops.getPullRequests(repo)).toBeNull()
  })

  it('reports a token Azure DevOps does not accept', async () => {
    const { ops } = setupBitbucket({
      // A wrong token gets a sign-in page (HTTP 203), not an answer.
      [`GET ${ORG}/_apis/connectionData`]: () => ({ status: 203, text: '<html>Sign in</html>' })
    })
    await expect(ops.connectAzure({ url: ORG, token: AZ_TOKEN })).rejects.toMatchObject({ code: 'AUTH_FAILED' })
  })
})

describe('A star for Adar on GitHub', () => {
  const STARRED = '/user/starred/mikelgarciaurbina/adar'

  it('asks GitHub nothing while pull requests are off', async () => {
    const { ops, calls } = setup({})
    expect(await ops.getAdarStar()).toBeNull()
    expect(await ops.starAdar()).toBe(false)
    expect(calls).toEqual([])
  })

  it('says whether the sign-in starred Adar, and stars it with that sign-in', async () => {
    let starred = false
    const { ops, calls } = setup({
      ...userRoute,
      [`GET ${STARRED}`]: () => (starred ? { status: 204, json: null } : { status: 404, json: { message: 'Not Found' } }),
      [`PUT ${STARRED}`]: () => {
        starred = true
        return { status: 204, json: null }
      }
    })
    await ops.connectGithub('token', TOKEN)
    expect(await ops.getAdarStar()).toBe(false)
    expect(await ops.starAdar()).toBe(true)
    expect(calls.at(-1)).toMatchObject({ method: 'PUT', url: `https://api.github.com${STARRED}`, auth: `Bearer ${TOKEN}` })
    expect(await ops.getAdarStar()).toBe(true)
  })

  it('cannot tell, or cannot star, when GitHub refuses or fails', async () => {
    const { ops } = setup({
      ...userRoute,
      [`GET ${STARRED}`]: () => ({ status: 500, json: { message: 'Server Error' } }),
      [`PUT ${STARRED}`]: () => ({ status: 403, json: { message: 'Resource not accessible by personal access token' } })
    })
    await ops.connectGithub('token', TOKEN)
    expect(await ops.getAdarStar()).toBeNull()
    expect(await ops.starAdar()).toBe(false)
  })
})

describe('GitHub Enterprise pull requests', () => {
  const SERVER = 'https://github.example.com'
  const graphqlAnswer = () => ({
    json: {
      data: {
        viewer: { login: 'ane' },
        repository: {
          url: `${SERVER}/acme/widgets`,
          viewerPermission: 'WRITE',
          squashMergeAllowed: true,
          mergeCommitAllowed: true,
          rebaseMergeAllowed: false,
          defaultBranchRef: { name: 'main' },
          open: {
            nodes: [
              {
                number: 7,
                title: 'Rates',
                url: `${SERVER}/acme/widgets/pull/7`,
                state: 'OPEN',
                isDraft: false,
                headRefName: 'feat/rates',
                headRefOid: sha40('b'),
                isCrossRepository: false,
                baseRefName: 'main',
                author: { login: 'ane' }
              }
            ]
          },
          done: { nodes: [] }
        }
      }
    }
  })

  it('signs in to a server with a token or with gh for its host, and reads its pull requests at /api', async () => {
    const userData = tmpDir('adar-ghe-ud-')
    const http = fakeHttp({
      [`GET ${SERVER}/api/v3/user`]: () => ({ json: { login: 'ane' } }),
      [`POST ${SERVER}/api/graphql`]: graphqlAnswer
    })
    const platform: PlatformAdapter = {
      isElectron: false,
      appVersion: 'test',
      userDataDir: userData,
      pickDirectory: async () => null,
      openExternal: async () => undefined,
      showInFolder: async () => undefined,
      fetch: http.fetchFn,
      secrets: box
    }
    const settings = new SettingsStore(userData)
    const asked: string[] = []
    const ghCli = {
      token: async (host = 'github.com') => (asked.push(host), host === 'github.example.com' ? GH_TOKEN : null),
      login: async (host = 'github.com') => (host === 'github.example.com' ? 'ane' : null),
      forget: () => undefined
    }
    const ops = createHostingOps(createGitContext(platform, () => undefined), { ready: Promise.resolve(), settings }, { gh: ghCli })
    const repo = githubRepo('git@github.example.com:acme/widgets.git')

    // Not on until it is turned on, even though the host looks like GitHub.
    expect(await ops.getPullRequests(repo)).toBeNull()
    expect(http.calls).toEqual([])
    expect((await ops.getGithubConnection({ detectGh: true, server: SERVER })).ghLogin).toBe('ane')
    await expect(ops.connectGithub('token', TOKEN, { url: 'http://github.example.com' })).rejects.toThrow(/https/)

    const conn = await ops.connectGithub('token', TOKEN, { url: `${SERVER}/`, remoteHost: 'github.example.com' })
    expect(conn.servers).toEqual([{ url: SERVER, host: 'github.example.com', method: 'token', login: 'ane', error: null }])
    expect(conn.method).toBeNull()
    expect(http.calls.at(-1)).toMatchObject({ url: `${SERVER}/api/v3/user`, auth: `Bearer ${TOKEN}` })
    expect((await settings.getSettings()).githubServers).toEqual([{ url: SERVER, hosts: ['github.example.com'] }])

    const res = await ops.getPullRequests(repo)
    expect(http.calls.at(-1)).toMatchObject({ method: 'POST', url: `${SERVER}/api/graphql` })
    expect(res).toMatchObject({ provider: 'github', host: 'github.example.com', owner: 'acme', name: 'widgets', webUrl: `${SERVER}/acme/widgets`, mergeMethods: ['squash', 'merge'] })
    expect(res?.pulls.map((p) => [p.number, p.url])).toEqual([[7, `${SERVER}/acme/widgets/pull/7`]])

    // gh signed in to the server's host: nothing stored.
    const viaGh = await ops.connectGithub('gh', undefined, { url: SERVER })
    expect(viaGh.servers).toEqual([{ url: SERVER, host: 'github.example.com', method: 'gh', login: 'ane', error: null }])
    expect(http.calls.at(-1)?.auth).toBe(`Bearer ${GH_TOKEN}`)
    expect(asked).toContain('github.example.com')
    expect((await settings.getSettings()).githubServers).toEqual([{ url: SERVER, hosts: ['github.example.com'], auth: 'gh' }])
    expect(fs.readdirSync(userData).some((f) => f.startsWith('github-') && f !== 'github-token.json')).toBe(false)

    expect((await ops.disconnectGithub(SERVER)).servers).toEqual([])
    expect(await ops.getPullRequests(repo)).toBeNull()
  })
})

describe('Signing in to GitHub from the browser', () => {
  const WEB = 'https://github.com'
  const OAUTH_TOKEN = 'gho_' + 'o'.repeat(36)

  function setupDevice(answers: Array<Record<string, unknown>>, opts: { clientId?: string; userData?: string; code?: Record<string, unknown> } = {}) {
    const userData = opts.userData ?? tmpDir('adar-device-ud-')
    let clock = 1_000_000
    const calls: Array<{ url: string; body: string; auth: string | null }> = []
    const reply = (json: unknown) => new Response(JSON.stringify(json), { status: 200 })
    const fetchFn = async (url: string, init?: RequestInit) => {
      calls.push({ url, body: String(init?.body ?? ''), auth: new Headers(init?.headers).get('authorization') })
      if (url === `${WEB}/login/device/code`) {
        return reply(opts.code ?? { device_code: 'dc-secret', user_code: 'ABCD-1234', verification_uri: `${WEB}/login/device`, expires_in: 900, interval: 5 })
      }
      if (url === `${WEB}/login/oauth/access_token`) return reply(answers.shift() ?? { error: 'authorization_pending' })
      if (url === 'https://api.github.com/user') return reply({ login: 'mikel' })
      return new Response('{}', { status: 404 })
    }
    const platform: PlatformAdapter = {
      isElectron: false,
      appVersion: 'test',
      userDataDir: userData,
      pickDirectory: async () => null,
      openExternal: async () => undefined,
      showInFolder: async () => undefined,
      fetch: fetchFn,
      secrets: box
    }
    const settings = new SettingsStore(userData)
    const ghCli = { token: async () => null, login: async () => null, forget: () => undefined }
    const ops = createHostingOps(createGitContext(platform, () => undefined), { ready: Promise.resolve(), settings }, {
      gh: ghCli,
      githubOAuth: { clientId: opts.clientId ?? 'Ov23liTestClient01', now: () => clock }
    })
    return { ops, calls, settings, userData, tick: (seconds: number) => (clock += seconds * 1000) }
  }

  it('is only offered with an OAuth app', async () => {
    const { ops, calls } = setupDevice([], { clientId: '' })
    expect((await ops.getGithubConnection()).canUseBrowser).toBe(false)
    await expect(ops.startGithubSignIn()).rejects.toThrow(/not available/)
    expect(calls).toEqual([])
  })

  it('shows a code, waits as GitHub asks, then keeps the token encrypted', async () => {
    const { ops, calls, settings, userData, tick } = setupDevice([{ error: 'authorization_pending' }, { error: 'slow_down', interval: 10 }, { access_token: OAUTH_TOKEN, token_type: 'bearer', scope: 'repo' }])
    expect((await ops.getGithubConnection()).canUseBrowser).toBe(true)
    await expect(ops.connectGithub('browser')).rejects.toThrow(/Unknown sign-in method/)

    const code = await ops.startGithubSignIn()
    expect(code).toMatchObject({ userCode: 'ABCD-1234', verificationUri: `${WEB}/login/device`, interval: 5 })
    // The device code never leaves the main process.
    expect(JSON.stringify(code)).not.toContain('dc-secret')
    expect(new URLSearchParams(calls[0].body).get('scope')).toBe('repo')

    // Asked too soon: GitHub is not asked at all.
    expect(await ops.checkGithubSignIn(code.id)).toBeNull()
    expect(calls).toHaveLength(1)
    tick(5)
    expect(await ops.checkGithubSignIn(code.id)).toBeNull()
    expect(new URLSearchParams(calls[1].body).get('device_code')).toBe('dc-secret')
    tick(5)
    expect(await ops.checkGithubSignIn(code.id)).toBeNull() // slow_down: every 10 s from now on
    tick(5)
    expect(await ops.checkGithubSignIn(code.id)).toBeNull()
    expect(calls).toHaveLength(3)
    tick(5)
    const conn = await ops.checkGithubSignIn(code.id)
    expect(conn).toMatchObject({ method: 'browser', login: 'mikel', error: null })
    expect(calls.at(-1)).toMatchObject({ url: 'https://api.github.com/user', auth: `Bearer ${OAUTH_TOKEN}` })
    expect((await settings.getSettings()).githubAuth).toBe('browser')
    expect(fs.readFileSync(path.join(userData, 'github-token.json'), 'utf8')).not.toContain(OAUTH_TOKEN)
    await expect(ops.checkGithubSignIn(code.id)).rejects.toThrow(/over/)

    // Adar opened again: the kept token still signs in.
    const again = setupDevice([], { userData })
    expect(await again.ops.getGithubConnection()).toMatchObject({ method: 'browser', login: 'mikel', error: null })
    expect((await again.ops.disconnectGithub()).method).toBeNull()
  })

  it('stops when the code is refused, expires or is given up, and only opens GitHub’s own page', async () => {
    const { ops, tick } = setupDevice([{ error: 'access_denied' }])
    const denied = await ops.startGithubSignIn()
    tick(5)
    await expect(ops.checkGithubSignIn(denied.id)).rejects.toThrow(/cancelled on GitHub/)

    const late = await ops.startGithubSignIn()
    tick(901)
    await expect(ops.checkGithubSignIn(late.id)).rejects.toThrow(/expired/)

    const dropped = await ops.startGithubSignIn()
    await ops.cancelGithubSignIn(dropped.id)
    await expect(ops.checkGithubSignIn(dropped.id)).rejects.toThrow(/over/)

    const elsewhere = setupDevice([], { code: { device_code: 'dc', user_code: 'ABCD-1234', verification_uri: 'https://evil.example.com/login/device', interval: 5 } })
    await expect(elsewhere.ops.startGithubSignIn()).rejects.toThrow(/did not give a code/)
    const refused = setupDevice([], { code: { error: 'device_flow_disabled', error_description: 'Device Flow must be explicitly enabled for this App' } })
    await expect(refused.ops.startGithubSignIn()).rejects.toThrow(/GitHub: Device Flow must be explicitly enabled/)
  })
})
