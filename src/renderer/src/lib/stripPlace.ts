import type { TabGroup } from '@shared/types'
import { withMembership } from './tabGroups'

/** Something on a strip as it is laid out, before any transform: a tab, or a group with the tabs it shows. */
export interface StripItem {
  id: string
  left: number
  width: number
  tabs?: StripItem[]
}

export interface StripPlace {
  group: string | null
  /** What it goes before: a tab or, outside groups, a group; null for the end. */
  before: string | null
}

/** How far into a group the pointer goes before a tab joins it, so that one can still be left between two groups. */
const INTO_GROUP = 14

/** Where what is dragged goes, drawn at `left`: the pointer says into which group, and its edges past which others. */
export function stripPlace(items: readonly StripItem[], dragged: string, pointer: number, left: number, width: number): StripPlace {
  const next = (list: readonly StripItem[]) => {
    const own = list.findIndex((x) => x.id === dragged)
    // Its leading edge has to pass their middle: by its own middle, something wide could never go before something narrow.
    const before = list.find((x, i) => i !== own && (own < 0 ? left + width / 2 : i < own ? left : left + width) < x.left + x.width / 2)
    return before?.id ?? null
  }
  const isGroup = items.some((x) => x.id === dragged && x.tabs)
  const group = isGroup
    ? undefined
    : items.find((x) => {
        const into = x.tabs?.some((t) => t.id === dragged) ? 0 : INTO_GROUP
        return x.tabs && pointer > x.left + into && pointer < x.left + x.width - into
      })
  return group ? { group: group.id, before: next(group.tabs!) } : { group: null, before: next(items) }
}

export function placed(order: readonly string[], groups: readonly TabGroup[], dragged: string, place: StripPlace): { order: string[]; groups: TabGroup[] } {
  const own = groups.find((g) => g.id === dragged)
  const moving = order.filter((p) => (own ? own.repos.includes(p) : p === dragged))
  const rest = order.filter((p) => !moving.includes(p))
  const run = (id: string | null) => {
    const g = groups.find((x) => x.id === id)
    return rest.filter((p) => (g ? g.repos.includes(p) : p === id))
  }
  const last = run(place.group).at(-1)
  const next = run(place.before)[0]
  // A group with no other tab to say where it is stays where the dragged one was.
  const alone = place.before === null ? place.group !== null : groups.some((g) => g.id === place.before)
  const to = next !== undefined ? rest.indexOf(next) : last !== undefined && place.before === null ? rest.indexOf(last) + 1 : alone ? order.findIndex((p) => moving.includes(p)) : rest.length
  return { order: [...rest.slice(0, to), ...moving, ...rest.slice(to)], groups: own ? [...groups] : withMembership(groups, dragged, place.group) }
}
