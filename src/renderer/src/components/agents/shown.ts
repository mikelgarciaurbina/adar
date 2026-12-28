export type Shown = Map<string, number>

export function kept<T>(was: ReadonlyMap<string, T>, keys: ReadonlySet<string>): ReadonlyMap<string, T> {
  const left = [...was].filter(([key]) => keys.has(key))
  return left.length === was.size ? was : new Map(left)
}

export function changesSince(was: Shown | undefined, now: Shown): { first: boolean; added: string[]; touched: string[] } {
  const keys = [...now.keys()]
  return {
    first: !was,
    added: keys.filter((k) => !was?.has(k)),
    touched: keys.filter((k) => was?.has(k) && now.get(k)! > was.get(k)!)
  }
}
