// Typed client for the backend. Uses the Electron preload bridge when present,
// otherwise the HTTP dev bridge (npm run web). Import `api` and call methods
// exactly as declared in AdarApi: `await api.getStatus(repo)`.

import type { InvokeResponse, AdarApi } from '@shared/api'
import { AdarError } from '@shared/errors'
import type { AdarEvent } from '@shared/types'
import type { UpdateApi } from '@shared/update'
import type { CliApi } from '@shared/cli'
import type { MenuBarApi } from '@shared/menubar'
import type { TerminalWindowApi } from '@shared/terminal'
import type { AdminRequest, AdminState } from '@shared/mobile'

type Transport = (method: string, args: unknown[]) => Promise<InvokeResponse>

const bridge = typeof window !== 'undefined' ? window.adarBridge : undefined

export const isElectron = !!bridge

export async function mobileTabReply(reply: import('@shared/mobileTab').TabReply): Promise<boolean> {
  if (!bridge) return false
  return invoke('mobileTabReply',[reply]) as Promise<boolean>
}

export async function mobileAdmin(request: AdminRequest): Promise<AdminState> {
  if (!bridge) throw new Error('Open Adar on your Mac to manage mobile access.')
  return invoke('mobileAdmin', [request]) as Promise<AdminState>
}

const DEV_TOKEN_KEY = 'adar-dev-token'

/** Token in a dev page URL fragment ("#t=<token>", as printed by `npm run web`), or null. */
export function tokenFromHash(hash: string): string | null {
  const m = /(?:^#|&)t=([^&]+)/.exec(hash)
  if (!m) return null
  try {
    return decodeURIComponent(m[1]) || null
  } catch {
    return null
  }
}

/**
 * Browser dev mode: the API bridge token arrives out of band in the URL fragment. Keep it for this
 * tab (sessionStorage survives reloads) and drop it from the address bar.
 */
function takeDevToken(): string {
  if (bridge || typeof window === 'undefined') return ''
  const fromHash = tokenFromHash(window.location.hash)
  if (fromHash) {
    try {
      window.sessionStorage.setItem(DEV_TOKEN_KEY, fromHash)
    } catch {
      /* storage blocked: the token lives in memory until the tab reloads */
    }
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    return fromHash
  }
  try {
    return window.sessionStorage.getItem(DEV_TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

const devToken = takeDevToken()

const httpTransport: Transport = async (method, args) => {
  const res = await fetch('/api/invoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-adar-token': devToken },
    body: JSON.stringify({ method, args })
  })
  if (res.status === 403) {
    return {
      ok: false,
      error: { message: 'The dev bridge refused the request: open the URL printed by `npm run web` (it carries the access token).', code: 'UNKNOWN' }
    }
  }
  if (!res.ok && res.status !== 400) {
    return { ok: false, error: { message: `Dev bridge error ${res.status}`, code: 'UNKNOWN' } }
  }
  return (await res.json()) as InvokeResponse
}

const transport: Transport = bridge
  ? (method, args) => bridge.invoke(method, args) as Promise<InvokeResponse>
  : httpTransport

async function invoke(method: string, args: unknown[]): Promise<unknown> {
  // Strip undefined trailing args so JSON/structured clone behave identically.
  while (args.length && args[args.length - 1] === undefined) args.pop()
  const res = await transport(method, args)
  if (res.ok) return res.value
  throw new AdarError(res.error)
}

export const api: AdarApi = new Proxy({} as AdarApi, {
  get(_t, prop) {
    if (typeof prop !== 'string') return undefined
    return (...args: unknown[]) => invoke(prop, args)
  }
})

type Listener = (event: AdarEvent) => void
const listeners = new Set<Listener>()
let connected = false

function connectEvents(): void {
  if (connected) return
  connected = true
  const deliver = (e: unknown) => {
    for (const l of [...listeners]) {
      try {
        l(e as AdarEvent)
      } catch (err) {
        console.error('[adar] event listener failed', err)
      }
    }
  }
  if (bridge) {
    bridge.onEvent(deliver)
  } else {
    const open = () => {
      // EventSource cannot send headers: the bridge accepts the token in the URL for this stream only.
      const es = new EventSource(`/api/events?t=${encodeURIComponent(devToken)}`)
      es.onmessage = (m) => deliver(JSON.parse(m.data))
      es.onerror = () => {
        es.close()
        setTimeout(open, 2000)
      }
    }
    open()
  }
}

/** Subscribe to backend events. Returns an unsubscribe function. */
export function onAdarEvent(listener: Listener): () => void {
  connectEvents()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Apply UI zoom (Electron webFrame zoom, CSS zoom in the browser). */
export function setZoom(factor: number): void {
  if (bridge) bridge.setZoom(factor)
  else document.documentElement.style.setProperty('zoom', String(factor))
}

export const platform: string = bridge?.platform ?? (navigator.userAgent.includes('Mac') ? 'darwin' : 'other')
export const isMac = platform === 'darwin'

/** Where a file dropped on the window is on disk; '' when it is not a file there, and in a browser. */
export function filePath(file: File): string {
  try {
    return bridge?.pathOf?.(file) ?? ''
  } catch {
    return ''
  }
}

let opCounter = 0
/** Unique id for correlating 'progress' events with a long-running call. */
export function newOpId(prefix = 'op'): string {
  opCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${opCounter}`
}

/** In-app updater (Electron only; see src/shared/update.ts). */
export const updates: UpdateApi = new Proxy({} as UpdateApi, {
  get(_t, prop) {
    if (typeof prop !== 'string') return undefined
    return (...args: unknown[]) => invoke(prop, args)
  }
})

/** `adar` command-line tool + external open requests (Electron only; see src/shared/cli.ts). */
export const cli: CliApi = new Proxy({} as CliApi, {
  get(_t, prop) {
    if (typeof prop !== 'string') return undefined
    return (...args: unknown[]) => invoke(prop, args)
  }
})

/** The macOS menu bar panel's own calls (only from its window; see src/shared/menubar.ts). */
export const menuBar: MenuBarApi = new Proxy({} as MenuBarApi, {
  get(_t, prop) {
    if (typeof prop !== 'string') return undefined
    return (...args: unknown[]) => invoke(prop, args)
  }
})

/** The window's own calls about terminals (Electron only; see src/shared/terminal.ts). */
export const terminalWindow: TerminalWindowApi = new Proxy({} as TerminalWindowApi, {
  get(_t, prop) {
    if (typeof prop !== 'string') return undefined
    // The browser bridge has neither terminals nor a native menu.
    return (...args: unknown[]) => (isElectron ? invoke(prop, args) : Promise.resolve())
  }
})
