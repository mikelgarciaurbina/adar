import { createContext, useContext, useEffect, useRef } from 'react'
import { create } from 'zustand'
import type { Division } from '../theme/geometry'

export type Shortcut = 'palette'|'terminal'|'graph'|'files'|'agents'|'waiting'|'find'|'split'|'focus'|'next'
export type Rail = { x:number; y:number; width:number; height:number }
interface WindowState {
  rail?: Rail
  reviews?: number
  lower?: string
  division?: Division
  terminalInput?: string
  shortcut?: (name: Shortcut) => void
  modal: boolean
}

export const useWindowState = create<WindowState>(() => ({ modal: false }))
export const PaneId = createContext('')
const handlers = new Map<string, Set<() => void>>()
export function useShortcut(command: 'find'|'split', handler?: () => void) {
  const panel = useContext(PaneId)
  const key = command + ':' + panel
  const active = !!handler && !!panel
  const callback = useRef(handler)
  callback.current = handler
  useEffect(() => {
    if (!active) return
    const action = () => callback.current?.()
    const bound = handlers.get(key) ?? new Set()
    handlers.set(key,bound)
    bound.add(action)
    return () => {
      bound.delete(action)
      if (!bound.size) handlers.delete(key)
    }
  },[key,active])
}
export function localShortcut(command: 'find'|'split', panel: string) {
  const callback = Array.from(handlers.get(command+':'+panel) ?? []).at(-1)
  if (callback) { callback(); return true }
  return false
}
export function terminalKeys(id: string, active: boolean) {
  if (active || useWindowState.getState().terminalInput === id) useWindowState.setState({ terminalInput: active ? id : undefined })
}
