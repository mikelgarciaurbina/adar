import { create } from 'zustand'
import { useApp } from './appStore'

export const useSwitcher = create<{ paths: readonly string[]; index: number } | { paths: null; index: 0 }>()(() => ({ paths: null, index: 0 }))

let used: readonly string[] = []
let ctrl = false

export function usedFirst(before: readonly string[], path: string | null): readonly string[] {
  return !path || before[0] === path ? before : [path, ...before.filter((p) => p !== path)]
}

export function byUse(tabs: readonly string[], recent: readonly string[]): string[] {
  const open = new Set(tabs)
  const known = recent.filter((p) => open.has(p))
  return [...known, ...tabs.filter((p) => !known.includes(p))]
}

useApp.subscribe((s, before) => {
  if (s.activePath !== before.activePath) used = usedFirst(used, s.activePath)
})

export function stepProject(dir: 1 | -1): void {
  if (document.querySelector('.ui-backdrop, .pal-overlay')) return
  const s = useApp.getState()
  const { paths, index } = useSwitcher.getState()
  const list = paths ?? byUse(s.tabs.map((t) => t.path), used)
  if (!list.length) return
  // Behind the agents or a group's terminals, the last project used is the one that is not in sight.
  const from = paths ? index : s.groupView ? -1 : 0
  const next = dir > 0 ? (from + 1) % list.length : from > 0 ? from - 1 : list.length - 1
  if (ctrl) useSwitcher.setState({ paths: list, index: next })
  else s.setActive(list[next])
}

export function endSwitch(keep: boolean): void {
  const { paths, index } = useSwitcher.getState()
  if (!paths) return
  useSwitcher.setState({ paths: null, index: 0 })
  const s = useApp.getState()
  if (keep && s.tabs.some((t) => t.path === paths[index])) s.setActive(paths[index])
}

/** Before the terminal and the menu see the keys; the menu's own ⌃Tab ends up in `stepProject` too. */
export function switcherKeys(): () => void {
  const down = (e: KeyboardEvent) => {
    ctrl = e.ctrlKey || e.key === 'Control'
    const open = !!useSwitcher.getState().paths
    const tab = e.key === 'Tab' && e.ctrlKey && !e.metaKey && !e.altKey
    if (!tab && !open) return
    if (tab) stepProject(e.shiftKey ? -1 : 1)
    else if (e.key === 'Escape') endSwitch(false)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') stepProject(e.key === 'ArrowDown' ? 1 : -1)
    else if (e.key === 'Control' || e.key === 'Shift') return
    e.preventDefault()
    e.stopPropagation()
  }
  const up = (e: KeyboardEvent) => {
    if (e.key !== 'Control') return
    ctrl = false
    endSwitch(true)
  }
  const away = () => {
    ctrl = false
    endSwitch(false)
  }
  window.addEventListener('keydown', down, true)
  window.addEventListener('keyup', up, true)
  window.addEventListener('blur', away)
  return () => {
    window.removeEventListener('keydown', down, true)
    window.removeEventListener('keyup', up, true)
    window.removeEventListener('blur', away)
  }
}
