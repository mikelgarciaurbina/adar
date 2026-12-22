const KEY = 'adar.editor.recent'
const FILES = 12
const REPOS = 40

type Recent = Record<string, string[]>

function read(): Recent {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every((p) => typeof p === 'string')))
  } catch {
    return {}
  }
}

export const recentFiles = (repo: string): string[] => read()[repo] ?? []

export function noteOpened(repo: string, path: string): void {
  const { [repo]: files = [], ...others } = read()
  const kept = Object.entries(others).slice(-(REPOS - 1))
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...Object.fromEntries(kept), [repo]: [path, ...files.filter((p) => p !== path)].slice(0, FILES) }))
  } catch {
    return
  }
}
