import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { comparisonCode, comparisonText, endpoint, invitation, isTailAddress, manualUrl, PIN_PREFIX, uploadMs } from '@adar/mobile-protocol'
import { beginPair, Client, probe, Problem, type Transport } from '../src/connection/transport'
import { manualFields } from '../src/connection/manual'
import { redirectSystemPath } from '../app/+native-intent'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const url = 'https://100.64.0.1:43871'
const key = '2'.repeat(64), pin = hash('test leaf'), token = 'a'.repeat(64)
const prefix = pin.slice(0, PIN_PREFIX)
const input = { url, pin, name: 'Teléfono', kind: 'android' as const, key }
const problem = (code: string) => (error: unknown) => error instanceof Problem && error.code === code
const json = (data: unknown, status = 200) => ({ status, ok: status === 200, text: async () => JSON.stringify(data) })

function mock(handler: Transport['post']): Transport {
  return {
    hash: async text => hash(text),
    random: async () => token,
    post: handler,
    socket() { throw Error('unexpected socket') }
  }
}

test('System links cannot replace the active Mac or navigate past the normal launch flow', () => {
  for (const path of ['adar-mobile://link', 'adar-mobile:///mac/another', '/?picker=1', 'invalid text']) {
    assert.equal(redirectSystemPath({ path, initial:true }), '/')
    assert.equal(redirectSystemPath({ path, initial:false }), null)
  }
})

test('Only canonical private IPs on the Adar port can be paired from a QR or manually', () => {
  assert.ok(invitation.safeParse({ v: 1, url, pin, key }).success)
  assert.ok(!invitation.safeParse({ v: 1, url, pin: prefix, key }).success)
  assert.ok(!invitation.safeParse({ v: 1, url, pin, key, callback: 'http://example.org' }).success)
  for (const typed of ['100.64.0.1', '100.64.0.1:43871', url + '/']) {
    assert.equal(manualUrl(typed).data, url)
  }
  for (const ip of ['100.64.0.0', '100.127.255.255']) assert.ok(isTailAddress(ip))
  for (const ip of ['localhost','127.0.0.1','100.128.0.0','100.63.255.255','100.66.01.4','100.97.1.1:42',
    '100.96.5.256','100.64.0.1@other','100.64.0.1?','100.65.1.1/','10.0.0.1','[::1]', 'device.net.ts.net']) {
    assert.equal(endpoint.safeParse('https://' + ip + ':43871').success, false, ip)
  }
  for (const invalid of ['http://100.64.0.1', url + '/path', url + '?foo', '100.64.0.1:443']) {
    assert.ok(!manualUrl(invalid).success)
  }
})

test('Manual pairing accepts the six groups as shown on the Mac and retains leading zeroes', () => {
  const grouped = prefix.toUpperCase().match(/.{4}/g)!
  for (const raw of [prefix, grouped.join(' '), grouped.join('-'), grouped.join(':'), grouped.join('\n')]) {
    const form = manualFields(raw, '0012 3456')
    assert.deepEqual(form, { pin:prefix, key:'00123456', canCheck:true, hasCode:true, pinError:'', codeError:'' })
  }
})

test('A malformed or overlong manual entry cannot enable pairing by silently truncating the paste', () => {
  for (const value of [prefix + 'f', prefix.slice(1) + 'G', prefix.slice(1) + 'Ｏ', pin]) {
    const form = manualFields(value, '01234567')
    assert.ok(form.pinError)
    assert.equal(form.canCheck, false)
  }
  for (const value of ['1a2345678', '12345678-9', '1234_5678', key]) {
    const form = manualFields(prefix, value)
    assert.ok(form.codeError)
    assert.equal(form.hasCode, false)
    assert.equal(form.canCheck, true)
  }
  const partial = manualFields(prefix.slice(0, 23), '0000000')
  assert.deepEqual([partial.canCheck, partial.hasCode, partial.pinError, partial.codeError], [false,false,'',''])
})

test('The only prefix request is empty and anonymous. A claim binds both identities and never includes the bearer', async () => {
  for (const mode of ['manual','qr']) {
    let calls = 0
    const secret = mode === 'manual' ? '01234567' : key
    const api = mock(async (endpoint, fingerprint, route, data, bearer) => {
      calls++
      assert.equal(endpoint, url)
      if (route === 'ping') {
        assert.equal(mode, 'manual')
        assert.deepEqual([fingerprint, bearer, data], [prefix, undefined, '{}'])
        return json({ v: 1, pin })
      }
      assert.equal(fingerprint, pin)
      if (route === 'claim') {
        assert.equal(bearer, undefined)
        assert.deepEqual(JSON.parse(data), { key: secret, proof: hash(token), name: input.name, kind: input.kind })
        return json({ v: 1 })
      }
      assert.equal(route, 'link')
      assert.equal(bearer, token)
      return json({ v: 1 })
    })
    const leaf = mode === 'manual' ? await probe(api, url, prefix) : pin
    const { client, code } = await beginPair(api, { ...input, key: secret, pin: leaf })
    assert.deepEqual(client.credential, { url, pin, token })
    assert.equal(code, comparisonCode(hash(comparisonText(secret, url, hash(token), pin))))
    await client.link()
    assert.equal(calls, mode === 'manual' ? 3 : 2)
  }
})

test('Refuse an invalid or mismatched identity before submitting a claim or stored token', async () => {
  const calls: string[] = []
  const api = mock(async (_url, _pin, route) => {
    calls.push(route)
    return json({ v: 1, pin: hash('other leaf') })
  })
  await assert.rejects(probe(api, url, ''), problem('PIN'))
  await assert.rejects(probe(api, url, prefix.slice(1)), problem('PIN'))
  await assert.rejects(probe(api, url, prefix), problem('PIN'))
  await assert.rejects(beginPair(api, { ...input, pin: prefix }), problem('PIN'))
  assert.throws(() => new Client(api, { pin: prefix, url, token }), problem('PIN'))
  assert.deepEqual(calls, ['ping'])
})

test('Cancelled probes and expired invitations never fall through to link or retry automatically', async () => {
  const abort = new AbortController()
  let calls = 0
  const api = mock(async (_url, _pin, route) => {
    calls++
    if (route === 'ping') {
      abort.abort()
      return json({ v: 1, pin })
    }
    return json({ code: 'EXPIRED', message: 'The code expired.' }, 409)
  })
  await assert.rejects(probe(api, url, prefix, abort.signal), problem('OFFLINE'))
  await assert.rejects(beginPair(api, input, abort.signal), problem('OFFLINE'))
  await assert.rejects(beginPair(api, input), problem('EXPIRED'))
  assert.equal(calls, 2)
})

test('Queued repository reads leave capacity for operation controls and cancel before dispatch', async () => {
  const calls: string[] = []
  let resume!: () => void
  const blocked = new Promise<void>(resolve => { resume = resolve })
  const api = mock(async (_url, _pin, route) => {
    calls.push(route)
    if (route === 'read') {
      await blocked
      return json([])
    }
    return json({ v: 1 })
  })
  const client = new Client(api, { url, pin, token })
  const first = Array.from({ length: 10 }, () => client.read('project', { kind: 'drafts' }))
  const abort = new AbortController()
  const cancel = client.read('project', { kind: 'drafts' }, abort.signal)
  abort.abort()
  await assert.rejects(cancel, problem('OFFLINE'))
  await client.link()
  assert.deepEqual(calls, [...Array(8).fill('read'), 'link'])
  resume()
  await Promise.all(first)
  assert.equal(calls.filter(call => call === 'read').length, 10)
})

test('A lost claim response is checked with the same credential and cancellation withdraws only the pending link', async () => {
  const calls: string[] = []
  const api = mock(async (_url, receivedPin, route, body, bearer) => {
    assert.equal(receivedPin, pin)
    calls.push(route)
    if (route === 'claim') {
      assert.equal(JSON.parse(body).proof, hash(token))
      throw new Error('test connection interrupted')
    }
    assert.equal(route, 'link')
    assert.equal(bearer, token)
    return JSON.parse(body).withdraw ? json({ v: 1, withdrawn: true }) : json({ code: 'PENDING', message: 'Compare the code.' }, 409)
  })
  const { client, code } = await beginPair(api, input)
  assert.equal(code.length, 6)
  assert.equal(await client.withdraw(), true)
  assert.deepEqual(calls, ['claim', 'link', 'link'])
})

test('A cancellation the Mac did not hear is told apart, since it may have accepted already', async () => {
  const client = new Client(mock(async () => { throw new Error('test connection interrupted') }), { url, pin, token })
  assert.equal(await client.withdraw(), false)
  for (const reply of [{ v: 1 }, { v: 1, withdrawn: false }]) {
    const mac = new Client(mock(async () => json(reply)), { url, pin, token })
    assert.equal(await mac.withdraw(), false)
  }
})

test('An upload has the time the Mac gives it by its size, and any other request the usual one', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let cancelled = 0
  const client = new Client(mock((_url, _pin, _route, _data, _token, signal) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => { cancelled++; reject(new Problem('OFFLINE', 'cancelled')) })
  })), { url, pin, token })
  const project = 'a'.repeat(32), id = 'c0a80101-0000-4000-8000-000000000001'
  const attach = (data: string) => assert.rejects(client.act({ id, project,
    action: { kind: 'attach', session: 'pty', startedAt: 1, agentRun: id, file: 'á.png', data } }), problem('OFFLINE'))
  const photo = 'A'.repeat(5_600_000)
  const sending = attach(photo)
  t.mock.timers.tick(uploadMs(photo.length))
  assert.equal(cancelled, 0)
  t.mock.timers.tick(31_000)
  assert.equal(cancelled, 1)
  await sending
  const small = attach('AAAA')
  t.mock.timers.tick(uploadMs(1000) + 30_000)
  assert.equal(cancelled, 2)
  await small
  const snapshot = assert.rejects(client.snapshot(), problem('OFFLINE'))
  t.mock.timers.tick(30_000)
  await snapshot
})
