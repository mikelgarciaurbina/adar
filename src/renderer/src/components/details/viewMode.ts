import { create } from 'zustand'
import type { FileViewMode } from './fileTree'

const STORAGE_KEY = 'adar.details.fileView'
export const FOLDERS_FROM = 11
export const FOLDERS_UNTIL = 5

export type FileViewChoice = FileViewMode | 'auto'

export function viewModeFor(choice: FileViewChoice, files: number): FileViewMode {
  return choice === 'auto' ? (files >= FOLDERS_FROM ? 'tree' : 'path') : choice
}

function readStored(): FileViewChoice {
  try {
    const v = globalThis.localStorage?.getItem(STORAGE_KEY)
    return v === 'tree' || v === 'path' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

const inFolders = new Set<string>()

/** For a list that changes on screen: staging a rename or an agent at work moves the count by one, and that must not reorder it. */
export function steadyViewMode(choice: FileViewChoice, repo: string, files: number): FileViewMode {
  if (files >= FOLDERS_FROM) inFolders.add(repo)
  else if (files <= FOLDERS_UNTIL) inFolders.delete(repo)
  return choice === 'auto' ? (inFolders.has(repo) ? 'tree' : 'path') : choice
}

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
