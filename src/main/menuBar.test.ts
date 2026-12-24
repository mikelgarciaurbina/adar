import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const notifications: Array<{ title: string; body: string; click?: () => void }> = []
const onAllSpaces = vi.hoisted(() => vi.fn())
const trays: Array<{ image: string; destroyed: boolean }> = []

vi.mock('electron', () => {
  class Tray {
    private state: { image: string; destroyed: boolean }
    constructor(image: { name: string }) {
      this.state = { image: image.name, destroyed: false }
      trays.push(this.state)
    }
    setToolTip() {}
    setTitle() {}
    setIgnoreDoubleClickEvents() {}
    on() {}
    getBounds() {
      return { x: 0, y: 0, width: 20, height: 20 }
    }
    setImage(image: { name: string }) {
      this.state.image = image.name
    }
    destroy() {
      this.state.destroyed = true
    }
  }
  return {
    app: { quit: () => undefined },
    BrowserWindow: class {
      webContents = { setWindowOpenHandler: () => undefined, on: () => undefined, send: () => undefined }
      setVisibleOnAllWorkspaces = onAllSpaces
      on() {}
      isDestroyed() {
        return false
      }
      getSize() {
        return [360, 520]
      }
      setPosition() {}
      show() {}
      focus() {}
      destroy() {}
    },
    Menu: { buildFromTemplate: () => ({ popup: () => undefined }) },
    // The file name without the folder (path.join uses backslashes on Windows).
    nativeImage: { createFromPath: (p: string) => ({ name: p.split(/[\\/]/).pop()!.replace('.png', ''), setTemplateImage: () => undefined }) },
    screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayMatching: () => ({ workArea: { x: 0, y: 25, width: 1440, height: 875 } }) },
    Tray
  }
})

import { DEFAULT_SETTINGS, type AppSettings, type RefsResult, type RepoInfo } from '@shared/types'
import { agentIn, type TerminalInfo } from '@shared/terminal'
import type { Backend } from './backend'
import { newCommitsText, MenuBar } from './menuBar'

const REPO = '/work/api'

function refs(upstreamSha: string, behind: number, branch = 'main'): RefsResult {
  return {
    head: { sha: 'local', branch, detached: false, unborn: false },
    branches: [{ name: branch, fullName: `refs/heads/${branch}`, type: 'branch', sha: 'local', isHead: true, upstream: `origin/${branch}`, ahead: 0, behind }],
    remotes: [{ name: `origin/${branch}`, fullName: `refs/remotes/origin/${branch}`, type: 'remote', sha: upstreamSha, remote: 'origin' }],
    tags: [],
    stashes: [],
    submodules: []
  }
}

let current: RefsResult
let terminals: TerminalInfo[] = []
const agent = (id: string, state: TerminalInfo['state']) => ({ id, owner: REPO, cwd: REPO, name: 'Claude Code', process: 'claude', busy: true, title: '', command: '', reminders: [], state }) as unknown as TerminalInfo
const realPlatform = process.platform

function setup(settings: Partial<AppSettings> = {}) {
  const opened: string[] = []
  const backend = {
    getRefs: async () => current,
    openRepo: async (p: string) => ({ path: p }) as RepoInfo,
    updateSettings: async (patch: Partial<AppSettings>) => ({ ...DEFAULT_SETTINGS, ...patch })
  } as unknown as Backend
  const mb = new MenuBar({
    backend,
    iconDir: '/icons',
    preload: '/preload.js',
    loadPanel: () => undefined,
    openInAdar: (repo) => void opened.push(repo ?? '(window)'),
    // The host shows the notification and keeps it; a click opens the repository.
    notify: (notice, repo) => void notifications.push({ title: notice.title, body: notice.body, click: () => void opened.push(repo) }),
    sendMenu: () => undefined,
    terminals: () => terminals,
    openTerminal: (owner, id) => void opened.push(`${owner}#${id}`),
    emit: () => undefined
  })
  mb.apply({ ...DEFAULT_SETTINGS, tabGroups: [{ id: 'g', name: 'OBSFootball', color: 'sea', repos: [REPO], collapsed: false }], ...settings })
  return { mb, opened }
}

beforeEach(() => {
  Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
  notifications.length = 0
  trays.length = 0
  current = refs('up1', 0)
  terminals = []
})

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true })
})

describe('MenuBar', () => {
  it('notifies when a fetch brings new commits to the checked-out branch, with no dot on the icon', async () => {
    const { mb, opened } = setup()
    await mb.beforeFetch(REPO)
    current = refs('up2', 3)
    await mb.afterFetch(REPO)
    expect(notifications).toEqual([expect.objectContaining({ title: 'api · OBSFootball', body: '3 new commits on main from origin.' })])
    expect(trays[0].image).toBe('trayTemplate')
    notifications[0].click?.()
    expect(opened).toEqual([REPO])
  })

  it('tells of new commits on other local branches too', async () => {
    const withOthers = (releaseSha: string, releaseBehind: number, featureSha = 'f1', featureBehind = 0): RefsResult => {
      const r = refs('up1', 0)
      for (const [name, sha, behind] of [['release/1.0', releaseSha, releaseBehind], ['feature/x', featureSha, featureBehind]] as const) {
        r.branches.push({ name, fullName: `refs/heads/${name}`, type: 'branch', sha: 'l', isHead: false, upstream: `origin/${name}`, ahead: 0, behind })
        r.remotes.push({ name: `origin/${name}`, fullName: `refs/remotes/origin/${name}`, type: 'remote', sha, remote: 'origin' })
      }
      return r
    }
    const { mb } = setup()
    current = withOthers('r1', 0)
    await mb.beforeFetch(REPO)
    current = withOthers('r2', 2)
    await mb.afterFetch(REPO)
    expect(notifications).toEqual([expect.objectContaining({ title: 'api · OBSFootball', body: '2 new commits on release/1.0 from origin.' })])

    expect(newCommitsText([{ branch: 'main', remote: 'origin', added: 3, head: true }])).toBe('3 new commits on main from origin.')
    expect(
      newCommitsText([
        { branch: 'release/1.0', remote: 'origin', added: 1, head: false },
        { branch: 'main', remote: 'origin', added: 1, head: true },
        { branch: 'feature/x', remote: 'origin', added: 2, head: false }
      ])
    ).toBe('1 new commit on main from origin. Also on release/1.0 (1) and feature/x (2).')
    const four = ['a', 'b', 'c', 'd'].map((branch) => ({ branch, remote: 'origin', added: 1, head: false }))
    expect(newCommitsText(four)).toBe('New commits on a (1), b (1), c (1) and 1 more.')
  })

  it('stays quiet when nothing new arrived, the branch changed, or notifications are off', async () => {
    const { mb } = setup()
    await mb.beforeFetch(REPO)
    await mb.afterFetch(REPO)
    await mb.beforeFetch(REPO)
    current = refs('up2', 3, 'other')
    await mb.afterFetch(REPO)
    expect(notifications).toEqual([])
    expect(trays[0].image).toBe('trayTemplate')

    const quiet = setup({ notifyNewCommits: false }).mb
    current = refs('up1', 0)
    await quiet.beforeFetch(REPO)
    current = refs('up2', 1)
    await quiet.afterFetch(REPO)
    expect(notifications).toEqual([])
  })

  it('animates the icon while network operations run and counts the panel’s own', () => {
    vi.useFakeTimers()
    try {
      const { mb } = setup()
      mb.networkStarted(true)
      expect(trays[0].image).toBe('trayFetch1Template')
      vi.advanceTimersByTime(170)
      expect(trays[0].image).toBe('trayFetch2Template')
      expect(mb.panelOperationRunning).toBe(true)
      mb.networkEnded(true)
      expect(mb.panelOperationRunning).toBe(false)
      expect(trays[0].image).toBe('trayTemplate')
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the icon only on macOS and while the setting is on', () => {
    const { mb } = setup()
    expect(trays).toHaveLength(1)
    mb.apply({ ...DEFAULT_SETTINGS, menuBarIcon: false })
    expect(trays[0].destroyed).toBe(true)
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true })
    setup()
    expect(trays).toHaveLength(1)
  })

  it('lets the panel read only repositories Adar opened', async () => {
    const { mb } = setup()
    expect(mb.isAdmitted(REPO)).toBe(false)
    expect(mb.isAdmitted(42)).toBe(false)
    mb.admit(REPO)
    expect(mb.isAdmitted(REPO)).toBe(true)
  })

  it('marks the icon while an agent needs the user, also after the panel was opened', () => {
    const { mb } = setup()
    terminals = [agent('t1', 'working')]
    mb.terminalsChanged()
    expect(trays[0].image).toBe('trayTemplate')
    terminals = [agent('t1', 'needs-you')]
    mb.terminalsChanged()
    expect(trays[0].image).toBe('trayNewTemplate')
    terminals = []
    mb.terminalsChanged()
    expect(trays[0].image).toBe('trayTemplate')
  })

  it('sends the panel no command line and nothing an agent set for later', async () => {
    const { mb } = setup()
    const own = { name: '', process: '', command: 'claude --resume 42', title: 'claude --res…', reminders: [{ id: 'r' }] } as unknown as Partial<TerminalInfo>
    terminals = [{ ...agent('t1', 'working'), ...own }, { ...agent('t2', 'working'), ...own, title: 'Fix the tax' }]
    const sent = ((await mb.handle('menuBarState', [])) as { terminals: TerminalInfo[] }).terminals
    expect(sent.map((t) => [t.name, t.title, t.command, t.reminders])).toEqual([['Claude Code', '', '', []], ['Claude Code', 'Fix the tax', '', []]])
    expect(sent.every((t) => agentIn(t))).toBe(true)
  })

  it('shows a terminal by its id, and only one there is', async () => {
    const { mb, opened } = setup()
    terminals = [agent('t1', 'needs-you')]
    expect(await mb.handle('menuBarState', [])).toEqual({ lastFetch: {}, terminals })
    await mb.handle('menuBarOpenTerminal', ['t1'])
    await mb.handle('menuBarOpenTerminal', ['gone'])
    expect(opened).toEqual([`${REPO}#t1`])
  })
})

describe('the panel’s window', () => {
  it('leaves Adar its menu, its Dock icon and its place in ⌘Tab', () => {
    const { mb } = setup()
    mb.showPanel()
    expect(onAllSpaces).toHaveBeenCalledWith(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    mb.dispose()
  })
})
