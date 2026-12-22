export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value))
  } catch {
    /* storage full or unavailable */
  }
}

export function loadStringList(key: string): string[] {
  const v = readJson<unknown>(key, [])
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

/** The Git console of earlier versions kept every line typed into it here. */
export function forgetConsole(): void {
  try {
    for (const key of ['adar.console.history', 'adar.console.height']) globalThis.localStorage?.removeItem(key)
  } catch {
    /* storage unavailable */
  }
}
