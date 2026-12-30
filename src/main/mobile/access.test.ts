import { randomBytes, X509Certificate } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { comparisonCode, comparisonText, endpoint, manualUrl, PAIR_MS, readRequest, actRequest } from '@shared/mobile'
import { cleanupTempDirs, tempDir } from '../git/read/__tests__/helpers'
import { allows, hash, Pairing } from './access'
import { nodesOf, privateAddress, tunnelAt } from './tailscale'
import {desktopIdentity,type IdentityError} from './identity'

const url = 'https://100.106.45.12:43871'
const key = randomBytes(32).toString('hex')
const proof = hash(key)
const header = 'Bearer ' + key
const data = { proof, kind: 'android' as const, name: 'Teléfono' }
const node=hash('mac'),peer=hash('mobile'),pin=hash('certificate')
afterAll(cleanupTempDirs)

it('accepts configured remote names with slash-separated segments without accepting paths or command transports',()=>{
  const valid=(remote:string)=>actRequest.safeParse({
    id:crypto.randomUUID(),project:'test',action:{kind:'fetch',remote,prune:false}
  }).success
  for (const name of ['equipo/qa','team/fork/preview.2','_backup-1']) expect(valid(name),name).toBe(true)
  for (const name of ['a//b','/a','a/../b','../b','a/.git','a/b.lock','a.lock/b','a/','-q','a/-q','https://server','a:b','a\\b','a b'])
    expect(valid(name),name).toBe(false)
})

describe('Tailscale-only access', () => {
  it('only accepts canonical, private Tailscale IPv4 endpoints and a live tunnel', () => {
    const ip='100.106.45.12'
    expect(manualUrl(ip).data).toBe(url)
    const Self={ID:'mac',TailscaleIPs:['fd7a::1',ip]}
    expect(privateAddress({ BackendState: 'Running', Self })).toBe(url)
    expect(()=>privateAddress({BackendState:'Running',Self:{...Self,Expired:true}})).toThrow()
    expect(() => privateAddress({ BackendState: 'Stopped',Self })).toThrow()
    const address={family:'IPv4',address:ip,internal:false} as import('node:os').NetworkInterfaceInfo
    expect(tunnelAt(ip,{en0:[address]})).toBe(false)
    expect(tunnelAt(ip,{utun3:[address]})).toBe(true)
    const nodes=nodesOf({Self,Peer:{a:{ID:'mobile',TailscaleIPs:['100.64.10.8']},b:{ID:'old',Expired:true,TailscaleIPs:['100.64.10.9']}}})
    expect([...nodes.values()]).toEqual([node,peer])
    for (const address of ['http://100.106.45.12:43871',url+'/api',url+'?x',url.replace('100.','login@100.'),
      'https://127.0.0.1:43871','https://a.b.ts.net:43871',url.replace(':43871',':443')]) {
      expect(endpoint.safeParse(address).success).toBe(false)
    }
    for (const address of ['100.63.255.255','100.128.0.0','100.64.01.1','100.64.0.256','100.64.0','100.64.0.1/','localhost','0.0.0.0','[::1]','192.168.10.1','100.64.0.1:80']) {
      expect(endpoint.safeParse('https://'+address+':43871').success).toBe(false)
    }
  })
  it.runIf(process.platform === 'darwin')('persists only the sealed identity, requires the Mac keyring and never silently replaces a linked certificate',()=>{
    const dir=tempDir(),ip='100.105.4.3'
    const box={available:()=>true,encrypt:(text:string)=>Buffer.from(text).reverse(),decrypt:(data:Buffer)=>data.reverse().toString()}
    expect(()=>desktopIdentity(dir,ip,undefined,false)).toThrow(/Keychain/)
    expect(()=>desktopIdentity(dir,ip,box,true)).toThrow(/missing/)
    const tls=desktopIdentity(dir,ip,box,false)
    const leaf = new X509Certificate(tls.cert)
    expect(leaf.ca).toBe(false)
    expect(leaf.checkIP(ip)).toBe(ip)
    expect(tls.expires - Date.parse(leaf.validFrom)).toBeLessThanOrEqual(825 * 86_400_000)
    expect(readFileSync(join(dir,'identity'),'utf8')).not.toContain('PRIVATE KEY')
    expect(desktopIdentity(dir,ip,box,true).pin).toBe(tls.pin)
    expect(()=>desktopIdentity(dir,'100.64.1.1',box,true)).toThrow(/matches/)
    expect(()=>desktopIdentity(dir,ip,{...box,decrypt:()=>''},true)).toThrow(/Keychain/)
    // What may work in a moment is told apart from what needs the user.
    const problem=(b=box,address=ip)=>{ try { desktopIdentity(dir,address,b,true) } catch(e) { return (e as IdentityError).later } }
    expect(problem({...box,decrypt:()=>{throw new Error('locked')}})).toBe(true)
    expect(problem({...box,decrypt:()=>'{}'})).toBe(false)
    expect(problem(box,'100.64.1.1')).toBe(false)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(tls.expires)
    try {
      expect(() => desktopIdentity(dir, ip, box, true)).toThrow(/expired/)
      expect(problem()).toBe(false)
      clock.mockReturnValue(tls.expires - 900 * 86_400_000)
      expect(problem()).toBe(true)
    }
    finally { clock.mockRestore() }
    const revoke=vi.fn()
    expect(()=>desktopIdentity(dir,ip,{...box,encrypt:()=>{throw new Error('test')}},true,revoke)).toThrow(/Keychain/)
    expect(revoke).not.toHaveBeenCalled()
    expect(()=>desktopIdentity(dir,ip,box,true,()=>{throw new Error('test')})).toThrow(/revocations/)
    expect(readdirSync(dir)).toEqual(['identity'])
    expect(desktopIdentity(dir,ip,box,true).pin).toBe(tls.pin)
    expect(desktopIdentity(dir,ip,box,true,revoke).pin).not.toBe(tls.pin)
    expect(revoke).toHaveBeenCalledTimes(1)
  })
})

describe('device pairing', () => {
  it.each(['manual', 'qr'])('requires local approval, rotates access and stores only a digest (%s)', mode => {
    const file = join(tempDir(), 'access.json')
    const invalidated = vi.fn()
    const pair = new Pairing(file, invalidated)
    const inspect = () => pair.inspect(new Set())
    expect(() => pair.invite(url,pin)).toThrow()
    pair.enable(url,node)
    pair.invite(url,pin)
    const offer = inspect().invitation!
    const secret = mode === 'manual' ? offer.code : offer.data.key
    pair.request({ ...data, key: secret },peer)
    expect(() => pair.request({ ...data, key: secret },peer)).toThrow()
    expect(() => pair.authenticate(header,peer,true)).toThrow(/Compara/)
    expect(() => pair.authenticate(header,peer)).toThrow()
    const pending = inspect().pending!
    expect(pending.compare).toBe(comparisonCode(hash(comparisonText(secret, url, proof,pin))))
    expect(JSON.stringify(inspect())).not.toContain(proof)
    expect(() => pair.approve('other', [])).toThrow()
    pair.approve(pending.id, [{ project: 'one', grants: ['status'] }])
    expect(()=>pair.authenticate(header,hash('other node'))).toThrow()
    expect(() => pair.authenticate(header,peer)).toThrow()
    const original = pair.authenticate(header,peer,true)
    // Only the phone that was linked can take the link back.
    pair.withdraw(header,hash('other node'))
    pair.withdraw('Bearer '+'b'.repeat(64),peer)
    expect(pair.authenticate(header,peer)).toBe(original)
    expect(allows(original, 'one')).toBe(true)
    expect(allows(original, 'one', 'files')).toBe(false)
    expect(allows(original, 'other')).toBe(false)
    for (const secret of [key, offer.data.key, offer.code]) expect(readFileSync(file, 'utf8')).not.toContain(secret)
    pair.change(original.id, [{ project: 'one', grants: ['status','files'] }])
    expect(invalidated).toHaveBeenLastCalledWith(original.id, false)
    expect(pair.current(original)).toBe(false)
    expect(allows(pair.authenticate(header,peer), 'one', 'files')).toBe(true)
    pair.disable()
    expect(() => pair.authenticate(header,peer)).toThrow(expect.objectContaining({code:'DISABLED',status:503}))
    pair.enable(url,node)
    const restarted = new Pairing(file, invalidated)
    expect(restarted.authenticate(header,peer).id).toBe(original.id)
    restarted.change(original.id)
    expect(() => restarted.authenticate(header,peer)).toThrow()
    expect(invalidated).toHaveBeenLastCalledWith(original.id, true)
    expect(() => new Pairing(file, invalidated).authenticate(header,peer)).toThrow()
  })

  it('lets a phone take back the link just made, for as long as a request lasts and never later', () => {
    let now = 100
    const file = join(tempDir(), 'access.json')
    const invalidated = vi.fn()
    const pair = new Pairing(file, invalidated, () => now)
    pair.enable(url, node)
    const link = () => {
      pair.invite(url, pin)
      pair.request({ ...data, key: pair.inspect(new Set()).invitation!.data.key }, peer)
      pair.approve(pair.inspect(new Set()).pending!.id, [])
      return pair.authenticate(header, peer, true)
    }
    const first = link()
    now += 299_000
    pair.withdraw(header, peer)
    expect(invalidated).toHaveBeenCalledWith(first.id, true)
    expect(() => pair.authenticate(header, peer)).toThrow(expect.objectContaining({ code: 'REVOKED' }))
    expect(readFileSync(file, 'utf8')).not.toContain(proof)
    const second = link()
    now += 300_000
    pair.withdraw(header, peer)
    expect(pair.authenticate(header, peer)).toBe(second)
  })

  it('confirms withdrawal only for the matching link, even after another phone and a restart', () => {
    const file = join(tempDir(), 'access.json')
    const pair = new Pairing(file, vi.fn())
    pair.enable(url, node)
    const other = 'e'.repeat(64)
    for (const token of [key, other]) {
      pair.invite(url, pin)
      pair.request({ ...data, proof: hash(token), key: pair.inspect(new Set()).invitation!.data.key }, peer)
      pair.approve(pair.inspect(new Set()).pending!.id, [])
      pair.authenticate('Bearer ' + token, peer, true)
    }
    const restarted = new Pairing(file, vi.fn())
    expect(restarted.withdraw(header, hash('elsewhere'))).toBe(false)
    expect(restarted.withdraw(header, peer)).toBe(true)
    expect(restarted.withdraw(header, peer)).toBe(false)
    expect(restarted.authenticate('Bearer ' + other, peer).proof).toBe(hash(other))
    expect(restarted.inspect(new Set()).devices[0]).not.toHaveProperty('withdrawUntil')
  })

  it('withdraws only the live request from its originating peer and expires unclaimed approvals', () => {
    let now = 100
    const file = join(tempDir(), 'access.json')
    const pair = new Pairing(file, vi.fn(), () => now)
    const inspect = () => pair.inspect(new Set())
    pair.enable(url, node)
    const request = () => {
      pair.invite(url, pin)
      pair.request({ ...data, key: inspect().invitation!.data.key }, peer)
      return inspect().pending!
    }
    const first = request()
    pair.withdraw(header, hash('another'))
    pair.withdraw('Bearer ' + 'b'.repeat(64), peer)
    expect(inspect().pending?.id).toBe(first.id)
    pair.withdraw(header, peer)
    expect(() => pair.approve(first.id, [])).toThrow()
    pair.approve(request().id, [])
    expect(inspect().confirming).toBeDefined()
    expect(readFileSync(file, 'utf8')).not.toContain(proof)
    pair.withdraw(header, peer)
    expect(() => pair.authenticate(header, peer, true)).toThrow()
    const last = request()
    pair.approve(last.id, [])
    now = last.expires
    expect(() => pair.authenticate(header, peer, true)).toThrow()
    expect(inspect().devices).toHaveLength(0)
    expect(inspect().confirming).toBeUndefined()
  })

  it('expires, limits attempts and gives a fresh comparison window', () => {
    let now = 100
    const pair = new Pairing(join(tempDir(), 'file'), vi.fn(), () => now)
    pair.enable(url,node)
    pair.invite(url,pin)
    for (let i = 0; i < 5; i++) expect(() => pair.request({ ...data, key: 'wrong' },peer)).toThrow()
    expect(pair.inspect(new Set()).invitation).toBeUndefined()
    pair.invite(url,pin)
    const offer = pair.inspect(new Set()).invitation!
    now += PAIR_MS
    expect(() => pair.request({ ...data, key: offer.code },peer)).toThrow()
    pair.invite(url,pin)
    now += PAIR_MS - 1
    pair.request({ ...data, key: pair.inspect(new Set()).invitation!.code },peer)
    now += 60_000
    const id = pair.inspect(new Set()).pending!.id
    now += 300_000
    expect(() => pair.approve(id, [])).toThrow()
  })

  it('has a closed protocol with no paths to the desktop bridge', () => {
    for (const query of [
      { kind: 'workspace', method: 'getSettings' }, { kind: 'terminalWrite', text: 'data' },
      ...['.git/config','../etc','/etc','a/../../b','a/.GIT/hooks','folder\\path','one\nmore'].map(path => ({ kind: 'text', path }))
    ]) expect(readRequest.safeParse({ project: 'test', query }).success).toBe(false)
    for (const action of [{ kind: 'exec' }, { kind: 'push', force: true }, { kind: 'checkout', branch: '-x' },
      { kind: 'branch', name: 'wrong..name', checkout: false }, { kind: 'addRemote', remote: 'abc', url: 'https://a:b@git.test/foo.git' }]) {
      expect(actRequest.safeParse({ id: crypto.randomUUID(), project: 'test', action }).success).toBe(false)
    }
  })
})
