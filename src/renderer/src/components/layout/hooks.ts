import { useEffect, useState } from 'react'

/** Current time (ms) that re-renders the caller every `intervalMs` (for relative labels). */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

/**
 * Calls `then` for a click outside a popover; returns what stops it. A click in a web page beside the terminal is never
 * heard in the window, which only loses the keyboard to it. Losing it to another app, or to the system's dialog that
 * chooses a file, leaves the popover open.
 */
export function onClickOutside(isInside: (target: Node) => boolean, then: () => void): () => void {
  const onDown = (e: Event) => {
    if (!isInside(e.target as Node)) then()
  }
  const onBlur = () => {
    if (document.activeElement?.tagName === 'WEBVIEW') then()
  }
  window.addEventListener('pointerdown', onDown, true)
  window.addEventListener('blur', onBlur)
  return () => {
    window.removeEventListener('pointerdown', onDown, true)
    window.removeEventListener('blur', onBlur)
  }
}

/** Close a popover on outside pointer-down, Escape, window blur or resize. */
export function useDismiss(active: boolean, isInside: (target: Node) => boolean, onDismiss: () => void): void {
  useEffect(() => {
    if (!active) return
    const onDown = (e: MouseEvent) => {
      if (!isInside(e.target as Node)) onDismiss()
    }
    const onBlur = () => onDismiss()
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('resize', onBlur)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('resize', onBlur)
    }
  }, [active, isInside, onDismiss])
}
