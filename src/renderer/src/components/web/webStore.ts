import type { WebviewTag } from 'electron'
import { create } from 'zustand'
import { isWebUrl, type WebRefusal } from '@shared/web'

export interface WebError {
  title: string
  detail: string
}

export interface WebPage {
  url: string
  loading: boolean
  back: boolean
  error: WebError | null
}

interface WebState {
  pages: Record<string, WebPage>
  shown: string | null
  /** The terminal a page was opened from in the agents view, which shows it only for that one. */
  agent: string | null
  share: number
}

const SHARE_KEY = 'adar.web.share'
export const clampShare = (share: number): number => (share > 0 ? Math.min(0.75, Math.max(0.25, share)) : 0.5)

function storedShare(): number {
  try {
    return clampShare(Number(localStorage.getItem(SHARE_KEY)))
  } catch {
    return 0.5
  }
}

export const useWeb = create<WebState>()(() => ({ pages: {}, shown: null, agent: null, share: storedShare() }))

const guests = new Map<string, WebviewTag>()
export function setGuest(owner: string, guest: WebviewTag | null): void {
  if (guest) guests.set(owner, guest)
  else guests.delete(owner)
}

export function changePage(owner: string, patch: Partial<WebPage>): void {
  useWeb.setState((s) => (s.pages[owner] ? { pages: { ...s.pages, [owner]: { ...s.pages[owner], ...patch } } } : s))
}

export function openPage(owner: string, url: string, agent: string | null = null): void {
  if (!isWebUrl(url)) return
  useWeb.setState((s) => ({ agent, pages: { ...s.pages, [owner]: { url, back: s.pages[owner]?.back ?? false, loading: true, error: null } } }))
  guests.get(owner)?.setAttribute('src', url)
}

export function closePage(owner: string): void {
  useWeb.setState((s) => {
    const { [owner]: _gone, ...pages } = s.pages
    return { pages, agent: s.shown === owner ? null : s.agent }
  })
}

export const orphansOf = (pages: Record<string, WebPage>, workspaces: Record<string, { tabs: unknown[] }>): string[] =>
  Object.keys(pages).filter((owner) => !workspaces[owner]?.tabs.length)

/** What a page was refused is said over it while it shows nothing; else the caller says it, and the page stays. */
export function refusedIn({ page, what, url }: WebRefusal): 'over' | 'beside' | null {
  const [owner, guest] = [...guests].find(([, g]) => g.getWebContentsId() === page) ?? []
  if (!owner || !guest) return null
  if (what === 'window' || isWebUrl(guest.getURL())) return 'beside'
  changePage(owner, { url, loading: false, error: { title: 'This is a file to download', detail: 'Your browser can save it.' } })
  return 'over'
}

export const goBack = (owner: string): void => guests.get(owner)?.goBack()

export function reloadPage(owner: string): void {
  const page = useWeb.getState().pages[owner]
  if (page?.error) openPage(owner, page.url, useWeb.getState().agent)
  else guests.get(owner)?.reload()
}

export function setShare(share: number): void {
  useWeb.setState({ share: clampShare(share) })
}

export function keepShare(): void {
  try {
    localStorage.setItem(SHARE_KEY, String(useWeb.getState().share))
  } catch {
    return
  }
}

export function addressOf(url: string): string {
  if (!URL.canParse(url)) return url
  const { host, pathname, search, hash } = new URL(url)
  return `${host}${pathname === '/' && !search && !hash ? '' : pathname}${search}${hash}`
}

const REFUSED = -102
const NOT_FOUND = -105
const OFFLINE = -106

export function errorOf(code: number, description: string, url: string): WebError {
  const host = URL.canParse(url) ? new URL(url).host : url
  if (code === REFUSED) return { title: `${host} is not answering`, detail: 'Is its server running?' }
  if (code === NOT_FOUND) return { title: `${host} was not found`, detail: 'Check the address.' }
  if (code === OFFLINE) return { title: 'No connection', detail: 'This computer is offline.' }
  if (code <= -200 && code > -300) return { title: `The certificate of ${host} is not valid`, detail: 'Your browser can let you go on.' }
  return { title: `${host} could not be opened`, detail: description }
}
