let windowHasFocus = true
export function setWindowFocus(focused: boolean): void {
  windowHasFocus = focused
}

/** `document.hasFocus()` alone is false while a web page inside the window has the keyboard. */
export const userIsHere = (): boolean => document.hasFocus() || (windowHasFocus && document.activeElement?.tagName === 'WEBVIEW')
