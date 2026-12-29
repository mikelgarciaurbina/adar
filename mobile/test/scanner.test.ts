import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraAccess, openReader, PREVIEW_TIMEOUT, scanAttempt, type ScanSignal, type SystemReader } from '../src/connection/scanner'

test('the first camera grant can complete before the app comes back into focus', async () => {
  let prompted = 0
  const granted = await cameraAccess({
    getCameraPermissionsAsync: async () => ({ granted: false, canAskAgain: true }),
    requestCameraPermissionsAsync: async () => {
      prompted++
      return { granted: true, canAskAgain: false }
    }
  })
  assert.equal(granted, 'allowed')
  assert.equal(prompted, 1)
  const events: ScanSignal[] = []
  let active = false
  const old = scanAttempt(() => active, event => events.push(event))
  old.signal({ kind: 'ready' })
  active = true
  const current = scanAttempt(() => active, event => events.push(event))
  old.signal({ kind: 'code', data: 'old' })
  current.signal({ kind: 'ready' })
  current.signal({ kind: 'code', data: 'current' })
  current.signal({ kind: 'code', data: 'duplicate' })
  assert.deepEqual(events, [{ kind: 'ready' }, { kind: 'code', data: 'current' }])
})

test('camera failures, denied access and existing permission take different paths', async () => {
  for (const granted of [true, false]) {
    const access = await cameraAccess({
      getCameraPermissionsAsync: async () => ({ granted, canAskAgain: false }),
      requestCameraPermissionsAsync: async () => { throw new Error('Already decided') }
    })
    assert.equal(access, granted ? 'allowed' : 'denied')
  }
  assert.equal(await cameraAccess({
    getCameraPermissionsAsync: async () => ({ granted: false, canAskAgain: true }),
    requestCameraPermissionsAsync: async () => { throw new Error('Unavailable') }
  }), 'failed')
})

test('a blank preview times out once and ignores queued results', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const seen: ScanSignal[] = []
  const preview = scanAttempt(() => true, event => seen.push(event))
  t.mock.timers.tick(PREVIEW_TIMEOUT - 1)
  preview.signal({ kind: 'waiting' })
  t.mock.timers.tick(1)
  preview.signal({ kind: 'ready' })
  preview.signal({ kind: 'code', data: 'late' })
  t.mock.timers.tick(PREVIEW_TIMEOUT)
  assert.deepEqual(seen, [{ kind: 'waiting' }, { kind: 'failed' }])
})

test('live frames cancel the timeout and loss of preview arms it again', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const seen: string[] = []
  const preview = scanAttempt(() => true, event => seen.push(event.kind))
  preview.signal({ kind: 'ready' })
  t.mock.timers.tick(PREVIEW_TIMEOUT * 2)
  preview.signal({ kind: 'waiting' })
  t.mock.timers.tick(PREVIEW_TIMEOUT)
  assert.deepEqual(seen, ['ready', 'waiting', 'failed'])
})

test('switching to manual entry cancels both the timeout and the scanner', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const preview = scanAttempt(() => true, () => assert.fail('scanner already closed'))
  preview.close()
  preview.signal({ kind: 'code', data: 'late' })
  t.mock.timers.tick(PREVIEW_TIMEOUT)
})

test('closing a system scanner does not dismiss a new attempt or consume its result', async () => {
  const pending = new Map<string, (code: { kind: 'code'; data: string }) => void>()
  const closed: string[] = []
  const results: string[] = []
  const reader: SystemReader = {
    scan: id => new Promise(resolve => pending.set(id, resolve)),
    close: async id => { closed.push(id) }
  }
  const first = openReader(reader, () => assert.fail('stale code'))
  first()
  const second = openReader(reader, value => results.push(value.kind === 'code' ? value.data : value.kind))
  const [a, b] = Array.from(pending.keys())
  assert.notEqual(a, b)
  pending.get(a)!({ kind: 'code', data: 'old' })
  pending.get(b)!({ kind: 'code', data: 'current' })
  await Promise.resolve()
  first()
  second()
  assert.deepEqual(results, ['current'])
  assert.deepEqual(closed, [a])
})

test('manual entry, cancellation, unavailable hardware and native failures have independent exits', async () => {
  const kinds = ['manual', 'cancel', 'inline', 'denied', 'failed'] as const
  const seen: string[] = []
  for (const kind of kinds) {
    const close = openReader({
      scan: async () => {
        if (kind === 'failed') throw new Error('test interruption')
        return { kind }
      },
      close: async () => { assert.fail('the system reader already finished') }
    }, event => seen.push(event.kind))
    await Promise.resolve()
    close()
  }
  assert.deepEqual(seen, kinds)
})
