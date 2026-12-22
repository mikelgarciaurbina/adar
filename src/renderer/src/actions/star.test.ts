// The star on GitHub: asked for once ever, only with a working github.com sign-in, never when Adar is starred already
// or GitHub would not say, and after any open dialog; a click stars it, or opens the page when it cannot be done here.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GithubConnection } from '@shared/hosting'

const api = vi.hoisted(() => ({
  getAdarStar: vi.fn(async (): Promise<boolean | null> => false),
  starAdar: vi.fn(async () => true),
  openExternal: vi.fn(async () => undefined),
  updateSettings: vi.fn(async () => undefined)
}))
const toasts = vi.hoisted(() => ({ star: vi.fn(), success: vi.fn(), error: vi.fn() }))

vi.mock('@renderer/api/client', () => ({
  api,
  isElectron: true,
  isMac: true,
  newOpId: () => 'op',
  onAdarEvent: () => () => undefined
}))
vi.mock('@renderer/components/common/toast', () => ({ toast: toasts }))

import { usePulls } from '@renderer/components/pulls/pullStore'
import { useApp } from '@renderer/store/appStore'
import { askForStar, starAdar } from './star'

const REPO = 'https://github.com/mikelgarciaurbina/adar'

function signedIn(on = true): void {
  const connection: GithubConnection = {
    method: on ? 'gh' : null,
    login: on ? 'mikel' : null,
    error: null,
    ghLogin: null,
    servers: [],
    canStoreToken: true,
    canUseBrowser: false
  }
  usePulls.setState({ connection })
}

const asked = () => useApp.getState().settings.starAsked
type Action = { label: string; quiet?: boolean; onClick: () => void }
const lastAsk = () => toasts.star.mock.calls.at(-1) as unknown as [string, { actions: Action[] }]

beforeEach(() => {
  vi.clearAllMocks()
  api.getAdarStar.mockResolvedValue(false)
  api.starAdar.mockResolvedValue(true)
  useApp.setState((s) => ({ modal: null, settings: { ...s.settings, starAsked: false } }))
  signedIn()
})

describe('askForStar', () => {
  it('asks once, with a star and a way out, and never again', async () => {
    await askForStar(false)
    expect(toasts.star).toHaveBeenCalledTimes(1)
    const [message, { actions }] = lastAsk()
    expect(message).toBe('If Adar is useful to you, a star on GitHub helps other people find it.')
    expect(actions.map((a) => [a.label, !!a.quiet])).toEqual([
      ['Star Adar on GitHub', false],
      ['No thanks', true]
    ])
    expect(asked()).toBe(true)

    await askForStar(true)
    expect(toasts.star).toHaveBeenCalledTimes(1)
    expect(api.getAdarStar).toHaveBeenCalledTimes(1)
  })

  it('says pull requests are on when they were just turned on', async () => {
    await askForStar(true)
    expect(lastAsk()[0]).toMatch(/^GitHub pull requests are on\. If Adar is useful to you/)
  })

  it('never asks without a working github.com sign-in, and asks GitHub nothing', async () => {
    signedIn(false)
    await askForStar(true)
    usePulls.setState({ connection: null })
    await askForStar(false)
    expect(api.getAdarStar).not.toHaveBeenCalled()
    expect(toasts.star).not.toHaveBeenCalled()
    expect(asked()).toBe(false)
  })

  it('does not ask when Adar is starred already, and remembers it', async () => {
    api.getAdarStar.mockResolvedValue(true)
    await askForStar(false)
    expect(toasts.star).not.toHaveBeenCalled()
    expect(asked()).toBe(true)
  })

  it('leaves it for another start when GitHub would not say', async () => {
    api.getAdarStar.mockResolvedValue(null)
    await askForStar(false)
    api.getAdarStar.mockRejectedValue(new Error('offline'))
    await askForStar(false)
    expect(toasts.star).not.toHaveBeenCalled()
    expect(asked()).toBe(false)
  })

  it('waits for an open dialog (What’s new) to close', async () => {
    useApp.setState({ modal: { kind: 'about' } })
    const asking = askForStar(false)
    await new Promise((r) => setTimeout(r, 0))
    expect(toasts.star).not.toHaveBeenCalled()
    expect(asked()).toBe(false)
    useApp.setState({ modal: null })
    await asking
    expect(toasts.star).toHaveBeenCalledTimes(1)
  })

  it('stars from the toast with the sign-in and says thank you', async () => {
    await askForStar(false)
    lastAsk()[1].actions[0].onClick()
    await vi.waitFor(() => expect(toasts.success).toHaveBeenCalled())
    expect(api.starAdar).toHaveBeenCalledTimes(1)
    expect(toasts.success.mock.calls[0][0]).toBe('Starred mikelgarciaurbina/adar. Thank you!')
    expect(api.openExternal).not.toHaveBeenCalled()
  })
})

describe('starAdar', () => {
  it('opens the page when GitHub refuses (a token without that permission)', async () => {
    api.starAdar.mockResolvedValue(false)
    expect(await starAdar()).toBe(false)
    expect(api.openExternal).toHaveBeenCalledWith(REPO)
    expect(toasts.success).not.toHaveBeenCalled()
  })

  it('opens the page without a sign-in, asking GitHub nothing', async () => {
    signedIn(false)
    expect(await starAdar()).toBe(false)
    expect(api.starAdar).not.toHaveBeenCalled()
    expect(api.openExternal).toHaveBeenCalledWith(REPO)
  })

  it('stays quiet when its caller says thank you itself (About)', async () => {
    expect(await starAdar(false)).toBe(true)
    expect(toasts.success).not.toHaveBeenCalled()
    expect(asked()).toBe(true)
  })
})
