import type { WebContents } from 'electron'

const AGAIN_MS = 30_000

/** A page whose process died leaves the window blank while the terminals go on: it is loaded again, unless it has just died too. */
export function reviveWindow(page: Pick<WebContents, 'on' | 'reload' | 'isDestroyed'>, now: () => number = Date.now): void {
  let last = -Infinity
  page.on('render-process-gone', (_event, { reason, exitCode }) => {
    console.error(`[adar] the window's process ended: ${reason} (${exitCode})`)
    if (reason === 'clean-exit' || now() - last < AGAIN_MS) return
    last = now()
    setImmediate(() => !page.isDestroyed() && page.reload())
  })
}
