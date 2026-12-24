import { useEffect, useLayoutEffect, useRef } from 'react'
import type { WebviewTag } from 'electron'
import { ArrowLeft, ExternalLink, RotateCw, X } from 'lucide-react'
import { api, isMac, onAdarEvent } from '@renderer/api/client'
import { Button, IconButton } from '@renderer/components/common/Button'
import { toast } from '@renderer/components/common/toast'
import { currentTerminal, focusTerminal, useTerminals } from '@renderer/components/terminal/terminalStore'
import { setWindowFocus } from '@renderer/lib/windowFocus'
import { describeError } from '@shared/errors'
import { isWebUrl, WEB_PARTITION, type WebRefusal } from '@shared/web'
import { addressOf, changePage, clampShare, closePage, errorOf, goBack, keepShare, orphansOf, refusedIn, reloadPage, setGuest, setShare, useWeb } from './webStore'
import './web.css'

const ABORTED = -3

const openOutside = (url: string): void => void api.openExternal(url).catch((err: unknown) => toast.error(describeError(err)))

let told: { id: number; page: number; what: string } | null = null
function tellRefused(refused: WebRefusal): void {
  if (refusedIn(refused) !== 'beside') return
  if (told?.page === refused.page && told.what === refused.what) toast.dismiss(told.id)
  const message = refused.what === 'download' ? 'Files are downloaded in your browser' : 'This page opens another window, which only your browser can do'
  const id = toast.info(message, { actions: [{ label: 'Open in your browser', onClick: () => openOutside(refused.url) }] })
  told = { id, page: refused.page, what: refused.what }
}

export function leavePage(owner: string): void {
  closePage(owner)
  const terminal = currentTerminal(owner)
  if (terminal) focusTerminal(terminal)
}

export function pageWithKeyboard(): string | null {
  const at = document.activeElement
  return at?.closest('.web-guest, .web-pane') ? useWeb.getState().shown : null
}

function Divider() {
  const share = useWeb((s) => s.share)
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const el = e.currentTarget
    const box = el.parentElement?.parentElement?.getBoundingClientRect()
    if (!box) return
    el.setPointerCapture(e.pointerId)
    document.body.classList.add('ui-resizing')
    const move = (ev: PointerEvent) => setShare(clampShare((box.right - ev.clientX) / box.width))
    const up = () => {
      document.body.classList.remove('ui-resizing')
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      keepShare()
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? 0.05 : e.key === 'ArrowRight' ? -0.05 : 0
    if (!step) return
    e.preventDefault()
    setShare(share + step)
    keepShare()
  }
  return (
    <div
      className="web-divider"
      role="separator"
      tabIndex={0}
      aria-label="Width of the page"
      aria-orientation="vertical"
      aria-valuenow={Math.round(share * 100)}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    />
  )
}

export function WebPane({ owner }: { owner: string }) {
  const page = useWeb((s) => s.pages[owner])
  const share = useWeb((s) => s.share)
  useLayoutEffect(() => {
    useWeb.setState({ shown: owner })
    return () => useWeb.setState((s) => (s.shown === owner ? { shown: null } : s))
  }, [owner])
  // The keyboard stays here when what had it goes: ⌘W would be the terminal's.
  const pane = useRef<HTMLElement>(null)
  const failed = !!page?.error
  useLayoutEffect(() => {
    if (failed && document.activeElement?.closest('.web-guest')) pane.current?.focus()
  }, [failed])
  if (!page) return null
  const again = () => {
    pane.current?.focus()
    reloadPage(owner)
  }
  return (
    <section ref={pane} tabIndex={-1} className="web-pane" style={{ flexBasis: `${share * 100}%` }} aria-label="Web page">
      <Divider />
      <header className="web-bar" onMouseDown={(e) => e.preventDefault()}>
        <IconButton size="sm" label="Back" disabled={!page.back} onClick={() => goBack(owner)}>
          <ArrowLeft size={14} />
        </IconButton>
        <IconButton size="sm" label="Reload" className={page.loading ? 'web-loading' : ''} onClick={() => reloadPage(owner)}>
          <RotateCw size={14} />
        </IconButton>
        <span className="web-address" data-tip={page.url}>
          {addressOf(page.url)}
        </span>
        <IconButton size="sm" label={`Open in your browser (${isMac ? '⇧⌘-click' : 'Ctrl+Shift-click'} on a link)`} onClick={() => openOutside(page.url)}>
          <ExternalLink size={14} />
        </IconButton>
        <IconButton size="sm" label="Close the page" onClick={() => leavePage(owner)}>
          <X size={14} />
        </IconButton>
      </header>
      <div className="web-slot">
        {page.error && (
          <div className="web-error" role="alert">
            <b>{page.error.title}</b>
            <span>{page.error.detail}</span>
            <div>
              <Button onClick={again}>Try again</Button>
              <Button variant="ghost" onClick={() => openOutside(page.url)}>
                Open in your browser
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

function Guest({ owner }: { owner: string }) {
  const host = useRef<HTMLDivElement>(null)
  const front = useWeb((s) => s.shown === owner && !s.pages[owner]?.error)
  useLayoutEffect(() => {
    const el = document.createElement('webview') as WebviewTag
    el.setAttribute('partition', WEB_PARTITION)
    // Without it a link to a new window is dropped before the main process can open it here.
    el.setAttribute('allowpopups', '')
    el.setAttribute('src', useWeb.getState().pages[owner]?.url ?? '')
    const moved = (e: { url: string }) => changePage(owner, { url: e.url, back: el.canGoBack(), error: null })
    el.addEventListener('did-navigate', moved)
    el.addEventListener('did-navigate-in-page', (e) => e.isMainFrame && moved(e))
    el.addEventListener('did-start-loading', () => changePage(owner, { loading: true }))
    el.addEventListener('did-stop-loading', () => {
      const url = useWeb.getState().pages[owner]?.error ? '' : el.getURL()
      changePage(owner, { loading: false, ...(isWebUrl(url) ? { url } : {}) })
    })
    el.addEventListener('did-fail-load', (e) => {
      if (!e.isMainFrame || e.errorCode === ABORTED) return
      changePage(owner, { url: e.validatedURL, loading: false, back: el.canGoBack(), error: errorOf(e.errorCode, e.errorDescription, e.validatedURL) })
    })
    el.addEventListener('render-process-gone', () => changePage(owner, { loading: false, error: { title: 'The page stopped working', detail: '' } }))
    host.current?.append(el)
    setGuest(owner, el)
    return () => {
      setGuest(owner, null)
      el.remove()
    }
  }, [owner])
  return <div ref={host} className={`web-guest${front ? ' web-guest-front' : ''}`} />
}

/** Every open page, kept while its project is not in front: moved in the document, a page would load again. */
export function WebLayer() {
  const pages = useWeb((s) => s.pages)
  const workspaces = useTerminals((s) => s.workspaces)
  const owners = Object.keys(pages)
  const orphan = orphansOf(pages, workspaces)[0]
  useEffect(
    () =>
      onAdarEvent((ev) => {
        if (ev.type === 'web-refused') tellRefused(ev)
        else if (ev.type === 'window-focus') setWindowFocus(ev.focused)
      }),
    []
  )
  useEffect(() => {
    if (orphan) closePage(orphan)
  }, [orphan])
  return owners.map((o) => <Guest key={o} owner={o} />)
}
