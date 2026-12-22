import { createContext, isValidElement, type ReactNode } from 'react'

export interface SettingsSearch {
  words: string[]
  /** The section the rows are in, said beside each result. */
  section: string
  found(by: 1 | -1): void
}

export const SettingsSearchContext = createContext<SettingsSearch | null>(null)
export const SettingGroupContext = createContext('')

const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export const wordsOf = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean)

export function plainText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(plainText).join('')
  return isValidElement<{ children?: ReactNode }>(node) ? plainText(node.props.children) : ''
}

export function matchesWords(words: readonly string[], ...texts: string[]): boolean {
  const all = fold(texts.join('\n'))
  return words.every((w) => all.includes(w))
}

/** A text cut where the words are, so they can be marked. */
export function markWords(text: string, words: readonly string[]): Array<{ text: string; match: boolean }> {
  const folded = fold(text)
  // An accent that folds away moves every place after it.
  if (folded.length !== text.length || !words.length) return [{ text, match: false }]
  const on = new Array<boolean>(text.length).fill(false)
  for (const w of words) for (let at = folded.indexOf(w); at >= 0; at = folded.indexOf(w, at + w.length)) on.fill(true, at, at + w.length)
  const out: Array<{ text: string; match: boolean }> = []
  for (let i = 0; i < text.length; i++) {
    const last = out.at(-1)
    if (last && last.match === on[i]) last.text += text[i]
    else out.push({ text: text[i], match: on[i] })
  }
  return out
}
