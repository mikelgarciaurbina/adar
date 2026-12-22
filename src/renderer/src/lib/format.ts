import type { FileStatusCode, UnixSeconds } from '@shared/types'

const rtf = typeof Intl !== 'undefined' ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }) : null

/** "3 minutes ago", "yesterday", "2 months ago". */
export function relativeTime(ts: UnixSeconds, now = Date.now()): string {
  const diff = ts - Math.floor(now / 1000)
  const abs = Math.abs(diff)
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60]
  ]
  if (abs < 45) return 'just now'
  for (const [unit, secs] of units) {
    if (abs >= secs || unit === 'minute') {
      const v = Math.round(diff / secs)
      return rtf ? rtf.format(v, unit) : `${Math.abs(v)} ${unit}${Math.abs(v) === 1 ? '' : 's'} ago`
    }
  }
  return ''
}

/** "Oct 19, 2026, 11:24" */
export function absoluteTime(ts: UnixSeconds): string {
  return new Date(ts * 1000).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export const hour12 = typeof Intl !== 'undefined' && !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12
const clock = new Intl.DateTimeFormat('en-US', hour12 ? { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' } : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' })
const month = new Intl.DateTimeFormat('en-US', { month: 'short' })

export interface CommitDay {
  /** Whole periods ago, for grouping: 0 today, 1 yesterday, 2 the last seven days, 3 this year, 4 last year… */
  group: number
  /** 'Today' or 'Yesterday'; '' for any other day. */
  word: string
  /** The time today, yesterday and this week ("Mon 17:10"), then the day ("12 Dec", "12 Mar 2025"). */
  text: string
}

export function commitDay(ts: UnixSeconds, now = Date.now()): CommitDay {
  const d = new Date(ts * 1000)
  if (Number.isNaN(d.getTime())) return { group: 0, word: '', text: 'no valid date' }
  const n = new Date(now)
  const midnight = (back: number) => new Date(n.getFullYear(), n.getMonth(), n.getDate() - back).getTime()
  const at = d.getTime()
  const date = `${d.getDate()} ${month.format(d)}`
  if (at >= midnight(-1)) return { group: 0, word: '', text: d.getFullYear() === n.getFullYear() ? date : `${date} ${d.getFullYear()}` }
  if (at >= midnight(0)) return { group: 0, word: 'Today', text: clock.format(d) }
  if (at >= midnight(1)) return { group: 1, word: 'Yesterday', text: clock.format(d) }
  if (at >= midnight(6)) return { group: 2, word: '', text: `${weekday.format(d)} ${clock.format(d)}` }
  const years = n.getFullYear() - d.getFullYear()
  return years <= 0 ? { group: 3, word: '', text: date } : { group: 3 + years, word: '', text: `${date} ${d.getFullYear()}` }
}

export function formatDate(ts: UnixSeconds, mode: 'relative' | 'absolute'): string {
  if (mode === 'absolute') return absoluteTime(ts)
  const { word, text } = commitDay(ts)
  return word ? `${word} ${text}` : text
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7)
}

export function basename(p: string): string {
  const i = p.lastIndexOf('/')
  return i >= 0 ? p.slice(i + 1) : p
}

export function dirname(p: string): string {
  const i = p.lastIndexOf('/')
  return i >= 0 ? p.slice(0, i) : ''
}

export function pluralize(n: number, word: string, plural = word + 's'): string {
  return `${n} ${n === 1 ? word : plural}`
}

/** "a, b and c" / "a, b, c and 4 more" — a readable list that stays short. */
export function summarizeList(items: readonly string[], max = 3): string {
  if (items.length <= 1) return items.join('')
  if (items.length <= max) return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
  return `${items.slice(0, max).join(', ')} and ${items.length - max} more`
}

export const STATUS_LETTER: Record<FileStatusCode, string> = {
  added: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
  copied: 'C',
  untracked: 'U',
  typechange: 'T',
  conflicted: '!'
}

/** CSS colour variable for a file status. */
export function statusColor(status: FileStatusCode): string {
  switch (status) {
    case 'added':
    case 'untracked':
    case 'copied':
      return 'var(--c-added)'
    case 'deleted':
      return 'var(--c-deleted)'
    case 'renamed':
    case 'typechange':
      return 'var(--c-renamed)'
    case 'conflicted':
      return 'var(--c-conflict)'
    default:
      return 'var(--c-modified)'
  }
}

/** First line of a multi-line message. */
export function firstLine(s: string): string {
  const i = s.indexOf('\n')
  return i >= 0 ? s.slice(0, i) : s
}
