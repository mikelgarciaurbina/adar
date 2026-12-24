import { session, type Session, type WebContents, type WebPreferences } from 'electron'
import { isWebUrl, WEB_PARTITION, type WebRefusal } from '@shared/web'

const LOCKED: WebPreferences = {
  nodeIntegration: false,
  nodeIntegrationInSubFrames: false,
  nodeIntegrationInWorker: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  safeDialogs: true,
  spellcheck: false
}
const ALLOWED = 'clipboard-sanitized-write'

type Tell = (refused: WebRefusal) => void

const guarded = new WeakSet<Session>()

function guardSession(tell: Tell): void {
  const web = session.fromPartition(WEB_PARTITION)
  if (guarded.has(web)) return
  guarded.add(web)
  web.setPermissionRequestHandler((_page, permission, answer) => answer(permission === ALLOWED))
  web.setPermissionCheckHandler((_page, permission) => permission === ALLOWED)
  web.setDevicePermissionHandler(() => false)
  web.on('will-download', (e, item, page) => {
    e.preventDefault()
    if (page && isWebUrl(item.getURL())) tell({ type: 'web-refused', page: page.id, what: 'download', url: item.getURL() })
  })
  web.setUserAgent(web.getUserAgent().replace(/ (?:adar|electron)\/\S+/gi, ''))
}

function guardPage(page: WebContents, tell: Tell): void {
  page.setWindowOpenHandler(({ url, disposition }) => {
    if (disposition === 'new-window') tell({ type: 'web-refused', page: page.id, what: 'window', url: page.getURL() })
    else if (isWebUrl(url)) void page.loadURL(url).catch(() => undefined)
    return { action: 'deny' }
  })
  // An address set from the window comes with no 'will-navigate'. Stopped once Electron has told everyone: stopping a
  // navigation from inside this event crashes the whole app, with every terminal in it.
  page.on('did-start-navigation', (e) => {
    if (!e.isMainFrame || e.url === 'about:blank' || isWebUrl(e.url)) return
    setImmediate(() => !page.isDestroyed() && page.stop())
  })
  page.on('will-navigate', (e) => !isWebUrl(e.url) && e.preventDefault())
  page.on('will-redirect', (e) => e.isMainFrame && !isWebUrl(e.url) && e.preventDefault())
  // Prevented, the page is left: one that asks to stay could never be closed.
  page.on('will-prevent-unload', (e) => e.preventDefault())
  // Left alone, Electron hands over the first certificate of the keychain.
  page.on('select-client-certificate', (e, _url, _list, answer) => {
    e.preventDefault()
    ;(answer as () => void)()
  })
}

export function guardWebPages(host: WebContents, tell: Tell): void {
  guardSession(tell)
  host.on('will-attach-webview', (e, prefs, params) => {
    if (params['partition'] !== WEB_PARTITION || !isWebUrl(params['src'])) return e.preventDefault()
    delete prefs.preload
    Object.assign(prefs, LOCKED)
  })
  host.on('did-attach-webview', (_e, page) => guardPage(page, tell))
}
