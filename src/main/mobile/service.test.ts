// Real HTTPS, WSS, PTY, Git and filesystem. Only Tailscale membership
// and the Mac's power controls are replaced. No tailnet, credentials or APIs.
import { randomBytes, randomUUID, X509Certificate } from 'node:crypto'
import { execFile, execFileSync } from 'node:child_process'
import { request } from 'node:https'
import { createIdentity, IdentityError } from './identity'
import { existsSync, readdirSync, renameSync, mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { WebSocket } from 'ws'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { hosting } from '../../../packages/mobile-protocol/test/hosting'
import { AdarError } from '@shared/errors'
import { typedPaths, type TerminalInfo } from '@shared/terminal'
import { createBackend } from '../backend'
import { cleanupTempDirs, commitAll, fakePlatform, git, initTestRepo, isolateGitConfig, PNG_1X1, tempDir, waitFor, write } from '../git/read/__tests__/helpers'
import { decode, frame, grants, outbound, responses, result, snapshot, type Action, type Grant, type Outbound, type Query, type Result } from '@shared/mobile'
import { Mobile } from './index'
import { hash } from './access'

isolateGitConfig()
// The shipped Mac service passes the private key directly to LibreSSL on
// stdin. On other CI systems use a disposable loopback certificate instead.
function loopbackIdentity() {
  if (process.platform === 'darwin') return createIdentity('127.0.0.1')
  const file = join(tempDir(), 'temporary-key.pem')
  const gitOpenSSL = join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'usr', 'bin', 'openssl.exe')
  const cert = execFileSync(process.platform === 'win32' && existsSync(gitOpenSSL) ? gitOpenSSL : 'openssl', [
    'req', '-new', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
    '-keyout', file, '-days', '1', '-subj', '/CN=Adar Test', '-addext', 'subjectAltName=IP:127.0.0.1'
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const leaf = new X509Certificate(cert)
  return { cert, key: readFileSync(file, 'utf8'), pin: hash(leaf.raw), expires: Date.parse(leaf.validTo) }
}
const tls=loopbackIdentity()
const node=hash('mac'),peer=hash('mobile')
const url = 'https://100.70.42.1:43871'
const host = new URL(url).host
const headers = {host}
const close: Array<() => Promise<void>> = []
afterEach(async () => { for (const stop of close.splice(0)) await stop(); vi.unstubAllEnvs() })
afterAll(cleanupTempDirs)

async function fixture(access: Grant[] = grants.slice()) {
  const dataDir = tempDir()
  const repo = initTestRepo()
  write(repo, 'lib/main.ts', 'uno\ndos\ntres\n')
  const base = commitAll(repo, 'Base')
  let port = 0
  let lost: (reason: string) => void = () => {}
  let online = false
  let battery = false
  let awake = false
  const page = { present:false, open:true, busy:false, edits:[] as string[], commitDraft:false, hold:false, pending:'' }
  let mobile: Mobile
  const backend = createBackend({ platform: { ...fakePlatform(dataDir), isElectron: true },
    emit: e => mobile?.event(e), system: { askpass: false, fixShellPath: false } })
  const inspectNetwork = vi.fn(async () => ({ url, node, name:'adar-fixture' }))
  const identity = vi.fn(() => tls)
  const secrets = {available:vi.fn(()=>true),encrypt:(text:string)=>Buffer.from(text).reverse(),decrypt:(data:Buffer)=>data.reverse().toString()}
  mobile = new Mobile({
    backend, dataDir,identity,secrets,network: {
      inspect:inspectNetwork,bind:()=>({address:'127.0.0.1',port:0}),
      peer:async()=>peer,current:(ip,n)=>ip==='127.0.0.1' && n===peer,
      watch: (_url, n, onLost) => { online = true; port = n; lost = onLost },
      stop: () => { online = false }
    },
    window:{present:()=>page.present,show:()=>{page.present=true}},
    emit: e => {
      if (e.type==='mobile-tab') {
        const {id,mode}=e
        if (mode==='inspect') mobile.tabs.reply({type:'inspect',id,state:page})
        else if (page.hold) page.pending=id
        else if (mobile.tabs.reply({type:'authorize',id})) {
          page.open=mode==='open'
          mobile.tabs.reply({type:'result',id,done:true})
        }
      } else mobile?.event(e)
    }, battery: () => battery, preventSleep: () => {
      awake = true
      return () => { awake = false }
    }
  })
  close.push(async () => { mobile.dispose(); await backend.dispose() })
  mobile.admit(await backend.openRepo(repo))
  const project = mobile.catalog.byPath(repo)!.id
  const token = randomBytes(32).toString('hex')
  const authorization = 'Bearer ' + token
  function raw(route: string, value: unknown, extra: Record<string, string> = {}) {
    const data = JSON.stringify(value)
    return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      const r = request({
        hostname: '127.0.0.1', port, ca:tls.cert,servername:'',path: '/v1/' + route, method: 'POST', agent: false,
        headers: { ...headers, authorization, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...extra }
      }, response => {
        let json = ''
        response.setEncoding('utf8')
        response.on('data', part => { json += part })
        response.on('end', () => resolve({ status: response.statusCode!, body: JSON.parse(json) }))
      })
      r.once('error', reject)
      r.end(data)
    })
  }
  async function send(route: string, value: unknown) {
    const res = await raw(route, value)
    expect(res.status, JSON.stringify(res.body).slice(0, 300)).toBe(200)
    return res.body
  }
  const read = async <Q extends Query>(query: Q) =>
    responses[query.kind].parse(await send('read', { project, query })) as import('@shared/mobile').Data[Q['kind']]
  const finish = async (id: string, target=project) => {
    let outcome: Result
    const end = Date.now() + 15_000
    do {
      outcome = result.parse(await send('result', { project:target, id }))
      if (outcome.status !== 'running') return outcome
      await new Promise(resolve => setTimeout(resolve, 30))
    } while (Date.now() < end)
    throw new Error('Timed out waiting for operation')
  }
  const act = async (action: Action, stamp?: string, id = randomUUID()) => {
    const response = result.parse(await send('act', { project, id, action, stamp }))
    return response.status === 'running' ? finish(id) : response
  }
  const websocket = async (socketHost = host) => {
    const ws = new WebSocket('wss://127.0.0.1:' + port + '/v1/events', { ca:tls.cert,headers: { host: socketHost, authorization, origin: url } })
    const events: Outbound[] = []
    const frames: NonNullable<ReturnType<typeof decode>>[] = []
    ws.on('message', (data, binary) => {
      if (binary) frames.push(decode(data as Buffer, 2_000_000)!)
      else events.push(outbound.parse(JSON.parse(data.toString())))
    })
    await new Promise<void>((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject) })
    expect(await waitFor(() => events.some(e => e.type === 'ready'))).toBe(true)
    return { ws, events, frames }
  }
  expect((await mobile.admin({ action: 'inspect' })).enabled).toBe(false)
  expect(online).toBe(false)
  await mobile.admin({ action: 'probe' })
  expect(online).toBe(false)
  const enabled = await mobile.admin({ action: 'enable', consent: url })
  expect(enabled.running, enabled.problem).toBe(true)
  const offer = (await mobile.admin({ action: 'invite' })).invitation!
  expect(offer.data.pin).toBe(tls.pin)
  expect(await send('ping', {})).toEqual({ v: 1, pin: tls.pin })
  const data = { proof: hash(token), name: 'Teléfono', kind: 'ios', key: offer.data.key }
  await send('claim', data)
  expect((await raw('link', {})).status).toBe(409)
  expect((await raw('snapshot', {})).status).toBe(401)
  const pending = (await mobile.admin({ action: 'inspect' })).pending!
  const approval = await mobile.admin({ action: 'approve', request: pending.id, access: [{ project, grants: access }] })
  expect(approval.confirming?.name).toBe(data.name)
  expect(approval.devices).toHaveLength(0)
  expect((await raw('snapshot', {})).status).toBe(401)
  await send('link', {})
  const device = (await mobile.admin({action:'inspect'})).devices[0].id
  return { repo, dataDir, project, device, backend, mobile, raw, send, read, act, finish, base, websocket, authorization, page,
    inspectNetwork, identity, secrets,
    lose: () => lost('Connection lost'), awake: () => awake, online: () => online,
    battery: (on: boolean) => { battery = on; mobile.powerChanged() } }
}

describe('Mobile with Desktop', () => {
  it('creates a new identity on init and lets the initiating phone check the original receipt without inheriting access',async()=>{
    const f=await fixture()
    const dir=tempDir()
    const project=f.mobile.catalog.admit(await f.backend.openFolder(dir))!.id
    f.mobile.pairing.change(f.device,[{project,grants:grants.slice()}])
    const request={id:randomUUID(),project,action:{kind:'init',branch:'nueva'}}
    const begin=vi.spyOn(f.backend,'initNewRepo')
    await f.send('act',request)
    const receipt=await f.finish(request.id,project)
    expect(receipt.status).toBe('done')
    expect(git(dir,['symbolic-ref','--short','HEAD']).trim()).toBe('nueva')
    const repo=f.mobile.catalog.byPath(dir)!
    expect(repo.id).not.toBe(project)
    expect(repo.plain).toBe(false)
    expect(receipt.createdProject).toBe(repo.id)
    const view=snapshot.parse(await f.send('snapshot',{}))
    expect(view.projects).toEqual([])
    expect(view.unopened).toBeUndefined()
    for (const id of [project,repo.id]) {
      expect((await f.raw('read',{project:id,query:{kind:'workspace'}})).status).toBe(403)
    }
    expect(await f.send('act',request)).toEqual(receipt)
    expect(begin).toHaveBeenCalledTimes(1)
    f.mobile.pairing.change(f.device,[{project:repo.id,grants:['status']}])
    expect(snapshot.parse(await f.send('snapshot',{})).projects[0]).toMatchObject({branch:'nueva',changes:0})
    expect((await f.raw('result',{id:request.id,project})).status).toBe(403)
  })

  it('opens and clones only exact worktree roots, requiring a new grant before a child can be read',async()=>{
    const f=await fixture()
    const dir=tempDir()
    const project=f.mobile.catalog.admit(await f.backend.openFolder(dir))!.id
    const child=initTestRepo(join(dir,'nested'))
    write(child,'README.md','keep inside')
    commitAll(child,'nested')
    const local=join(tempDir(),'gitconfig')
    const remote='https://git.example.test/pagos.git'
    git(dir,['config','--file',local,'url.'+pathToFileURL(f.repo).href+'.insteadOf',remote])
    vi.stubEnv('GIT_CONFIG_GLOBAL',local)
    vi.stubEnv('GIT_ALLOW_PROTOCOL','file')
    git(f.repo,['branch','pagos'])
    const open=async(action:unknown)=>{
      const id=randomUUID()
      await f.send('act',{id,project,action})
      return f.finish(id,project)
    }
    const clone={kind:'clone',url:remote,folder:'api',branch:'pagos'}
    f.mobile.pairing.change(f.device,[{project,grants:['status','git']}])
    expect((await f.raw('act',{id:randomUUID(),project,action:clone})).status).toBe(403)
    expect((await open({kind:'open',folder:'nested'})).status).toBe('done')
    f.mobile.pairing.change(f.device,[{project,grants:grants.slice()}])
    const receipt=await open(clone)
    expect(receipt).toMatchObject({status:'done'})
    const path=join(dir,clone.folder)
    expect(git(path,['symbolic-ref','--short','HEAD']).trim()).toBe('pagos')
    const repo=f.mobile.catalog.byPath(path)!
    expect(receipt.createdProject).toBe(repo.id)
    expect((await open(clone)).status).toBe('failed')
    expect((await f.raw('read',{project:repo.id,query:{kind:'workspace'}})).status).toBe(403)
    for (const path of ['api/lib/main.ts','nested/README.md']) {
      expect((await f.raw('read',{project,query:{kind:'text',path}})).status).toBe(403)
    }
    expect(snapshot.parse(await f.send('snapshot',{})).projects.map(p=>p.id)).toEqual([project])
    f.mobile.pairing.change(f.device,[{project:repo.id,grants:['status','files']}])
    expect((await f.raw('read',{project:repo.id,query:{kind:'text',path:'lib/main.ts'}})).status).toBe(200)
  })

  it('rejects opening an untrusted, bare or inexact root before it reaches recents or the mobile catalogue',async()=>{
    const f=await fixture()
    const dir=tempDir()
    const project=f.mobile.catalog.admit(await f.backend.openFolder(dir))!.id
    const child=initTestRepo(join(dir,'nested'))
    git(child,['config','core.fsmonitor','/usr/bin/false'])
    git(dir,['init','--bare','bare'])
    mkdirSync(join(child,'below'))
    const before=await f.backend.getRecentRepos()
    f.mobile.pairing.change(f.device,[{project,grants:['status','git']}])
    const open=async(folder:string)=>{
      const id=randomUUID()
      await f.send('act',{id,project,action:{kind:'open',folder}})
      return f.finish(id,project)
    }
    expect(await open('nested')).toMatchObject({status:'failed',code:'UNTRUSTED_REPO'})
    expect(await open('bare')).toMatchObject({status:'failed',code:'INVALID_ARGUMENT'})
    await expect(f.backend.openExactRepo(join(child,'below'),()=>{})).rejects.toMatchObject({code:'INVALID_ARGUMENT'})
    expect(f.mobile.catalog.byPath(child)).toBeUndefined()
    expect(await f.backend.getRecentRepos()).toEqual(before)
    await f.backend.trustRepo(child)
    expect(await open('nested')).toMatchObject({status:'done'})
  })

  it('reports the new child as cloned if opening it requires a local trust decision',async()=>{
    const f=await fixture(), parent=tempDir(), dir=join(parent,'api')
    const project=f.mobile.catalog.admit(await f.backend.openFolder(parent))!.id
    f.mobile.pairing.change(f.device,[{project,grants:grants.slice()}])
    vi.spyOn(f.backend,'cloneNewRepo').mockImplementationOnce(async()=>{
      initTestRepo(dir)
      git(dir,['config','core.fsmonitor','/usr/bin/false'])
    })
    const id=randomUUID()
    await f.send('act',{id,project,action:{kind:'clone',folder:'api',url:'git@example.test:demo/api.git'}})
    expect(await f.finish(id,project)).toMatchObject({status:'done',message:expect.stringMatching(/cloned.*Open.*Mac/)})
    expect(f.mobile.catalog.byPath(dir)).toBeUndefined()
    expect(existsSync(join(dir,'.git'))).toBe(true)
  })

  it.each(['cancel','revoke'])('stops a clone into a new directory on %s and never admits its destination',async mode=>{
    const f=await fixture(), dir=tempDir()
    const project=f.mobile.catalog.admit(await f.backend.openFolder(dir))!.id
    f.mobile.pairing.change(f.device,[{project,grants:grants.slice()}])
    let aborted=false
    const start=vi.spyOn(f.backend,'cloneNewRepo').mockImplementationOnce(async (_url,_parent,{signal})=>{
      await new Promise<void>((_resolve,reject)=>{
        signal?.addEventListener('abort',()=>{
          aborted=true
          reject(new AdarError({code:'CANCELLED',message:'aborted'}))
        },{once:true})
      })
    })
    const id=randomUUID(), request={id,project,action:{kind:'clone',folder:'api',url:'ssh://git@example.test/demo.git'}}
    expect(await f.send('act',request)).toMatchObject({status:'running'})
    expect(await waitFor(()=>start.mock.calls.length===1)).toBe(true)
    if (mode==='cancel') {
      // Granting an unrelated repository must neither abort this command
      // nor break Stop on the new authenticated connection.
      f.mobile.pairing.change(f.device,[{project,grants:grants.slice()},{project:f.project,grants:['status']}])
      expect(aborted).toBe(false)
      start.mock.calls[0][2].check()
      expect(await f.send('cancel',{id,project})).toMatchObject({code:'CANCEL_REQUESTED'})
      const receipt=await f.finish(id,project)
      expect(receipt).toMatchObject({status:'failed',code:'CANCELLED',message:expect.stringMatching(/partial/)})
      expect(await f.send('act',request)).toEqual(receipt)
    } else {
      f.mobile.pairing.change(f.device,[{project,grants:['status']}])
      expect((await f.raw('result',{id,project})).status).toBe(403)
    }
    expect(aborted).toBe(true)
    expect(start).toHaveBeenCalledTimes(1)
    expect(f.mobile.catalog.byPath(join(dir,'api'))).toBeUndefined()
    expect(readdirSync(dir)).toEqual([])
  })

  it('requires both folder shares for a linked worktree and a separate grant to read its files',async()=>{
    const f=await fixture(), dir=tempDir()
    const location=f.mobile.catalog.admit(await f.backend.openFolder(dir))!.id
    const target=join(dir,'otra')
    const action:Action={kind:'addWorktree',branch:'nueva',location,folder:'otra',from:f.base,track:false}
    const stamp=(await f.read({kind:'workspace'})).stamp
    const grant=(grants:Grant[])=>f.mobile.pairing.change(f.device,[
      {project:f.project,grants:['status','files','git','edit']},{project:location,grants}])
    grant(['status','files','git'])
    expect(await f.act(action,stamp)).toMatchObject({status:'failed',code:'FORBIDDEN'})
    expect(existsSync(target)).toBe(false)
    grant(['status','files','git','edit'])
    expect(await f.act(action,stamp)).toMatchObject({status:'done',message:expect.stringMatching(/Share/)})
    const tree=f.mobile.catalog.byPath(target)!
    expect(tree.id).not.toBe(f.project)
    for (const [project,path] of [[location,'otra/lib/main.ts'],[tree.id,'lib/main.ts']]) {
      expect((await f.raw('read',{project,query:{kind:'text',path}})).status).toBe(403)
    }
    expect(git(target,['branch','--show-current']).trim()).toBe('nueva')
  })

  it('keeps local paths, command transports and credentials out of mobile clone and remote changes',async()=>{
    const f=await fixture()
    for (const url of [f.repo,pathToFileURL(f.repo).href,'ext::invalid','https://user:password@example.test/repo','https://host/project?token=invalid']) {
      for (const kind of ['clone','addRemote','setRemote']) {
        const action=kind==='clone'?{kind,folder:'api',url}:{kind,remote:'origin',url}
        expect((await f.raw('act',{project:f.project,id:randomUUID(),action})).status).toBe(400)
      }
    }
    expect(git(f.repo,['remote']).trim()).toBe('')
  })

  it('distinguishes unopened folders, transient Git failures and permissions at the instant WSS opens',async()=>{
    const f=await fixture()
    const {catalog,pairing}=f.mobile
    const load=()=>f.send('snapshot',{}).then(s=>snapshot.parse(s))
    vi.spyOn(f.backend,'getStatus').mockRejectedValueOnce(new Error('one missed read'))
    catalog.invalidate()
    expect((await load()).projects[0]).toMatchObject({available:true,gitPending:true})
    const after=(await load()).projects[0]
    expect(after.gitPending).toBeUndefined()
    expect(after.sha).toBe(f.base)
    const access=[{project:f.project,grants:['status'] as Grant[]},{project:randomUUID(),grants:['status'] as Grant[]}]
    pairing.change(f.device,access)
    const {ws,events}=await f.websocket()
    expect(events[0]).toEqual({type:'ready',v:1,access})
    const next=await load()
    expect(next.unopened).toBe(1)
    expect(next.projects.map(p=>p.id)).toEqual([f.project])
    expect(JSON.stringify(next)).not.toContain(access[1].project)
    ws.close()
  })

  it('cleans submitted captures on exit, bounds unused images and lets the user remove a missing attachment',async()=>{
    const f=await fixture()
    const t:TerminalInfo={id:'terminal-agent',owner:f.repo,cwd:f.repo,launcher:'codex',process:'codex',
      name:'Codex',title:'',busy:false,message:'',command:'',reminders:[],state:null,startedAt:Date.now()}
    const session={session:t.id,startedAt:t.startedAt,agentRun:randomUUID()}
    const list=vi.spyOn(f.backend.terminals!,'list').mockReturnValue([t])
    const control=vi.spyOn(f.mobile.streams,'controls').mockReturnValue(true)
    const put=vi.spyOn(f.backend.terminals!,'putRemote').mockReturnValue('put')
    const attach=(data=PNG_1X1.toString('base64'))=>f.act({kind:'attach',...session,file:'a.png',data})
    const pending=async()=>snapshot.parse(await f.send('snapshot',{})).terminals.find(s=>s.id===t.id)?.pendingImages
    const draft=(attachment:string)=>f.act({kind:'agentDraft',...session,epoch:1,attachment})
    const remove=(id:string)=>f.act({kind:'removeAttachment',...session,id})
    try {
      // A shell after an agent exits keeps its launcher label but is no
      // longer an agent. The Mac must refuse an attachment at that point.
      expect((await attach()).code).toBe('STALE')
      t.busy=true
      t.agentRun=session.agentRun
      expect((await attach('iVBORw0KGgo=')).status).toBe('failed')
      t.name=t.process='gemini'
      expect((await attach()).code).toBe('UNSUPPORTED')
      t.name='Codex'
      t.process='codex'
      expect((await f.act({kind:'agentDraft',...session,epoch:1})).status).toBe('failed')
      for (const state of ['working','needs-you'] as const) {
        t.state=state
        expect((await f.act({kind:'agentDraft',...session,epoch:1,text:'1. Continue'})).code).toBe('STALE')
        expect(put).not.toHaveBeenCalled()
      }
      t.state=null
      const first=(await attach()).session!
      expect(first).toBeTruthy()
      expect(await pending()).toEqual([{id:first,file:'a.png',format:'PNG',bytes:PNG_1X1.length}])
      t.startedAt++
      expect(await pending()).toBeUndefined()
      expect((await f.act({kind:'agentDraft',...session,startedAt:t.startedAt,epoch:1,text:'Hello',attachment:first})).code).toBe('FORBIDDEN')
      t.startedAt--
      const path=join(f.dataDir,'mobile','attachments',first+'.png')
      expect(existsSync(path)).toBe(true)
      expect((await f.act({kind:'removeAttachment',...session,id:first,session:'another'})).code).toBe('STALE')
      expect(existsSync(path)).toBe(true)
      expect((await remove(first)).status).toBe('done')
      expect((await remove(first)).status).toBe('done')
      expect((await draft(first)).code).toBe('ATTACHMENT_GONE')
      expect(put).not.toHaveBeenCalled()
      // Reusing a terminal, even for the same program in the same folder,
      // is a new session. An earlier confirmation cannot follow it there.
      const old=(await attach()).session!
      const nextRun=randomUUID()
      t.agentRun=nextRun
      f.mobile.event({type:'terminal-info',info:t})
      expect(await pending()).toBeUndefined()
      expect((await attach()).code).toBe('STALE')
      expect((await draft(old)).code).toBe('STALE')
      expect((await remove(old)).status).toBe('done')
      expect((await f.act({kind:'agentDraft',...session,epoch:1,text:'Previous agent'})).code).toBe('STALE')
      expect(put).not.toHaveBeenCalled()
      expect((await f.act({kind:'closeTerminal',...session,busy:true,reminders:0})).code).toBe('STALE')
      session.agentRun=nextRun
      expect((await f.act({kind:'closeTerminal',...session,busy:false,reminders:0})).code).toBe('STALE')
      expect((await f.act({kind:'closeTerminal',...session,busy:true,reminders:1})).code).toBe('STALE')
      expect((await draft(old)).code).toBe('ATTACHMENT_GONE')
      expect(await waitFor(()=>!existsSync(join(f.dataDir,'mobile','attachments',old+'.png')))).toBe(true)
      for (let i=0;i<32;i++) expect((await attach()).status).toBe('done')
      expect((await attach()).code).toBe('FULL')
      const dir=join(f.dataDir,'mobile','attachments')
      const name=readdirSync(dir)[0]
      expect((await draft(name.split('.')[0])).status).toBe('done')
      expect((await attach()).status).toBe('done')
      expect(readdirSync(dir)).toHaveLength(33)
      // Its path as a file dropped on the terminal types it, and room to go on writing.
      expect(put).toHaveBeenLastCalledWith(t.id,typedPaths([join(dir,name)],{shell:'posix'}).text,session.agentRun)
      expect((await pending())?.some(item=>item.id===name.split('.')[0])).toBe(false)
      expect((await draft(name.split('.')[0])).code).toBe('FORBIDDEN')
      expect((await remove(name.split('.')[0])).code).toBe('FORBIDDEN')
      expect(put).toHaveBeenCalledTimes(1)
      expect((await f.act({kind:'agentDraft',...session,epoch:1,text:'src/a.ts:12'})).status).toBe('done')
      expect(put).toHaveBeenLastCalledWith(t.id,'src/a.ts:12 ',session.agentRun)
      f.mobile.event({type:'terminal-exit',id:t.id,signal:0,code:0})
      expect(await waitFor(()=>!readdirSync(dir).length)).toBe(true)
    } finally { list.mockRestore(); control.mockRestore(); put.mockRestore() }
  })

  it.skipIf(process.platform === 'win32')('does not open a credential dialog or return private Git output for an unattended fetch',async()=>{
    const f = await fixture()
    const helper = join(f.dataDir, 'ssh')
    // Synthetic transport with no network. Stand in for a Mac missing its key.
    writeFileSync(helper, [
      '#!/bin/sh',
      'test "$GIT_ASKPASS" = "/usr/bin/false" && test "$SSH_ASKPASS" = "/usr/bin/false" || exit 4',
      'test -z "$ADAR_ASKPASS_TOKEN" && test -z "$ADAR_ASKPASS_PORT" || exit 5',
      'echo "example.invalid: Permission denied (publickey). hidden diagnostic." >&2',
      'exit 1'
    ].join('\n'),{mode:0o700})
    vi.stubEnv('GIT_SSH_COMMAND', '"'+helper+'"')
    vi.stubEnv('GIT_SSH_VARIANT', 'ssh')
    vi.stubEnv('ADAR_ASKPASS_TOKEN', 'fixture')
    git(f.repo,['remote','add','origin','git@example.invalid:fixtures/demo.git'])
    const w=await f.read({kind:'workspace'})
    const outcome=await f.act({kind:'fetch',remote:'origin',prune:false},w.stamp)
    expect(outcome).toMatchObject({status:'failed',code:'AUTH_FAILED',message:'Sign in in Adar on your Mac.'})
    const push=await f.act({kind:'push',remote:'origin',branch:'main',target:'main',upstream:false},w.stamp)
    expect(push).toMatchObject({status:'unknown',code:'AUTH_FAILED'})
    expect(push.message).toMatch(/Sign in.*Unconfirmed/)
    expect(JSON.stringify([outcome,push])).not.toContain('hidden diagnostic')
  })
  it('accepts the iOS WebSocket Host without a port only for the paired address and authenticated upgrade', async () => {
    const f = await fixture()
    const ip = new URL(url).hostname
    const { ws } = await f.websocket(ip)
    expect(ws.readyState).toBe(WebSocket.OPEN)
    expect((await f.raw('snapshot', {}, { host: ip })).status).toBe(403)
    await expect(f.websocket('100.64.1.1')).rejects.toThrow(/403/)
    await expect(f.websocket(ip + ':443')).rejects.toThrow(/403/)
    expect(ws.readyState).toBe(WebSocket.OPEN)
    ws.close()
  })
  it.skipIf(process.platform!=='darwin')('routes a one-shot Claude Code hook reply only to the live request and never to the terminal', async()=>{
    const f=await fixture()
    const {ws}=await f.websocket()
    const t:TerminalInfo={id:'terminal-claude',agentRun:randomUUID(),owner:f.repo,cwd:f.repo,launcher:'claude',process:'claude',
      name:'Claude Code',title:'',busy:true,message:'Permission to use Bash',command:'',reminders:[],
      state:'needs-you',since:Date.now(),startedAt:Date.now()}
    const list=vi.spyOn(f.backend.terminals!,'list').mockReturnValue([t])
    const input=vi.spyOn(f.backend.terminals!,'writeRemote')
    const {requests}=f.mobile
    const read=()=>requests.request(t,f.mobile.pairing.config.devices[0])
    expect(requests.settings(t.id,t.owner)).toBeUndefined()
    await f.mobile.admin({action:'claudeRequests',enabled:true})
    // Neither text nor an OSC notification is an approval.
    f.mobile.event({type:'terminal-info',info:t})
    expect(read()).toBeUndefined()
    const file=requests.settings(t.id,t.owner)!
    const cmd=JSON.parse(readFileSync(file,'utf-8')).hooks.PermissionRequest[1].hooks[0].command
    const body={session_id:randomUUID(),hook_event_name:'PermissionRequest',cwd:f.repo,tool_name:'Bash',
      tool_input:{command:'printf "test"',description:'Only the synthetic payload'}}
    const ask=(patch:object={})=>new Promise<string>((resolve,reject)=>{
      const child=execFile('/bin/sh',['-c',cmd],{env:{PATH:'/usr/bin:/bin'},timeout:6000},(e,out)=>e?reject(e):resolve(out))
      child.stdin!.on('error',()=>{})
      child.stdin!.end(JSON.stringify({...body,...patch}))
    })
    const submit=(request:string,reply:Extract<Action,{kind:'agentDecision'}>['reply'],id=randomUUID())=>
      f.act({kind:'agentDecision',session:t.id,startedAt:t.startedAt,request,reply},undefined,id)
    expect(await ask({cwd:tempDir()})).toBe('')
    expect(await ask({tool_name:'ExitPlanMode'})).toBe('')
    expect(await ask({tool_input:{command:'too big'.repeat(2000)}})).toBe('')
    const pending=ask()
    expect(await waitFor(()=>!!read(),2000)).toBe(true)
    const info=snapshot.parse(await f.send('snapshot',{})).terminals[0]
    expect(info.request?.args).toBe(JSON.stringify(body.tool_input,null,2))
    const request=info.request!.id
    const replacement=await f.websocket()
    expect(await waitFor(()=>ws.readyState===WebSocket.CLOSED)).toBe(true)
    expect(read()?.id).toBe(request)
    replacement.ws.close()
    expect(await waitFor(()=>!f.mobile.streams.online.size)).toBe(true)
    expect(read()).toBeUndefined()
    expect(await submit(request,{kind:'allow'})).toMatchObject({status:'failed',code:'STALE'})
    const resumed=await f.websocket()
    expect(read()?.id).toBe(request)
    const control=vi.spyOn(f.mobile.streams,'controls').mockReturnValue(true)
    const put=vi.spyOn(f.backend.terminals!,'putRemote').mockReturnValue('put')
    t.state=null
    expect((await f.act({kind:'agentDraft',session:t.id,startedAt:t.startedAt,agentRun:t.agentRun!,epoch:1,text:'1. Continue'})).code).toBe('STALE')
    expect(put).not.toHaveBeenCalled()
    t.state='needs-you'
    put.mockRestore()
    control.mockRestore()
    expect(await submit(randomUUID(),{kind:'deny'})).toMatchObject({status:'failed',code:'STALE'})
    const id=randomUUID()
    const result=await submit(request,{kind:'allow'},id)
    expect(result.status).toBe('done')
    expect(JSON.parse(await pending)).toEqual({hookSpecificOutput:{hookEventName:'PermissionRequest',decision:{behavior:'allow'}}})
    expect(await submit(request,{kind:'allow'},id)).toEqual(result)
    expect(await submit(request,{kind:'deny'})).toMatchObject({status:'failed',code:'STALE'})
    expect(read()).toBeUndefined()
    const question={questions:[{question:' ¿Dónde? ',options:[{label:'Aquí',description:'En este proyecto'}],multiSelect:false}]}
    const prompt=ask({tool_name:'AskUserQuestion',tool_input:question})
    expect(await waitFor(()=>!!read(),2000)).toBe(true)
    const q=read()!
    expect(await submit(q.id,{kind:'allow'})).toMatchObject({status:'failed'})
    expect(await submit(q.id,{kind:'answer',text:'En pruebas'})).toMatchObject({status:'done'})
    expect(JSON.parse(await prompt).hookSpecificOutput.decision.updatedInput).toEqual({...question,answers:{' ¿Dónde? ':'En pruebas'}})
    const first=ask()
    expect(await waitFor(()=>!!read(),2000)).toBe(true)
    expect(await ask()).toBe('')
    expect(await first).toBe('')
    const mac=ask()
    expect(await waitFor(()=>!!read(),2000)).toBe(true)
    const old=read()!.id
    f.mobile.streams.input(t.id)
    expect(await mac).toBe('')
    expect(await submit(old,{kind:'allow'})).toMatchObject({status:'failed'})
    expect(await ask()).toBe('')
    expect(input).not.toHaveBeenCalled()
    input.mockRestore()
    list.mockRestore()
    resumed.ws.close()
  })

  it('correlates turn changes by time and worktree, preserving two separate sessions without exposing their output', async () => {
    const f=await fixture(['status'])
    const folder=f.mobile.catalog.byPath(f.repo)!
    const first:TerminalInfo={id:'terminal-a',owner:f.repo,cwd:f.repo,launcher:'codex',process:'codex',
      name:'Codex',title:'private',busy:true,message:'private',command:'private',reminders:[],
      state:'working',since:Date.now(),startedAt:Date.now()}
    const second={...first,id:'terminal-b',startedAt:first.startedAt+1}
    const info=(t:TerminalInfo,state:TerminalInfo['state'])=>{
      t.state=state
      f.mobile.event({type:'terminal-info',info:t})
    }
    const read=(t:TerminalInfo)=>f.mobile.turns.summary(t,folder)
    const list=vi.spyOn(f.backend.terminals!,'list').mockImplementation(()=>[first,second])
    write(f.repo,'already','old')
    write(f.repo,'unrelated','leave this alone')
    info(first,'working')
    expect(await waitFor(()=>read(first)?.head===f.base)).toBe(true)
    write(f.repo,'already','new')
    info(first,'needs-you')
    info(second,'working')
    expect(await waitFor(()=>read(second)?.head===f.base && !!read(first)?.paths.includes('already'))).toBe(true)
    info(first,'working')
    expect(read(first)?.since).toBe(first.since)
    write(f.repo,'lib/main.ts','uno\ndos\n')
    git(f.repo,['commit','-qm','Shorter','--','lib/main.ts'])
    const fresh=git(f.repo,['rev-parse','HEAD']).trim()
    f.mobile.event({type:'agents',events:[{kind:'push',path:f.repo,repo:f.repo,branch:'main',isMain:true,count:1,
      upstream:'origin/main',subject:'Shorter',agent:null,own:false}]})
    info(first,'finished')
    expect(await waitFor(()=>read(first)?.commits[0]?.sha===fresh && read(second)?.commits[0]?.sha===fresh)).toBe(true)
    write(f.repo,'after','later')
    info(second,'finished')
    expect(await waitFor(()=>!!read(second)?.paths.includes('after'))).toBe(true)
    const {terminals}=snapshot.parse(await f.send('snapshot',{}))
    expect(terminals[0].turn?.paths.sort()).toEqual(['already','lib/main.ts'])
    expect(terminals[1].turn?.paths.sort()).toEqual(['after','lib/main.ts'])
    expect(terminals[0].turn?.pushes[0].upstream).toBe('origin/main')
    expect(terminals[0].turn?.commits.map(c=>c.subject)).toEqual(['Shorter'])
    expect(JSON.stringify(terminals)).not.toContain('private')
    expect(read({...first,startedAt:first.startedAt+1})).toBeUndefined()
    info(first,'working')
    expect(read(first)?.paths).toEqual([])
    f.mobile.event({type:'terminal-exit',id:first.id,code:0,signal:0})
    expect(read(first)).toBeUndefined()
    await f.mobile.admin({action:'change',device:f.device,access:[]})
    expect(read(second)).toBeUndefined()
    list.mockRestore()
  })

  it('shows verified recent HEAD events by local time, without checkout noise, commands or file bodies',async()=>{
    const f=await fixture(['status'])
    const main=git(f.repo,['branch','--show-current']).trim()
    git(f.repo,['checkout','-b','other'])
    write(f.repo,'private.txt','unpublished content')
    const sha=commitAll(f.repo,'Local edit')
    git(f.repo,['checkout',main])
    const recent=await f.read({kind:'recent',since:0})
    expect(recent.entries.map(e=>e.sha)).toEqual([sha,f.base])
    expect(recent.entries[0]).toMatchObject({kind:'commit',subject:'Local edit',at:expect.any(Number)})
    expect(Object.keys(recent.entries[0]).sort()).toEqual(['at','author','kind','sha','subject'])
    expect(JSON.stringify(recent)).not.toContain('unpublished')
    expect((await f.read({kind:'recent',since:Date.now()})).entries).toEqual([])
    expect((await f.raw('read',{project:'unshared',query:{kind:'recent',since:0}})).status).toBe(403)
  })

  it('only serves approved folders, filters the response and cuts off revoked clients', async () => {
    const f = await fixture(['status'])
    const other = initTestRepo()
    f.mobile.admit(await f.backend.openRepo(other))
    const data = snapshot.parse(await f.send('snapshot', {}))
    expect(data.projects.map(p => p.id)).toEqual([f.project])
    expect(JSON.stringify(data)).not.toContain(f.repo)
    expect(data.projects[0].sha).toBe(f.base)
    const w = await f.read({ kind: 'workspace' })
    expect(w.head.sha).toBe(f.base)
    expect(JSON.stringify(w)).not.toContain(f.repo)
    for (const query of [{ kind: 'text', path: 'lib/main.ts' }, { kind: 'log', limit: 50, skip: 0, search: { mode: 'content', text: 'a' } }]) {
      expect((await f.raw('read', { project: f.project, query })).status).toBe(403)
    }
    expect((await f.raw('read', { project: f.mobile.catalog.byPath(other)!.id, query: { kind: 'workspace' } })).status).toBe(403)
    expect((await f.raw('act', { project: f.project, id: randomUUID(), stamp: w.stamp, action: { kind: 'stage', paths: ['lib/main.ts'] } })).status).toBe(403)
    for (const extra of ([{ host: 'localhost' }, { origin: 'https://unrelated.invalid' }, { 'tailscale-funnel-request': '?1' }, { 'x-forwarded-proto': 'http' }] as Array<Record<string, string | undefined>>)) {
      expect((await f.raw('snapshot', {}, extra as Record<string, string>)).status).toBe(403)
    }
    expect((await f.raw('snapshot?leak=yes', {})).status).toBe(426)
    const { ws, events } = await f.websocket()
    await f.mobile.admin({ action: 'revoke', device: f.device })
    expect((await f.raw('snapshot', {})).status).toBe(401)
    expect(await waitFor(() => ws.readyState === WebSocket.CLOSED)).toBe(true)
    expect(events).toContainEqual({ type: 'revoked' })
  })

  it.each([{node:hash('another Mac'),url},{node,url:'https://100.70.42.2:43871'}])('allows a return to the approved Tailscale address and node without discarding devices', async other => {
    const f=await fixture()
    const probe=()=>f.mobile.admin({action:'probe'})
    f.lose()
    f.inspectNetwork.mockResolvedValueOnce({...other,name:'different'})
    expect(await probe()).toMatchObject({running:false,enabled:false,identityProblem:true})
    f.inspectNetwork.mockResolvedValueOnce({...other,name:'different'})
    expect(await probe()).toMatchObject({running:false,enabled:false,identityProblem:true})
    await expect(f.mobile.admin({action:'enable',consent:other.url})).rejects.toThrow()
    expect(f.mobile.pairing.config.consent).toBe(url)
    f.identity.mockImplementationOnce(()=>{throw new IdentityError('Check certificate')})
    expect(await probe()).toMatchObject({running:false,identityProblem:true,problem:'Check certificate'})
    expect(await probe()).toMatchObject({running:false,identityProblem:false,problem:undefined})
    expect(await f.mobile.admin({action:'enable',consent:url})).toMatchObject({running:true,devices:[{id:f.device}]})
    await f.send('link',{})
  })

  it('keeps the active service and the old link if reset cannot verify the network or access Keychain',async()=>{
    const f=await fixture()
    f.inspectNetwork.mockRejectedValueOnce(new Error('Network unavailable'))
    await expect(f.mobile.admin({action:'resetIdentity'})).rejects.toThrow(/Network/)
    f.secrets.available.mockReturnValueOnce(false)
    await expect(f.mobile.admin({action:'resetIdentity'})).rejects.toThrow(/Keychain/)
    expect(await f.mobile.admin({action:'inspect'})).toMatchObject({enabled:true,running:true,devices:[{id:f.device}]})
    await f.send('link',{})
  })

  it.runIf(process.platform === 'darwin')('keeps the verified link until the reset has persisted revocations, then disconnects',async()=>{
    const f=await fixture()
    const {ws}=await f.websocket()
    const reset=vi.spyOn(f.mobile.pairing,'reset').mockImplementationOnce(()=>{throw new Error('Cannot save')})
    await expect(f.mobile.admin({action:'resetIdentity'})).rejects.toThrow(/revocations/)
    expect(f.online()).toBe(true)
    expect(existsSync(join(f.dataDir,'mobile','identity'))).toBe(false)
    await f.send('link',{})
    expect(await f.mobile.admin({action:'resetIdentity'})).toMatchObject({enabled:false,running:false,devices:[],problem:undefined})
    expect(reset).toHaveBeenCalledTimes(2)
    expect(existsSync(join(f.dataDir,'mobile','identity'))).toBe(true)
    expect(await waitFor(()=>ws.readyState===WebSocket.CLOSED)).toBe(true)
  })

  it('honours battery settings and tears down the service on sleep, network loss and disable', async () => {
    const f = await fixture()
    const sleeping = await f.websocket()
    await f.mobile.admin({ action: 'power', awake: true, acOnly: true })
    expect(f.awake()).toBe(true)
    f.battery(true)
    expect(f.awake()).toBe(false)
    f.battery(false)
    expect(f.awake()).toBe(true)
    f.mobile.suspend()
    expect(await waitFor(() => sleeping.ws.readyState === WebSocket.CLOSED)).toBe(true)
    expect(f.awake()).toBe(false)
    expect(f.online()).toBe(false)
    f.mobile.resume()
    expect(await waitFor(() => f.online())).toBe(true)
    await f.send('link', {})
    const lost = await f.websocket()
    f.lose()
    expect(await waitFor(() => lost.ws.readyState === WebSocket.CLOSED)).toBe(true)
    expect(f.online()).toBe(false)
    const next = await f.mobile.admin({ action: 'probe' })
    expect(next.running).toBe(true)
    const disabled = await f.websocket()
    await f.mobile.admin({ action: 'disable' })
    expect(await waitFor(() => disabled.ws.readyState === WebSocket.CLOSED)).toBe(true)
    expect(f.online()).toBe(false)
    expect(f.awake()).toBe(false)
    expect(() => f.mobile.pairing.authenticate(f.authorization,peer)).toThrow()
  })

  it('usefully handles a stale editor, nested repos, drafts, versions and duplicate receipts', async () => {
    const f = await fixture()
    const old = await f.read({ kind: 'text', path: 'lib/main.ts' })
    expect(old.text).toContain('uno')
    const save: Action = { kind: 'save', path: 'lib/main.ts', text: 'new body mobile\n', version: old.version }
    const id = randomUUID()
    const first = await f.act(save, undefined, id)
    expect(first).toMatchObject({ status: 'done' })
    expect(await f.act(save, undefined, id)).toEqual(first)
    expect((await f.raw('act', { project: f.project, id, action: { ...save, text: 'different' } })).status).toBe(409)
    write(f.repo, 'lib/main.ts', 'external\n')
    expect(await f.act(save)).toMatchObject({ status: 'failed', code: 'CONFLICT' })
    expect(readFileSync(join(f.repo, 'lib/main.ts'), 'utf8')).toBe('external\n')
    expect(readFileSync(join(f.dataDir, 'mobile', 'receipts', f.device + '.' + id + '.json'), 'utf8')).not.toContain('new body mobile')
    const nested = initTestRepo(join(f.repo, 'nested'))
    write(nested, 'file', 'other')
    mkdirSync(join(f.repo, 'images'))
    if (process.platform !== 'win32') {
      symlinkSync(nested, join(f.repo, 'link'))
      expect((await f.raw('read', { project: f.project, query: { kind: 'text', path: 'link/file' } })).status).toBe(403)
    }
    expect((await f.raw('read', { project: f.project, query: { kind: 'text', path: 'nested/file' } })).status).toBe(403)
    const draft = (await f.act({ kind: 'newDraft' })).session!
    const file = await f.read({ kind: 'draft', id: draft })
    const updated = await f.act({ kind: 'saveDraft', id: draft, text: 'A new title', version: file.version })
    expect(await f.act({ kind: 'deleteDraft', id: draft, version: file.version })).toMatchObject({ status:'failed', code:'CONFLICT' })
    expect(Object.keys(await f.read({ kind: 'draft', id: draft })).sort()).toEqual(['bom','size','text','version'])
    expect((await f.read({ kind: 'drafts' }))[0].title).toBe('A new title')
    expect((await f.act({ kind: 'deleteDraft', id: draft, version: updated.version! })).status).toBe('done')
  })

  it('checks both image previews before changing an opaque binary diff, even with a newer workspace stamp', async () => {
    const f = await fixture()
    const path = 'mark.png'
    const make = (n: number) => writeFileSync(join(f.repo, path), Buffer.from([137,80,78,71,0,n]))
    make(1)
    git(f.repo, ['add', '--', path])
    make(2)
    const target = { kind: 'unstaged', path } as const
    const original = await f.read({ kind: 'diff', target })
    expect(original).toMatchObject({ binary: true, isImage: true, hunks: [] })
    const old = { kind: 'content', path, rev: 'INDEX', expected: original.images!.left } as const
    const current = { ...old, rev: 'WORKTREE', expected: original.images!.right } as const
    expect((await f.read(current)).base64).not.toBe((await f.read(old)).base64)
    make(3)
    expect((await f.raw('read', { project: f.project, query: current })).status).toBe(409)
    const changes = await f.read({ kind: 'workspace' })
    const reviewed = { source: target.kind, context: 3, version: original.version }
    for (const kind of ['stage', 'discard'] as const) {
      expect((await f.act({ kind, paths: [path], reviewed }, changes.stamp)).code).toBe('STALE')
    }
    expect(readFileSync(join(f.repo, path)).at(-1)).toBe(3)
    const next = await f.read({ kind: 'diff', target })
    expect(next.images?.left).toBe(original.images?.left)
    expect(next.version).not.toBe(original.version)
    expect((await f.act({ kind: 'stage', paths: [path], reviewed: { ...reviewed, version: next.version } }, changes.stamp)).status).toBe('done')
    expect((await f.raw('read', { project: f.project, query: old })).status).toBe(409)
  })

  it('rebuilds selected lines from the Mac diff, commits once, checks refs and leaves unrelated edits out', async () => {
    const f = await fixture()
    write(f.repo, 'lib/main.ts', 'uno\ndos\ncambio elegido\notro cambio\ntres\n')
    write(f.repo, 'otro.txt', 'no incluir')
    const before = await f.read({ kind: 'workspace' })
    const diff = await f.read({ kind: 'diff', target: { kind: 'unstaged', path: 'lib/main.ts' } })
    const line = diff.hunks[0].lines.findIndex(l => l.content === 'cambio elegido')
    expect(line).toBeGreaterThan(-1)
    const selection = [{ hunkIndex: 0, lineIndexes: [line] }]
    const partial: Action = { kind: 'partial', path: diff.path, version: diff.version, source: 'unstaged', selection, mode: 'stage' }
    expect(await f.act(partial, before.stamp)).toMatchObject({ status: 'done' })
    expect(git(f.repo, ['show', ':lib/main.ts'])).toBe('uno\ndos\ncambio elegido\ntres\n')
    const next = await f.read({ kind: 'workspace' })
    expect((await f.act(partial, next.stamp)).code).toBe('STALE')
    for (const kind of ['stage','discard'] as const) {
      expect(await f.act({kind,paths:[diff.path],reviewed:{source:'unstaged',version:diff.version,context:3}},next.stamp))
        .toMatchObject({status:'failed',code:'STALE'})
    }
    expect(git(f.repo,['show',':lib/main.ts'])).not.toContain('otro cambio')
    expect(readFileSync(join(f.repo,diff.path),'utf8')).toContain('otro cambio')
    const id = randomUUID()
    const commit = { kind: 'commit', message: 'Chosen line only' } as const
    const receipt = await f.act(commit, next.stamp, id)
    expect(receipt.status).toBe('done')
    expect(receipt.sha).toBe(git(f.repo, ['rev-parse','HEAD']).trim())
    expect(await f.act(commit, next.stamp, id)).toEqual(receipt)
    expect((await f.read({ kind: 'log', skip: 0, limit: 1 })).hasMore).toBe(true)
    expect(git(f.repo, ['rev-list','--count','HEAD']).trim()).toBe('2')
    const after = await f.read({ kind: 'workspace' })
    expect(after.status.unstaged.map(x => x.path).sort()).toEqual(['lib/main.ts','otro.txt'])
    expect((await f.act({ kind: 'branch', name: 'feature/mobile', checkout: true }, after.stamp)).status).toBe('done')
    expect((await f.act({ kind: 'stage', paths: ['otro.txt'] }, after.stamp)).code).toBe('STALE')
    expect((await f.read({ kind: 'workspace' })).head.branch).toBe('feature/mobile')
  })

  it('re-checks permissions inside the desktop lock and tracks unknown requests without replay', async () => {
    const f = await fixture()
    const id = randomUUID()
    const gone = await f.send('result', { project: f.project, id })
    expect(gone).toMatchObject({ status: 'unknown' })
    let unlock!: () => void
    const lock = f.backend.inRepository(f.repo, () => new Promise<void>(r => { unlock = r }))
    await f.send('act', { project: f.project, id, action: { kind: 'newFile', path: 'blocked', folder: false } })
    await f.mobile.admin({ action: 'change', device: f.device, access: [{ project: f.project, grants: ['status'] }] })
    unlock()
    await lock
    await f.backend.inRepository(f.repo, async () => {})
    expect(existsSync(join(f.repo, 'blocked'))).toBe(false)
    expect((await f.raw('result', { project: f.project, id })).status).toBe(403)
  })

  it('previews the desktop tab and refuses changes to a new, dirty, busy or unauthorized tab',async()=>{
    const f=await fixture()
    const act=(mode:'close'|'open'|'window',stamp:string)=>f.act({kind:'desktopTab',mode,stamp})
    const read=()=>f.read({kind:'tab'})
    const initial=await read()
    expect(initial.window).toBe(false)
    expect(await act('window',initial.stamp)).toMatchObject({status:'done'})
    const preview=await read()
    expect(preview).toMatchObject({window:true,open:true,busy:false,edited:0})
    f.page.edits=['pending.ts']
    expect(await act('close',preview.stamp)).toMatchObject({status:'failed',code:'STALE'})
    const edit=await read()
    expect(edit.names).toEqual(['pending.ts'])
    expect(await act('close',edit.stamp)).toMatchObject({status:'failed'})
    f.page.edits=[]
    f.page.busy=true
    expect(await act('close',(await read()).stamp)).toMatchObject({status:'failed'})
    f.page.busy=false
    f.page.commitDraft=true
    expect(await act('close',(await read()).stamp)).toMatchObject({status:'failed'})
    f.page.commitDraft=false
    expect(await act('close',(await read()).stamp)).toMatchObject({status:'done'})
    expect(f.page.open).toBe(false)
    expect(await act('open',(await read()).stamp)).toMatchObject({status:'done'})
    expect(f.page.open).toBe(true)
    f.page.hold=true
    const id=randomUUID()
    const action={kind:'desktopTab',mode:'close',stamp:(await read()).stamp}
    await f.send('act',{id,project:f.project,action})
    expect(await waitFor(()=>!!f.page.pending)).toBe(true)
    await f.mobile.admin({action:'change',device:f.device,access:[{project:f.project,grants:['status']}]})
    expect(f.mobile.tabs.reply({type:'authorize',id:f.page.pending})).toBe(false)
    expect(f.page.open).toBe(true)
    f.page.edits=['secret.ts']
    expect(await read()).toMatchObject({names:[],edited:1})
    expect((await f.raw('act',{id:randomUUID(),project:f.project,action})).status).toBe(403)
  })

  it('prevents a concurrent session open during tab approval and records a partial close as unknown',async()=>{
    const f=await fixture()
    f.page.present=true
    f.page.hold=true
    const id=randomUUID()
    const action:Action={kind:'desktopTab',mode:'close',stamp:(await f.read({kind:'tab'})).stamp}
    await f.send('act',{id,project:f.project,action})
    expect(await waitFor(()=>!!f.page.pending)).toBe(true)
    const request=f.page.pending
    expect(f.mobile.tabs.reply({type:'authorize',id:request})).toBe(true)
    const start=vi.spyOn(f.backend,'terminalOpen')
    expect(await f.act({kind:'openTerminal',cols:80,rows:24})).toMatchObject({status:'failed',code:'BUSY'})
    expect(start).not.toHaveBeenCalled()
    expect(await f.act(action)).toMatchObject({status:'failed',code:'BUSY'})
    expect(f.mobile.tabs.reply({type:'result',id:request,done:false})).toBe(true)
    expect(await f.finish(id)).toMatchObject({status:'unknown'})
    expect(f.mobile.tabs.reply({type:'result',id:request,done:true})).toBe(false)
  })

  it.skipIf(process.platform === 'win32')('gives group terminals a separate opt-in even if their folder is also a shared project',async()=>{
    const f=await fixture()
    vi.stubEnv('SHELL','/bin/sh')
    vi.stubEnv('HOME',f.dataDir)
    vi.stubEnv('ENV','')
    const group={id:'bundle',name:'Tienda',repos:[f.repo],folder:f.repo,color:'sea' as const,collapsed:false,icon:'star'}
    const current=await f.backend.updateSettings({tabGroups:[group]})
    f.mobile.settingsChanged(current,true)
    const { projects }=await f.mobile.admin({action:'inspect'})
    const row=projects.find(p=>p.groupSession)!
    expect(row).toMatchObject({group:'Tienda',groupId:'bundle'})
    expect(projects.find(p=>p.id===f.project)).toMatchObject({group:'Tienda',groupId:'bundle'})
    expect(row.id).not.toEqual(f.project)
    expect(row.path).toBe(f.repo)
    const groupSession=await f.backend.terminalOpen({owner:'group:bundle',cwd:f.repo,cols:84,rows:30})
    const snap=async()=>snapshot.parse(await f.send('snapshot',{}))
    expect((await snap()).terminals).toHaveLength(0)
    const access=(rights:Grant[])=>f.mobile.admin({action:'change',device:f.device,access:[
      {project:f.project,grants},{project:row.id,grants:rights}
    ]})
    await expect(access(['status','files'])).rejects.toThrow()
    await access(['status','output','terminal'])
    const shared=await snap()
    expect(shared.projects.find(p=>p.id===row.id)).toMatchObject({groupSession:true,group:'Tienda',groupIcon:'star'})
    expect(shared.terminals[0]).toMatchObject({id:groupSession.id,project:row.id})
    expect((await f.raw('read',{project:row.id,query:{kind:'workspace'}})).status).toBe(403)
    expect((await f.act({kind:'closeTerminal',session:groupSession.id,startedAt:groupSession.startedAt,busy:groupSession.busy,reminders:0})).status).toBe('failed')
    const connection=await f.websocket()
    const watch={type:'watch',project:f.project,id:groupSession.id}
    connection.ws.send(JSON.stringify(watch))
    expect(await waitFor(()=>connection.events.some(e=>e.type==='error'))).toBe(true)
    connection.ws.send(JSON.stringify({...watch,project:row.id}))
    expect(await waitFor(()=>connection.events.some(e=>e.type==='stream'))).toBe(true)
    const version=connection.events.find(e=>e.type==='control')!.version
    connection.ws.send(JSON.stringify({type:'take',id:groupSession.id,request:1,version}))
    expect(await waitFor(()=>f.mobile.streams.controllers().length===1)).toBe(true)
    await f.backend.updateSettings({tabGroups:[{...group,folder:f.dataDir}]})
    expect((await snap()).terminals).toHaveLength(0)
    expect(await waitFor(()=>connection.events.some(e=>e.type==='end'))).toBe(true)
    expect(f.mobile.streams.controllers()).toHaveLength(0)
    connection.ws.close()
    await f.backend.terminalClose(groupSession.id)
  },30_000)

  it.skipIf(process.platform === 'win32')('only narrows a PTY with the reviewed width and current lease and restores it on local input or disconnect',async()=>{
    const f=await fixture()
    vi.stubEnv('SHELL','/bin/sh')
    vi.stubEnv('HOME',f.dataDir)
    vi.stubEnv('ENV','')
    const {session:id}=await f.act({kind:'openTerminal',cols:138,rows:42})
    const {ws,events}=await f.websocket()
    const control=()=>events.findLast(e=>e.type==='control')
    const manager=f.backend.terminals!
    const size=()=>manager.snapshot(id!)
    const set=(epoch:number,expected:number,cols:number|null)=>ws.send(JSON.stringify({type:'width',id,epoch,expected,cols}))
    const errors=()=>events.filter(e=>e.type==='error' && e.op==='width').length
    ws.send(JSON.stringify({type:'watch',id,project:f.project}))
    expect(await waitFor(()=>control()?.epoch===0)).toBe(true)
    set(1,138,52)
    expect(await waitFor(()=>errors()===1)).toBe(true)
    expect(size()).toMatchObject({cols:138,rows:42,temporary:false})
    const take=async (request:number)=>{
      ws.send(JSON.stringify({type:'take',id,request,version:control()!.version}))
      expect(await waitFor(()=>!!control()?.epoch)).toBe(true)
      return control()!.epoch
    }
    const epoch=await take(1)
    set(epoch,150,52)
    expect(await waitFor(()=>errors()===2)).toBe(true)
    set(epoch,138,52)
    expect(await waitFor(()=>events.some(e=>e.type==='resize' && e.temporary && e.cols===52))).toBe(true)
    expect(manager.attach(id).mobileGrid).toEqual({cols:52,rows:42})
    await f.backend.terminalWrite(id!, '\x1b[12;1R')
    expect(size()).toMatchObject({cols:52,rows:42,temporary:true})
    const newGrid={cols:146,rows:46}
    await f.backend.terminalResize(id!,newGrid.cols,newGrid.rows)
    expect(size()).toMatchObject({cols:52,rows:42})
    await f.backend.terminalWrite(id!,' ')
    expect(await waitFor(()=>control()?.epoch===0)).toBe(true)
    expect(size()).toMatchObject({...newGrid,temporary:false})
    const next=await take(2)
    set(epoch,146,52)
    expect(await waitFor(()=>errors()===3)).toBe(true)
    set(next,146,60)
    expect(await waitFor(()=>size().cols===60)).toBe(true)
    set(next,60,null)
    expect(await waitFor(()=>size().cols===146)).toBe(true)
    set(next,146,58)
    expect(await waitFor(()=>size().cols===58)).toBe(true)
    ws.send(JSON.stringify({type:'watch',id,project:f.project}))
    expect(await waitFor(()=>events.filter(e=>e.type==='stream').length===2 && control()?.epoch===0)).toBe(true)
    expect(events.findLast(e=>e.type==='stream')).toMatchObject({cols:146,rows:46,temporary:false})
    set(await take(3),146,58)
    expect(await waitFor(()=>size().cols===58)).toBe(true)
    ws.close()
    expect(await waitFor(()=>size().cols===146 && !size().temporary)).toBe(true)
    await f.backend.terminalClose(id!)
  })

  it('only starts the exact launcher the phone chose and never substitutes another program', async () => {
    const f = await fixture(['status','agents'])
    const settings = await f.backend.getSettings()
    const agent = { id:'one',name:'Agente',command:'codex' }
    const custom = { id:'two',name:'Pruebas',command:'echo fixture' }
    const changed = { ...agent, command:'codex --help' }
    const get = vi.spyOn(f.backend,'getSettings').mockResolvedValue({...settings,terminalLaunchers:[agent,custom]})
    // No program runs. Simulate an edit to the stored launcher at the last
    // check in the terminal manager, after the operation has been accepted.
    const open = vi.spyOn(f.backend.terminals!,'open').mockImplementation(async (_raw,beforeSpawn) => {
      beforeSpawn!(changed)
      throw new Error('Launcher changed without cancelling the start')
    })
    const offered = snapshot.parse(await f.send('snapshot',{})).projects[0].launchers
    expect(offered).toMatchObject([{name:'Agente',agent:'codex'},{name:'Pruebas'}])
    expect(JSON.stringify(offered)).not.toContain('echo fixture')
    const start = (launcher:string) => f.act({kind:'openTerminal',cols:80,rows:24,launcher})
    expect((await start(offered[1].id)).code).toBe('FORBIDDEN')
    expect(open).not.toHaveBeenCalled()
    expect((await start(offered[0].id)).code).toBe('STALE')
    expect(open).toHaveBeenCalledTimes(1)
    get.mockResolvedValue({...settings,terminalLaunchers:[changed]})
    expect((await start(offered[0].id)).code).toBe('STALE')
    expect(open).toHaveBeenCalledTimes(1)
  })

  it.skipIf(process.platform === 'win32')('streams a live PTY in read mode, takes back control on local input and resumes without replaying keys', async () => {
    const f = await fixture()
    vi.stubEnv('SHELL', '/bin/sh')
    vi.stubEnv('HOME', f.dataDir)
    vi.stubEnv('ENV', '')
    const created = await f.act({ kind: 'openTerminal', cols: 92, rows: 26 })
    expect(created.status).toBe('done')
    const id = created.session!
    expect(created.startedAt).toBeGreaterThan(0)
    expect((await f.backend.terminalList()).find(t=>t.id===id)).toMatchObject({startedAt:created.startedAt})
    expect(created.agentRun).toBeUndefined()
    const { ws, events, frames } = await f.websocket()
    const control = () => events.findLast(e => e.type === 'control')
    const watch = { type: 'watch', id, project: f.project }
    ws.send(JSON.stringify(watch))
    expect(await waitFor(() => control()?.epoch === 0)).toBe(true)
    const stream = events.find(e => e.type === 'stream')!
    expect(stream).toMatchObject({ cols: 92, rows: 26, reset: true })
    ws.send(JSON.stringify({ type: 'take', id, request: 1, version: control()!.version }))
    expect(await waitFor(() => !!control()?.epoch)).toBe(true)
    const epoch = control()!.epoch
    const paired = f.mobile.pairing.config.devices[0]
    expect(f.mobile.streams.controls(paired,id,epoch)).toBe(true)
    expect(f.mobile.streams.controls(paired,id,0)).toBe(false)
    ws.send(frame(stream.channel, epoch, 1, 'printf "móvil-%s\\n" 123\r'))
    expect(await waitFor(() => frames.map(r => r.data).join('').includes('móvil-123'))).toBe(true)
    await f.backend.terminalWrite(id, ' ')
    expect(await waitFor(() => control()?.epoch === 0)).toBe(true)
    const write = vi.spyOn(f.backend.terminals!, 'writeRemote')
    ws.send(frame(stream.channel, epoch, 2, 'unused'))
    ws.send(JSON.stringify({ type: 'heartbeat' }))
    expect(await waitFor(() => events.some(e => e.type === 'pong'))).toBe(true)
    expect(write).not.toHaveBeenCalled()
    expect(events.some(e => e.type === 'error' && e.op === 'input')).toBe(true)
    expect(f.mobile.streams.controls(paired,id,epoch)).toBe(false)
    // An HTTP message prepared during the first lease must not become
    // valid again when the same phone retakes the same terminal.
    ws.send(JSON.stringify({ type: 'take', id, request: 2, version: control()!.version }))
    expect(await waitFor(() => !!control()?.epoch)).toBe(true)
    expect(f.mobile.streams.controls(paired,id,epoch)).toBe(false)
    expect(f.mobile.streams.controls(paired,id,control()!.epoch)).toBe(true)
    const last = frames.at(-1)!
    const from = last.seq + last.data.length
    ws.close()
    await f.backend.terminalWrite(id, 'printf "local-%s\\n" 456\r')
    const again = await f.websocket()
    again.ws.send(JSON.stringify({ ...watch, startedAt: stream.startedAt, from }))
    expect(await waitFor(() => again.frames.map(r => r.data).join('').includes('local-456'))).toBe(true)
    expect(again.frames.map(r => r.data).join('')).not.toContain('móvil-123')
    expect(again.events.find(e => e.type === 'control')).toMatchObject({ epoch: 0 })
    expect(again.events.find(e => e.type === 'stream')).toMatchObject({ reset: false, from })
    await f.backend.terminalClose(id)
    expect(await waitFor(() => again.events.some(e => e.type === 'end'))).toBe(true)
    again.ws.close()
  })
})

describe('Mobile Git operations on isolated repositories', () => {
  it('refuses history changes during a paused rebase, rechecks conflict content and continues only once', async () => {
    const f = await fixture()
    const path = 'lib/main.ts'
    git(f.repo, ['checkout','-b','topic'])
    write(f.repo,path,'lado topic\n')
    const topic = commitAll(f.repo,'Topic')
    git(f.repo,['checkout','main'])
    write(f.repo,path,'lado main\n')
    const main = commitAll(f.repo,'Main')
    git(f.repo,['checkout','topic'])
    const w = await f.read({kind:'workspace'})
    const plan = await f.read({kind:'todo',base:main})
    const changed = await f.act({kind:'rebase',onto:main,plan:plan.version},w.stamp)
    expect(changed).toMatchObject({status:'done',conflicts:[path]})
    const pause = await f.read({kind:'workspace'})
    expect(pause.state).toMatch(/rebase/)
    expect(pause.step).toMatchObject({sha:topic,subject:'Topic',message:'Topic',skippable:true,edit:false,progress:1,total:1})
    for (const action of [{kind:'cherryPick',shas:[topic],noCommit:true}, {kind:'reset',sha:main,mode:'hard'},
      {kind:'checkout',branch:'main'}] as const) {
      expect(await f.act({...action} as Action,pause.stamp)).toMatchObject({status:'failed',code:'IN_PROGRESS'})
    }
    const before = await f.read({kind:'conflicts',path})
    expect(before).toMatchObject({ours:'lado main\n',theirs:'lado topic\n'})
    const index=git(f.repo,['ls-files','-u'])
    expect(index).not.toBe('')
    for(const action of [{kind:'resolved',paths:[path]},
      {kind:'resolve',path,resolution:'content',content:before.merged!,version:before.version}] as Action[]) {
      expect(await f.act(action,pause.stamp)).toMatchObject({status:'failed',code:'MARKERS'})
    }
    f.mobile.pairing.change(f.device,[{project:f.project,grants:['status','git']}])
    for (const kind of ['stage','unstage'] as const)
      expect(await f.act({kind,paths:[path]},pause.stamp)).toMatchObject({status:'failed',code:'IN_PROGRESS'})
    for (const kind of ['skip','abort'] as const)
      expect((await f.raw('act',{project:f.project,id:randomUUID(),stamp:pause.stamp,action:{kind}})).status).toBe(403)
    f.mobile.pairing.change(f.device,[{project:f.project,grants:grants.slice()}])
    expect(await f.act({kind:'partial',path,mode:'stage',source:'unstaged',selection:[{hunkIndex:0}],version:before.version},pause.stamp))
      .toMatchObject({status:'failed',code:'IN_PROGRESS'})
    expect(git(f.repo,['ls-files','-u'])).toBe(index)
    write(f.repo,path,'edición del Mac\n')
    const newer = await f.read({kind:'workspace'})
    expect(await f.act({kind:'resolve',path,version:before.version,resolution:'ours'},newer.stamp)).toMatchObject({status:'failed',code:'STALE'})
    const after = await f.read({kind:'conflicts',path})
    expect(await f.act({kind:'resolve',path,version:after.version,resolution:'content',content:'lado main\nlado topic\n'},newer.stamp)).toMatchObject({status:'done'})
    const resolved = await f.read({kind:'workspace'})
    expect(resolved.status.conflicted).toHaveLength(0)
    const id = randomUUID()
    const action={kind:'continue',message:'Pasos combinados'} as const
    const outcome = await f.act(action,resolved.stamp,id)
    expect(outcome).toMatchObject({status:'done'})
    expect(await f.act(action,resolved.stamp,id)).toEqual(outcome)
    expect(git(f.repo,['log','-1','--format=%s']).trim()).toBe('Pasos combinados')
    expect((await f.read({kind:'workspace'})).state).toBe('none')
    expect(git(f.repo,['show','HEAD:'+path])).toBe('lado main\nlado topic\n')
  },30_000)

  it('keeps partially staged edits through amend, undo and redo, without overwriting a later move',async()=>{
    const f=await fixture()
    const workspace=()=>f.read({kind:'workspace'})
    write(f.repo,'included','saved\n')
    git(f.repo,['add','included'])
    write(f.repo,'included','not staged\n')
    const before=await workspace()
    const amend=await f.act({kind:'commit',amend:true,message:'Ajuste'},before.stamp)
    expect(amend).toMatchObject({status:'done',previous:f.base,branch:'main'})
    const sha=git(f.repo,['rev-parse','HEAD']).trim()
    expect(amend.sha).toBe(sha)
    const undo={kind:'reset',mode:'soft',sha:f.base} as const
    expect(await f.act(undo,(await workspace()).stamp)).toMatchObject({status:'done',sha:f.base,previous:sha,branch:'main'})
    expect(git(f.repo,['show',':included'])).toBe('saved\n')
    expect(readFileSync(join(f.repo,'included'),'utf8')).toBe('not staged\n')
    const back=await workspace()
    expect(await f.act({...undo,mode:'keep',sha},back.stamp)).toMatchObject({status:'failed',code:'STALE'})
    expect(await f.act({...undo,sha},back.stamp)).toMatchObject({status:'done',previous:f.base,sha})
    expect(git(f.repo,['diff','--cached','--name-only'])).toBe('')
    expect(readFileSync(join(f.repo,'included'),'utf8')).toBe('not staged\n')
    const confirmed=await workspace()
    git(f.repo,['commit','--allow-empty','-qm','From the Mac'])
    expect(await f.act(undo,confirmed.stamp)).toMatchObject({status:'failed',code:'STALE'})
    expect(git(f.repo,['log','-1','--format=%s']).trim()).toBe('From the Mac')
  },20_000)

  it('refuses a redo after unstaging and an undo of a commit contained in a newer remote tip',async()=>{
    const f=await fixture()
    const workspace=()=>f.read({kind:'workspace'})
    write(f.repo,'included','saved\n')
    git(f.repo,['add','included'])
    const {sha,indexStamp}=await f.act({kind:'commit',message:'On the phone'},(await workspace()).stagedStamp)
    if (!sha || !indexStamp) throw new Error('missing receipt')
    const undo={kind:'reset',mode:'soft',sha:f.base,reversal:{unpublished:true,indexStamp}} as const
    const initial=await workspace()
    expect(initial.indexStamp).toBe(indexStamp)
    expect(await f.act(undo,initial.stamp)).toMatchObject({status:'done',sha:f.base})
    git(f.repo,['restore','--staged','--','included'])
    const unstaged=await workspace()
    expect(unstaged.indexStamp).not.toBe(indexStamp)
    const redo={...undo,sha,reversal:{unpublished:false,indexStamp}}
    expect(await f.act(redo,unstaged.stamp)).toMatchObject({status:'failed',code:'STALE'})
    expect(git(f.repo,['diff','--cached','--name-only'])).toBe('')
    git(f.repo,['add','included'])
    expect(await f.act(redo,(await workspace()).stamp)).toMatchObject({status:'done',sha})
    git(f.repo,['checkout','-b','other'])
    git(f.repo,['commit','--allow-empty','-qm','From the Mac'])
    git(f.repo,['update-ref','refs/remotes/origin/other','HEAD'])
    git(f.repo,['checkout','main'])
    const published=await workspace()
    expect(published.head.sha).toBe(sha)
    expect(published.published).toBe(true)
    expect(await f.act(undo,published.stamp)).toMatchObject({status:'failed',code:'STALE'})
    expect(git(f.repo,['rev-parse','HEAD']).trim()).toBe(sha)
  },20_000)

  it('preserves ignored files when switching branches, integrating and undoing a pull',async()=>{
    const f=await fixture()
    const path='config/local.env'
    git(f.repo,['checkout','-b','shared'])
    write(f.repo,path,'tracked')
    const target=commitAll(f.repo,'Add config')
    git(f.repo,['checkout','main'])
    write(f.repo,'.gitignore',path+'\n')
    const start=commitAll(f.repo,'Do not track configuration')
    write(f.repo,path,'local')
    const w=await f.read({kind:'workspace'})
    expect(w.status.unstaged).toHaveLength(0)
    for (const action of [
      {kind:'checkout',branch:'shared',expected:target},
      {kind:'branch',name:'branch-from-shared',from:target,checkout:true},
      {kind:'reset',mode:'keep',sha:target},
      {kind:'reset',mode:'hard',sha:target},
      {kind:'merge',mode:'no-ff',from:target}
    ] satisfies Action[]) {
      expect((await f.act(action,(await f.read({kind:'workspace'})).stamp)).status,action.kind).toBe('failed')
      expect(readFileSync(join(f.repo,path),'utf8')).toBe('local')
      expect(git(f.repo,['rev-parse','HEAD']).trim()).toBe(start)
    }
  },20_000)

  it('does not identify a second commit made in a post-commit hook as the mobile commit',async()=>{
    const f=await fixture()
    const hooks=join(f.repo,'.git/hooks')
    mkdirSync(hooks,{recursive:true})
    writeFileSync(join(hooks,'post-commit'),'#!/bin/sh\ngit -c core.hooksPath=/dev/null commit --allow-empty -qm Second\n',{mode:0o755})
    await f.backend.trustRepo(f.repo)
    write(f.repo,'included','review')
    git(f.repo,['add','included'])
    const w=await f.read({kind:'workspace'})
    const id=randomUUID()
    const a={kind:'commit',message:'First'} as const
    const uncertain=await f.act(a,w.stagedStamp,id)
    expect(uncertain).toMatchObject({status:'unknown',code:'CHECK_COMMIT'})
    expect(uncertain.sha).toBeUndefined()
    expect(uncertain.previous).toBeUndefined()
    expect(await f.act(a,w.stagedStamp,id)).toEqual(uncertain)
    expect(git(f.repo,['log','-2','--format=%s']).trim()).toBe('Second\nFirst')
  },20_000)

  it('pins the reviewed index and exact push source even when an agent continues editing',async()=>{
    const f=await fixture()
    const remote=tempDir()
    git(remote,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',remote])
    write(f.repo,'included','1')
    git(f.repo,['add','included'])
    const w=await f.read({kind:'workspace'})
    const commit={kind:'commit',message:'Solo el índice'} as const
    write(f.repo,'other','2')
    const edited=await f.read({kind:'workspace'})
    expect(w.stamp).not.toBe(edited.stamp)
    expect(w.stagedStamp).toBe(edited.stagedStamp)
    expect((await f.act({...commit,all:true},w.stagedStamp)).code).toBe('STALE')
    const made=await f.act(commit,w.stagedStamp)
    expect(made.status).toBe('done')
    expect(git(f.repo,['diff','--name-only',f.base,'HEAD']).trim()).toBe('included')
    const toPush=await f.read({kind:'workspace'})
    write(f.repo,'other','3')
    git(f.repo,['add','other'])
    expect((await f.act(commit,toPush.stagedStamp)).code).toBe('STALE')
    const push={kind:'push',remote:'origin',branch:'main',target:'main',upstream:true} as const
    expect(await f.act(push,toPush.remoteStamp)).toMatchObject({status:'done',sha:made.sha})
    const after=await f.read({kind:'workspace'})
    commitAll(f.repo,'En el Mac')
    expect((await f.act(push,after.remoteStamp)).code).toBe('STALE')
    expect(git(remote,['rev-parse','main']).trim()).toBe(made.sha)
    expect((await f.raw('read',{project:f.project,query:{kind:'message',sha:made.sha}})).status).toBe(409)
    const head=git(f.repo,['rev-parse','HEAD']).trim()
    expect(await f.read({kind:'message',sha:head})).toBe('En el Mac')
  },30000)

  it('unstages and commits both sides of a rename and excludes unrelated prepared files',async()=>{
    const f=await fixture()
    const from='lib/main.ts', to='lib/renamed.ts'
    git(f.repo,['mv',from,to])
    const w=await f.read({kind:'workspace'})
    expect(w.status.staged[0]).toMatchObject({oldPath:from,path:to,status:'renamed'})
    expect((await f.act({kind:'unstage',paths:[to]},w.stamp)).status).toBe('done')
    expect(git(f.repo,['diff','--cached','--name-only'])).toBe('')
    git(f.repo,['add','-A'])
    write(f.repo,'excluded','3')
    git(f.repo,['add','excluded'])
    const prepared=await f.read({kind:'workspace'})
    expect(await f.act({kind:'commit',paths:[to],message:'Renombrar'},prepared.stamp)).toMatchObject({status:'done'})
    expect(git(f.repo,['ls-tree','-r','--name-only','HEAD']).trim()).toBe(to)
    expect(git(f.repo,['diff','--cached','--name-only']).trim()).toBe('excluded')
    git(f.repo,['rm',to])
    write(f.repo,to+'/unreviewed','4')
    const directory=await f.read({kind:'workspace'})
    expect((await f.act({kind:'commit',paths:[to],message:'Reemplazar'},directory.stamp)).code).toBe('STALE')
    expect(readFileSync(join(f.repo,to,'unreviewed'),'utf8')).toBe('4')
  })

  it('requires a new rebase review if a merge arrived after the plan even with an up-to-date workspace',async()=>{
    const f=await fixture()
    write(f.repo,'first','1')
    commitAll(f.repo,'First')
    const plan=await f.read({kind:'todo',base:f.base})
    git(f.repo,['checkout','-b','topic'])
    write(f.repo,'second','2')
    commitAll(f.repo,'Second')
    git(f.repo,['checkout','main'])
    git(f.repo,['merge','--no-ff','-m','Join','topic'])
    const w=await f.read({kind:'workspace'})
    const update=await f.read({kind:'todo',base:f.base})
    expect(plan.merges).toBe(0)
    expect(update.merges).toBe(1)
    expect((await f.act({kind:'rebase',onto:f.base,plan:plan.version},w.stamp)).code).toBe('STALE')
    expect((await f.act({kind:'interactive',base:f.base,plan:plan.version,flatten:true,
      todo:update.commits.map(c=>({sha:c.sha,action:'pick'}))},w.stamp)).code).toBe('STALE')
    expect(git(f.repo,['rev-parse','HEAD']).trim()).toBe(w.head.sha)
  })

  it('never skips an applied edit and amends only that pending step with its own message',async()=>{
    const f=await fixture()
    write(f.repo,'first','1')
    const sha=commitAll(f.repo,'Para editar')
    const plan=await f.read({kind:'todo',base:f.base})
    const w=await f.read({kind:'workspace'})
    expect(await f.act({kind:'interactive',base:f.base,plan:plan.version,flatten:false,todo:[{action:'edit',sha}]},w.stamp))
      .toMatchObject({status:'paused',code:'PAUSED'})
    const paused=await f.read({kind:'workspace'})
    expect(paused.step).toMatchObject({sha:paused.head.sha,message:'Para editar',edit:true,skippable:false})
    expect((await f.act({kind:'skip'},paused.stamp)).status).toBe('failed')
    write(f.repo,'first','2')
    git(f.repo,['add','first'])
    write(f.repo,'lib/main.ts','unprepared')
    const dirty=await f.read({kind:'workspace'})
    expect(await f.act({kind:'continue',message:'No parcial'},dirty.stamp)).toMatchObject({status:'failed',code:'UNSTAGED'})
    expect(git(f.repo,['rev-parse','HEAD']).trim()).toBe(paused.head.sha)
    git(f.repo,['add','lib/main.ts'])
    const ready=await f.read({kind:'workspace'})
    expect(await f.act({kind:'continue',message:'Editado en el móvil'},ready.stamp)).toMatchObject({status:'done'})
    expect(git(f.repo,['log','-1','--format=%s']).trim()).toBe('Editado en el móvil')
  },20000)

  it('checks long conflict markers on both resolution routes and does not recreate a removed file as empty text',async()=>{
    const f=await fixture()
    const path='lib/main.ts'
    write(f.repo,'.gitattributes','*.ts conflict-marker-size=10\n')
    commitAll(f.repo,'Attributes')
    git(f.repo,['checkout','-b','topic'])
    write(f.repo,path,'Topic\n')
    commitAll(f.repo,'Topic')
    git(f.repo,['checkout','main'])
    write(f.repo,path,'Main\n')
    commitAll(f.repo,'Main')
    expect(()=>git(f.repo,['merge','topic'])).toThrow()
    const w=await f.read({kind:'workspace'})
    const file=await f.read({kind:'conflicts',path})
    expect(file.markerSize).toBe(10)
    expect(file.merged).toContain('<<<<<<<<<< HEAD')
    expect((await f.act({kind:'resolve',path,version:file.version,resolution:'content',content:file.merged!},w.stamp)).code).toBe('MARKERS')
    expect((await f.act({kind:'resolved',paths:[path]},w.stamp)).code).toBe('MARKERS')
    unlinkSync(join(f.repo,path))
    const missing=await f.read({kind:'conflicts',path})
    const after=await f.read({kind:'workspace'})
    expect(missing.merged).toBeNull()
    expect((await f.act({kind:'resolve',path,version:missing.version,resolution:'content',content:''},after.stamp)).status).toBe('failed')
    expect(existsSync(join(f.repo,path))).toBe(false)
    expect((await f.act({kind:'resolve',path,version:missing.version,resolution:'theirs'},after.stamp)).status).toBe('done')
    expect(readFileSync(join(f.repo,path),'utf8')).toBe('Topic\n')
  },15000)

  it.each(['cherry-pick','revert','merge'] as const)('shows the pending %s message, protects marker files and confirms the current step',async mode=>{
    const f=await fixture()
    const path='lib/main.ts'
    if (mode!=='revert') git(f.repo,['checkout','-b','other'])
    write(f.repo,path,'Other\n')
    const sha=commitAll(f.repo,'En la otra rama')
    if (mode!=='revert') git(f.repo,['checkout','main'])
    write(f.repo,path,'Main\n')
    commitAll(f.repo,'Este es HEAD')
    expect(()=>git(f.repo,[mode,'--no-edit',sha])).toThrow()
    const w=await f.read({kind:'workspace'})
    expect(w.step).toMatchObject({sha,subject:'En la otra rama',skippable:mode!=='merge'})
    expect(w.step?.message).toContain(mode==='merge'?'Merge':mode==='revert'?'Revert "En la otra rama"':'En la otra rama')
    expect(w.step?.message).not.toContain('Este es HEAD')
    expect(w.step?.message).not.toContain('# Conflicts')
    const marker=join(f.repo,'.git','MERGE_MSG')
    writeFileSync(marker,'Mensaje nuevo\n')
    expect((await f.act({kind:'abort'},w.stamp)).code).toBe('STALE')
    const next=await f.read({kind:'workspace'})
    expect(next.step?.version).not.toBe(w.step?.version)
    expect(next.step?.message).toBe('Mensaje nuevo')
    f.mobile.pairing.change(f.device,[{project:f.project,grants:['status']}])
    expect((await f.read({kind:'workspace'})).step?.message).toBeUndefined()
    f.mobile.pairing.change(f.device,[{project:f.project,grants:grants.slice()}])
    if (process.platform!=='win32') {
      unlinkSync(marker)
      symlinkSync(join(f.repo,path),marker)
      const attempt=await f.raw('read',{project:f.project,query:{kind:'workspace'}})
      expect(attempt.status).toBe(403)
      unlinkSync(marker)
      writeFileSync(marker,'Nuevo\n')
    }
    write(f.repo,path,'Resuelto\n')
    git(f.repo,['add',path])
    const ready=await f.read({kind:'workspace'})
    const action:Action=mode==='merge'?{kind:'commit',message:'Integrado'}:{kind:'continue',message:'Integrado'}
    expect(await f.act(action,ready.stamp)).toMatchObject({status:'done'})
    expect(git(f.repo,['log','-1','--format=%s']).trim()).toBe('Integrado')
    expect((await f.read({kind:'workspace'})).state).toBe('none')
  },20000)

  it('rejects gaps between pages when a ref moves while browsing', async () => {
    const f = await fixture(['status'])
    commitAll(f.repo,'Segundo')
    const { history } = await f.read({kind:'workspace'})
    const first = await f.read({kind:'log',limit:1,skip:0,history})
    expect(first.hasMore).toBe(true)
    git(f.repo,['reset','--soft',f.base])
    const response = await f.raw('read',{project:f.project,query:{kind:'log',skip:1,limit:1,history}})
    expect(response.status).toBe(409)
    const current = await f.read({kind:'workspace'})
    expect(current.history).not.toBe(history)
    expect((await f.read({kind:'log',limit:1,skip:0,history:current.history})).commits[0].sha).toBe(f.base)
  })

  it('only closes a missing push within retention and prevents the delayed request from executing',async()=>{
    const f=await fixture()
    const id=randomUUID()
    const lookup={id,project:f.project}
    for (const lastSnapshot of [undefined,Date.now()-8*86400000]){
      expect(await f.send('checked',{...lookup,outcome:'verifyPush',lastSnapshot})).toMatchObject({status:'unknown'})
    }
    const lastSnapshot=snapshot.parse(await f.send('snapshot',{})).at
    const missing=await f.send('checked',{...lookup,outcome:'verifyPush',lastSnapshot})
    expect(missing).toMatchObject({status:'failed',code:'PUSH_NOT_SENT'})
    expect((await f.raw('act',{...lookup,action:{kind:'push',branch:'main',target:'main',remote:'origin',upstream:false}})).status).toBe(409)
    expect(await f.send('result',lookup)).toEqual(missing)
    const broken=randomUUID()
    writeFileSync(join(f.dataDir,'mobile','receipts',f.device+'.'+broken+'.json'),'{')
    expect(await f.send('checked',{...lookup,id:broken,outcome:'verifyPush',lastSnapshot})).toMatchObject({status:'unknown',code:'PUSH_MANUAL'})
  })

  it.each(['pre-commit','post-commit'] as const)('reports the actual commit result after a request to stop %s',async name=>{
    const f=await fixture()
    const hooks=join(f.repo,'.git/hooks')
    mkdirSync(hooks,{recursive:true})
    writeFileSync(join(hooks,name),'#!/bin/sh\ntouch .git/running\nsleep 30\n',{mode:0o755})
    await f.backend.trustRepo(f.repo)
    write(f.repo,'included','1')
    git(f.repo,['add','included'])
    const w=await f.read({kind:'workspace'})
    const lookup={project:f.project,id:randomUUID()}
    const attempt={...lookup,action:{kind:'commit',message:'Save once'},stamp:w.stagedStamp}
    expect(await f.send('act',attempt)).toMatchObject({status:'running'})
    await vi.waitFor(()=>expect(existsSync(join(f.repo,'.git/running'))).toBe(true),{timeout:8000})
    expect(await f.send('cancel',lookup)).toMatchObject({status:'running',code:'CANCEL_REQUESTED'})
    const result=await f.finish(lookup.id)
    const head=git(f.repo,['rev-parse','HEAD']).trim()
    if (name==='pre-commit') {
      expect(result).toMatchObject({status:'failed',code:'CANCELLED'})
      expect(head).toBe(f.base)
      expect(git(f.repo,['diff','--cached','--name-only']).trim()).toBe('included')
    } else {
      expect(result).toMatchObject({status:'done',sha:head})
      expect(head).not.toBe(f.base)
    }
    expect(await f.send('cancel',lookup)).toEqual(result)
    expect(await f.send('act',attempt)).toEqual(result)
  },20_000)

  it.each(['before','after','advanced'] as const)('checks a lost push reply on the remote without retrying (%s)',async mode=>{
    const f=await fixture()
    const remote=tempDir()
    git(remote,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',remote])
    git(f.repo,['push','-u','origin','main'])
    write(f.repo,'included','1')
    const sha=commitAll(f.repo,'Para publicar')
    const w=await f.read({kind:'workspace'})
    const push={kind:'push',remote:'origin',branch:'main',target:'main',upstream:false} as const
    const id=randomUUID()
    const real=f.backend.push
    const call=vi.spyOn(f.backend,'push').mockImplementation(async (repo,opts)=>{
      if (mode!=='before') await real(repo,opts)
      throw new AdarError({code:'NETWORK',message:'Connection interrupted'})
    })
    expect(await f.act(push,w.remoteStamp,id)).toMatchObject({status:'unknown'})
    expect((await f.raw('checked',{id,project:f.project,outcome:'none'})).status).toBe(409)
    const verify=()=>f.send('checked',{id,project:f.project,outcome:'verifyPush'})
    if (mode==='advanced') {
      const other=initTestRepo()
      git(other,['remote','add','origin',remote])
      git(other,['fetch','origin'])
      git(other,['checkout','-B','main','origin/main'])
      write(other,'after','2')
      commitAll(other,'Another change')
      git(other,['push','origin','main'])
      expect(await verify()).toMatchObject({status:'unknown',code:'PUSH_HISTORY'})
      git(f.repo,['fetch','origin'])
    }
    if (mode==='before') {
      const invisible=vi.spyOn(f.backend,'advertisedRefs').mockResolvedValueOnce('')
      expect(await verify()).toMatchObject({status:'unknown',code:'PUSH_MANUAL'})
      invisible.mockRestore()
    }
    const result=await verify()
    expect(result).toMatchObject({sha,...(mode==='before'?{status:'failed',code:'PUSH_MISSING'}:{status:'done',code:'PUSH_FOUND'})})
    expect(await f.act(push,w.remoteStamp,id)).toEqual(result)
    expect(await verify()).toEqual(result)
    expect(call).toHaveBeenCalledTimes(1)
    call.mockRestore()
  },30000)

  it('refuses multiple push URLs, a changed source branch, and a second unreviewed destination',async()=>{
    const f=await fixture()
    const first=tempDir(),second=tempDir()
    for (const dir of [first,second]) git(dir,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',first])
    const push={kind:'push',remote:'origin',branch:'main',target:'main',upstream:false} as const
    const w=await f.read({kind:'workspace'})
    git(f.repo,['checkout','-b','another'])
    expect((await f.act(push,w.remoteStamp)).code).toBe('STALE')
    const other=await f.read({kind:'workspace'})
    expect((await f.act(push,other.remoteStamp)).code).toBe('STALE')
    git(f.repo,['checkout','main'])
    git(f.repo,['remote','set-url','--add','--push','origin',first])
    git(f.repo,['remote','set-url','--add','--push','origin',second])
    expect((await f.act(push,(await f.read({kind:'workspace'})).remoteStamp)).code).toBe('MULTIPLE')
    for (const dir of [first,second]) expect(git(dir,['for-each-ref'])).toBe('')
  })

  it('refuses case aliases before Git can change config or use the wrong tracking refs on a Mac',async()=>{
    const f=await fixture()
    const first=tempDir(),second=tempDir()
    for (const dir of [first,second]) git(dir,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',first])
    git(f.repo,['remote','add','spare',second])
    git(f.repo,['push','-u','origin','main'])
    const w=await f.read({kind:'workspace'})
    const changes:Action[]=[
      {kind:'addRemote',remote:'Origin',url:'https://example.invalid/repo.git'},
      {kind:'renameRemote',remote:'spare',name:'Origin'},
      {kind:'renameRemote',remote:'spare',name:'ORIGIN/qa'},
      {kind:'renameRemote',remote:'origin',name:'Origin'}
    ]
    for (const action of changes) expect((await f.act(action,w.stamp)).code).toBe('AMBIGUOUS_REMOTE')
    expect(git(f.repo,['remote']).trim().split('\n').sort()).toEqual(['origin','spare'])
    git(f.repo,['config','remote.Origin.url',second])
    git(f.repo,['config','remote.Origin.fetch','+refs/heads/*:refs/remotes/Origin/*'])
    const conflicting=await f.read({kind:'workspace'})
    expect(conflicting.ambiguousUpstream).toBe(true)
    expect(conflicting.remotes.filter(r=>r.caseConflict).map(r=>r.name).sort()).toEqual(['Origin','origin'])
    const sync=vi.spyOn(f.backend,'fetch')
    for (const remote of ['origin','Origin',undefined])
      expect((await f.act({kind:'fetch',remote,prune:false},conflicting.remoteStamp)).code).toBe('AMBIGUOUS_REMOTE')
    expect((await f.act({kind:'pull',mode:'ff-only'},conflicting.remoteStamp)).code).toBe('AMBIGUOUS_REMOTE')
    expect(sync).not.toHaveBeenCalled()
    expect((await f.act({kind:'fetch',remote:'spare',prune:false},conflicting.remoteStamp)).status).toBe('done')
  },30000)

  it('distinguishes overlapping remote names and checks the actual configured upstream before using the shared ref',async()=>{
    const f=await fixture()
    const first=tempDir(),second=tempDir()
    for (const dir of [first,second]) git(dir,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','equipo/qa',second])
    // Older or imported configs may already contain both names.
    // Recent Git refuses to create the overlap via remote add.
    git(f.repo,['config','remote.equipo.url',first])
    git(f.repo,['config','remote.equipo.fetch','+refs/heads/*:refs/remotes/equipo/*'])
    const read=()=>f.read({kind:'workspace'})
    const push={kind:'push',remote:'equipo/qa',branch:'main',target:'main',upstream:false} as const
    const send=vi.spyOn(f.backend,'push')
    const remove=vi.spyOn(f.backend,'deleteRemoteBranch')
    const w=await read()
    expect(await f.act({...push,remote:'equipo',target:'qa/main'},w.remoteStamp)).toMatchObject({status:'failed',code:'AMBIGUOUS_REMOTE'})
    expect(await f.act({kind:'deleteRemoteBranch',remote:'equipo',branch:'qa/main',expected:f.base},w.remoteStamp))
      .toMatchObject({status:'failed',code:'AMBIGUOUS_REMOTE'})
    expect(send).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
    expect(await f.act(push,w.remoteStamp)).toMatchObject({status:'done',sha:f.base})
    expect(git(first,['for-each-ref'])).toBe('')
    expect(git(second,['rev-parse','main']).trim()).toBe(f.base)
    git(f.repo,['config','branch.main.remote','equipo/qa'])
    git(f.repo,['config','branch.main.merge','refs/heads/main'])
    const known=await read()
    expect(known.status.upstream).toBe('equipo/qa/main')
    expect(known.ambiguousUpstream).toBe(false)
    expect(known.refs.remotes.find(r=>r.name===known.status.upstream)?.remote).toBe('equipo/qa')
    git(f.repo,['config','branch.main.remote','equipo'])
    git(f.repo,['config','branch.main.merge','refs/heads/qa/main'])
    const other=await read()
    expect(other.status.upstream).toBe(known.status.upstream)
    expect(other.ambiguousUpstream).toBe(true)
    expect(other.remoteStamp).not.toBe(known.remoteStamp)
    const fetch=vi.spyOn(f.backend,'fetch')
    expect((await f.act(push,known.remoteStamp)).code).toBe('STALE')
    expect((await f.act(push,other.remoteStamp)).code).toBe('AMBIGUOUS_REMOTE')
    expect((await f.act({kind:'pull',mode:'ff-only'},other.remoteStamp)).code).toBe('AMBIGUOUS_REMOTE')
    expect(fetch).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(1)
  },30000)

  it('permits a normal push to the configured write URL but never forces against the read URL',async()=>{
    const f=await fixture()
    const first=tempDir(),second=tempDir()
    for (const dir of [first,second]) git(dir,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',first])
    git(f.repo,['push','-u','origin','main'])
    git(f.repo,['remote','set-url','--push','origin',second])
    const w=await f.read({kind:'workspace'})
    expect(w.remotes[0].sameDestination).toBe(false)
    expect(w.refs.remotes[0].sha).toBe(w.head.sha)
    const publish=vi.spyOn(f.backend,'push')
    const action={kind:'push',remote:'origin',branch:'main',target:'main',upstream:false} as const
    expect((await f.act({...action,lease:f.base},w.remoteStamp)).code).toBe('DIFFERENT_DESTINATION')
    expect(publish).not.toHaveBeenCalled()
    expect(await f.act(action,w.remoteStamp)).toMatchObject({status:'done',sha:f.base})
    expect(git(second,['rev-parse','main']).trim()).toBe(f.base)
    expect(publish).toHaveBeenCalledTimes(1)
  },30000)

  it('reports a successful push and a failed tracking update separately, even for an identical short name',async()=>{
    const f=await fixture()
    const remote=tempDir()
    git(remote,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',remote])
    const w=await f.read({kind:'workspace'})
    const configured=vi.spyOn(f.backend,'trackedBranch').mockResolvedValue({remote:'.',merge:'refs/heads/origin/main'})
    const push={kind:'push',remote:'origin',branch:'main',target:'main',upstream:true} as const
    const result=await f.act(push,w.remoteStamp)
    expect(result).toMatchObject({status:'done',code:'UPSTREAM',sha:f.base})
    expect(result.message).toMatch(/upstream/)
    expect(git(remote,['rev-parse','main']).trim()).toBe(f.base)
    configured.mockRestore()
  },30000)

  it('shares successful fetch times across desktop and mobile without changing a reviewed stamp',async()=>{
    const f=await fixture()
    const origin=tempDir(), other=tempDir()
    for (const dir of [origin,other]) git(dir,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',origin])
    git(f.repo,['push','-u','origin','main'])
    // Some Git versions create origin/HEAD on the first fetch. This
    // external fetch both settles refs and must not enter Adar history.
    git(f.repo,['fetch','origin'])
    const read=()=>f.read({kind:'workspace'})
    const initial=await read()
    expect(initial.remotes[0].lastFetch).toBeUndefined()
    expect(initial.lastFetchAll).toBeUndefined()
    await f.backend.fetch(f.repo,{all:true,background:true})
    const after=await read()
    expect(after.lastFetchAll).toBeGreaterThan(0)
    expect(after.remotes[0].lastFetch).toBeUndefined()
    expect(after.remoteStamp).toBe(initial.remoteStamp)
    expect((await f.act({kind:'fetch',remote:'origin',prune:false},after.remoteStamp)).status).toBe('done')
    const synced=await read()
    const last=synced.remotes[0].lastFetch!
    expect(last).toBeGreaterThanOrEqual(after.lastFetchAll!)
    expect(synced.lastFetchAll).toBe(after.lastFetchAll)
    expect(synced.remoteStamp).toBe(initial.remoteStamp)
    expect(synced.stamp).toBe(initial.stamp)
    const offline=join(other,'unavailable')
    renameSync(origin,offline)
    await expect(f.backend.fetch(f.repo,{remote:'origin'})).rejects.toThrow()
    expect((await read()).remotes[0].lastFetch).toBe(last)
    renameSync(offline,origin)
    expect((await f.act({kind:'pull',mode:'ff-only'},initial.remoteStamp)).status).toBe('done')
    git(f.repo,['remote','set-url','origin',other])
    const changed=await read()
    expect(changed.lastFetchAll).toBeUndefined()
    expect(changed.remotes[0].lastFetch).toBeUndefined()
  },30000)

  it('reports a rejected push without enabling a blind force, and compares again before pull',async()=>{
    const f=await fixture()
    const origin=tempDir()
    git(origin,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',origin])
    git(f.repo,['push','-u','origin','main'])
    const other=initTestRepo()
    git(other,['remote','add','origin',origin])
    git(other,['fetch','origin'])
    git(other,['checkout','-B','main','origin/main'])
    write(other,'incoming','1')
    const published=commitAll(other,'Nuevo en origin')
    git(other,['push','origin','main'])
    write(f.repo,'local','2')
    const local=commitAll(f.repo,'Nuevo local')
    const before=await f.read({kind:'workspace'})
    const push={kind:'push',remote:'origin',branch:'main',target:'main',upstream:false} as const
    expect(await f.act(push,before.remoteStamp)).toMatchObject({status:'failed',code:'HEAD_MOVED'})
    expect(await f.act({...push,lease:f.base},before.remoteStamp)).toMatchObject({status:'failed',code:'HEAD_MOVED'})
    expect(await f.act({kind:'pull',mode:'merge'},before.stamp)).toMatchObject({status:'failed',code:'STALE'})
    expect(git(f.repo,['rev-parse','main']).trim()).toBe(local)
    expect(git(f.repo,['rev-parse','origin/main']).trim()).toBe(published)
    const reviewed=await f.read({kind:'workspace'})
    expect((await f.act({...push,lease:f.base},reviewed.remoteStamp)).code).toBe('STALE')
    expect((await f.act({kind:'pull',mode:'ff-only'},reviewed.stamp)).code).toBe('DIVERGED')
    expect((await f.act({kind:'pull',mode:'merge'},reviewed.stamp)).status).toBe('done')
    expect(git(f.repo,['log','-1','--format=%P']).trim()).toBe(local+' '+published)
  },30000)

  it('leaves the desktop free to stage while a pull is fetching and keeps unrelated edits',async()=>{
    const f=await fixture()
    const origin=tempDir()
    git(origin,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',origin])
    git(f.repo,['push','-u','origin','main'])
    const other=initTestRepo()
    git(other,['remote','add','origin',origin])
    git(other,['fetch','origin'])
    git(other,['checkout','-B','main','origin/main'])
    write(other,'incoming','Incoming change')
    const tip=commitAll(other,'Nuevo en origin')
    git(other,['push','origin','main'])
    git(f.repo,['fetch','origin'])
    const before=await f.read({kind:'workspace'})
    const id=randomUUID()
    const fetch=f.backend.fetch
    let release!:()=>void, fetching=false,staged=false
    const hold=new Promise<void>(r=>{release=r})
    const pause=vi.spyOn(f.backend,'fetch').mockImplementationOnce(async (repo,opts)=>{
      fetching=true
      await hold
      return fetch(repo,opts)
    })
    try {
      expect(await f.send('act',{id,project:f.project,action:{kind:'pull',mode:'ff-only'},stamp:before.remoteStamp})).toMatchObject({status:'running'})
      expect(await waitFor(()=>fetching)).toBe(true)
      write(f.repo,'local','Changes during fetch')
      await Promise.race([f.backend.stageFiles(f.repo,['local']).then(()=>{staged=true}),
        new Promise(resolve=>setTimeout(resolve,2000))])
      expect(staged).toBe(true)
      write(f.repo,'local','Edited again')
    } finally {release()}
    expect(await f.finish(id)).toMatchObject({status:'done',sha:tip})
    pause.mockRestore()
    expect(git(f.repo,['show',':local'])).toBe('Changes during fetch')
    expect(readFileSync(join(f.repo,'local'),'utf8')).toBe('Edited again')
    expect(git(f.repo,['rev-parse','main']).trim()).toBe(tip)
  },30000)

  it('gives a definite result for a rejected deletion and keeps the local and remote refs separate',async()=>{
    const f=await fixture(), origin=tempDir()
    git(origin,['init','-q','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',origin])
    git(f.repo,['branch','release',f.base])
    git(f.repo,['push','--quiet','origin','release'])
    git(origin,['config','receive.denyDeletes','true'])
    const action:Action={kind:'deleteRemoteBranch',remote:'origin',branch:'release',expected:f.base}
    const result=await f.act(action,(await f.read({kind:'workspace'})).stamp)
    expect(result).toMatchObject({status:'failed',code:'INVALID_ARGUMENT',message:expect.stringMatching(/rejected/)})
    expect(git(origin,['rev-parse','refs/heads/release']).trim()).toBe(f.base)
    git(origin,['config','receive.denyDeletes','false'])
    expect(await f.act(action,(await f.read({kind:'workspace'})).stamp)).toMatchObject({status:'done'})
    expect(git(origin,['branch','--list','release'])).toBe('')
    expect(git(f.repo,['rev-parse','refs/heads/release']).trim()).toBe(f.base)
  })

  it('checks a lost tag reply by object and never repeats its publication or deletion',async()=>{
    const f=await fixture(), origin=tempDir()
    git(origin,['init','-q','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',origin])
    const name='mobile-qa-private', remote='origin'
    git(f.repo,['tag','-a','-m','Publicar prueba',name])
    const expected=git(f.repo,['rev-parse','refs/tags/'+name]).trim()
    const publish=f.backend.pushTag
    const remove=f.backend.deleteRemoteTag
    const lost=new AdarError({code:'NETWORK',message:'Connection interrupted'})
    const pub=vi.spyOn(f.backend,'pushTag').mockImplementation(async(...args)=>{await publish(...args);throw lost})
    const del=vi.spyOn(f.backend,'deleteRemoteTag').mockImplementation(async(...args)=>{await remove(...args);throw lost})
    const verify=async (action:Action)=>{
      const id=randomUUID(), project=f.project
      expect(await f.act(action,(await f.read({kind:'workspace'})).remoteStamp,id)).toMatchObject({status:'unknown'})
      expect((await f.raw('checked',{id,project,outcome:'done'})).status).toBe(409)
      const saved=readFileSync(join(f.dataDir,'mobile','receipts',f.device+'.'+id+'.json'),'utf8')
      expect(saved).not.toContain(name)
      expect(saved).not.toContain(origin)
      return {id,project,value:await f.send('checked',{id,project,outcome:'verifyPush'})}
    }
    const first=await verify({kind:'pushTag',remote,name})
    expect(first.value).toMatchObject({status:'done',code:'TAG_FOUND'})
    const {id,project,value}=await verify({kind:'deleteRemoteTag',name,remote,expected})
    expect(value).toMatchObject({status:'unknown',code:'PUSH_MANUAL'})
    expect((await f.read({kind:'remoteRefs',remote})).tags).toHaveLength(0)
    expect(await f.send('checked',{id,project,outcome:'done'})).toMatchObject({status:'done',code:'CHECKED'})
    expect(pub).toHaveBeenCalledTimes(1)
    expect(del).toHaveBeenCalledTimes(1)
  })

  it('cannot delete from a different push destination or declare a missing branch deleted after a lost reply',async()=>{
    const f=await fixture(), origin=tempDir(), other=tempDir()
    const action:Action={kind:'deleteRemoteBranch',remote:'origin',branch:'tema',expected:f.base}
    git(f.repo,['branch','tema'])
    for (const dir of [origin,other]) {
      git(dir,['init','-q','--bare','--template=','-b','main'])
      git(f.repo,['push','--quiet',dir,'tema'])
    }
    git(f.repo,['remote','add','origin',origin])
    git(f.repo,['fetch','origin'])
    git(f.repo,['remote','set-url','--push','origin',other])
    const wrong=await f.read({kind:'workspace'})
    expect(wrong.remotes[0]).toMatchObject({sameDestination:false})
    expect(await f.act(action,wrong.remoteStamp)).toMatchObject({status:'failed',code:'DIFFERENT_DESTINATION'})
    expect(git(other,['rev-parse','refs/heads/tema']).trim()).toBe(f.base)
    git(f.repo,['remote','set-url','--push','origin',origin])
    const remove=f.backend.deleteRemoteBranch
    const lost=new AdarError({code:'NETWORK',message:'Connection interrupted'})
    const spy=vi.spyOn(f.backend,'deleteRemoteBranch').mockRejectedValueOnce(lost)
      .mockImplementationOnce(async(...args)=>{await remove(...args);throw lost})
    for (const code of ['REF_PRESENT','PUSH_MANUAL']) {
      const id=randomUUID(), project=f.project
      const w=await f.read({kind:'workspace'})
      expect(await f.act(action,w.remoteStamp,id)).toMatchObject({status:'unknown'})
      expect(await f.send('checked',{id,project,outcome:'verifyPush'})).toMatchObject({status:code==='REF_PRESENT'?'failed':'unknown',code})
    }
    expect(spy).toHaveBeenCalledTimes(2)
    expect(git(origin,['branch','--list','tema'])).toBe('')
    expect(git(f.repo,['rev-parse','tema']).trim()).toBe(f.base)
  })

  it('keeps reference-only deletions independent of working files but tied to current protection rules',async()=>{
    const f=await fixture()
    git(f.repo,['branch','temporary'])
    const action:Action={kind:'deleteBranch',branch:'temporary',sha:f.base,force:true}
    const w=await f.read({kind:'workspace'})
    git(f.repo,['config','adar.keepBranch','temporary'])
    expect(await f.act(action,w.remoteStamp)).toMatchObject({status:'failed',code:'STALE'})
    git(f.repo,['config','--unset','adar.keepBranch'])
    write(f.repo,'cambios.md','Un agente sigue escribiendo')
    expect(await f.act(action,w.remoteStamp)).toMatchObject({status:'done'})
    expect(readFileSync(join(f.repo,'cambios.md'),'utf8')).toBe('Un agente sigue escribiendo')
  })

  it('shows real remote tag objects, publishes to the configured remote and preserves a tag that moved', async () => {
    const f = await fixture()
    const local = tempDir()
    git(local,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',local])
    const act = async (value:Action)=> f.act(value,(await f.read({kind:'workspace'})).stamp)
    const remote = 'origin'
    expect(await act({kind:'push',remote,branch:'main',target:'main',upstream:true})).toMatchObject({status:'done',sha:f.base})
    const name = 'v1'
    expect(await act({kind:'tag',name,sha:f.base,message:'Primera'})).toMatchObject({status:'done'})
    expect(await act({kind:'pushTag',remote,name})).toMatchObject({status:'done'})
    const info = await f.read({kind:'remoteRefs',remote})
    const expected = git(local,['rev-parse','refs/tags/'+name]).trim()
    expect(info).toMatchObject({sameDestination:true,tags:[{name,sha:f.base,object:expected}],branches:[{name:'main',sha:f.base}]})
    expect(info.tags[0].object).not.toBe(f.base)
    git(local,['update-ref','refs/tags/'+name,f.base])
    expect(await act({kind:'deleteRemoteTag',name,remote,expected})).toMatchObject({status:'failed',code:'HEAD_MOVED'})
    expect(git(local,['rev-parse','refs/tags/'+name]).trim()).toBe(f.base)
    expect(await act({kind:'deleteRemoteTag',name,remote,expected:f.base})).toMatchObject({status:'done'})
    expect(await act({kind:'deleteRemoteTag',name,remote,expected:f.base})).toMatchObject({status:'done'})
    expect((await f.read({kind:'remoteRefs',remote})).tags).toHaveLength(0)
    expect((await f.raw('read',{project:f.project,query:{kind:'remoteRefs',remote:'unknown'}})).status).not.toBe(200)
  },30_000)

  it('stores exactly the chosen files and preserves unrelated staging and untracked work',async()=>{
    const f=await fixture(), repo=f.repo
    const main='lib/main.ts', extra='lib/pago nuevo.ts', other='control'
    write(repo,main,'preparado\n')
    write(repo,other,'no compartir\n')
    git(repo,['add',main,other])
    write(repo,main,'editado\n')
    write(repo,other,'dejar aquí\n')
    write(repo,extra,'nuevo\n')
    write(repo,'pendiente','pendiente\n')
    const w=await f.read({kind:'workspace'})
    const action:Action={kind:'stash',paths:[main,extra],untracked:true,keepIndex:false,staged:false,message:'Solo cobros'}
    expect(await f.act({...action,staged:true},w.stamp)).toMatchObject({status:'failed',code:'INVALID'})
    expect(git(repo,['stash','list'])).toBe('')
    expect(await f.act(action,w.stamp)).toMatchObject({status:'done',message:'Changes stashed.'})
    const after=await f.read({kind:'workspace'})
    const {sha,index}=after.refs.stashes[0]
    expect(after.refs.stashes[0].message).toContain('Solo cobros')
    expect((await f.read({kind:'stash',sha,index})).files.map(x=>x.path).sort()).toEqual([main,extra].sort())
    expect(git(repo,['diff','--name-only','HEAD',sha+'^2']).trim()).toBe(main)
    expect(git(repo,['show',sha+'^2:'+main])).toBe('preparado\n')
    expect(git(repo,['show',sha+':'+main])).toBe('editado\n')
    expect(git(repo,['ls-tree','-r','--name-only',sha+'^3']).trim()).toBe(extra)
    expect(git(repo,['show',sha+'^3:'+extra])).toBe('nuevo\n')
    expect(readFileSync(join(repo,main),'utf8')).toBe('uno\ndos\ntres\n')
    expect(existsSync(join(repo,extra))).toBe(false)
    expect(git(repo,['show',':'+other])).toBe('no compartir\n')
    expect(readFileSync(join(repo,other),'utf8')).toBe('dejar aquí\n')
    expect(readFileSync(join(repo,'pendiente'),'utf8')).toBe('pendiente\n')
    // The existing staged control prevents --index. Plain application
    // must not drop the only copy of the earlier staged version.
    const pop:Action={kind:'applyStash',pop:true,restoreIndex:true,sha,index}
    expect(await f.act(pop,after.stamp)).toMatchObject({status:'done',code:'STASH_KEPT'})
    expect(readFileSync(join(repo,main),'utf8')).toBe('editado\n')
    expect(readFileSync(join(repo,extra),'utf8')).toBe('nuevo\n')
    expect(git(repo,['show',':'+other])).toBe('no compartir\n')
    expect(git(repo,['rev-parse','refs/stash']).trim()).toBe(sha)
  })

  it('round-trips an edited rename, staged deletion and literal names with the original index',async()=>{
    const f=await fixture(), repo=f.repo
    const literal='a[1].txt'
    for (const name of ['old','remove',literal,'a1.txt']) write(repo,name,'original\n')
    commitAll(repo,'Punto de partida')
    git(repo,['mv','old','new'])
    git(repo,['rm','remove'])
    write(repo,'new','original\neditado\n')
    write(repo,literal,'uno\n')
    write(repo,'a1.txt','fuera\n')
    const indexTree=git(repo,['write-tree'])
    const before=git(repo,['status','--porcelain'])
    const w=await f.read({kind:'workspace'})
    const action:Action={kind:'stash',paths:['new','remove',literal],untracked:true,keepIndex:false,staged:false}
    expect(await f.act(action,w.stamp)).toMatchObject({status:'done',message:'Changes stashed.'})
    expect(git(repo,['status','--porcelain']).trim()).toBe('M a1.txt')
    expect(readFileSync(join(repo,'old'),'utf8')).toBe('original\n')
    expect(readFileSync(join(repo,'remove'),'utf8')).toBe('original\n')
    const after=await f.read({kind:'workspace'})
    const {sha,index}=after.refs.stashes[0]
    expect(await f.act({kind:'applyStash',index,sha,restoreIndex:true,pop:true},after.stamp)).toMatchObject({status:'done'})
    expect(git(repo,['status','--porcelain'])).toBe(before)
    expect(git(repo,['write-tree'])).toBe(indexTree)
    expect(readFileSync(join(repo,'new'),'utf8')).toBe('original\neditado\n')
    expect(readFileSync(join(repo,literal),'utf8')).toBe('uno\n')
    expect(git(repo,['stash','list'])).toBe('')
  })

  it.each([false,true])('retains the new work when a Mac edit races the selection, after store = %s',async afterStore=>{
    const f=await fixture()
    write(f.repo,'lib/main.ts','antes\n')
    const original=f.backend.stashSelection
    vi.spyOn(f.backend,'stashSelection').mockImplementation((repo,opts)=>original(repo,{...opts,verify:async stored=>{
      if (stored===afterStore) write(repo,'lib/main.ts','desde el Mac\n')
      return opts.verify(stored)
    }}))
    const action:Action={kind:'stash',paths:['lib/main.ts'],staged:false,keepIndex:false,untracked:true}
    const result=await f.act(action,(await f.read({kind:'workspace'})).stamp)
    expect(result).toMatchObject(afterStore?{status:'done',code:'STASH_KEPT'}:{status:'failed',code:'STALE'})
    expect(readFileSync(join(f.repo,'lib/main.ts'),'utf8')).toBe('desde el Mac\n')
    if (afterStore) expect(git(f.repo,['show','stash@{0}:lib/main.ts'])).toBe('antes\n')
    else expect(git(f.repo,['stash','list'])).toBe('')
  })

  it('leaves untracked contents alone when another path blocks a stash apply',async()=>{
    const f=await fixture(), repo=f.repo
    write(repo,'lib/main.ts','guardado')
    write(repo,'extra','nuevo en stash')
    git(repo,['stash','push','-u','-m','Revisar'])
    const w=await f.read({kind:'workspace'})
    const {sha,index}=w.refs.stashes[0]
    const apply:Action={kind:'applyStash',index,sha,pop:true,restoreIndex:true}
    write(repo,'lib/main.ts','editado')
    expect(await f.act(apply,(await f.read({kind:'workspace'})).stamp)).toMatchObject({status:'failed',code:'DIRTY_WORKTREE'})
    expect(existsSync(join(repo,'extra'))).toBe(false)
    git(repo,['restore','lib/main.ts'])
    write(repo,'extra','nuevo en el Mac')
    expect(await f.act(apply,(await f.read({kind:'workspace'})).stamp)).toMatchObject({status:'failed',code:'DIRTY_WORKTREE'})
    expect(readFileSync(join(repo,'lib/main.ts'),'utf8')).toBe('uno\ndos\ntres\n')
    expect(readFileSync(join(repo,'extra'),'utf8')).toBe('nuevo en el Mac')
    expect(git(repo,['rev-parse','refs/stash']).trim()).toBe(sha)
  })

  it('does not pop a stash with the Git permission alone, or apply a missing object by its old position',async()=>{
    const f=await fixture(['status','git'])
    write(f.repo,'test','one')
    git(f.repo,['stash','push','-u'])
    const w=await f.read({kind:'workspace'})
    const {sha,index}=w.refs.stashes[0]
    const action:Action={kind:'applyStash',index,sha,pop:true,restoreIndex:false}
    expect((await f.raw('act',{project:f.project,id:randomUUID(),stamp:w.stamp,action})).status).toBe(403)
    git(f.repo,['stash','drop'])
    write(f.repo,'test','two')
    git(f.repo,['stash','push','-u'])
    expect(await f.act({...action,pop:false},w.stashStamp)).toMatchObject({status:'failed',code:'STALE'})
    expect(existsSync(join(f.repo,'test'))).toBe(false)
  })

  it('checks out the exact reviewed remote despite a shadowing name, and never substitutes an existing local branch',async()=>{
    const f=await fixture(), origin=tempDir()
    git(origin,['init','-q','--bare','--template=','-b','main'])
    git(f.repo,['remote','add','origin',origin])
    git(f.repo,['push','-q','origin','main:tema'])
    git(f.repo,['fetch','origin'])
    write(f.repo,'cambio','distinto')
    const local=commitAll(f.repo,'Diferente en el Mac')
    git(f.repo,['branch','origin/tema',local])
    const remote:Action={kind:'checkout',branch:'tema',remote:'origin',expected:f.base}
    const act=async(action:Action)=>f.act(action,(await f.read({kind:'workspace'})).stamp)
    expect(await act({...remote,expected:local})).toMatchObject({status:'failed',code:'STALE'})
    expect(await act(remote)).toMatchObject({status:'done',sha:f.base})
    let w=await f.read({kind:'workspace'})
    expect(w.head).toMatchObject({branch:'tema',sha:f.base})
    expect(w.refs.branches.find(b=>b.isHead)?.upstream).toBe('origin/tema')
    expect(await act({kind:'checkout',branch:'main',expected:local})).toMatchObject({status:'done'})
    git(f.repo,['branch','-f','tema',local])
    expect(await act(remote)).toMatchObject({status:'failed',code:'LOCAL_EXISTS'})
    w=await f.read({kind:'workspace'})
    expect(w.head).toMatchObject({branch:'main',sha:local})
    expect(await act({kind:'checkout',branch:'origin/tema',expected:local})).toMatchObject({status:'done',sha:local})
    expect((await f.read({kind:'workspace'})).head).toMatchObject({branch:'origin/tema',sha:local})
    expect(await act({kind:'detach',sha:f.base})).toMatchObject({status:'done'})
    expect((await f.read({kind:'workspace'})).head).toMatchObject({branch:null,sha:f.base,detached:true})
  })

  it('counts only commits lost after moving to the reviewed destination',async()=>{
    const f=await fixture()
    git(f.repo,['checkout','-b','fix'])
    write(f.repo,'a','primero')
    const one=commitAll(f.repo,'Primero')
    write(f.repo,'b','segundo')
    const two=commitAll(f.repo,'Segundo')
    git(f.repo,['checkout','main'])
    expect(await f.read({kind:'own',branch:'fix'})).toBe(2)
    expect(await f.read({kind:'own',branch:'fix',to:one})).toBe(1)
    expect(await f.read({kind:'own',branch:'fix',to:two})).toBe(0)
    expect(await f.read({kind:'own',branch:'fix',to:f.base})).toBe(2)
  })

  it('scopes stash identity and does not lose unrelated work while renaming and moving branches', async () => {
    const f = await fixture()
    const act = async (value:Action)=> f.act(value,(await f.read({kind:'workspace'})).stamp)
    write(f.repo,'lib/main.ts','primer cambio\n')
    expect(await act({kind:'stash',untracked:true,keepIndex:false,staged:false,message:'Desde el teléfono'})).toMatchObject({status:'done'})
    const first = (await f.read({kind:'workspace'})).refs.stashes[0]
    write(f.repo,'lib/main.ts','segundo cambio\n')
    git(f.repo,['stash','push','-m','En el Mac'])
    expect((await f.read({kind:'stash',index:first.index,sha:first.sha})).files[0].path).toBe('lib/main.ts')
    expect(await act({kind:'applyStash',index:first.index,sha:first.sha,pop:true,restoreIndex:false})).toMatchObject({status:'done'})
    expect(readFileSync(join(f.repo,'lib/main.ts'),'utf8')).toBe('primer cambio\n')
    expect((await f.read({kind:'workspace'})).refs.stashes[0].message).toContain('En el Mac')
    expect(await act({kind:'branch',name:'pre',checkout:false})).toMatchObject({status:'done'})
    expect(await act({kind:'rename',branch:'pre',name:'qa'})).toMatchObject({status:'done'})
    expect(await act({kind:'keep',branch:'release/*',keep:true})).toMatchObject({status:'done'})
    const live = await f.read({kind:'workspace'})
    expect(live.keptBranches).toContain('release/*')
    expect(live.refs.branches.some(r=>r.name==='qa')).toBe(true)
  },30_000)
})

describe('Moving through history from a mobile device', () => {
  it('pins the rewrite preview and amend to the refs the phone saw, including an advanced remote',async()=>{
    const f=await fixture()
    const old=await f.read({kind:'workspace'})
    git(f.repo,['checkout','-b','other'])
    git(f.repo,['commit','--allow-empty','-qm','From the Mac'])
    git(f.repo,['update-ref','refs/remotes/origin/other','HEAD'])
    git(f.repo,['checkout','main'])
    const w=await f.read({kind:'workspace'})
    expect(w.stagedStamp).toBe(old.stagedStamp)
    expect(w.history).not.toBe(old.history)
    const info=await f.read({kind:'reword',sha:f.base,history:w.history})
    expect(info.remoteBranches).toContain('origin/other')
    expect(info.localBranches).toContain('other')
    const moved=await f.raw('read',{project:f.project,query:{kind:'reword',sha:f.base,history:old.history}})
    expect(moved.status).toBe(409)
    const amend={kind:'commit',amend:true,message:'Ajuste'} as const
    for (const stamp of [old.stamp,old.stagedStamp]) expect(await f.act(amend,stamp)).toMatchObject({status:'failed',code:'STALE'})
    expect(git(f.repo,['rev-parse','HEAD']).trim()).toBe(f.base)
  },20_000)

  it('never applies an older message to a branch a hook switched to at the same commit',async()=>{
    const f=await fixture()
    git(f.repo,['branch','alternate'])
    const hooks=join(f.repo,'.git/hooks')
    mkdirSync(hooks,{recursive:true})
    writeFileSync(join(hooks,'commit-msg'),'#!/bin/sh\ngit symbolic-ref HEAD refs/heads/alternate\n',{mode:0o755})
    await f.backend.trustRepo(f.repo)
    const w=await f.read({kind:'workspace'})
    const result=await f.act({kind:'reword',sha:f.base,message:'For main only'},w.stamp)
    expect(result).toMatchObject({status:'failed',code:'STALE'})
    for (const branch of ['alternate','main']) expect(git(f.repo,['rev-parse',branch]).trim()).toBe(f.base)
  },20_000)

  it('uses the confirmed selection order for independent commits, then reports both rewritten IDs', async () => {
    const f = await fixture()
    git(f.repo,['checkout','-b','other'])
    write(f.repo,'one','first')
    const one = commitAll(f.repo,'One')
    write(f.repo,'two','second')
    const two = commitAll(f.repo,'Two')
    git(f.repo,['checkout','main'])
    const w=await f.read({kind:'workspace'})
    const changes=await f.act({kind:'cherryPick',shas:[two,one],noCommit:false},w.stamp)
    expect(changes.status).toBe('done')
    expect(git(f.repo,['log','--format=%s','-2']).trim()).toBe('One\nTwo')
    const after=await f.read({kind:'workspace'})
    const parent=git(f.repo,['rev-parse','HEAD^']).trim()
    const result=await f.act({kind:'reword',sha:parent,message:'Nuevo título'},after.stamp)
    expect(result).toMatchObject({status:'done',previous:after.head.sha,branch:'main',indexStamp:after.indexStamp,
      sha:git(f.repo,['rev-parse','HEAD^']).trim(),head:git(f.repo,['rev-parse','HEAD']).trim()})
    expect(git(f.repo,['log','--format=%s','-2']).trim()).toBe('One\nNuevo título')
  },30_000)

  it('keeps the complete interactive plan, including reword and fixup, and never accepts a missing entry', async () => {
    const f=await fixture()
    write(f.repo,'alpha','a')
    const first=commitAll(f.repo,'Alpha')
    write(f.repo,'beta','b')
    const second=commitAll(f.repo,'Beta')
    const todo=await f.read({kind:'todo',base:f.base})
    expect(todo.commits.map(c=>c.sha)).toEqual([first,second])
    const w=await f.read({kind:'workspace'})
    const plan:Extract<Action,{kind:'interactive'}>={kind:'interactive',base:f.base,plan:todo.version,flatten:false,todo:[{action:'reword',sha:first,message:'Ambos'}]}
    expect(await f.act(plan,w.stamp)).toMatchObject({status:'failed',code:'STALE'})
    plan.todo.push({action:'fixup',sha:second})
    expect(await f.act(plan,w.stamp)).toMatchObject({status:'done'})
    expect(git(f.repo,['log','--format=%s','-2']).trim()).toBe('Ambos\nBase')
    expect(git(f.repo,['show','HEAD:beta'])).toBe('b')
  },30_000)
})

describe('Mobile reviews through the Mac', () => {
  it('durably records explicit checks for missing or damaged receipts and prevents delayed retries',async()=>{
    const f=await fixture()
    for (const damaged of [false,true]) {
      const id=randomUUID()
      const lookup={project:f.project,id}
      const payload={...lookup,action:{kind:'newFile',path:'should-not-exist',folder:false}}
      const path=join(f.dataDir,'mobile','receipts',f.device+'.'+id+'.json')
      if (damaged) {
        writeFileSync(path,'{"corrupt":')
        expect((await f.raw('act',payload)).body).toMatchObject({code:'RECEIPT'})
      }
      expect(await f.send('result',lookup)).toMatchObject({status:'unknown'})
      const check=await f.send('checked',{...lookup,outcome:'none'})
      expect(check).toMatchObject({id,status:'failed',code:'CHECKED'})
      expect(JSON.parse(readFileSync(path,'utf8')).value).toEqual(check)
      expect(await f.send('checked',{...lookup,outcome:'done'})).toEqual(check)
      expect(await f.send('result',lookup)).toEqual(check)
      expect((await f.raw('act',payload)).status).toBe(409)
      expect(existsSync(join(f.repo,'should-not-exist'))).toBe(false)
    }
  })

  async function reviewFixture() {
    const f=await fixture()
    write(f.repo,'src/receipts.ts','export const receipt = true\n')
    const head=commitAll(f.repo,'Show receipts')
    const {pr,repo,review}=hosting(head,f.base)
    f.backend.getPullRequests=async()=>repo
    f.backend.getPullReview=async()=>review
    f.backend.preparePullReview=async()=>({base:f.base,head,since:null,sinceState:'none',sinceCommits:0,onlyMerges:false})
    f.backend.getPullRequestMergeChecks=async()=>({blocked:false,conflicts:false,reasons:[]})
    const dest={number:84,provider:repo.provider,remote:repo.remote,host:repo.host,owner:repo.owner,repo:repo.name,viewer:repo.viewer,
      headRef:pr.headRef,headFork:pr.headFork,base:pr.baseRef,baseSha:f.base,head}
    const comment={id:randomUUID(),baseRef:dest.base,baseSha:f.base,from:f.base,path:'src/receipts.ts',side:'RIGHT' as const,line:1,body:'Add a test',commit:head}
    const request:Extract<Action,{kind:'review'}>={kind:'review',...dest,action:{kind:'submit',commit:head,event:'comment',body:'Looks good',comments:[comment]}}
    return {f,request,comment,dest,pr,repo,review,head}
  }
  it('pins a pull branch without ever advancing the checked-out fork during preview',async()=>{
    const {f,pr,dest,head}=await reviewFixture()
    const desktop=vi.spyOn(f.backend,'pullRequestBranch').mockRejectedValue(new Error('desktop checkout'))
    const cmd:Action={kind:'pullBranch',...dest,worktree:false}
    git(f.repo,['remote','add',dest.remote,tempDir()])
    pr.headFork='external/api'
    git(f.repo,['checkout','-b','pr/84',f.base])
    write(f.repo,'lib/main.ts','conservar\n')
    expect(await f.act(cmd)).toMatchObject({status:'failed',code:'STALE'})
    const external={...cmd,headFork:pr.headFork}
    expect(await f.act(external)).toMatchObject({status:'failed',code:'LOCAL_BRANCH'})
    const tree=await f.act({...external,worktree:true})
    expect(tree).toMatchObject({status:'done',sha:head})
    expect(tree.branch).toBeUndefined()
    expect(git(f.repo,['rev-parse','HEAD']).trim()).toBe(f.base)
    expect(readFileSync(join(f.repo,'lib/main.ts'),'utf8')).toBe('conservar\n')
    pr.headFork=null
    const local=await f.act(cmd)
    expect(local).toMatchObject({status:'done',sha:head,branch:pr.headRef})
    expect(git(f.repo,['rev-parse',pr.headRef]).trim()).toBe(head)
    expect(git(f.repo,['config','--get','branch.'+pr.headRef+'.remote']).trim()).toBe(dest.remote)
    expect(git(f.repo,['config','--get','branch.'+pr.headRef+'.merge']).trim()).toBe('refs/heads/'+pr.headRef)
    expect(git(f.repo,['rev-parse','HEAD']).trim()).toBe(f.base)
    expect(await f.act({...cmd,worktree:true})).toMatchObject({status:'done',branch:pr.headRef,sha:head})
    expect(desktop).not.toHaveBeenCalled()
    desktop.mockRestore()
  },30_000)

  it('creates a pull only for the two reviewed tips and refuses a late change of base, owner or account',async()=>{
    const {f,pr,repo,head}=await reviewFixture()
    const remote=tempDir()
    git(remote,['init','--bare','--template=','-b','main'])
    git(f.repo,['remote','add',repo.remote,remote])
    git(f.repo,['checkout','-b','feature/mobile'])
    git(f.repo,['push',repo.remote,f.base+':refs/heads/main','feature/mobile'])
    const make=vi.fn(async()=>({...pr,number:105,headRef:'feature/mobile'}))
    f.backend.createPullRequest=make
    const cmd:Extract<Action,{kind:'createPull'}>={kind:'createPull',remote:repo.remote,viewer:repo.viewer,
      owner:repo.owner,repo:repo.name,host:repo.host,provider:repo.provider,
      expected:head,head:'feature/mobile',base:'main',baseSha:f.base,title:'Mobile review',body:'Changes',draft:false}
    const w=await f.read({kind:'workspace'})
    const create=(overrides:Partial<typeof cmd>={},id=randomUUID())=>f.act({...cmd,...overrides},w.remoteStamp,id)
    expect(await create({baseSha:head})).toMatchObject({status:'failed',code:'STALE'})
    expect(await create({expected:f.base})).toMatchObject({status:'failed',code:'PUSH_FIRST'})
    git(remote,['update-ref','refs/heads/main',head])
    expect(await create()).toMatchObject({status:'failed',code:'STALE'})
    git(remote,['update-ref','refs/heads/main',f.base])
    git(remote,['update-ref','refs/heads/feature/mobile',f.base])
    expect(await create()).toMatchObject({status:'failed',code:'STALE'})
    git(remote,['update-ref','refs/heads/feature/mobile',head])
    for (const change of [{owner:'New'},{viewer:'else'},{pulls:[{...pr,headRef:cmd.head}]}]) {
      let n=0
      f.backend.getPullRequests=async()=> ++n===1?repo:{...repo,...change}
      expect(await create()).toMatchObject({status:'failed',code:'pulls' in change?'DUPLICATE':'STALE'})
    }
    expect(make).not.toHaveBeenCalled()
    f.backend.getPullRequests=async()=>repo
    const id=randomUUID()
    const created=await create({},id)
    expect(created).toMatchObject({status:'done',number:105})
    expect(await create({},id)).toEqual(created)
    expect(make).toHaveBeenCalledOnce()
    make.mockRejectedValueOnce(new AdarError({code:'INVALID_ARGUMENT',message:'provider refusal'}))
    expect(await create()).toMatchObject({status:'failed',code:'INVALID_ARGUMENT'})
    make.mockRejectedValueOnce(new AdarError({code:'NETWORK',message:'response lost'}))
    expect(await create()).toMatchObject({status:'unknown'})
    expect(await create({draft:true})).toMatchObject({status:'done',code:'NOT_DRAFT',number:105})
  },30_000)

  it('distinguishes a clear refusal from an asynchronous merge or lost response',async()=>{
    const {f,dest}=await reviewFixture()
    const merge=vi.fn(async()=>{})
    f.backend.mergePullRequest=merge
    const cmd:Action={kind:'mergePull',...dest,method:'squash'}
    merge.mockRejectedValueOnce(new AdarError({code:'INVALID_ARGUMENT',message:'method rejected'}))
    expect(await f.act(cmd)).toMatchObject({status:'failed',code:'INVALID_ARGUMENT'})
    merge.mockRejectedValueOnce(new AdarError({code:'NETWORK',message:'timed out'}))
    expect(await f.act(cmd)).toMatchObject({status:'unknown',number:84})
    const id=randomUUID()
    const value=await f.act(cmd,undefined,id)
    expect(value).toMatchObject({status:'unknown',code:'PENDING_MERGE',number:84})
    expect(await f.act(cmd,undefined,id)).toEqual(value)
    expect(merge).toHaveBeenCalledTimes(3)
  },30_000)

  it('rechecks the destination and current thread before publishing a reply or changing its state',async()=>{
    const {f,request,repo,review}=await reviewFixture()
    const publish=vi.fn(async()=>{})
    f.backend.pullReviewAction=publish
    const reply:Action={...request,action:{kind:'reply',threadId:'one',commentId:100,body:'Sí'}}
    const resolve:Action={...request,action:{kind:'resolve',threadId:'one',resolved:true}}
    let n=0
    f.backend.getPullRequests=async()=> ++n===1?repo:{...repo,viewer:'else'}
    expect(await f.act(reply)).toMatchObject({status:'failed',code:'STALE'})
    f.backend.getPullRequests=async()=>repo
    n=0
    f.backend.getPullReview=async()=> ++n===1?review:{...review,threads:[]}
    expect(await f.act(reply)).toMatchObject({status:'failed',code:'STALE'})
    n=0
    f.backend.getPullReview=async()=> ++n===1?review:{...review,threads:review.threads.map(t=>({...t,resolved:true}))}
    expect(await f.act(resolve)).toMatchObject({status:'failed',code:'STALE'})
    expect(publish).not.toHaveBeenCalled()
    f.backend.getPullReview=async()=>review
    const id=randomUUID()
    expect(await f.act(reply,undefined,id)).toMatchObject({status:'done'})
    expect(await f.act(reply,undefined,id)).toMatchObject({status:'done'})
    expect(publish).toHaveBeenCalledOnce()
  },30_000)

  it('pins each draft before stripping mobile metadata and never posts an old line or account',async()=>{
    const {f,request,comment,review,pr,repo}=await reviewFixture()
    const publish=vi.fn(async()=>{})
    f.backend.pullReviewAction=publish
    const list=await f.read({kind:'pulls'})
    expect(list?.pulls[0].marks?.followParticipated).toBe(true)
    const details=await f.read({kind:'review',number:84})
    expect(details.viewer).toBe(repo.viewer)
    for (const change of [{host:'other.example.org'},{viewer:'else'},{repo:'different'},{owner:'other'},{base:'other'},{remote:'new'}])
      expect(await f.act({...request,...change})).toMatchObject({status:'failed',code:'STALE'})
    const tip=comment.commit
    comment.commit=f.base
    expect(await f.act(request)).toMatchObject({status:'failed',code:'STALE'})
    comment.commit=tip
    review.pendingOnService={id:'pending',comments:1}
    expect(await f.act(request)).toMatchObject({status:'failed',code:'PENDING_REVIEW'})
    review.pendingOnService=null
    pr.viewerIsAuthor=true
    expect(await f.act({...request,action:{kind:'submit',commit:tip,event:'approve',body:'',comments:[]}}))
      .toMatchObject({status:'failed',code:'FORBIDDEN'})
    expect(publish).not.toHaveBeenCalled()
    const id=randomUUID()
    expect(await f.act(request,undefined,id)).toMatchObject({status:'done'})
    expect(await f.act(request,undefined,id)).toMatchObject({status:'done'})
    expect(publish).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenCalledWith(f.repo,84,{kind:'submit',event:'comment',commit:tip,body:'Looks good',
      comments:[{path:'src/receipts.ts',side:'RIGHT',line:1,body:'Add a test'}]})
  },30_000)

  it('avoids repeat submission after provider timeouts and rejects a moved or blocked merge',async()=>{
    const {f,request,dest,pr,review}=await reviewFixture()
    const publish=vi.fn(async()=>{throw new Error('test communication error')})
    f.backend.pullReviewAction=publish
    const id=randomUUID()
    expect(await f.act(request,undefined,id)).toMatchObject({status:'unknown'})
    expect(await f.act(request,undefined,id)).toMatchObject({status:'unknown'})
    expect(publish).toHaveBeenCalledTimes(1)
    const merge=vi.fn(async()=>{pr.state='merged'})
    f.backend.mergePullRequest=merge
    const cmd:Action={kind:'mergePull',...dest,method:'squash'}
    pr.mergeBlocked=true
    expect(await f.act(cmd)).toMatchObject({status:'failed',code:'BLOCKED'})
    pr.mergeBlocked=false
    review.headSha=f.base
    expect(await f.act(cmd)).toMatchObject({status:'failed',code:'STALE'})
    review.headSha=dest.head
    expect(merge).not.toHaveBeenCalled()
    expect(await f.act(cmd)).toMatchObject({status:'done'})
    expect(merge).toHaveBeenCalledOnce()
  },30_000)

  it('treats a late provider rejection as ambiguous and retains the receipt across permission changes',async()=>{
    const {f,request}=await reviewFixture()
    const id=randomUUID()
    const lookup={id,project:f.project}
    let resume!:()=>void
    const publish=vi.fn(async()=>{
      await new Promise<void>(r=>{resume=r})
      throw new AdarError({code:'INVALID_ARGUMENT',message:'provider rejected a later comment'})
    })
    f.backend.pullReviewAction=publish
    expect(await f.send('act',{...lookup,action:request})).toMatchObject({status:'running'})
    expect(await waitFor(()=>!!resume)).toBe(true)
    expect(await f.send('checked',{...lookup,outcome:'none'})).toMatchObject({status:'running'})
    const change=(grants:Grant[])=>f.mobile.admin({action:'change',device:f.device,access:[{project:f.project,grants}]})
    await change(['status'])
    resume()
    expect((await f.raw('result',lookup)).status).toBe(403)
    expect((await f.raw('checked',{...lookup,outcome:'none'})).status).toBe(403)
    await change(['status','files','publish'])
    expect(await f.finish(id)).toMatchObject({status:'unknown',number:84})
    const recorded=await f.send('checked',{...lookup,outcome:'partial'})
    expect(recorded).toMatchObject({status:'done',code:'PARTIAL'})
    expect(await f.act(request,undefined,id)).toEqual(recorded)
    expect(publish).toHaveBeenCalledOnce()
  },30_000)

  it('checks the base, exact file pair, context and live account before a provider write',async()=>{
    const {f,request,comment,head,repo,pr,review}=await reviewFixture()
    const publish=vi.fn(async()=>{})
    f.backend.pullReviewAction=publish
    const run=(changes:object)=>f.act({...request,action:{kind:'submit',commit:head,event:'comment',body:'',
      comments:[{...comment,...changes}]}})
    for (const changes of [{baseRef:'other'},{baseSha:head},{from:head},{line:102},{oldPath:'different'},{quote:['unrelated']}]) {
      expect(await run(changes)).toMatchObject({status:'failed',code:'STALE'})
    }
    pr.baseRef='next'
    expect(await f.act(request)).toMatchObject({status:'failed',code:'STALE'})
    pr.baseRef=comment.baseRef
    review.baseSha=head
    expect(await f.act(request)).toMatchObject({status:'failed',code:'STALE'})
    review.baseSha=f.base
    let reads=0
    f.backend.getPullRequests=async()=> ++reads===1?repo:{...repo,viewer:'unrelated'}
    expect(await f.act(request)).toMatchObject({status:'failed',code:'STALE'})
    expect(publish).not.toHaveBeenCalled()
  },30_000)
})

describe('Mobile worktrees',()=>{
  // Git prints worktree paths with / on every OS, including Git for Windows.
  const porcelainPath = (path: string) => path.split(sep).join('/')

  async function linked(detached=false) {
    const f=await fixture()
    const target=join(tempDir(),'otra')
    git(f.repo,['worktree','add',...(detached?['--detach']:['-b','testing']),target,f.base])
    const other=f.mobile.catalog.admit(await f.backend.openRepo(target))!
    const grant=(rights:Grant[]=grants.slice())=>f.mobile.pairing.change(f.device,[
      {project:f.project,grants:grants.slice()},{project:other.id,grants:rights}
    ])
    const row=async()=>(await f.read({kind:'worktrees'})).find(t=>t.project===other.id)!
    const apply=async(action:Action)=>f.act(action,(await f.read({kind:'workspace'})).stamp)
    const remove=(review:string)=>apply({kind:'removeWorktree',project:other.id,sha:f.base,review})
    // Simulate an external move. Windows may briefly keep a watcher handle
    // after closeRepo. Keep the mobile grant and the Git record intact.
    const moveAway=async(path:string,destination:string)=>{
      await f.backend.closeRepo(path)
      await vi.waitFor(()=>renameSync(path,destination),{timeout:5000})
    }
    return {...f,target,other,grant,row,apply,remove,moveAway}
  }

  async function finished() {
    const f=await linked()
    f.grant()
    const {pr,repo}=hosting(f.base,f.base)
    pr.state='merged'
    pr.headRef='testing'
    f.backend.getPullRequests=async()=>repo
    const finish={branch:pr.headRef,number:pr.number,base:pr.baseRef,provider:repo.provider,remote:repo.remote,
      viewer:repo.viewer,host:repo.host,owner:repo.owner,repo:repo.name}
    const action={kind:'removeWorktree' as const,project:f.other.id,sha:f.base,review:(await f.row()).review,finish}
    const branch=()=>git(f.repo,['branch','--list','--format=%(objectname)','testing']).trim()
    return {...f,pr,repoInfo:repo,action,branch}
  }

  it('finishes a merged worktree with one receipt for both local changes',async()=>{
    const f=await finished()
    expect(await f.apply(f.action)).toMatchObject({status:'done',message:'Worktree removed and local branch deleted.'})
    expect(existsSync(f.target)).toBe(false)
    expect(f.branch()).toBe('')
    expect(git(f.repo,['rev-parse','HEAD']).trim()).toBe(f.base)
  })

  it('checks the worktree, provider identity, exact merged tip, branch and keep rules before removing anything',async()=>{
    const f=await finished()
    const refuse=async(finish=f.action.finish)=>{
      expect(await f.apply({...f.action,finish})).toMatchObject({status:'failed',code:'STALE'})
      expect(existsSync(f.target)).toBe(true)
      expect(f.branch()).toBe(f.base)
    }
    await refuse({...f.action.finish,branch:'main'})
    await refuse({...f.action.finish,viewer:'unrelated'})
    await refuse({...f.action.finish,number:17})
    await refuse({...f.action.finish,base:'unrelated'})
    f.pr.state='open'
    await refuse()
    f.pr.state='merged'
    f.pr.headSha=f.base.slice(0,8)
    await refuse()
    f.pr.headSha=f.base
    git(f.repo,['config','adar.keepBranch','tes*'])
    await refuse()
  },30_000)

  it('reports a partial finish and preserves a branch advanced immediately after worktree removal',async()=>{
    const f=await finished()
    const original=f.backend.checkedWorktrees
    let updated=''
    f.backend.checkedWorktrees=guard=>{
      const ops=original(guard)
      return {...ops,async removeWorktree(...args) {
        await ops.removeWorktree(...args)
        const tree=git(f.repo,['rev-parse','HEAD^{tree}']).trim()
        updated=git(f.repo,['commit-tree',tree,'-p',f.base,'-m','advanced on the Mac']).trim()
        git(f.repo,['update-ref','refs/heads/testing',updated,f.base])
      }}
    }
    expect(await f.apply(f.action)).toMatchObject({status:'done',code:'PARTIAL'})
    expect(existsSync(f.target)).toBe(false)
    expect(updated).not.toBe(f.base)
    expect(f.branch()).toBe(updated)
  })

  it('only reads authorized worktrees and cannot inherit an old grant by replacing a folder',async()=>{
    const f=await linked()
    expect(await f.row()).toBeUndefined()
    f.grant(['status'])
    expect(await f.row()).toMatchObject({name:'otra',branch:'testing',changes:0,ignored:0})
    const before=await f.row()
    expect(await f.remove(before.review)).toMatchObject({status:'failed',code:'FORBIDDEN'})
    f.grant()
    await f.moveAway(f.target,join(tempDir(),'old'))
    initTestRepo(f.target)
    write(f.target,'no-compartido.txt','unrelated')
    expect(await f.row()).toBeUndefined()
    const w=await f.read({kind:'workspace'})
    expect(w.refs.branches.find(b=>b.name==='testing')?.worktree).toBe('unshared')
    expect(await f.remove(before.review)).toMatchObject({status:'failed',code:'FORBIDDEN'})
    expect(readFileSync(join(f.target,'no-compartido.txt'),'utf8')).toBe('unrelated')
  })

  it('reviews ignored entries within the files grant and refuses changes, locked or open worktrees',async()=>{
    const f=await linked()
    f.grant()
    write(f.repo,'.git/info/exclude','.env\nlocal/\n')
    const before=await f.row()
    write(f.target,'.env','private')
    const now=await f.row()
    expect(now).toMatchObject({changes:0,ignored:1})
    expect(now.ignoredFiles).toEqual(['.env'])
    f.grant(['status','git','edit'])
    expect(JSON.stringify(await f.row())).not.toContain('.env')
    f.grant()
    expect(JSON.stringify(now)).not.toContain(f.target)
    expect(await f.remove(before.review)).toMatchObject({status:'failed',code:'STALE'})
    expect(readFileSync(join(f.target,'.env'),'utf8')).toBe('private')
    unlinkSync(join(f.target,'.env'))
    write(f.target,'tarea.txt','modificar')
    const dirty=await f.row()
    expect(dirty.changedFiles).toEqual(['tarea.txt'])
    expect(await f.remove(dirty.review)).toMatchObject({status:'failed',code:'STALE'})
    unlinkSync(join(f.target,'tarea.txt'))
    const lock=(locked:boolean,review:string)=>f.apply({kind:'lockWorktree',project:f.other.id,locked,review})
    expect(await lock(true,before.lockReview)).toMatchObject({status:'done'})
    const locked=await f.row()
    expect(locked.locked).toBe(true)
    expect(await lock(false,before.lockReview)).toMatchObject({status:'failed',code:'STALE'})
    expect(await f.remove(locked.review)).toMatchObject({status:'failed',code:'STALE'})
    expect(await lock(false,locked.lockReview)).toMatchObject({status:'done'})
    f.page.present=true
    f.page.edits=['dirty.txt']
    expect(await f.remove(before.review)).toMatchObject({status:'failed',code:'IN_USE'})
    f.page.edits=[]
    expect(await f.remove(before.review)).toMatchObject({status:'failed',code:'IN_USE'})
    f.page.open=false
    expect(await f.remove(before.review)).toMatchObject({status:'done'})
    expect(existsSync(f.target)).toBe(false)
    expect(git(f.repo,['rev-parse','testing']).trim()).toBe(f.base)
  },25_000)

  it('recounts detached commits when the last other reference disappears',async()=>{
    const f=await linked(true)
    f.grant()
    write(f.target,'unico','local')
    const sha=commitAll(f.target,'Solo aquí')
    git(f.repo,['branch','keep',sha])
    const before=await f.row()
    expect(before).toMatchObject({detached:true,own:0,sha})
    git(f.repo,['branch','-D','keep'])
    expect((await f.row()).own).toBe(1)
    expect(await f.apply({kind:'removeWorktree',project:f.other.id,sha,review:before.review})).toMatchObject({status:'failed',code:'STALE'})
    expect(existsSync(f.target)).toBe(true)
  })

  it('prunes exactly the missing and reviewed records and refuses a hidden missing sibling',async()=>{
    const f=await linked()
    f.grant()
    const hidden=join(tempDir(),'unshared')
    git(f.repo,['worktree','add','-b','private',hidden,f.base])
    const moved=join(tempDir(),'backup')
    await f.moveAway(f.target,join(tempDir(),'first'))
    renameSync(hidden,moved)
    const {project,sha,review,missing}=await f.row()
    expect(missing).toBe(true)
    const prune=()=>f.apply({kind:'pruneWorktrees',entries:[{project,sha,review}]})
    expect(await prune()).toMatchObject({status:'failed',code:'PRUNE_BLOCKED'})
    expect(git(f.repo,['worktree','list','--porcelain'])).toContain(porcelainPath(hidden))
    renameSync(moved,hidden)
    expect(await prune()).toMatchObject({status:'done'})
    expect(await f.row()).toBeUndefined()
    expect(git(f.repo,['worktree','list','--porcelain'])).toContain(porcelainPath(hidden))
  })

  it('does not prune records when the parent goes away or is replaced',async()=>{
    const f=await linked()
    f.grant()
    const parent=dirname(f.target)
    const backup=tempDir()
    await f.moveAway(f.target,join(backup,'child'))
    await vi.waitFor(()=>renameSync(parent,join(backup,'parent')),{timeout:5000})
    expect(existsSync(parent)).toBe(false)
    const {project,sha,review,prunable}=await f.row()
    expect(prunable).toBe(false)
    const prune=()=>f.apply({kind:'pruneWorktrees',entries:[{project,sha,review}]})
    expect(await prune()).toMatchObject({status:'failed',code:'PRUNE_BLOCKED'})
    mkdirSync(parent)
    expect(await prune()).toMatchObject({status:'failed',code:'PRUNE_BLOCKED'})
    expect(git(f.repo,['worktree','list','--porcelain'])).toContain(porcelainPath(f.target))
  })

  it('never counts another record being pruned as a surviving backup of a detached commit',async()=>{
    const f=await linked(true)
    write(f.target,'separado','QA')
    const sha=commitAll(f.target,'Visible solo en dos carpetas')
    const second=join(tempDir(),'segunda')
    git(f.repo,['worktree','add','--detach',second,sha])
    const two=f.mobile.catalog.admit(await f.backend.openRepo(second))!
    f.mobile.pairing.change(f.device,[f.project,f.other.id,two.id].map(project=>({project,grants:grants.slice()})))
    expect((await f.row()).own).toBe(0)
    await f.moveAway(f.target,join(tempDir(),'one'))
    await f.moveAway(second,join(tempDir(),'two'))
    const missing=(await f.read({kind:'worktrees'})).filter(t=>t.missing)
    expect(missing.map(t=>t.own)).toEqual([1,1])
    expect(missing.every(t=>t.prunable)).toBe(true)
  })

  it('does not remove an ignored nested worktree or a different project inside it',async()=>{
    const f=await linked()
    f.grant()
    write(f.repo,'.git/info/exclude','cache/\n')
    const dir=join(f.target,'cache','revision')
    git(f.repo,['worktree','add','--detach',dir,f.base])
    write(dir,'pendiente','conservar')
    const outer=await f.row()
    expect(outer).toMatchObject({nested:true,changes:0})
    expect(await f.remove(outer.review)).toMatchObject({status:'failed',code:'STALE'})
    await expect(f.backend.removeWorktree(f.repo,f.target)).rejects.toThrow(/contains another worktree/)
    expect(readFileSync(join(dir,'pendiente'),'utf8')).toBe('conservar')
    const plain=join(f.target,'cache','otra')
    initTestRepo(plain)
    f.mobile.catalog.admit(await f.backend.openRepo(plain))
    expect(f.mobile.catalog.containsProject(f.other)).toBe(true)
  })

  it('protects a clean worktree with a bisect in progress',async()=>{
    const f=await linked()
    f.grant()
    const before=await f.row()
    git(f.target,['bisect','start'])
    expect((await f.row()).changes).toBe(0)
    expect(await f.remove(before.review)).toMatchObject({status:'failed',code:'IN_PROGRESS'})
    expect(existsSync(f.target)).toBe(true)
    git(f.target,['bisect','reset'])
  })

  it.each(['permission','ignored'] as const)('checks a late %s change during the window inspection',async reason=>{
    const f=await linked()
    f.grant()
    write(f.repo,'.git/info/exclude','.env\n')
    const before=await f.row()
    const preview=f.mobile.tabs.preview.bind(f.mobile.tabs)
    vi.spyOn(f.mobile.tabs,'preview').mockImplementationOnce(async(d,folder)=>{
      const state=await preview(d,folder)
      if (reason==='permission') f.grant(['status'])
      else write(f.target,'.env','updated')
      return state
    })
    expect(await f.remove(before.review)).toMatchObject({status:'failed',code:reason==='permission'?'FORBIDDEN':'STALE'})
    expect(existsSync(f.target)).toBe(true)
  })

  it('lets an agent continue working while the mobile protects its worktree',async()=>{
    const f=await linked()
    f.grant(['status','git'])
    const before=await f.row()
    write(f.target,'cambio-local','pendiente')
    expect(await f.row()).toMatchObject({changes:1,changedFiles:[]})
    expect(await f.apply({kind:'lockWorktree',project:f.other.id,locked:true,review:before.lockReview})).toMatchObject({status:'done'})
    expect((await f.row()).locked).toBe(true)
  })

  it('creates inside the exact approved location with no inherited access to the child',async()=>{
    const f=await fixture()
    const dir=tempDir()
    const dest=f.mobile.catalog.admit(await f.backend.openFolder(dir))!
    f.mobile.pairing.change(f.device,[{project:f.project,grants:grants.slice()},{project:dest.id,grants:grants.slice()}])
    const w=await f.read({kind:'workspace'})
    const result=await f.act({kind:'addWorktree',location:dest.id,folder:'ventas',branch:'pagos',from:f.base,track:false},w.stamp)
    const child=f.mobile.catalog.byPath(join(dir,'ventas'))!
    expect(result).toMatchObject({status:'done',createdProject:child.id})
    expect(git(child.path,['branch','--show-current']).trim()).toBe('pagos')
    expect(await f.read({kind:'worktrees'})).toHaveLength(1)
    expect((await f.raw('read',{project:child.id,query:{kind:'workspace'}})).status).toBe(403)
  })
})

describe('Mobile submodules',()=>{
  function gitlink(repo:string,name:string,path:string,url:string,sha:string) {
    mkdirSync(join(repo,path),{recursive:true})
    git(repo,['config','-f','.gitmodules','submodule.'+name+'.path',path])
    git(repo,['config','-f','.gitmodules','submodule.'+name+'.url',url])
    git(repo,['add','.gitmodules'])
    git(repo,['update-index','--add','--cacheinfo','160000,'+sha+','+path])
    git(repo,['commit','-qm','Registrar '+name])
  }
  async function modules() {
    vi.stubEnv('GIT_ALLOW_PROTOCOL','file')
    const f=await fixture(), source=initTestRepo(), inner=initTestRepo()
    write(inner,'nested.txt','classic')
    const child=commitAll(inner,'Detalle')
    gitlink(source,'currency','moneda',inner,child)
    const sha=git(source,['rev-parse','HEAD']).trim()
    const first='lib/caja local', second='lib/pedidos'
    gitlink(f.repo,'cobros',first,source,sha)
    gitlink(f.repo,'ordenes',second,join(tempDir(),'ausente'),sha)
    return {...f,source,first,second,update:async (path?:string,recursive=false,id=randomUUID())=>{
      const w=await f.read({kind:'workspace'})
      return f.act({kind:'submodules',path,recursive},w.stamp,id)
    }}
  }

  it('updates just the chosen gitlink, honors recursion and does not expose nested repositories',async()=>{
    const f=await modules()
    expect(await f.update('lib')).toMatchObject({status:'failed',code:'STALE'})
    expect(await f.update(f.first)).toMatchObject({status:'done'})
    expect(existsSync(join(f.repo,f.first,'.gitmodules'))).toBe(true)
    const file=join(f.repo,f.first,'moneda','nested.txt')
    expect(existsSync(file)).toBe(false)
    expect(await f.update(f.first,true)).toMatchObject({status:'done'})
    expect(readFileSync(file,'utf8')).toBe('classic')
    expect(existsSync(join(f.repo,f.second,'.git'))).toBe(false)
    expect((await f.raw('read',{project:f.project,query:{kind:'text',path:f.first+'/moneda/nested.txt'}})).status).toBe(403)
  })

  it('identifies the failing relative folder in memory and preserves a partial success across retry',async()=>{
    const f=await modules(), id=randomUUID()
    const failed=await f.update(undefined,true,id)
    expect(failed).toMatchObject({status:'failed',code:'SUBMODULE',path:f.second,message:expect.stringMatching(/1 of 2/)})
    expect(JSON.stringify(failed)).not.toContain(f.repo)
    const saved=readFileSync(join(f.dataDir,'mobile','receipts',f.device+'.'+id+'.json'),'utf8')
    expect(saved).not.toContain(f.second)
    expect(saved).not.toContain(f.source)
    const first=join(f.repo,f.first,'moneda','nested.txt')
    expect(readFileSync(first,'utf8')).toBe('classic')
    const run=vi.spyOn(f.backend,'updateSubmodule')
    git(f.repo,['config','submodule.ordenes.url',f.source])
    expect(await f.update(f.second,true)).toMatchObject({status:'done'})
    expect(run.mock.calls.map(call=>call[1])).toEqual([f.second])
    expect(readFileSync(join(f.repo,f.second,'moneda','nested.txt'),'utf8')).toBe('classic')
  })

  it('continues past an unavailable submodule and reports each failed folder only to the live client',async()=>{
    const f=await modules(), id=randomUUID()
    const head=git(f.source,['rev-parse','HEAD']).trim()
    gitlink(f.repo,'good','lib/tercero',f.source,head)
    gitlink(f.repo,'bad','lib/ultimo',join(tempDir(),'ausente'),head)
    const failed=await f.update(undefined,false,id)
    expect(failed).toMatchObject({status:'failed',code:'SUBMODULE',path:f.second,message:expect.stringMatching(/2 of 4/),
      modules:[{path:f.second},{path:'lib/ultimo'}]})
    expect(existsSync(join(f.repo,'lib/tercero','.gitmodules'))).toBe(true)
    const file=readFileSync(join(f.dataDir,'mobile','receipts',f.device+'.'+id+'.json'),'utf8')
    for (const path of ['lib/ultimo',f.first,f.second,f.source]) expect(file).not.toContain(path)
  })

  it('allows the current submodule to finish and stops before starting the next one',async()=>{
    const f=await modules(), id=randomUUID()
    const update=f.backend.updateSubmodule
    const run=vi.spyOn(f.backend,'updateSubmodule').mockImplementation(async(...args)=>{
      await update(...args)
      const request=await f.send('cancel',{project:f.project,id})
      expect(request).toMatchObject({code:'CANCEL_REQUESTED'})
    })
    expect(await f.update(undefined,false,id)).toMatchObject({status:'failed',code:'CANCELLED',message:expect.stringMatching(/are kept/)})
    expect(run.mock.calls.map(args=>args[1])).toEqual([f.first])
    expect(existsSync(join(f.repo,f.first,'.gitmodules'))).toBe(true)
    expect(existsSync(join(f.repo,f.second,'.git'))).toBe(false)
  })

  it('uses the Mac override, hides credentials and requires a new review if the source changed',async()=>{
    const f=await modules()
    git(f.repo,['config','submodule.ordenes.url','https://qa:private@example.test/local.git?token=hidden'])
    const w=await f.read({kind:'workspace'})
    expect(w.refs.submodules.find(m=>m.path===f.second)?.url).toBe('https://example.test/local.git')
    expect(JSON.stringify(w)).not.toContain('private')
    expect(JSON.stringify(w)).not.toContain('hidden')
    git(f.repo,['config','submodule.ordenes.url',f.source])
    expect(await f.act({kind:'submodules',path:f.second,recursive:true},w.stamp)).toMatchObject({status:'failed',code:'STALE'})
    expect(existsSync(join(f.repo,f.second,'.git'))).toBe(false)
  })
})
