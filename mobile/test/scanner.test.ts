import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraAccess, PREVIEW_TIMEOUT, scanAttempt, type ScanSignal } from '../src/connection/scanner'
import { scannerFrame } from '../src/theme/geometry'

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

test('retrying a failed preview ignores stale frames and reads a single new code', () => {
  const events: ScanSignal[] = []
  const start = () => scanAttempt(() => true, event => events.push(event))
  const first = start()
  first.signal({ kind: 'failed' })
  const retry = start()
  first.signal({ kind: 'code', data: 'old' })
  retry.signal({ kind: 'ready' })
  retry.signal({ kind: 'code', data: 'new' })
  retry.signal({ kind: 'failed' })
  assert.deepEqual(events, [{ kind: 'failed' }, { kind: 'ready' }, { kind: 'code', data: 'new' }])
})

test('the M02 frame is centred at design size on phones and tablets and adapts to short windows', () => {
  const original = { size: 282, sideBySide: false }
  assert.deepEqual(scannerFrame(402, 782, 1), original)
  assert.deepEqual(scannerFrame(820, 1128, 1), original)
  assert.equal(scannerFrame(320, 540, 1).size, 238)
  assert.ok(scannerFrame(320, 540, 1.8).size < 238)
  assert.deepEqual(scannerFrame(780, 360, 1), { size: 200, sideBySide: true })
})

test('the scanner fits the usable side of a foldable instead of crossing the hinge', () => {
  const vertical = { axis: 'vertical' as const, before: 240, gap: 40, after: 312 }
  const horizontal = { axis: 'horizontal' as const, before: 390, gap: 40, after: 410 }
  assert.deepEqual(scannerFrame(592, 750, 1, vertical), scannerFrame(312, 750, 1))
  assert.deepEqual(scannerFrame(700, 840, 1, horizontal), scannerFrame(700, 390, 1))
})
