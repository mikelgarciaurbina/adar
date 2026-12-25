import type { BrowserWindow, WebContents } from 'electron'

const ANSWERS_MS = 5_000

/** What the page answers. True from one that does not reply at all; false when it goes while its question is open. */
export async function askPage(page: WebContents, question: string): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  const silent = new Promise<'silent'>((done) => (timer = setTimeout(done, ANSWERS_MS, 'silent')))
  const alive = await Promise.race([page.executeJavaScript('1').catch(() => 'silent'), silent])
  clearTimeout(timer)
  if (alive === 'silent' || page.isDestroyed()) return true
  return new Promise((resolve) => {
    // executeJavaScript never settles when its page goes.
    const gone = () => answer(false)
    const answer = (ok: unknown) => {
      page.off('render-process-gone', gone)
      page.off('did-navigate', gone)
      resolve(!!ok)
    }
    page.on('render-process-gone', gone)
    page.on('did-navigate', gone)
    page.executeJavaScript(question, true).then(answer, () => answer(true))
  })
}

/** Asks the page before its window closes. A page that is gone, or does not answer, holds no window open. */
export function guardClose(win: BrowserWindow, opts: { bypassed: () => boolean; ask: string; agreed: () => void }): void {
  let agreed = false
  let asking = false
  win.on('close', (e) => {
    const page = win.webContents
    if (agreed || opts.bypassed() || page.isDestroyed() || page.isCrashed()) return
    e.preventDefault()
    if (asking) return
    asking = true
    void askPage(page, opts.ask).then((ok) => {
      asking = false
      if (!ok || win.isDestroyed()) return
      agreed = true
      opts.agreed()
      win.close()
    })
  })
}
