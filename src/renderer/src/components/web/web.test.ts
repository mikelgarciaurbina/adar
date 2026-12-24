import { beforeEach, expect, it, vi } from 'vitest'

const openExternal = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('@renderer/api/client', async (real) => ({ ...(await real<object>()), isElectron: true, api: { openExternal } }))

import { openTerminalLink, useTerminals } from '@renderer/components/terminal/terminalStore'
import { AGENTS_VIEW, useApp } from '@renderer/store/appStore'
import type { TerminalInfo } from '@shared/terminal'
import type { WebviewTag } from 'electron'
import { addressOf, clampShare, closePage, errorOf, orphansOf, refusedIn, setGuest, useWeb } from './webStore'

const web = (url: string) => ({ kind: 'web' as const, url })

beforeEach(() => {
  openExternal.mockClear()
  useWeb.setState({ pages: {}, agent: null })
  useApp.setState({ groupView: null })
  useTerminals.setState({ infos: { t: { id: 't', owner: '/p' } as TerminalInfo } })
})

it('opens a link beside its terminal, one page for each project, and in the browser when asked', () => {
  openTerminalLink('t', web('http://localhost:5173'))
  openTerminalLink('t', web('https://x.dev/a'))
  expect(Object.entries(useWeb.getState().pages).map(([o, p]) => [o, p.url])).toEqual([['/p', 'https://x.dev/a']])
  expect(openExternal).not.toHaveBeenCalled()
  openTerminalLink('t', web('https://y.dev'), true)
  expect(openExternal).toHaveBeenCalledWith('https://y.dev')
  expect(useWeb.getState().pages['/p'].url).toBe('https://x.dev/a')
  closePage('/p')
  expect(useWeb.getState().pages).toEqual({})
})

it('takes the place of the list of agents only when opened there', () => {
  openTerminalLink('t', web('https://x.dev'))
  expect(useWeb.getState().agent).toBeNull()
  useApp.setState({ groupView: AGENTS_VIEW })
  openTerminalLink('t', web('https://x.dev'))
  expect(useWeb.getState().agent).toBe('t')
})

it('goes with the last terminal of its owner, and leaves the page of another one', () => {
  const page = { url: 'https://x.dev', loading: false, back: false, error: null }
  useWeb.setState({ pages: { '/p': page, '/q': page }, shown: '/p', agent: 't' })
  expect(orphansOf(useWeb.getState().pages, { '/p': { tabs: [1] }, '/q': { tabs: [] } })).toEqual(['/q'])
  closePage('/q')
  expect(useWeb.getState()).toMatchObject({ pages: { '/p': page }, agent: 't' })
  closePage('/p')
  expect(useWeb.getState().agent).toBeNull()
})

it('says over an empty page that its address is a file, and leaves a page that shows something', () => {
  let at = ''
  setGuest('/p', { getWebContentsId: () => 7, getURL: () => at, setAttribute: () => undefined } as unknown as WebviewTag)
  openTerminalLink('t', web('https://x.dev/a.zip'))
  const refused = { type: 'web-refused', page: 7, what: 'download', url: 'https://x.dev/a.zip' } as const
  expect(refusedIn({ ...refused, page: 8 })).toBeNull()
  expect(refusedIn(refused)).toBe('over')
  expect(useWeb.getState().pages['/p'].error?.title).toBe('This is a file to download')
  at = 'https://x.dev/'
  expect(refusedIn(refused)).toBe('beside')
  setGuest('/p', null)
})

it('says where it is without what is in the way, and what went wrong', () => {
  expect(addressOf('http://me:secret@localhost:5173/')).toBe('localhost:5173')
  expect(addressOf('https://x.dev/a?b=1#c')).toBe('x.dev/a?b=1#c')
  expect(errorOf(-102, 'ERR_CONNECTION_REFUSED', 'http://localhost:5173/').title).toBe('localhost:5173 is not answering')
  expect(errorOf(-202, 'ERR_CERT_AUTHORITY_INVALID', 'https://x.dev').title).toBe('The certificate of x.dev is not valid')
  expect(errorOf(-324, 'ERR_EMPTY_RESPONSE', 'https://x.dev').detail).toBe('ERR_EMPTY_RESPONSE')
})

it('keeps room for both sides', () => {
  expect([0, 0.1, 0.4, 0.9, NaN].map(clampShare)).toEqual([0.5, 0.25, 0.4, 0.75, 0.5])
})
