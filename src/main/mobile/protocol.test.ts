import { describe, expect, it } from 'vitest'
import { adminRequest, claim, failure, inbound, linkRequest, MAX_REQUEST, outbound, readRequest, result, snapshot, uploadMs } from '@shared/mobile'

const later = { later: 'a field of a later version' }
const access = [{ project: 'p', grants: ['status'] }]

describe('a Mac with a later version', () => {
  it('can add fields to anything this phone reads', () => {
    const project = { id: 'p', name: 'p', group: '', groupId: '', color: '', grants: ['status'], plain: false, active: true, available: true,
      branch: null, sha: null, operation: 'none', ahead: 0, behind: 0, staged: 0, changes: 0, conflicts: 0, upstream: null, launchers: [{ id: 'l', name: 'l' }] }
    const power = { awake: true, acOnly: true, onBattery: false, preventingSleep: true }
    const base = { v: 1, mac: 'm', device: 'd', deviceId: 'd', power, projects: [project], terminals: [], at: 1 }
    expect(snapshot.parse({ ...base, ...later, power: { ...power, ...later },
      projects: [{ ...project, ...later, launchers: [{ id: 'l', name: 'l', ...later }] }] })).toEqual(base)
    const done = { id: 'a', status: 'done', message: '' }
    expect(result.parse({ ...done, ...later })).toEqual(done)
    expect(failure.parse({ code: 'A', message: 'b', ...later })).toEqual({ code: 'A', message: 'b' })
    for (const e of [{ type: 'pong' }, { type: 'ready', v: 1, access }, { type: 'permission', access }, { type: 'end', id: 't' }]) {
      const more = 'access' in e ? { ...e, access: [{ ...access[0], ...later }] } : e
      expect(outbound.parse({ ...more, ...later })).toEqual(e)
    }
  })
  it('never sends less than what the phone needs', () => {
    expect(outbound.safeParse({ type: 'ready', v: 1 }).success).toBe(false)
    expect(result.safeParse({ id: 'a', status: 'other', message: '' }).success).toBe(false)
  })
})

it('refuses unknown fields in everything the Mac receives', () => {
  const id = crypto.randomUUID()
  for (const [schema, value] of [
    [claim, { key: '12345678', proof: 'a'.repeat(64), name: 'a', kind: 'ios' }], [linkRequest, {}], [inbound, { type: 'heartbeat' }],
    [readRequest, { project: 'p', query: { kind: 'workspace' } }], [adminRequest, { action: 'approve', request: id, access }]
  ] as const) {
    expect(schema.safeParse(value).success, JSON.stringify(value)).toBe(true)
    expect(schema.safeParse({ ...value, ...later }).success, JSON.stringify(value)).toBe(false)
  }
  expect(adminRequest.safeParse({ action: 'approve', request: id, access: [{ ...access[0], ...later }] }).success).toBe(false)
})

it('gives an upload the time of a slow link', () => {
  expect(uploadMs(0)).toBe(20_000)
  // A photo of 4 MB, in base64, at 25 KB/s.
  expect(uploadMs(5.6e6)).toBeGreaterThan(5.6e6 / 25)
  expect(uploadMs(Number.MAX_SAFE_INTEGER)).toBe(uploadMs(MAX_REQUEST))
})
