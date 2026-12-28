import { create } from 'zustand'
import type { FileViewMode } from './fileTree'

const STORAGE_KEY = 'adar.files.view'
/** Until 0.39 its button wrote Paths here for whoever tried Folders and went back: only Folders is read from it. */
const OLD_KEY = 'adar.details.fileView'
export const FOLDERS_FROM = 11
export const FOLDERS_UNTIL = 5

export type FileViewChoice = FileViewMode | 'auto'

export function viewModeFor(choice: FileViewChoice, files: number): FileViewMode {
  return choice === 'auto' ? (files >= FOLDERS_FROM ? 'tree' : 'path') : choice
}

function readStored(): FileViewChoice {
  try {
    const v = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (v === 'tree' || v === 'path' || v === 'auto') return v
    return globalThis.localStorage?.getItem(OLD_KEY) === 'tree' ? 'tree' : 'auto'
  } catch {
    return 'auto'
  }
}

const inFolders = new Set<string>()

/** For a list that changes on screen: staging a rename or an agent at work moves the count by one, and that must not reorder it. */
export function steadyViewMode(choice: FileViewChoice, list: string, files: number): FileViewMode {
  if (files >= FOLDERS_FROM) inFolders.add(list)
  else if (files <= FOLDERS_UNTIL) inFolders.delete(list)
  return choice === 'auto' ? (inFolders.has(list) ? 'tree' : 'path') : choice
}

export const forgetView = (list: string): boolean => inFolders.delete(list)

interface ViewModeState {
  mode: FileViewChoice
  setMode(mode: FileViewChoice): void
}

export const useFileViewMode = create<ViewModeState>((set) => ({
  mode: readStored(),
  setMode(mode) {
    set({ mode })
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, mode)
    } catch {
      /* storage unavailable — keep the in-memory choice */
    }
  }
}))
