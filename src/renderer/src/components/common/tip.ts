export interface TipParts {
  text: string
  keys?: string
  detail?: string
}

const LONGEST = 2000
const KEYS = /^(.+) \(((?:[⌘⌥⇧⌃]+|(?:(?:Ctrl|Alt|Shift|Cmd)\+)+)[^\s()]+|Esc|Enter)\)$/

export function tipParts(tip: string): TipParts {
  const [first, ...rest] = tip.trim().slice(0, LONGEST).split('\n')
  const [, text = first, keys] = KEYS.exec(first) ?? []
  const detail = rest.join('\n').trim()
  return { text, ...(keys && { keys }), ...(detail && { detail }) }
}

const plain = (s: string) => s.replace(/\s+/g, '').toLowerCase()

export const repeats = (tip: string, shown: string): boolean => plain(shown).includes(plain(tip))

export interface Box {
  left: number
  top: number
  bottom: number
  width: number
}

export const TIP_GAP = 6
const EDGE = 8

export function placeTip(at: Box, tip: { width: number; height: number }, win: { width: number; height: number }): { x: number; y: number } {
  const x = Math.max(EDGE, Math.min(at.left + at.width / 2 - tip.width / 2, win.width - tip.width - EDGE))
  const below = at.bottom + TIP_GAP
  const above = at.top - TIP_GAP - tip.height
  return { x: Math.round(x), y: Math.round(below + tip.height > win.height - EDGE && above >= EDGE ? above : Math.min(below, Math.max(EDGE, win.height - tip.height - EDGE))) }
}
