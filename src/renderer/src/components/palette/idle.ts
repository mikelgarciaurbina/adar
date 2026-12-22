export const IDLE_LIMIT = 5

const LEGACY = /^[^:]+$/

export function remembered(list: readonly string[], id: string): string[] {
  return [id, ...list.map(withKind).filter((x) => x !== id)].slice(0, 20)
}

/** Lists saved before anything but commands was remembered hold bare command ids. */
function withKind(id: string): string {
  return LEGACY.test(id) ? `cmd:${id}` : id
}

/** What the palette lists under "Recent": what was run last and can still be run, then `others` to fill it. */
export function recentEntries<T extends { id: string }>(entries: readonly T[], recent: readonly string[], others: readonly T[]): T[] {
  const byId = new Map(entries.map((e) => [e.id, e]))
  const found = recent.map((id) => byId.get(withKind(id))).filter((e): e is T => !!e)
  return [...new Set([...found, ...others])].slice(0, IDLE_LIMIT)
}
