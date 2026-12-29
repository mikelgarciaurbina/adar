import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AdminState, Device } from '@shared/mobile'
import { MobileSettings } from './MobileSection'

const device: Device = { id: 'existing', name: 'Test phone', kind: 'android', lastSeen: 100, online: true,
  access: [{ project: 'closed', grants: ['status', 'terminal'] }, { project: 'visible', grants: ['status', 'files'] }] }
const pending = { id: 'waiting', name: 'Test tablet', kind: 'ios' as const, compare: '123456', expires: Date.now() + 120000 }

function settings(overrides: Partial<AdminState>, edit = '', busy = false) {
  const state: AdminState = {
    enabled: true, running: true, claudeRequests: false, devices: [device], controllers: [],
    projects: [{ id: 'visible', path: '/test/example', name: 'Example', group: 'Test', plain: false }],
    power: { awake: true, acOnly: true, preventingSleep: true, onBattery: false },
    ...overrides
  }
  return renderToStaticMarkup(<MobileSettings state={state} busy={busy} edit={edit} setEdit={() => {}} send={async () => false} />)
}

describe('Mobile settings', () => {
  it('separates all three manual fields even when a fingerprint starts with a digit', () => {
    const html = settings({ invitation: {
      data: { v: 1, url: 'https://100.64.0.10:43871', pin: '2abc'.repeat(16), key: 'f'.repeat(64) },
      code: '01234567', expires: Date.now() + 120000
    } })
    expect(html).toContain('<dt>Tailscale IP</dt><dd><code>100.64.0.10</code></dd>')
    expect(html).toContain('<dt>Security fingerprint</dt><dd><code>2ABC 2ABC 2ABC 2ABC 2ABC 2ABC</code></dd>')
    expect(html).toContain('<dt>One-time code</dt><dd class="md-mobile-code"><code>0123 4567</code></dd>')
    expect(html).not.toContain('f'.repeat(64))
  })

  it('shows how many folders are shared with each device', () => {
    expect(settings({})).toContain('Connected · 2 shared folders')
    const one = settings({ devices: [{ ...device, access: device.access.slice(1) }] })
    expect(one).toContain('Connected · 1 shared folder<')
    expect(settings({ devices: [{ ...device, access: [] }] })).toContain('Connected · 0 shared folders')
  })

  it('only edits a folder on screen when the first saved folder is unavailable', () => {
    const html = settings({}, device.id)
    expect(html).toContain('1 folder is unavailable')
    expect(html).toContain('aria-checked="true" aria-label="Files and diffs"')
    expect(html).toContain('aria-checked="false" aria-label="Control terminals"')
    const empty = settings({ projects: [] }, device.id)
    expect(empty).toContain('No folders.')
    expect(empty).toContain('aria-label="Control terminals" disabled')
    expect(empty).not.toContain('aria-checked="true"')
  })

  it('does not replace the device being edited with a new pairing request', () => {
    const html = settings({ pending }, device.id)
    expect(html).toContain('Test phone')
    expect(html).toContain('Test tablet is waiting to link')
    expect(html).toContain('Save access')
    expect(html).not.toContain('The codes match')
    expect(html).not.toContain('Reject')
    const review = settings({ pending })
    expect(review).toContain('Match the code on Test tablet')
    expect(review).toContain('The codes match')
    expect(review).toContain('Reject')
  })

  it('makes conflicting changes unavailable while a previous command is still in flight', () => {
    const busy = settings({ controllers: [{ id: 'shell', name: 'Test phone', title: 'Terminal' }] }, '', true)
    expect(busy).toContain('Revoke')
    expect(busy).toContain('Take back control')
    expect(busy.match(/<button[^>]*>/g)?.every(tag => tag.includes('disabled'))).toBe(true)
    const ready = settings({})
    expect(ready).toMatch(/<button(?![^>]*disabled)[^>]*><span>Revoke<\/span><\/button>/)
    const edits = settings({}, device.id, true)
    expect(edits.match(/<(?:button|input)[^>]*>/g)?.every(tag => tag.includes('disabled'))).toBe(true)
  })
})
