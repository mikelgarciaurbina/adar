import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, Notification, powerMonitor, powerSaveBlocker, safeStorage, shell, type MenuItemConstructorOptions } from 'electron'
import { Mobile } from './mobile'
import { IPC_EVENT_CHANNEL, IPC_INVOKE_CHANNEL, type InvokeResponse } from '@shared/api'
import { MENUBAR_METHODS, PANEL_API_METHODS, type MenuBarMethod } from '@shared/menubar'
import type { AppSettings, MenuCommand, AdarEvent, RepoInfo } from '@shared/types'
import { UPDATE_METHODS, type UpdateMethod } from '@shared/update'
import { CLI_METHODS, parseOpenRepoArgs, type CliMethod } from '@shared/cli'
import { parsePathArgs } from '@shared/files'
import { agentIn, AGENT_KINDS, AGENT_NAMES, TERMINAL_WINDOW_METHODS } from '@shared/terminal'
import { toErrorPayload } from '@shared/errors'
import { createBackend, type Backend } from './backend'
import { dispatch } from './dispatch'
import type { PlatformAdapter } from './platform'
import { bundledCliPath } from './cliPath'
import { cliStatus, installCli, uninstallCli } from './cli'
import { acceleratorFor } from '@shared/shortcuts'
import { MenuBar } from './menuBar'
import { Notices, WindowGate, type NoticeTarget, type NoticeText } from './notices'
import { endOpenRequests, pauseOpenRequests, requestOpen, resumeOpenRequests, takeOpenRequests } from './openRequests'
import { askPage, guardClose } from './closeGuard'
import { bypassQuitGuard, isQuitGuardBypassed, quitQuestion } from './quitGuard'
import { followSummon } from './summon'
import { Updater } from './updater'
import { reviveWindow } from './reviveWindow'
import { guardWebPages } from './webPages'
import { followTheme, windowBackground } from './windowTheme'

/** The installed app's bundle id on macOS (`appId` in electron-builder.yml). */
const APP_BUNDLE_ID = 'dev.adar.gitclient'

// Test hooks (development builds only): isolated user data dir and scripted screenshots.
if (!app.isPackaged && process.env['ADAR_USER_DATA']) app.setPath('userData', process.env['ADAR_USER_DATA'])
const CAPTURE_MODE = !app.isPackaged && !!process.env['ADAR_CAPTURE_STEPS']
if (CAPTURE_MODE) {
  // e2e windows are usually covered by other windows: keep painting and timers running.
  for (const sw of ['disable-backgrounding-occluded-windows', 'disable-renderer-backgrounding', 'disable-background-timer-throttling']) {
    app.commandLine.appendSwitch(sw)
  }
  // A scripted run may have a home folder of its own, with no keychain in it: macOS would ask, each time, where to store
  // Chromium's key. Its stand-in for the keychain asks for nothing and never touches the user's.
  app.commandLine.appendSwitch('use-mock-keychain')
}

// The app was called "Rama" before; carry settings and recent repos over once.
function migrateLegacyUserData(): void {
  try {
    const dir = app.getPath('userData')
    if (existsSync(join(dir, 'settings.json'))) return
    const legacy = join(app.getPath('appData'), 'Rama')
    if (!existsSync(join(legacy, 'settings.json'))) return
    mkdirSync(dir, { recursive: true })
    for (const f of ['settings.json', 'recents.json']) {
      if (existsSync(join(legacy, f))) copyFileSync(join(legacy, f), join(dir, f))
    }
  } catch {
    /* best effort */
  }
}
migrateLegacyUserData()

let mainWindow: BrowserWindow | null = null
let setTheme: ReturnType<typeof followTheme> | null = null
let setSummon: ReturnType<typeof followSummon> | null = null
let backend: Backend | null = null
let mobile: Mobile | undefined
let updater: Updater | null = null
let menuBar: MenuBar | null = null
const UPDATE_METHOD_SET: ReadonlySet<string> = new Set(UPDATE_METHODS)
const CLI_METHOD_SET: ReadonlySet<string> = new Set(CLI_METHODS)
const MENUBAR_METHOD_SET: ReadonlySet<string> = new Set(MENUBAR_METHODS)
const PANEL_API_SET: ReadonlySet<string> = new Set(PANEL_API_METHODS)
const TERMINAL_WINDOW_SET: ReadonlySet<string> = new Set(TERMINAL_WINDOW_METHODS)
/** Backend calls that talk to a remote: the menu bar icon animates while they run. */
const NETWORK_METHODS: ReadonlySet<string> = new Set(['fetch', 'pull', 'push'])
/** Calls that open a repository (past the trust check): the menu bar panel may then read it. */
const REPO_OPENING_METHODS: ReadonlySet<string> = new Set(['openRepo', 'initRepo', 'cloneRepo'])
/** Events that arrived with no window to show them (a credential prompt for a pull started from the menu bar). */
const heldEvents: AdarEvent[] = []

/** Bring the window to the front (or reopen it on macOS) after an external open request. */
function focusMainWindow(): void {
  if (!app.isReady()) return
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
  if (process.platform === 'darwin') app.focus({ steal: true })
}

// Folders and files to open from outside: Finder/Dock/`adar` CLI (macOS "open documents" event, delivered before or
// after launch), `--open-repo=<path>` launch arguments, and the file Windows and Linux start Adar with when it is
// opened with it. The renderer opens a folder as a tab, shows a Markdown file's preview and any other file to edit.
/** The files among the bare arguments of a launch (an unpackaged run's first argument is Adar's own script). */
function fileArgs(argv: readonly string[]): string[] {
  return parsePathArgs(app.isPackaged ? argv : argv.slice(1)).filter((p) => {
    try {
      return statSync(p).isFile()
    } catch {
      return false
    }
  })
}
app.on('open-file', (e, file) => {
  e.preventDefault()
  requestOpen(file)
  focusMainWindow()
})
for (const p of [...parseOpenRepoArgs(process.argv), ...fileArgs(process.argv)]) requestOpen(p)

/** Scripted runs: what clicking the last notification would do. */
let lastNotice: (() => void) | null = null

/** What a clicked notification shows waits for a window that listens (one just created hears nothing yet). */
const openGate = new WindowGate<AdarEvent>((event) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_EVENT_CHANNEL, event)
})
const OPEN_EVENTS: ReadonlySet<AdarEvent['type']> = new Set(['open-pull', 'open-agent', 'open-terminal'])
/** Counts the pages the window has had (each load, each new window): what waits for one is not given to the next. */
let pageCount = 0
/** The window's page is gone (a new one loads, or the window closed): nothing sent is heard until the next one asks. */
function pageGone(): void {
  mobile?.tabs.stop()
  pageCount++
  endOpenRequests()
  openGate.gone()
  backend?.terminals?.detachAll()
}

/** A notification was clicked: bring Adar to the front, on what it was about. */
function openNotice(target: NoticeTarget): void {
  switch (target.kind) {
    case 'repo':
      return openInAdar(target.repo)
    case 'pull':
      openInAdar(target.repo)
      return emit({ type: 'open-pull', repo: target.repo, number: target.number, view: target.view })
    case 'agent':
      openInAdar(null)
      return emit({ type: 'open-agent', path: target.path, repo: target.repo, view: target.view, ...(target.sha ? { sha: target.sha } : {}) })
    case 'terminal':
      openInAdar(null)
      return emit({ type: 'open-terminal', owner: target.owner, id: target.id })
  }
}

/** Every notification Adar shows, kept so that its click arrives (see notices.ts). */
const notices = new Notices({
  create: ({ id, title, subtitle, body }) => {
    const mac = process.platform === 'darwin'
    return new Notification({
      ...(id ? { id } : {}),
      title,
      ...(mac && subtitle ? { subtitle } : {}),
      body: mac ? body : [subtitle, body].filter(Boolean).join('\n')
    })
  },
  open: openNotice,
  ids: process.platform === 'darwin',
  history: process.platform === 'darwin' ? () => Notification.getHistory() : undefined
})

/** A system notification (new commits, pull requests, agents, terminals); a click opens `target`. */
function showNotice(notice: NoticeText, target: NoticeTarget): void {
  // Scripted runs show nothing; a {"clickNotice": true} step clicks the last one.
  if (CAPTURE_MODE) {
    console.log(`[capture] notify ${notice.title} · ${notice.subtitle} · ${notice.body}`)
    lastNotice = () => openNotice(target)
    return
  }
  if (!Notification.isSupported()) return
  notices.show(notice, target)
}

function emit(event: AdarEvent): void {
  mobile?.event(event)
  if (OPEN_EVENTS.has(event.type)) return openGate.emit(event)
  // A credential prompt for an operation started from the menu bar panel is answered in Adar's window.
  if (event.type === 'credential-request' && menuBar?.panelOperationRunning) {
    menuBar.hidePanel()
    if (!mainWindow || mainWindow.isDestroyed()) {
      heldEvents.push(event)
      focusMainWindow()
      return
    }
    focusMainWindow()
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_EVENT_CHANNEL, event)
  }
  if (event.type === 'repo-changed') menuBar?.sendToPanel(event)
  if (event.type === 'terminal-info' || event.type === 'terminal-exit') menuBar?.terminalsChanged()
}

/** The renderer is listening again (it asked for the open requests): deliver what waited for it. */
function releaseHeldEvents(): void {
  const events = heldEvents.splice(0)
  const page = pageCount
  // A moment later: every part of the page has its listeners by then.
  setTimeout(() => {
    events.forEach(emit)
    tellFullscreen()
    if (page === pageCount) openGate.ready()
  }, 300)
}

/**
 * Run a backend call, tracking network operations for the menu bar: the icon animates while they run, and a
 * fetch is compared before and after to notice new commits on the checked-out branch's upstream.
 */
async function invokeBackend(method: unknown, args: unknown, fromPanel: boolean): Promise<InvokeResponse> {
  const repo = Array.isArray(args) && typeof args[0] === 'string' ? args[0] : null
  const mb = menuBar
  if (!mb || !repo || typeof method !== 'string' || !NETWORK_METHODS.has(method)) {
    const res = await dispatch(backend!, method, args)
    if (res.ok && method === 'updateSettings') {
      mb?.apply(res.value as AppSettings)
      const patch=Array.isArray(args) ? args[0] as Partial<AppSettings> : null
      if (patch && (patch.tabGroups || patch.openTabs || 'activeTab' in patch || patch.terminalLaunchers || patch.tabColors))
        mobile?.settingsChanged(res.value as AppSettings,!!patch.tabGroups)
      setTheme?.((res.value as AppSettings).theme)
      setSummon?.(res.value as AppSettings)
    }
    if (res.ok && REPO_OPENING_METHODS.has(method as string)) mb?.admit((res.value as RepoInfo).path)
    if (res.ok && (method === 'openFolder' || REPO_OPENING_METHODS.has(method as string))) mobile?.admit(res.value as RepoInfo)
    return res
  }
  if (method === 'fetch') await mb.beforeFetch(repo)
  mb.networkStarted(fromPanel)
  try {
    const res = await dispatch(backend!, method, args)
    if (res.ok && method === 'fetch') void mb.afterFetch(repo)
    if (res.ok && method === 'cloneRepo') mobile?.admit(res.value as RepoInfo)
    return res
  } finally {
    mb.networkEnded(fromPanel)
  }
}

/** Show Adar's window and, with a path, switch to that repository (from the menu bar or a notification). */
function openInAdar(repo: string | null): void {
  if (repo) requestOpen(repo)
  focusMainWindow()
}

/** Load a renderer page (the app or the menu bar panel) from the dev server or the build. */
function loadRendererPage(win: BrowserWindow, page: 'index' | 'menubar'): void {
  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(page === 'index' ? process.env['ELECTRON_RENDERER_URL'] : `${process.env['ELECTRON_RENDERER_URL']}/${page}.html`)
  } else {
    void win.loadFile(join(__dirname, `../renderer/${page}.html`))
  }
}

function sendMenu(command: MenuCommand): void {
  emit({ type: 'menu', command })
}

const platform: PlatformAdapter = {
  isElectron: true,
  appVersion: typeof __ADAR_VERSION__ === 'string' ? __ADAR_VERSION__ : app.getVersion(),
  userDataDir: app.getPath('userData'),
  async pickDirectory(opts) {
    const options: Electron.OpenDialogOptions = {
      title: opts?.title ?? 'Select folder',
      defaultPath: opts?.defaultPath,
      properties: ['openDirectory', 'createDirectory']
    }
    const res = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0]
  },
  async pickFile(opts) {
    const options: Electron.OpenDialogOptions = { title: opts.title, defaultPath: opts.defaultPath, filters: opts.filters, properties: ['openFile'] }
    const res = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0]
  },
  async pickSaveFile(opts) {
    // Scripted runs have nobody to answer a dialog: they name the answer themselves (ADAR_CAPTURE_SAVE_AS).
    if (CAPTURE_MODE) {
      const answer = process.env['ADAR_CAPTURE_SAVE_AS'] || null
      console.log(`[capture] save dialog → ${answer ?? 'cancelled'}`)
      return answer
    }
    // The dialog itself asks before a file that is there is replaced (Linux only when told to).
    const options: Electron.SaveDialogOptions = { title: opts.title, defaultPath: opts.defaultPath, properties: ['createDirectory', 'showOverwriteConfirmation'] }
    const res = mainWindow ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options)
    return res.canceled || !res.filePath ? null : res.filePath
  },
  // The installed app is what the system opens files with; a development build is Electron's own bundle.
  bundleId: process.platform === 'darwin' && app.isPackaged ? APP_BUNDLE_ID : undefined,
  async openExternal(url) {
    if (!/^(https?|mailto):/i.test(url)) throw new Error(`Refusing to open non-web URL: ${url}`)
    // Scripted runs never open the developer's browser.
    if (CAPTURE_MODE) return void console.log(`[capture] open ${url}`)
    await shell.openExternal(url)
  },
  async showInFolder(path) {
    shell.showItemInFolder(path)
  },
  async openFile(path) {
    // Scripted runs never open the developer's apps.
    if (CAPTURE_MODE) return void console.log(`[capture] open file ${path}`)
    const failed = await shell.openPath(path)
    if (failed) throw new Error(failed)
  },
  notify(repo, notice) {
    showNotice(notice, { kind: 'pull', repo, number: notice.number, view: notice.open })
  },
  notifyAgent(notice) {
    showNotice(notice, { kind: 'agent', ...notice.open })
  },
  notifyTerminal(notice) {
    showNotice(notice, { kind: 'terminal', ...notice.open })
  },
  launchersFound(ids) {
    for (const id of AGENT_KINDS) {
      const entry = Menu.getApplicationMenu()?.getMenuItemById(`terminal-${id}`)
      if (entry) entry.visible = ids.includes(id)
    }
  },
  fetch: (input, init) => net.fetch(input, init),
  // Development only (scripted e2e runs): a fake GitHub API on this machine.
  githubApi: !app.isPackaged && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env['ADAR_GITHUB_API'] ?? '') ? process.env['ADAR_GITHUB_API'] : undefined,
  githubWeb: !app.isPackaged && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env['ADAR_GITHUB_WEB'] ?? '') ? process.env['ADAR_GITHUB_WEB'] : undefined,
  githubClientId: !app.isPackaged ? process.env['ADAR_GITHUB_CLIENT_ID'] || undefined : undefined,
  bitbucketApi: !app.isPackaged && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env['ADAR_BITBUCKET_API'] ?? '') ? process.env['ADAR_BITBUCKET_API'] : undefined,
  gitlabCom: !app.isPackaged && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env['ADAR_GITLAB_URL'] ?? '') ? process.env['ADAR_GITLAB_URL'] : undefined,
  azureDevOps: !app.isPackaged && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env['ADAR_AZURE_URL'] ?? '') ? process.env['ADAR_AZURE_URL'] : undefined,
  allowLoopbackServers: !app.isPackaged && process.env['ADAR_HOSTING_LOOPBACK'] === '1',
  secrets: {
    // Linux without a keyring would fall back to a hard-coded key: no better than clear text.
    available: () =>
      app.isReady() && safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (data) => safeStorage.decryptString(data)
  }
}

/** Never measured in the page: with a notch, a window in full screen is shorter than its screen. */
function tellFullscreen(): void {
  emit({ type: 'window-fullscreen', fullscreen: !!mainWindow?.isFullScreen() })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: 'Adar',
    backgroundColor: windowBackground(nativeTheme.shouldUseDarkColors),
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 14, y: 15 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: false,
      backgroundThrottling: !CAPTURE_MODE
    }
  })
  guardWebPages(mainWindow.webContents, emit)

  mainWindow.on('focus', () => emit({ type: 'window-focus', focused: true }))
  mainWindow.on('blur', () => emit({ type: 'window-focus', focused: false }))
  mainWindow.on('enter-full-screen', tellFullscreen)
  mainWindow.on('leave-full-screen', tellFullscreen)
  mainWindow.webContents.on('did-finish-load', tellFullscreen)
  mainWindow.on('ready-to-show', () => mainWindow?.show())

  // Never let the renderer navigate away or open new windows inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (url === mainWindow?.webContents.getURL()) return
    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl && url.startsWith(devUrl)) return
    e.preventDefault()
  })

  reviveWindow(mainWindow.webContents)
  loadRendererPage(mainWindow, 'index')

  // Open requests and what a clicked notification opens, arriving while the page (re)loads, wait until the renderer
  // asks for them. A load that begins only pauses them: when it went nowhere (a navigation refused above) the same
  // page is still there and they go on; a new page ('did-navigate') starts over.
  // Terminals go on without a window (or while it reloads): nothing draws them until it attaches again.
  let sameDocument = false
  mainWindow.webContents.on('did-start-loading', () => {
    sameDocument = true
    pauseOpenRequests()
    openGate.paused()
  })
  mainWindow.webContents.on('did-navigate', () => {
    sameDocument = false
    pageGone()
  })
  mainWindow.webContents.on('did-stop-loading', () => {
    if (!sameDocument) return
    sameDocument = false
    resumeOpenRequests()
    openGate.resumed()
  })
  // On macOS Adar goes on without its window, terminals included; elsewhere closing it is quitting.
  const quits = process.platform !== 'darwin'
  guardClose(mainWindow, {
    bypassed: isQuitGuardBypassed,
    ask: quits ? 'window.__adarConfirmQuit?.() ?? true' : 'window.__adarConfirmClose?.() ?? true',
    agreed: () => quits && bypassQuitGuard()
  })
  mainWindow.on('closed', () => {
    pageGone()
    mainWindow = null
  })

  const steps = process.env['ADAR_CAPTURE_STEPS']
  if (!app.isPackaged && steps) {
    mainWindow.webContents.once('did-finish-load', () => void runCaptureSteps(steps))
  }
}

/**
 * Scripted e2e capture for development: ADAR_CAPTURE_STEPS points at a JSON array of
 * {wait: ms} | {js: "expression"} | {jsFile: "/abs/file.js"} | {shot: "name"} | {size: [w, h]} steps. Screenshots go to
 * ADAR_CAPTURE_DIR (default: cwd). Results of js steps are printed to stdout. Quits when done.
 * {drop: {files: ["/abs/file"], on: "selector", hold?: true}} drags files in from outside onto the middle of an
 * element, as the system does (the page gets real files, with their paths); with `hold` they stay over it, not dropped.
 * {cdp: [{method, params, at?, wait?}]} sends DevTools protocol commands in order, such as Input.dispatchKeyEvent for
 * keys as the keyboard sends them (with `autoRepeat` for a held key) and Input.dispatchMouseEvent for the mouse; `at`
 * is an expression run in the page whose result (as {x, y}) is added to the params.
 * {menu: "command"} sends a command of the native menu, as its item or its shortcut does (keys sent through `cdp` never
 * reach the menu: on macOS ⌘W, ⌘D and the like are the menu's before the page sees them).
 */
async function runCaptureSteps(file: string): Promise<void> {
  const fs = await import('node:fs/promises')
  const outDir = process.env['ADAR_CAPTURE_DIR'] || process.cwd()
  type Step = {
    wait?: number
    js?: string
    jsFile?: string
    shot?: string
    size?: [number, number]
    panel?: boolean
    panelJs?: string
    panelShot?: string
    clickNotice?: boolean
    drop?: { files: string[]; on: string; hold?: boolean }
    cdp?: Array<{ method: string; params?: Record<string, unknown>; at?: string; wait?: number }>
    menu?: MenuCommand
  }
  try {
    const list = JSON.parse(await fs.readFile(file, 'utf8')) as Step[]
    for (const step of list) {
      const win = mainWindow
      if (!win) break
      if (step.size) win.setContentSize(step.size[0], step.size[1])
      if (step.wait) await new Promise((r) => setTimeout(r, step.wait))
      if (step.clickNotice) {
        console.log(lastNotice ? '[capture] notice clicked' : '[capture] no notice to click')
        lastNotice?.()
      }
      if (step.menu) {
        sendMenu(step.menu)
        console.log(`[capture] menu: ${step.menu}`)
      }
      if (step.jsFile) step.js = await fs.readFile(step.jsFile, 'utf8')
      if (step.js) {
        try {
          const res = await win.webContents.executeJavaScript(step.js, true)
          console.log(`[capture] js → ${JSON.stringify(res)?.slice(0, 2000)}`)
        } catch (err) {
          console.log(`[capture] js error: ${String(err)}`)
        }
      }
      if (step.drop) {
        try {
          const middle = `(() => { const r = document.querySelector(${JSON.stringify(step.drop.on)})?.getBoundingClientRect(); return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null })()`
          const at = (await win.webContents.executeJavaScript(middle, true)) as { x: number; y: number } | null
          if (!at) throw new Error(`nothing matches ${step.drop.on}`)
          const dbg = win.webContents.debugger
          if (!dbg.isAttached()) dbg.attach('1.3')
          const data = { items: [], files: step.drop.files, dragOperationsMask: 1 }
          for (const type of step.drop.hold ? ['dragEnter', 'dragOver'] : ['dragEnter', 'dragOver', 'drop']) {
            await dbg.sendCommand('Input.dispatchDragEvent', { type, x: at.x, y: at.y, data })
            await new Promise((r) => setTimeout(r, 120))
          }
          console.log(`[capture] ${step.drop.hold ? 'dragged' : 'dropped'} ${step.drop.files.length} file(s) on ${step.drop.on}`)
        } catch (err) {
          console.log(`[capture] drop error: ${String(err)}`)
        }
      }
      if (step.cdp) {
        try {
          const dbg = win.webContents.debugger
          if (!dbg.isAttached()) dbg.attach('1.3')
          for (const c of step.cdp) {
            const where = c.at ? ((await win.webContents.executeJavaScript(c.at, true)) as Record<string, unknown>) : {}
            await dbg.sendCommand(c.method, { ...c.params, ...where })
            await new Promise((r) => setTimeout(r, c.wait ?? 30))
          }
          console.log(`[capture] cdp: ${step.cdp.length} command(s)`)
        } catch (err) {
          console.log(`[capture] cdp error: ${String(err)}`)
        }
      }
      // The menu bar panel: {"panel": true} opens it, {"panelJs"} runs in it, {"panelShot"} captures it.
      if (step.panel && menuBar) {
        menuBar.stayOpen = true
        menuBar.showPanel()
      }
      const panel = menuBar?.panelWindow()
      if (step.panelJs && panel) {
        try {
          const res = await panel.webContents.executeJavaScript(step.panelJs, true)
          console.log(`[capture] panel js → ${JSON.stringify(res)?.slice(0, 2000)}`)
        } catch (err) {
          console.log(`[capture] panel js error: ${String(err)}`)
        }
      }
      if (step.panelShot && panel) {
        try {
          const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out')), 8000))
          const img = await Promise.race([panel.webContents.capturePage(), timeout])
          const path = join(outDir, `${step.panelShot}.png`)
          await fs.writeFile(path, img.toPNG())
          console.log(`[capture] saved ${path}`)
        } catch (err) {
          console.log(`[capture] panel shot error: ${String(err)}`)
        }
      }
      if (step.shot) {
        // Make sure the latest DOM state is painted before capturing.
        win.webContents.invalidate()
        await win.webContents
          .executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))', true)
          .catch(() => undefined)
        const img = await win.webContents.capturePage()
        const path = join(outDir, `${step.shot}.png`)
        await fs.writeFile(path, img.toPNG())
        console.log(`[capture] saved ${path}`)
      }
    }
  } catch (err) {
    console.log(`[capture] failed: ${String(err)}`)
  } finally {
    bypassQuitGuard()
    app.quit()
  }
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin'
  const item = (label: string, command: MenuCommand): MenuItemConstructorOptions => ({
    label,
    accelerator: acceleratorFor(command, isMac),
    click: () => sendMenu(command)
  })

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              item('About Adar', 'about'),
              { label: 'Check for Updates…', click: () => void updater?.updateCheck(true) },
              item("What's New in Adar", 'whats-new'),
              item('Install Command Line Tool…', 'install-cli'),
              { type: 'separator' },
              item('Settings…', 'settings'),
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' }
            ]
          } satisfies MenuItemConstructorOptions
        ]
      : []),
    {
      label: 'File',
      submenu: [
        item('Open Project…', 'open-repo'),
        ...(process.platform === 'win32' ? [item('Open Repository in WSL…', 'open-repo-wsl')] : []),
        item('Clone Repository…', 'clone-repo'),
        item('Init Repository…', 'init-repo'),
        { type: 'separator' },
        item('New Draft', 'new-draft'),
        item('Open File…', 'open-file'),
        item('Open Markdown File…', 'open-markdown'),
        { type: 'separator' },
        item('Close Tab', 'close-tab'),
        item('Reopen the Last Closed Project', 'reopen-tab'),
        item('Last Project Used', 'next-tab'),
        item('Project Used Longest Ago', 'prev-tab'),
        ...(isMac ? [] : [{ type: 'separator' } as const, item('Settings…', 'settings'), { role: 'quit' } as const])
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        item('Find…', 'search-commits'),
        item('Command Palette…', 'command-palette')
      ]
    },
    {
      label: 'View',
      submenu: [
        item('Refresh', 'refresh'),
        item('Edit Files', 'show-files'),
        { type: 'separator' },
        item('Toggle Left Panel', 'toggle-left-panel'),
        item('Filter Branches', 'focus-branch-filter'),
        item('Toggle Right Panel', 'toggle-right-panel'),
        item('Focus Mode', 'toggle-focus'),
        item('Agents', 'show-agents'),
        item('Next Agent That Needs You', 'next-agent'),
        { type: 'separator' },
        item('Zoom In', 'zoom-in'),
        // Where = needs Shift, as on a Spanish keyboard, + has a key of its own.
        { ...item('Zoom In', 'zoom-in'), accelerator: 'CmdOrCtrl+Plus', visible: false, acceleratorWorksWhenHidden: true },
        item('Zoom Out', 'zoom-out'),
        item('Actual Size', 'zoom-reset'),
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' }
      ]
    },
    {
      label: 'Repository',
      submenu: [
        item('Fetch All', 'fetch'),
        item('Pull', 'pull'),
        item('Push', 'push'),
        { type: 'separator' },
        item('Create Branch…', 'create-branch'),
        item('Stash', 'stash'),
        item('Pop Stash', 'pop-stash'),
        { type: 'separator' },
        item('Stage All Changes', 'stage-all'),
        item('Commit', 'commit'),
        { type: 'separator' },
        item('Undo Last Git Action', 'undo'),
        item('Redo Git Action', 'redo'),
        item('Recover Lost Commits…', 'recover-lost-commits'),
        item('Show Reflog', 'show-reflog'),
        { type: 'separator' },
        item('Pull Requests', 'pull-requests'),
        item('Review Pull Request', 'review-pull-request'),
        { type: 'separator' },
        item('Open in External Terminal', 'open-in-terminal'),
        item(isMac ? 'Reveal in Finder' : 'Show in Folder', 'open-in-finder')
      ]
    },
    {
      // Cmd shortcuts on macOS, as in other terminals; elsewhere Ctrl belongs to the shell, so only Ctrl+Shift ones.
      label: 'Terminal',
      submenu: [
        item('Switch Between Graph and Terminal', 'toggle-terminal'),
        item('Show the Terminal', 'view-terminal'),
        item('Show the Graph', 'view-graph'),
        item('Show the Files', 'view-files'),
        item('Terminal Below, On or Off', 'view-both'),
        { type: 'separator' },
        item('New Terminal', 'terminal-new'),
        // Shown once their program was found on this computer (launchersFound).
        ...AGENT_KINDS.map((k) => ({ ...item(`New Terminal: ${AGENT_NAMES[k]}`, `terminal-${k}`), id: `terminal-${k}`, visible: false })),
        item('Split Right', 'terminal-split-right'),
        item('Split Down', 'terminal-split-down'),
        { type: 'separator' },
        item('Zoom Pane', 'terminal-zoom'),
        item('Equalize Splits', 'terminal-equalize'),
        item('Next Pane', 'terminal-next-pane'),
        item('Previous Pane', 'terminal-prev-pane'),
        item('Next Terminal Tab', 'terminal-next-tab'),
        item('Previous Terminal Tab', 'terminal-prev-tab'),
        { type: 'separator' },
        // In a terminal, Find Commit (Cmd+F), Toggle Right Panel (Cmd+K) and Close Tab (Cmd+W) mean these.
        item('Find in Terminal…', 'terminal-find'),
        item('Clear', 'terminal-clear'),
        item('Close Pane', 'terminal-close')
      ]
    },
    {
      role: 'window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [{ type: 'separator' } as const, { role: 'front' } as const] : [])]
    },
    { role: 'help', submenu: [item('Keyboard Shortcuts', 'shortcuts')] }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// One instance per user-data dir: settings/recents/askpass files are shared.
const gotLock =
  process.env['ADAR_USER_DATA'] && !app.isPackaged ? true : app.requestSingleInstanceLock({ openRepo: parseOpenRepoArgs(process.argv) })
if (!gotLock) app.quit()
app.on('second-instance', (_e, argv, _cwd, additionalData) => {
  // A second launch (e.g. `Adar --open-repo=/path`) forwards its folders here, then exits.
  const fromData = (additionalData as { openRepo?: unknown } | null)?.openRepo
  const paths = new Set([
    ...parseOpenRepoArgs(argv),
    ...fileArgs(argv),
    ...(Array.isArray(fromData) ? parseOpenRepoArgs(fromData.map((p) => `--open-repo=${String(p)}`)) : [])
  ])
  for (const p of paths) requestOpen(p)
  focusMainWindow()
})

app.whenReady().then(() => {
  app.setName('Adar')
  // Packaged builds get the icon from the bundle; show it in the Dock during development too.
  if (process.platform === 'darwin' && !app.isPackaged) {
    const icon = join(__dirname, '../../resources/icon.png')
    if (existsSync(icon)) app.dock?.setIcon(icon)
  }
  backend = createBackend({ platform, emit })
  const b = backend
  if (process.platform === 'darwin') {
    mobile = new Mobile({
      backend: b, dataDir: platform.userDataDir, secrets:platform.secrets,emit,
      window: { present: () => !!mainWindow && !mainWindow.isDestroyed(), show: focusMainWindow },
      battery: () => powerMonitor.isOnBatteryPower(),
      preventSleep: () => {
        const id = powerSaveBlocker.start('prevent-app-suspension')
        return () => powerSaveBlocker.stop(id)
      }
    })
    powerMonitor.on('on-ac', () => mobile?.powerChanged())
    powerMonitor.on('on-battery', () => mobile?.powerChanged())
    powerMonitor.on('suspend', () => mobile?.suspend())
    powerMonitor.on('resume', () => mobile?.resume())
    mobile.resume()
  }
  updater = new Updater({
    currentVersion: platform.appVersion,
    emit: (status) => emit({ type: 'update-status', status }),
    getSettings: () => b.getSettings(),
    updateSettings: (patch) => b.updateSettings(patch)
  })

  menuBar = new MenuBar({
    backend: b,
    // Dev: resources/ next to out/ (npm run dev), or in the working directory for builds elsewhere (scripts/e2e.sh).
    iconDir: app.isPackaged ? join(process.resourcesPath, 'tray') : [join(__dirname, '../../resources/tray'), join(process.cwd(), 'resources/tray')].find((d) => existsSync(d)) ?? '',
    preload: join(__dirname, '../preload/index.js'),
    loadPanel: (win) => loadRendererPage(win, 'menubar'),
    openInAdar,
    notify: (notice, repo) => showNotice(notice, { kind: 'repo', repo }),
    sendMenu,
    terminals: () => (b.terminals?.list() ?? []).filter((t) => agentIn(t)),
    openTerminal: (owner, id) => openNotice({ kind: 'terminal', owner, id }),
    mark: app.isPackaged ? undefined : 'dev',
    emit
  })
  setTheme = followTheme(nativeTheme, () => mainWindow)
  // A scripted run leaves the developer's keys alone.
  if (!CAPTURE_MODE) setSummon = followSummon({ window: () => mainWindow, show: focusMainWindow })
  // Notifications an earlier run left in Notification Center open their project again.
  if (!CAPTURE_MODE) void notices.restore()
  void b.getSettings().then(
    (s) => {
      menuBar?.apply(s)
      setTheme?.(s.theme)
      setSummon?.(s)
    },
    () => undefined
  )

  ipcMain.handle(IPC_INVOKE_CHANNEL, (event, method: unknown, args: unknown) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
      return { ok: false, error: { message: 'Untrusted frame', code: 'INVALID_ARGUMENT' } }
    }
    // The menu bar panel may read a repository and fetch, pull or push, and drive its own window; nothing else.
    if (menuBar?.isPanel(event.sender)) {
      const a = Array.isArray(args) ? args : []
      if (typeof method === 'string' && MENUBAR_METHOD_SET.has(method)) {
        return menuBar.handle(method as MenuBarMethod, a).then((value) => ({ ok: true, value: value ?? null }), (err) => ({ ok: false, error: toErrorPayload(err) }))
      }
      if (typeof method === 'string' && PANEL_API_SET.has(method)) {
        if (method !== 'getSettings' && !menuBar.isAdmitted(a[0])) {
          return { ok: false, error: { message: 'Adar has not opened this repository', code: 'INVALID_ARGUMENT' } }
        }
        return invokeBackend(method, args, true)
      }
      return { ok: false, error: { message: 'Not available in the menu bar panel', code: 'INVALID_ARGUMENT' } }
    }
    // Otherwise only accept calls from our own main frame.
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      return { ok: false, error: { message: 'Untrusted sender', code: 'INVALID_ARGUMENT' } }
    }
    if (method === 'mobileTabReply' && mobile && event.senderFrame === mainWindow.webContents.mainFrame && Array.isArray(args)) {
      return { ok:true, value:mobile.tabs.reply(args[0]) }
    }
    if (method === 'mobileAdmin' && mobile && event.senderFrame === mainWindow.webContents.mainFrame && Array.isArray(args)) {
      return mobile.admin(args[0]).then(value => ({ ok: true, value }), err => ({ ok: false, error: toErrorPayload(err) }))
    }
    if (typeof method === 'string' && CLI_METHOD_SET.has(method)) {
      const a = Array.isArray(args) ? args : []
      const source = bundledCliPath()
      const run = async (): Promise<unknown> => {
        switch (method as CliMethod) {
          case 'cliTakeOpenRequests':
            releaseHeldEvents()
            return takeOpenRequests((p) => emit({ type: 'open-repo-request', path: p }))
          case 'cliStatus':
            return cliStatus(source)
          case 'cliInstall':
            return installCli(source, !!(a[0] as { force?: boolean } | undefined)?.force)
          case 'cliUninstall':
            return uninstallCli(source)
        }
      }
      return run().then((value) => ({ ok: true, value: value ?? null }), (err) => ({ ok: false, error: toErrorPayload(err) }))
    }
    if (typeof method === 'string' && TERMINAL_WINDOW_SET.has(method)) {
      // A shell needs Ctrl+W, Ctrl+R, Ctrl+K… for itself; on macOS the menu's shortcuts are Cmd ones and stay.
      if (process.platform !== 'darwin') mainWindow.webContents.setIgnoreMenuShortcuts((Array.isArray(args) ? args[0] : false) === true)
      return { ok: true, value: null }
    }
    if (typeof method === 'string' && UPDATE_METHOD_SET.has(method)) {
      const fn = updater![method as UpdateMethod] as (...a: unknown[]) => Promise<unknown>
      return fn
        .apply(updater, Array.isArray(args) ? args : [])
        .then((value) => ({ ok: true, value: value ?? null }), (err) => ({ ok: false, error: toErrorPayload(err) }))
    }
    return invokeBackend(method, args, false)
  })

  buildMenu()
  createWindow()
  updater.start()

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

let quitCheckRunning = false
let quitPhase: 'running' | 'stopping' | 'ready' = 'running'
app.on('before-quit', (e) => {
  if (quitPhase === 'ready') return
  if (quitPhase === 'stopping') {
    e.preventDefault()
    return
  }
  // Ask the renderer before quitting when work would be lost (git operation running, drafts…).
  if (!isQuitGuardBypassed() && mainWindow && !mainWindow.isDestroyed()) {
    e.preventDefault()
    if (quitCheckRunning) return
    quitCheckRunning = true
    void askPage(mainWindow.webContents, 'window.__adarConfirmQuit?.() ?? true').then((ok) => {
      quitCheckRunning = false
      if (ok) {
        bypassQuitGuard()
        app.quit()
      }
    })
    return
  }
  // No window to ask in: what an agent set for later in a terminal would be lost with nobody looking.
  const question = isQuitGuardBypassed() ? '' : quitQuestion(backend?.terminals?.list() ?? [], Date.now())
  if (question) {
    e.preventDefault()
    if (quitCheckRunning) return
    quitCheckRunning = true
    void dialog
      .showMessageBox({ type: 'warning', message: 'Quit Adar?', detail: question, buttons: ['Quit Anyway', 'Cancel'], defaultId: 1, cancelId: 1 })
      .then(
        ({ response }) => response === 0,
        () => true
      )
      .then((ok) => {
        quitCheckRunning = false
        if (ok) {
          bypassQuitGuard()
          app.quit()
        } else if (process.platform !== 'darwin' && BrowserWindow.getAllWindows().length === 0) {
          // Elsewhere than macOS Adar was quitting because its window closed: it goes on, so it gets one again.
          createWindow()
        }
      })
    return
  }
  // Once confirmed, stop accepting mobile input immediately. Let terminal
  // exit callbacks and pending settings writes finish before Node shuts down.
  // A shell ignoring SIGHUP must not hold up an update or a normal quit.
  if (!backend) return
  e.preventDefault()
  quitPhase = 'stopping'
  bypassQuitGuard()
  updater?.stop()
  mobile?.dispose()
  mobile = undefined
  menuBar?.dispose()
  const finish = () => {
    if (quitPhase !== 'stopping') return
    clearTimeout(deadline)
    quitPhase = 'ready'
    app.quit()
  }
  const deadline = setTimeout(finish, 2500)
  void backend.dispose().then(finish, finish)
})
