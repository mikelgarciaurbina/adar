export const PROJECT_ICONS = [
  'flag',
  'globe',
  'swords',
  'bot',
  'terminal',
  'rocket',
  'server',
  'database',
  'smartphone',
  'shopping-cart',
  'book-open',
  'chart-line',
  'palette',
  'coffee',
  'camera',
  'gamepad-2',
  'leaf',
  'zap',
  'flame',
  'heart',
  'star',
  'shield',
  'cloud',
  'package'
] as const

export type ProjectIconName = (typeof PROJECT_ICONS)[number]

/** One of PROJECT_ICONS, or the name of a picture kept in <userData>/icons. */
export type ProjectIcon = string

export const MAX_ICON_BYTES = 1024 * 1024

export const isIconName = (v: unknown): v is ProjectIconName => (PROJECT_ICONS as readonly unknown[]).includes(v)

export const isIconFile = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}\.(?:svg|png)$/.test(v)

export const isProjectIcon = (v: unknown): v is ProjectIcon => isIconName(v) || isIconFile(v)
