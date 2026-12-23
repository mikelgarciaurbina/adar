// Graph column widths, persisted per user in localStorage.

import { hour12 } from '@renderer/lib/format'

export interface ColumnWidths {
  /** null = auto (fits the lanes). */
  graph: number | null
  author: number
  date: number
  sha: number
}

export type ColumnId = keyof ColumnWidths

/** An avatar alone in the AUTHOR column. */
export const AVATAR_W = 40

/** The longest date in one line: "Yesterday 10:58 AM", or "Yesterday 20:58". */
export const DATE_W = hour12 ? 140 : 116
/** The widths it had before, which cut that date: kept by who never chose one. */
const OLD_DATE_W = hour12 ? [112, 132] : [112]

export const DEFAULT_WIDTHS: ColumnWidths = { graph: null, author: AVATAR_W, date: DATE_W, sha: 80 }

export const COLUMN_LIMITS: Record<ColumnId, { min: number; max: number }> = {
  graph: { min: 40, max: 900 },
  author: { min: AVATAR_W, max: 360 },
  date: { min: 60, max: 260 },
  sha: { min: 52, max: 200 }
}

const STORAGE_KEY = 'adar.graph.columns.v2'
const NAMED = { key: 'adar.graph.columns.v1', author: 130 }

function clampWidth(id: ColumnId, v: number): number {
  const { min, max } = COLUMN_LIMITS[id]
  return Math.round(Math.max(min, Math.min(max, v)))
}

/** Validate untrusted persisted data; unknown or invalid values fall back to defaults. */
export function sanitizeWidths(raw: unknown): ColumnWidths {
  const out: ColumnWidths = { ...DEFAULT_WIDTHS }
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Record<string, unknown>
  for (const id of Object.keys(DEFAULT_WIDTHS) as ColumnId[]) {
    const v = r[id]
    if (id === 'graph' && v === null) out.graph = null
    else if (typeof v === 'number' && Number.isFinite(v)) out[id] = clampWidth(id, v)
  }
  return out
}

export type OptionalColumn = 'author' | 'date' | 'sha'
type Shown = Record<OptionalColumn, boolean>

/**
 * Optional columns that fit in `room` px (the width left after the
 * GRAPH and minimum message columns): drops SHA, then date, then author while
 * the enabled ones would not fit, so a narrow panel keeps readable messages.
 */
export function fitColumns(enabled: Shown, widths: ColumnWidths, room: number): Shown {
  const out = { ...enabled }
  const used = () => (out.author ? widths.author : 0) + (out.date ? widths.date : 0) + (out.sha ? widths.sha : 0)
  for (const id of ['sha', 'date', 'author'] as const) {
    if (used() <= room) break
    out[id] = false
  }
  return out
}

/** Narrower, a name says nothing. */
const NAME_W = 80
/** With less than this left for the messages, authors are their avatar. */
const NAMES_MSG_W = 460

export function authorWidth(width: number, room: number): number {
  if (width < NAME_W) return AVATAR_W
  return room - width >= NAMES_MSG_W ? width : Math.min(width, AVATAR_W)
}

export function setWidth(widths: ColumnWidths, id: ColumnId, value: number | null): ColumnWidths {
  if (value === null) return id === 'graph' ? { ...widths, graph: null } : { ...widths, [id]: DEFAULT_WIDTHS[id] }
  return { ...widths, [id]: clampWidth(id, value) }
}

export function loadWidths(): ColumnWidths {
  const read = (json: string | null): ColumnWidths => {
    const widths = sanitizeWidths(JSON.parse(json ?? 'null'))
    return OLD_DATE_W.includes(widths.date) ? { ...widths, date: DATE_W } : widths
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return read(raw)
    const old = read(localStorage.getItem(NAMED.key))
    return old.author === NAMED.author ? { ...old, author: AVATAR_W } : old
  } catch {
    return { ...DEFAULT_WIDTHS }
  }
}

export function saveWidths(widths: ColumnWidths): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(widths))
  } catch {
    /* storage unavailable (private mode, quota) — widths just are not remembered */
  }
}
