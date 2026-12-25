// "Update" downloads only; "Restart to update" asks before quitting over running
// operations, commit drafts or unsaved merge-tool edits, and explains how to install
// by hand when Adar could not replace itself.

import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RepoTab } from '@renderer/store/appStore'
import type { TerminalInfo } from '@shared/terminal'
import type { ManualInstall, UpdateStatus } from '@shared/update'

const updatesMock = vi.hoisted(() => ({
  updateDownload: vi.fn(async (): Promise<Partial<UpdateStatus>> => ({ state: 'downloaded', canInstall: true })),
  updateInstall: vi.fn(async (): Promise<ManualInstall | null> => null),
  updateShowDownload: vi.fn(async () => undefined)
}))
const dialogs = vi.hoisted(() => ({
  confirm: vi.fn(async (_opts: { title: string; message?: ReactNode; danger?: boolean; confirmLabel?: string; cancelLabel?: string }) => false)
}))
/** The terminals the main process says are running. */
const terminals = vi.hoisted(() => ({ terminalList: vi.fn(async (): Promise<Array<Pick<TerminalInfo, 'id' | 'owner' | 'busy' | 'name' | 'process' | 'reminders'> & Partial<Pick<TerminalInfo, 'resumes' | 'state'>>>> => []) }))
const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn(), loading: vi.fn(() => 7), dismiss: vi.fn() }))

vi.mock('@renderer/api/client', () => ({
  api: terminals,
  updates: updatesMock,
  isElectron: true,
  isMac: true,
  newOpId: () => 'op',
  onAdarEvent: () => () => undefined
}))
vi.mock('@renderer/components/common/dialogs', () => dialogs)
vi.mock('@renderer/components/common/toast', () => ({ toast: toasts }))

import { cacheKeyOf, editorCache } from '@renderer/components/conflicts/editorCache'
import { useApp } from '@renderer/store/appStore'
import { confirmCloseWindow, confirmQuit, confirmRestartForUpdate, installUpdate, manualInstallText, pageFailed, startUpdate, stoppedByQuitting, workLostOnRestart } from './restart'
import { handleStatus } from './UpdateNotice'
import { useUpdates } from './updateStore'

const status = (canInstall: boolean): UpdateStatus =>
  ({ state: 'downloaded', currentVersion: '0.1.0', canInstall, info: { latestVersion: '0.2.0' } }) as unknown as UpdateStatus

function tab(path: string, summary = '', description = ''): RepoTab {
  return { path, name: path.split('/').pop()!, draft: { summary, description, amend: false } } as unknown as RepoTab
}

beforeEach(() => {
  vi.clearAllMocks()
  editorCache.clear()
  useApp.setState({ busy: {}, tabs: [tab('/r/app')] })
  useUpdates.setState({ status: status(true) })
})

describe('workLostOnRestart', () => {
  it('lists running operations, commit drafts and merge-tool edits', () => {
    const lines = workLostOnRestart(
      { busy: { 'push:/r/app': 'Pushing…' }, tabs: [tab('/r/app', 'Fix the bug'), tab('/r/lib', '', '  '), tab('/r/doc', '', 'body only')] },
      [
        { repo: '/r/app', path: 'a.txt' },
        { repo: '/r/app', path: 'b.txt' }
      ]
    )
    expect(lines).toEqual([
      'Pushing (still running)',
      'Unsaved commit message in app',
      'Unsaved commit message in doc',
      'Unsaved merge-tool changes to 2 conflicted files in app'
    ])
  })

  it('is empty when nothing would be lost', () => {
    expect(workLostOnRestart({ busy: {}, tabs: [tab('/r/app')] }, [])).toEqual([])
  })
})

describe('"Update" only downloads', () => {
  it('never installs (restarts) on its own, even when the download is installable', async () => {
    await startUpdate()
    expect(updatesMock.updateDownload).toHaveBeenCalledTimes(1)
    expect(updatesMock.updateInstall).not.toHaveBeenCalled()
  })
})

describe('"Restart to update"', () => {
  it('restarts right away when no work would be lost', async () => {
    expect(await confirmRestartForUpdate()).toBe(true)
    await installUpdate()
    expect(dialogs.confirm).not.toHaveBeenCalled()
    expect(updatesMock.updateInstall).toHaveBeenCalledTimes(1)
  })

  it('asks first while a git operation runs; declining keeps Adar open', async () => {
    useApp.getState().setBusy('push:/r/app', 'Pushing…')
    dialogs.confirm.mockResolvedValueOnce(false)
    await installUpdate()
    expect(dialogs.confirm).toHaveBeenCalledTimes(1)
    expect(dialogs.confirm.mock.calls[0][0]).toMatchObject({ danger: true, confirmLabel: 'Restart anyway' })
    expect(updatesMock.updateInstall).not.toHaveBeenCalled()

    dialogs.confirm.mockResolvedValueOnce(true)
    await installUpdate()
    expect(updatesMock.updateInstall).toHaveBeenCalledTimes(1)
  })

  it('asks for a drafted commit message and for unsaved merge-tool edits', async () => {
    useApp.setState({ tabs: [tab('/r/app', 'WIP: half-written message')] })
    await installUpdate()
    expect(dialogs.confirm).toHaveBeenCalledTimes(1)

    useApp.setState({ tabs: [tab('/r/app')] })
    editorCache.set(cacheKeyOf('/r/app', 'src/x.ts'), { merged: 'm', state: {} as never })
    await installUpdate()
    expect(dialogs.confirm).toHaveBeenCalledTimes(2)
    expect(updatesMock.updateInstall).not.toHaveBeenCalled()
  })

  it('asks while a terminal still runs a program, not for idle shells', async () => {
    terminals.terminalList.mockResolvedValueOnce([{ id: 't1', owner: '/r/app', busy: false, name: '', process: 'zsh', reminders: [] }])
    await installUpdate()
    expect(dialogs.confirm).not.toHaveBeenCalled()

    terminals.terminalList.mockResolvedValueOnce([
      { id: 't1', owner: '/r/app', busy: true, name: 'Claude Code', process: 'claude', reminders: [] },
      { id: 't2', owner: '/r/app', busy: true, name: '', process: 'node', reminders: [] }
    ])
    await installUpdate()
    expect(dialogs.confirm).toHaveBeenCalledTimes(1)
  })

  it('names what an agent set for later in a terminal, which ends with Adar', async () => {
    // A time Adar could not read is said without one, whatever the day these tests run on.
    terminals.terminalList.mockResolvedValueOnce([
      { id: 't1', owner: '/r/app', busy: true, name: 'Claude Code', process: 'claude', reminders: [{ id: 'a1', schedule: '', recurring: false, since: 0 }] },
      { id: 't2', owner: '/r/app', busy: false, name: '', process: 'zsh', reminders: [] }
    ])
    await installUpdate()
    expect(dialogs.confirm).toHaveBeenCalledTimes(1)
    const html = renderToStaticMarkup(<>{dialogs.confirm.mock.calls[0][0].message}</>)
    expect(html).toContain('<li>A terminal running Claude Code</li><li>A reminder, set by Claude Code in app</li>')
    // And how it is had back, which a restart for an update leaves room for.
    expect(html).toContain('<p>What an agent set for later comes back when its session is resumed in time (claude --resume).</p>')
    expect(updatesMock.updateInstall).not.toHaveBeenCalled()
  })

  it('does not ask for "Open installer" (Adar is not restarted)', async () => {
    useUpdates.setState({ status: status(false) })
    useApp.setState({ tabs: [tab('/r/app', 'draft')] })
    await installUpdate()
    expect(dialogs.confirm).not.toHaveBeenCalled()
    expect(updatesMock.updateInstall).toHaveBeenCalledTimes(1)
  })
})

describe('when Adar cannot replace itself', () => {
  it('explains how to install by hand and shows the download only when asked', async () => {
    updatesMock.updateInstall.mockResolvedValueOnce({ reason: 'cancelled', folder: 'Applications' })
    dialogs.confirm.mockResolvedValueOnce(false)
    await installUpdate()
    expect(dialogs.confirm).toHaveBeenCalledTimes(1)
    expect(dialogs.confirm.mock.calls[0][0]).toMatchObject({ title: 'Update not installed', confirmLabel: 'Show in Finder', cancelLabel: 'Not now' })
    expect(updatesMock.updateShowDownload).not.toHaveBeenCalled()
    // The "Preparing the update…" toast is gone once the dialog is up.
    expect(toasts.dismiss).toHaveBeenCalledWith(7)

    updatesMock.updateInstall.mockResolvedValueOnce({ reason: 'cancelled', folder: 'Applications' })
    dialogs.confirm.mockResolvedValueOnce(true)
    await installUpdate()
    expect(updatesMock.updateShowDownload).toHaveBeenCalledTimes(1)
    expect(toasts.error).not.toHaveBeenCalled()
  })

  it('says why for each case', () => {
    const cancelled = manualInstallText({ reason: 'cancelled', folder: 'Applications' }, '0.2.0')
    expect(cancelled.reason).toBe("Adar needs an administrator's name and password to replace itself in Applications.")
    expect(cancelled.steps).toMatch(/^To install Adar 0\.2\.0 yourself, show the download in Finder, quit Adar, then open the \.zip and drag Adar to Applications\./)
    expect(cancelled.steps).toContain('~/Applications')
    expect(manualInstallText({ reason: 'read-only', folder: 'd' }, '0.2.0').title).toBe('Move Adar to Applications')
    const failed = manualInstallText({ reason: 'failed', folder: 'Applications', error: 'Could not get administrator rights to replace Adar: The password was incorrect.' }, '0.2.0')
    expect(failed.reason).toBe('Could not get administrator rights to replace Adar: The password was incorrect.')
  })
})

describe('terminals Adar opens again', () => {
  const t = (over: Partial<TerminalInfo>) => ({ id: 't1-a', owner: '/p', busy: true, name: 'Claude Code', process: 'node', state: null, reminders: [], resumes: true, ...over }) as TerminalInfo
  const text = () => renderToStaticMarkup(<>{dialogs.confirm.mock.calls.at(-1)?.[0].message}</>)

  it('asks only for what quitting stops: not for an agent that waits in a conversation Adar goes back to', () => {
    const waiting = t({ state: 'finished' })
    const working = t({ id: 't2-a', state: 'working' })
    const asks = t({ id: 't3-a', state: 'needs-you' })
    const empty = t({ id: 't4-a', resumes: false })
    const server = t({ id: 't5-a', name: '', process: 'vite', resumes: undefined })
    const shell = t({ id: 't6-a', busy: false, resumes: false })
    const all = [waiting, working, asks, empty, server, shell]
    expect(stoppedByQuitting(all, true)).toEqual([working, asks, empty, server])
    expect(stoppedByQuitting(all, false)).toEqual([waiting, working, asks, empty, server])
  })

  it('updates without a question when every agent waits, and says what comes back when one works', async () => {
    useApp.setState({ tabs: [], busy: {} })
    dialogs.confirm.mockClear()
    terminals.terminalList.mockResolvedValueOnce([t({ state: 'finished' }), t({ id: 't2-a' })])
    expect(await confirmRestartForUpdate()).toBe(true)
    expect(dialogs.confirm).not.toHaveBeenCalled()

    terminals.terminalList.mockResolvedValueOnce([t({ state: 'working' })])
    expect(await confirmRestartForUpdate()).toBe(false)
    expect(text()).toContain('A terminal running Claude Code')
    expect(text()).toContain('go back to their conversations when Adar opens again')

    const reminders = [{ id: 'a1', schedule: '0 9 * * *', recurring: true, since: Date.now() }] as unknown as TerminalInfo['reminders']
    terminals.terminalList.mockResolvedValueOnce([t({ reminders })])
    await confirmRestartForUpdate()
    expect(text()).toContain('comes back with its conversation')
    expect(text()).not.toContain('claude --resume')
    terminals.terminalList.mockResolvedValueOnce([t({ reminders, resumes: false })])
    await confirmRestartForUpdate()
    expect(text()).toContain('claude --resume')
  })
})

describe('closing the window while Adar goes on', () => {
  it('asks only about what lives in the page', async () => {
    useApp.setState({ busy: { 'push:/r/app': 'Pushing…' }, tabs: [tab('/r/app')] })
    terminals.terminalList.mockResolvedValue([{ id: 't', owner: '/r/app', busy: true, name: 'claude', process: 'claude', reminders: [] }])
    expect(await confirmCloseWindow()).toBe(true)
    expect(dialogs.confirm).not.toHaveBeenCalled()
    useApp.setState({ tabs: [tab('/r/app', 'Fix the bug')] })
    expect(await confirmCloseWindow()).toBe(false)
    const asked = dialogs.confirm.mock.calls[0][0]
    expect(asked.title).toBe('Close the window?')
    const said = renderToStaticMarkup(<>{asked.message}</>)
    expect(said).toContain('Unsaved commit message in app')
    expect(said).not.toMatch(/claude|Pushing/)
    terminals.terminalList.mockResolvedValue([])
  })

  it('asks with a dialog of the system’s own when the page failed', async () => {
    const asks = vi.fn((_text: string) => false)
    vi.stubGlobal('window', { confirm: asks })
    terminals.terminalList.mockResolvedValue([{ id: 't', owner: '/r/app', busy: true, name: 'claude', process: 'claude', reminders: [] }])
    pageFailed(true)
    expect(await confirmQuit()).toBe(false)
    pageFailed(false)
    vi.unstubAllGlobals()
    terminals.terminalList.mockResolvedValue([])
    expect(dialogs.confirm).not.toHaveBeenCalled()
    expect(asks.mock.calls[0][0]).toMatch(/^Quit Adar\?\n[^]*claude/)
  })

  it('shows an update again when it is asked for', async () => {
    useUpdates.setState({ dismissed: '0.2.0' })
    await startUpdate()
    expect(useUpdates.getState().dismissed).toBeNull()
    useUpdates.setState({ dismissed: '0.2.0' })
    handleStatus({ ...status(true), manual: true })
    expect(useUpdates.getState().dismissed).toBeNull()
  })
})
