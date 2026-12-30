// What the service does when something fails, ends or is slow. Real HTTPS,
// WSS, Git and hooks on loopback. Tailscale, the terminals and the agents are
// stand-ins. No tailnet and no agent's program.
import { execFile } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { request } from 'node:https'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { grants, outbound, result, snapshot, type Action, type Grant, type Outbound } from '@shared/mobile'
import type { TerminalInfo } from '@shared/terminal'
import { createBackend } from '../backend'
import { cleanupTempDirs, commitAll, fakePlatform, git, initTestRepo, isolateGitConfig, PNG_1X1, tempDir, waitFor, write } from '../git/read/__tests__/helpers'
import { hash } from './access'
import { createIdentity, IdentityError, type Identity } from './identity'
import { Mobile } from './index'

// The real limits are tens of seconds.
const SHORT = 700, LONG = 4000
vi.mock('@shared/mobile', async original => ({
  ...await original<typeof import('@shared/mobile')>(), uploadMs: (bytes: number) => bytes ? LONG : SHORT
}))

isolateGitConfig()
const url = 'https://100.70.42.1:43871', node = hash('mac'), peer = hash('mobile')
const headers = { host: new URL(url).host, 'content-type': 'application/json' }
let tls: Identity
const close: (() => Promise<unknown>)[] = []
afterEach(async () => { for (const stop of close.splice(0)) await stop(); vi.restoreAllMocks() })
afterAll(cleanupTempDirs)

async function fixture(access: Grant[] = grants.slice()) {
  const dataDir = tempDir()
  const repo = initTestRepo()
  write(repo, 'a.txt', 'a\n')
  commitAll(repo, 'One')
  let port = 0, bind = 0
  const identity = vi.fn((): Identity => ({ ...tls }))
  let mobile: Mobile
  const backend = createBackend({ platform: { ...fakePlatform(dataDir), isElectron: true },
    emit: e => mobile?.event(e), system: { askpass: false, fixShellPath: false } })
  mobile = new Mobile({
    backend, dataDir, identity, battery: () => false, preventSleep: () => () => {}, emit: e => mobile?.event(e),
    network: {
      inspect: async () => ({ url, node, name: 'fixture' }), bind: () => ({ address: '127.0.0.1', port: bind }),
      peer: async () => peer, current: (_ip, n) => n === peer, watch: (_host, n) => { port = n }, stop: () => {}
    }
  })
  close.push(async () => { mobile.dispose(); await backend.dispose() })
  mobile.admit(await backend.openRepo(repo))
  const project = mobile.catalog.byPath(repo)!.id
  const authorization = (token: string) => 'Bearer ' + token
  const token = randomBytes(32).toString('hex')
  const { pairing } = mobile
  function link(secret: string, allowed = [{ project, grants: access }]) {
    pairing.invite(url, tls.pin)
    pairing.request({ key: pairing.inspect(new Set()).invitation!.data.key, proof: hash(secret), name: 'Phone', kind: 'ios' }, peer)
    pairing.approve(pairing.inspect(new Set()).pending!.id, allowed)
  }
  pairing.enable(url, node)
  link(token)
  const device = pairing.authenticate(authorization(token), peer, true).id
  const inspect = () => mobile.admin({ action: 'inspect' })
  const running = async () => { mobile.resume(); await vi.waitFor(async () => expect((await inspect()).running).toBe(true)) }
  await running()
  function open(route: string, bytes: number, secret = token) {
    const req = request({ hostname: '127.0.0.1', port, ca: tls.cert, servername: '', path: '/v1/' + route, method: 'POST', agent: false,
      headers: { ...headers, authorization: authorization(secret), 'content-length': bytes } })
    const start = Date.now()
    const answer = new Promise<{ status: number; body: unknown; ms: number }>(resolve => {
      req.once('error', () => resolve({ status: 0, body: undefined, ms: Date.now() - start }))
      req.once('response', res => {
        let json = ''
        res.on('data', d => { json += d })
        res.once('end', () => resolve({ status: res.statusCode!, body: JSON.parse(json), ms: Date.now() - start }))
        res.once('error', () => {})
      })
    })
    return { req, answer }
  }
  function send(route: string, body: unknown, secret?: string) {
    const json = JSON.stringify(body)
    const { req, answer } = open(route, Buffer.byteLength(json), secret)
    req.end(json)
    return answer
  }
  async function act(action: Action) {
    const id = randomUUID()
    let row = result.parse((await send('act', { project, id, action })).body)
    await waitFor(() => row.status !== 'running' || (void send('result', { project, id }).then(r => { row = result.parse(r.body) }), false))
    return row
  }
  async function websocket(secret = token) {
    const ws = new WebSocket('wss://127.0.0.1:' + port + '/v1/events', { ca: tls.cert, headers: { host: headers.host, authorization: authorization(secret) } })
    const events: Outbound[] = []
    ws.on('message', (d, binary) => { if (!binary) events.push(outbound.parse(JSON.parse(d.toString()))) })
    await new Promise<void>((yes, no) => { ws.once('open', yes); ws.once('error', no) })
    return { ws, events }
  }
  return { dataDir, repo, backend, mobile, project, device, identity, inspect, running, open, send, act, websocket, link, token,
    port: () => port, bind: (n: number) => { bind = n } }
}
const claude = (f: { repo: string }, patch: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id: 'terminal-claude', agentRun: randomUUID(), owner: f.repo, cwd: f.repo, launcher: 'claude', process: 'claude', name: 'Claude Code', title: '',
  busy: true, message: '', command: '', reminders: [], state: null, since: Date.now(), startedAt: Date.now(), ...patch
})

// The service itself only runs on macOS.
describe.skipIf(process.platform !== 'darwin')('Adar Mobile', () => {
  beforeAll(() => { tls = createIdentity('127.0.0.1') })

  it('says that its listener failed and tries again, as when it loses the network', async () => {
    const f = await fixture()
    const { ws } = await f.websocket()
    const timer = vi.spyOn(globalThis, 'setTimeout')
    const { server } = f.mobile as unknown as { server: { server: import('node:https').Server } }
    server.server.emit('error', new Error('too many files'))
    expect(await f.inspect()).toMatchObject({ enabled: true, running: false, problem: expect.stringMatching(/stopped unexpectedly/) })
    expect(await waitFor(() => ws.readyState === WebSocket.CLOSED)).toBe(true)
    const retry = timer.mock.calls.find(c => c[1] === 30_000)!
    retry[0]()
    await vi.waitFor(async () => expect(await f.inspect()).toMatchObject({ running: true, problem: undefined }))
    expect((await f.send('snapshot', {})).status).toBe(200)
  })

  it('survives a port that is taken and starts when it is free', async () => {
    const f = await fixture()
    f.mobile.suspend()
    const other = createServer().listen(0, '127.0.0.1')
    await new Promise(r => other.once('listening', r))
    f.bind((other.address() as { port: number }).port)
    f.mobile.resume()
    await vi.waitFor(async () => expect(await f.inspect()).toMatchObject({ enabled: true, running: false, problem: expect.stringMatching(/already in use/) }))
    await new Promise(r => other.close(r))
    await f.running()
  })

  it('stays on while the identity cannot be read, and stops for one that is not right', async () => {
    const f = await fixture()
    f.mobile.suspend()
    f.identity.mockImplementation(() => { throw new IdentityError('Check Keychain', true) })
    f.mobile.resume()
    await vi.waitFor(async () => expect(await f.inspect()).toMatchObject({ enabled: true, running: false, identityProblem: true, problem: 'Check Keychain' }))
    f.identity.mockImplementation(() => ({ ...tls }))
    expect(await f.mobile.admin({ action: 'probe' })).toMatchObject({ enabled: true, running: true, identityProblem: false, problem: undefined })
    f.mobile.suspend()
    f.identity.mockImplementation(() => { throw new IdentityError('Missing') })
    f.mobile.resume()
    await vi.waitFor(async () => expect(await f.inspect()).toMatchObject({ enabled: false, running: false, identityProblem: true, problem: 'Missing' }))
  })

  it('finds out by itself that its certificate has expired', async () => {
    const every = vi.spyOn(globalThis, 'setInterval')
    const f = await fixture()
    const check = every.mock.calls.filter(c => c[1] === 3_600_000).at(-1)![0]
    check()
    expect((await f.inspect()).running).toBe(true)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(tls.expires)
    f.identity.mockImplementation(() => { throw new IdentityError('The mobile certificate has expired.') })
    check()
    clock.mockRestore()
    await vi.waitFor(async () => expect(await f.inspect()).toMatchObject({ running: false, enabled: false, problem: expect.stringMatching(/expired/) }))
  })

  it('gives a linked device time to send something large, and nobody else', async () => {
    const f = await fixture()
    const body = Buffer.from(JSON.stringify({ project: f.project, id: randomUUID(), action: { kind: 'newFile', path: 'b.txt', folder: false } }))
    const slowly = async (route: string, ms: number, secret?: string) => {
      const { req, answer } = f.open(route, body.length, secret)
      req.write(body.subarray(0, 10))
      setTimeout(() => { if (!req.destroyed) req.end(body.subarray(10)) }, ms)
      return answer
    }
    const [large, small, anonymous, unknown] = await Promise.all([
      slowly('act', 2 * SHORT), slowly('read', 2 * SHORT), slowly('claim', 2 * SHORT, 'f'.repeat(64)), slowly('act', 3 * SHORT, 'f'.repeat(64))
    ])
    expect(large.status).toBe(200)
    expect(small.status).toBe(0)
    expect(anonymous.status).toBe(0)
    // Refused before any of it is read.
    expect(unknown.status).toBe(401)
    expect((await slowly('act', LONG + 2000)).status).toBe(0)
  })

  it('cuts an upload when its device loses the access', async () => {
    const f = await fixture()
    const { req, answer } = f.open('act', 1000)
    req.write('{')
    await new Promise(r => setTimeout(r, 200))
    f.mobile.pairing.change(f.device)
    req.write(' ')
    const { status, ms } = await answer
    expect(status).not.toBe(200)
    expect(ms).toBeLessThan(LONG)
  })

  it('keeps the pictures an agent was given until its run ends, and drops the unused ones', async () => {
    const f = await fixture()
    const t = claude(f)
    vi.spyOn(f.backend.terminals!, 'list').mockImplementation(() => [t])
    vi.spyOn(f.backend.terminals!, 'putRemote').mockReturnValue('put')
    vi.spyOn(f.mobile.streams, 'controls').mockReturnValue(true)
    const session = () => ({ session: t.id, startedAt: t.startedAt, agentRun: t.agentRun! })
    const attach = async () => (await f.act({ kind: 'attach', ...session(), file: 'a.png', data: PNG_1X1.toString('base64') })).session!
    const file = (id: string) => join(f.dataDir, 'mobile', 'attachments', id + '.png')
    const give = async () => {
      const id = await attach()
      expect((await f.act({ kind: 'agentDraft', ...session(), epoch: 1, attachment: id, text: 'Look' })).status).toBe('done')
      return id
    }
    const used = await give(), unused = await attach()
    f.mobile.suspend()
    expect(await waitFor(() => !existsSync(file(unused)))).toBe(true)
    expect(existsSync(file(used))).toBe(true)
    // It ends with the service down.
    t.agentRun = randomUUID()
    f.mobile.event({ type: 'terminal-info', info: t })
    expect(await waitFor(() => !existsSync(file(used)))).toBe(true)
    await f.running()
    const second = await give()
    f.mobile.suspend()
    f.mobile.event({ type: 'terminal-exit', id: t.id, code: 0, signal: 0 })
    expect(await waitFor(() => !existsSync(file(second)))).toBe(true)
    await f.running()
    const last = await give()
    f.mobile.dispose()
    expect(await waitFor(() => !existsSync(file(last)))).toBe(true)
  })

  it('lets a Claude Code started with the service down ask the phone once it is back', async () => {
    const f = await fixture()
    const t = claude(f, { state: 'needs-you' })
    vi.spyOn(f.backend.terminals!, 'list').mockImplementation(() => [t])
    const started = (owner = t.owner, id = t.id) => f.mobile.streams.claudeSettings(id, owner)
    f.mobile.suspend()
    // Off, nothing changes for the session.
    expect(started()).toBeUndefined()
    f.mobile.pairing.setClaudeRequests(true)
    f.mobile.pairing.disable()
    expect(started()).toBeUndefined()
    f.mobile.pairing.enable(url, node)
    f.mobile.pairing.change(f.device, [{ project: f.project, grants: ['status', 'output', 'agents'] }])
    expect(started()).toBeUndefined()
    f.mobile.pairing.change(f.device, [{ project: f.project, grants: grants.slice() }])
    expect(started('group:one')).toBeUndefined()
    const ask = (settings: string) => new Promise<string>((yes, no) => {
      const cmd = JSON.parse(readFileSync(settings, 'utf8')).hooks.PermissionRequest[1].hooks[0].command
      const child = execFile('/bin/sh', ['-c', cmd], { env: { PATH: '/usr/bin:/bin' }, timeout: 6000 }, (e, out) => e ? no(e) : yes(out))
      child.stdin!.on('error', () => {})
      child.stdin!.end(JSON.stringify({ session_id: randomUUID(), hook_event_name: 'PermissionRequest', cwd: f.repo, tool_name: 'Bash', tool_input: { command: 'true' } }))
    })
    const settings = started()!
    // Nobody can answer yet: Claude asks on the Mac without waiting.
    expect(await ask(settings)).toBe('')
    await f.running()
    expect(await ask(settings)).toBe('')
    const { ws } = await f.websocket()
    const asked = ask(settings)
    const { requests } = f.mobile
    const read = () => requests.request(t, f.mobile.pairing.config.devices[0])
    expect(await waitFor(() => !!read())).toBe(true)
    expect(await f.act({ kind: 'agentDecision', session: t.id, startedAt: t.startedAt, request: read()!.id, reply: { kind: 'deny' } })).toMatchObject({ status: 'done' })
    expect(JSON.parse(await asked)).toMatchObject({ hookSpecificOutput: { decision: { behavior: 'deny' } } })

    // Adar opens its terminals again before its folders. Which one it is
    // gets known later, and only a shared one can be answered.
    const early = initTestRepo()
    write(early, 'a.txt', 'a\n')
    commitAll(early, 'One')
    f.mobile.pairing.change(f.device, [{ project: f.project, grants: grants.slice() }, { project: 'not-open-yet', grants: grants.slice() }])
    Object.assign(t, { id: 'terminal-early', owner: early, cwd: early })
    const late = started(early, t.id)!
    expect(late).toBeDefined()
    const again = await f.websocket()
    expect(await ask(late)).toBe('')
    f.mobile.admit(await f.backend.openRepo(early))
    expect(await ask(late)).toBe('')
    expect(read()).toBeUndefined()
    ws.close()
    again.ws.close()
  })

  it('lets a phone take back the link it has just been given, and no other', async () => {
    const f = await fixture()
    const secret = randomBytes(32).toString('hex')
    f.link(secret)
    expect((await f.send('link', {}, secret)).status).toBe(200)
    const { ws, events } = await f.websocket(secret)
    const withdraw = async (token: string) => (await f.send('link', { withdraw: true }, token)).body
    expect(await withdraw(randomBytes(32).toString('hex'))).toEqual({ v: 1, withdrawn: false })
    expect((await f.inspect()).devices).toHaveLength(2)
    // The first phone can still cancel its own link without revoking the second.
    expect(await withdraw(f.token)).toEqual({ v: 1, withdrawn: true })
    expect((await f.send('snapshot', {}, secret)).status).toBe(200)
    expect((await f.send('snapshot', {})).status).toBe(401)
    expect(await withdraw(secret)).toEqual({ v: 1, withdrawn: true })
    expect(await withdraw(secret)).toEqual({ v: 1, withdrawn: false })
    expect((await f.inspect()).devices).toHaveLength(0)
    expect(await waitFor(() => ws.readyState === WebSocket.CLOSED)).toBe(true)
    expect(events.at(-1)).toEqual({ type: 'revoked' })
    expect((await f.send('snapshot', {}, secret)).status).toBe(401)
  })

  it('reads the state of a repository again only when it changed or some time has gone by', async () => {
    const f = await fixture()
    f.mobile.catalog.invalidate()
    const status = vi.spyOn(f.backend, 'getStatus')
    const folder = f.mobile.catalog.byPath(f.repo)!
    for (let i = 0; i < 5; i++) await f.mobile.catalog.status(folder)
    expect(status).toHaveBeenCalledTimes(1)
    f.mobile.event({ type: 'repo-changed', repoPath: f.repo, scopes: ['worktree'] })
    await f.mobile.catalog.status(folder)
    expect(status).toHaveBeenCalledTimes(2)
    // Before a change it is always read.
    await f.mobile.catalog.status(folder, true)
    expect(status).toHaveBeenCalledTimes(3)
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 20_000)
    await f.mobile.catalog.status(folder)
    expect(status).toHaveBeenCalledTimes(4)
  })

  it('names the repository of a worktree only when it is shared too, and sends nothing the protocol does not name', async () => {
    const f = await fixture()
    const tree = join(tempDir(), 'tree')
    git(f.repo, ['worktree', 'add', '-q', tree, '-b', 'side'])
    f.mobile.admit(await f.backend.openRepo(tree))
    const id = f.mobile.catalog.byPath(tree)!.id
    const names = async (access: string[]) => {
      f.mobile.pairing.change(f.device, access.map(project => ({ project, grants: ['status'] })))
      return snapshot.parse((await f.send('snapshot', {})).body).projects.map(p => p.worktreeOf)
    }
    expect(await names([f.project, id])).toEqual([undefined, f.mobile.catalog.byPath(f.repo)!.name])
    expect(await names([id])).toEqual([''])
    vi.spyOn(f.mobile.operations, 'handle').mockResolvedValue({ id: 'one', status: 'done', message: '', private: f.repo } as never)
    expect((await f.send('result', { project: f.project, id: randomUUID() })).body).toEqual({ id: 'one', status: 'done', message: '' })
  })
})
