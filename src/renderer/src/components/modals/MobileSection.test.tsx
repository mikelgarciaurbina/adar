import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { grants, MAX_SHARED_PROJECTS, type AdminState, type Device } from '@shared/mobile'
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

  it('does not blame Tailscale for every reason the service may be down', () => {
    const problem = 'Port 43871 is already in use on this Mac.'
    const html = settings({ running: false, problem })
    expect(html).toContain('Not available right now')
    expect(html).toContain(problem)
    expect(html).not.toContain('Waiting for Tailscale')
    expect(settings({ running: false })).toContain('Starting…')
  })

  it('shows how many folders are shared with each device', () => {
    expect(settings({})).toContain('Connected · 2 shared folders')
    const one = settings({ devices: [{ ...device, access: device.access.slice(1) }] })
    expect(one).toContain('Connected · 1 shared folder<')
    expect(settings({ devices: [{ ...device, access: [] }] })).toContain('Connected · 0 shared folders')
  })

  it('starts a new link with a single select-all checkbox, no permissions and a separate code check', () => {
    const html = settings({ pending })
    expect(html).toContain('aria-checked="true">All projects')
    expect(html).toContain('By group')
    expect(html).toContain('Custom')
    const checks = html.match(/<input[^>]+type="checkbox"[^>]*>/g)!
    expect(checks).toHaveLength(5)
    expect(checks.every(tag => !tag.includes('checked=""'))).toBe(true)
    expect(checks[1]).toContain('aria-label="Select all projects"')
    expect(checks[1]).not.toContain('disabled')
    for (const [i, label] of ['Read', 'Edit', 'Run &amp; publish'].entries()) {
      expect(checks[i + 2]).toContain('aria-label="' + label + '"')
      expect(checks[i + 2]).toContain('disabled')
    }
    expect(html).toMatch(/<button[^>]*disabled[^>]*><span>Link with this access/)
    expect(settings({ pending, projects: [] })).toContain('aria-label="Select all projects" disabled')
  })

  it('shows uniform saved permissions together and opens custom permissions for partial access', () => {
    const full = settings({ devices: [{ ...device, access: [{ project: 'visible', grants }] }] }, device.id)
    expect(full).toContain('aria-checked="true">All projects')
    const checks = full.match(/<input[^>]+type="checkbox"[^>]*>/g)!
    expect(checks).toHaveLength(4)
    expect(checks.every(tag => tag.includes('checked=""'))).toBe(true)
    const partial = settings({ devices: [{ ...device, access: device.access.slice(1) }] }, device.id)
    expect(partial).toContain('aria-checked="true">Custom')
    expect(partial).toContain('aria-label="Files and diffs"')
    expect(partial).toContain('Review access')
  })

  it('blocks saving an oversized selection instead of silently dropping projects', () => {
    const projects = Array.from({ length: MAX_SHARED_PROJECTS + 1 }, (_, i) =>
      ({ id: String(i), path: '/test/' + i, name: String(i), group: '', plain: false }))
    const access = projects.map(p => ({ project: p.id, grants }))
    const html = settings({ projects, devices: [{ ...device, access }] }, device.id)
    expect(html).toContain('Select up to ' + MAX_SHARED_PROJECTS)
    expect(html).toMatch(/<button[^>]*disabled[^>]*><span>Save access/)
  })

  it('only edits a folder on screen when the first saved folder is unavailable', () => {
    const html = settings({}, device.id)
    expect(html).toContain('1 folder is unavailable')
    expect(html).toContain('aria-checked="true" aria-label="Files and diffs"')
    expect(html).toContain('aria-checked="false" aria-label="Control terminals"')
    const empty = settings({ projects: [] }, device.id)
    expect(empty).toContain('No folders.')
    expect(empty).toContain('aria-label="Control terminals" disabled')
    expect(empty).not.toContain('role="switch" aria-checked="true"')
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
