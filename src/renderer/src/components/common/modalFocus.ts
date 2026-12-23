import { useEffect, useState, type RefObject } from 'react'

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]'

/** Where Tab goes when the browser would leave the dialog; null while it stays inside on its own. */
export function tabTarget<T>(stops: readonly T[], active: T | null, back: boolean): T | null {
  if (!stops.length) return null
  const at = active === null ? -1 : stops.indexOf(active)
  if (at < 0) return stops[back ? stops.length - 1 : 0]
  if (at === (back ? 0 : stops.length - 1)) return stops[back ? stops.length - 1 : 0]
  return null
}

function stopsOf(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0)
}

type Place = Pick<HTMLElement, 'focus' | 'isConnected'>

let place: Place | null = null

/** What has the keyboard as something opens over the window: its own place if it is in another dialog, else kept for when all are closed. */
export function openedOver(active: Element | null = typeof document === 'undefined' ? null : document.activeElement): Place | null {
  const el = active && active.tagName !== 'BODY' ? (active as HTMLElement) : null
  if (el?.closest('.ui-backdrop, .pal-overlay')) return el
  place = el
  return null
}

export function returnKeyboardTo(to: Place | null | undefined): void {
  if (to) place = to
}

export function returnKeyboard(before: Place | null): void {
  const active = document.activeElement
  if (active && active !== document.body) return
  const to = before?.isConnected ? before : place
  if (to?.isConnected) to.focus()
}

export function topmostBackdrop(): Element | undefined {
  return [...document.querySelectorAll('.ui-backdrop')].at(-1)
}

/** The keyboard is the dialog's while it is open, and goes back to where it was. */
export function useModalFocus(panel: RefObject<HTMLElement | null>): void {
  // Read while rendering: by the time effects run, an autoFocus field has already taken it.
  const [before] = useState(() => openedOver())
  useEffect(() => {
    const el = panel.current
    if (!el) return
    if (!el.contains(document.activeElement)) {
      const first = el.querySelector<HTMLElement>('[data-autofocus]') ?? el
      first.focus({ focusVisible: first !== el } as FocusOptions)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      const active = document.activeElement
      if (!topmostBackdrop()?.contains(el) || active?.closest('.ui-menu, .pal-overlay')) return
      const inside = active instanceof HTMLElement && active !== el && el.contains(active) ? active : null
      const stops = stopsOf(el)
      const to = tabTarget(stops, inside, e.shiftKey)
      if (!to || (inside && !stops.includes(inside))) return
      e.preventDefault()
      e.stopPropagation()
      to.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      returnKeyboard(before)
    }
  }, [])
}
