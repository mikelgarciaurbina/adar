import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { expect, it, vi } from 'vitest'
import { WEB_PARTITION } from '@shared/web'

const web = vi.hoisted(() => {
  const agents: string[] = []
  const on: Record<string, (...a: never[]) => unknown> = {}
  const keep = (name: string) => (fn: (...a: never[]) => unknown) => void (on[name] = fn)
  return {
    on: Object.assign((name: string, fn: (...a: never[]) => unknown) => void (on[name] = fn), { of: on }),
    setPermissionRequestHandler: keep('request'),
    setPermissionCheckHandler: keep('check'),
    setDevicePermissionHandler: keep('device'),
    getUserAgent: () => 'Mozilla/5.0 (KHTML) adar/0.41.0 Chrome/152.0.0.0 Electron/44.11.6 Safari/537.36',
    agents,
    setUserAgent: (agent: string) => void agents.push(agent)
  }
})
vi.mock('electron', () => ({ session: { fromPartition: () => web } }))

import { guardWebPages } from './webPages'

const tell = vi.fn()
const event = (more = {}) => ({ preventDefault: vi.fn(), ...more })

function attach(params: Record<string, string>, prefs: Record<string, unknown> = {}) {
  const host = new EventEmitter()
  guardWebPages(host as unknown as WebContents, tell)
  const e = event()
  host.emit('will-attach-webview', e, prefs, params)
  return { host, refused: e.preventDefault.mock.calls.length > 0, prefs }
}

it('holds only pages of the web, in their own session and with nothing of Adar', () => {
  expect(attach({ src: 'file:///etc/passwd', partition: WEB_PARTITION }).refused).toBe(true)
  expect(attach({ src: 'https://x.dev', partition: '' }).refused).toBe(true)
  const { refused, prefs } = attach({ src: 'http://localhost:5173', partition: WEB_PARTITION }, { preload: '/evil.js', nodeIntegration: true, sandbox: false })
  expect(refused).toBe(false)
  expect(prefs).toMatchObject({ nodeIntegration: false, sandbox: true, contextIsolation: true, webviewTag: false })
  expect(prefs).not.toHaveProperty('preload')
})

it('refuses downloads and every permission but copying text', () => {
  const answers = ['media', 'geolocation', 'notifications', 'openExternal', 'clipboard-read', 'clipboard-sanitized-write'].map((p) => {
    const answer = vi.fn()
    ;(web.on.of['request'] as (...a: unknown[]) => void)(null, p, answer)
    return answer.mock.calls[0][0] as boolean
  })
  expect(answers).toEqual([false, false, false, false, false, true])
  const e = event()
  ;(web.on.of['will-download'] as (...a: unknown[]) => void)(e, { getURL: () => 'https://x.dev/a.zip' }, { id: 7 })
  expect(e.preventDefault).toHaveBeenCalled()
  expect(tell).toHaveBeenCalledWith({ type: 'web-refused', page: 7, what: 'download', url: 'https://x.dev/a.zip' })
  expect((web.on.of['check'] as (...a: unknown[]) => unknown)(null, 'media')).toBe(false)
  expect((web.on.of['device'] as () => unknown)()).toBe(false)
  expect(web.agents).toEqual(['Mozilla/5.0 (KHTML) Chrome/152.0.0.0 Safari/537.36'])
})

it('opens a new window in the same page, never one that leaves the web, and gives no certificate', async () => {
  const { host } = attach({ src: 'https://x.dev', partition: WEB_PARTITION })
  let open: (d: { url: string; disposition?: string }) => unknown = () => null
  const page = Object.assign(new EventEmitter(), { setWindowOpenHandler: (fn: typeof open) => void (open = fn), loadURL: vi.fn(async () => undefined), stop: vi.fn(), isDestroyed: () => false, getURL: () => 'https://x.dev/', id: 7 })
  host.emit('did-attach-webview', {}, page)
  expect(open({ url: 'https://y.dev/a' })).toEqual({ action: 'deny' })
  expect(open({ url: 'file:///a' })).toEqual({ action: 'deny' })
  expect(open({ url: 'https://ads.dev', disposition: 'new-window' })).toEqual({ action: 'deny' })
  expect(tell).toHaveBeenLastCalledWith({ type: 'web-refused', page: 7, what: 'window', url: 'https://x.dev/' })
  expect(page.loadURL.mock.calls).toEqual([['https://y.dev/a']])
  const went = (url: string) => {
    const e = event({ url })
    page.emit('will-navigate', e)
    return !e.preventDefault.mock.calls.length
  }
  expect([went('https://y.dev'), went('file:///a'), went('javascript:1')]).toEqual([true, false, false])
  const redirect = event({ url: 'file:///a', isMainFrame: true })
  page.emit('will-redirect', redirect)
  expect(redirect.preventDefault).toHaveBeenCalled()
  const later = () => new Promise((done) => setImmediate(done))
  page.emit('did-start-navigation', { url: 'https://y.dev', isMainFrame: true })
  await later()
  expect(page.stop).not.toHaveBeenCalled()
  page.emit('did-start-navigation', { url: 'mailto:a@b.c', isMainFrame: true })
  // Not inside the event: Electron crashes.
  expect(page.stop).not.toHaveBeenCalled()
  await later()
  expect(page.stop).toHaveBeenCalledOnce()
  const unload = event()
  page.emit('will-prevent-unload', unload)
  expect(unload.preventDefault).toHaveBeenCalled()
  const e = event()
  const answer = vi.fn()
  page.emit('select-client-certificate', e, 'https://x.dev', [{}], answer)
  expect(e.preventDefault).toHaveBeenCalled()
  expect(answer).toHaveBeenCalledWith()
})
