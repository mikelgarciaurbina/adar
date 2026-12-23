import { isMac } from '@renderer/api/client'
import { pageKeyFor } from '@shared/shortcuts'

/** True when keyboard focus is in a text field (so global shortcuts should not fire). */
export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

/** Cmd on macOS, Ctrl elsewhere. */
export function isMod(e: KeyboardEvent | React.KeyboardEvent | React.MouseEvent | MouseEvent): boolean {
  return isMac ? e.metaKey : e.ctrlKey
}

const VIEW_COMMANDS = ['view-terminal', 'view-graph', 'view-files', 'show-agents', 'next-agent']

/** By the key's place: with ⌥ held its character is another one. */
export function viewKey(e: Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'shiftKey' | 'metaKey'>, mac = isMac): string | null {
  const found = VIEW_COMMANDS.find((id) => {
    const k = pageKeyFor(id, mac)
    if (!k || e.code !== `${/\d/.test(k.key) ? 'Digit' : 'Key'}${k.key.toUpperCase()}`) return false
    return e.shiftKey === k.shift && e.altKey === k.alt && e.metaKey === (mac && k.mod) && e.ctrlKey === (!mac && k.mod)
  })
  return found ?? null
}

/** Display label for shortcuts: "⌘⇧S" on mac, "Ctrl+Shift+S" elsewhere. */
export function shortcutLabel(spec: string): string {
  const parts = spec.split('+')
  if (isMac) {
    return parts
      .map((p) =>
        p === 'Mod' ? '⌘' : p === 'Shift' ? '⇧' : p === 'Alt' ? '⌥' : p === 'Ctrl' ? '⌃' : p === 'Enter' ? '↩' : p === 'Up' ? '↑' : p === 'Down' ? '↓' : p
      )
      .join('')
  }
  return parts.map((p) => (p === 'Mod' ? 'Ctrl' : p)).join('+')
}
