// Per-file merge-tool state kept across file switches (and while the tool is
// closed), as long as the working-tree text it was made from did not change. Lives in its own module so other
// parts of the UI (e.g. "Restart to update") can tell whether unsaved merge work exists.

import type { EditorState } from '@codemirror/state'

export interface CachedEditor {
  merged: string | null
  state: EditorState
}

export const editorCache = new Map<string, CachedEditor>()
export const CACHE_LIMIT = 50
export const cacheKeyOf = (repo: string, path: string) => `${repo}\u0000${path}`

export function keptState(key: string, merged: string | null): EditorState | null {
  const kept = editorCache.get(key)
  if (kept?.merged === merged) return kept.state
  editorCache.delete(key)
  return null
}

/** Files with merge-tool choices or hand edits that were not saved yet. */
export function unsavedConflictEdits(): Array<{ repo: string; path: string }> {
  const out: Array<{ repo: string; path: string }> = []
  for (const key of editorCache.keys()) {
    const i = key.indexOf('\u0000')
    out.push({ repo: key.slice(0, i), path: key.slice(i + 1) })
  }
  return out
}
