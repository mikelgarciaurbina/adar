// What an agent in a terminal has set for later: a reminder for a time ("tomorrow morning, look at the build") or a
// task that repeats (Claude Code: CronCreate, ScheduleWakeup, /loop). Such a task lives in the agent's own process: it
// runs in the same conversation when its time comes, and only while that terminal is still open. Claude Code says what
// its session has pending each time a turn ends (its Stop hook is handed `session_crons`), which is how Adar hears of
// them (src/main/terminal/manager.ts), marks the terminal and asks before closing it or quitting. This file is the
// pure part: the list a hook passes on, when a cron expression next comes due, and the words for both.
//
// As Claude Code 2.1 does it: the list comes with every end of a turn and with nothing else, so a session that was
// resumed says it again only once its first turn ends; `claude --resume` brings a session's reminders back (a single
// time only before it passed) and `/clear` keeps them; a single time on the hour or the half hour may run up to a
// minute and a half early.

/** A reminder as the agent names it. */
export interface ReminderSeen {
  id: string
  /** When: a cron expression in local time (minute hour day month weekday); '' when Adar cannot read it. */
  schedule: string
  /** It runs again at every match; false for a single time. */
  recurring: boolean
}

export interface TerminalReminder extends ReminderSeen {
  /** When Adar first heard of it (ms): a single time is the first match after this, and stays that one once it passed. */
  since: number
}

/** More than an agent's session holds (Claude Code keeps at most 50). */
export const MAX_REMINDERS = 64

const text = (x: unknown, max: number): string => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, max) : '')

function reminderOf(raw: string): ReminderSeen | null {
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return null
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const o = v as Record<string, unknown>
  const schedule = text(o.schedule, 100).replace(/\s+/g, ' ')
  const known = parseCron(schedule) ? schedule : ''
  return { id: text(o.id, 64) || schedule, schedule: known, recurring: o.recurring === true }
}

/**
 * The reminders in what a hook passes on: a JSON list of `{ id, schedule, recurring }` and whatever followed it on its
 * line (the rest of the hook's input). A list cut short gives the reminders that were whole; null when there is no
 * list to read, which changes nothing.
 */
export function parseReminders(line: string): ReminderSeen[] | null {
  if (!line.startsWith('[')) return null
  const out: ReminderSeen[] = []
  let depth = 0
  let start = -1
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '\\') i++
      else if (ch === '"') quoted = false
    } else if (ch === '"') quoted = true
    else if (ch === '{' || ch === '[') {
      if (ch === '{' && depth === 1) start = i
      depth++
    } else if (ch === '}' || ch === ']') {
      depth--
      if (ch === '}' && depth === 1 && start >= 0) {
        const one = out.length < MAX_REMINDERS ? reminderOf(line.slice(start, i + 1)) : null
        if (one) out.push(one)
        start = -1
      }
      // The list ended: what follows is not ours.
      if (depth <= 0) return out
    }
  }
  return out.length ? out : null
}

// ── When a cron expression comes due ───────────────────────────────────────

interface Cron {
  minutes: number[]
  hours: number[]
  days: Set<number>
  months: Set<number>
  weekdays: Set<number>
  /** A day of the month and a day of the week are both named: either one is enough, as cron has always read it. */
  either: boolean
}

const FIELDS: ReadonlyArray<readonly [number, number]> = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7]
]

// One field of a cron expression as the values it names: "*", "5", "1-5", "*/15", "0-30/10" and lists of them.
function cronField(field: string, [min, max]: readonly [number, number]): number[] | null {
  const values = new Set<number>()
  for (const part of field.split(',')) {
    const m = /^(?:\*|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,3}))?$/.exec(part)
    if (!m) return null
    const step = m[3] === undefined ? 1 : Number(m[3])
    const from = m[1] === undefined ? min : Number(m[1])
    // "5/15" goes on from 5 to the end, as "5-59/15" does.
    const to = m[1] === undefined ? max : m[2] !== undefined ? Number(m[2]) : m[3] !== undefined ? max : from
    if (step < 1 || from < min || to > max || from > to) return null
    for (let v = from; v <= to; v += step) values.add(v)
  }
  return [...values].sort((a, b) => a - b)
}

/** A five-field cron expression (minute hour day month weekday, no names), or null when it is not one. */
function parseCron(schedule: string): Cron | null {
  const fields = schedule.trim().split(/\s+/)
  if (fields.length !== 5) return null
  const parsed = fields.map((f, i) => cronField(f, FIELDS[i]))
  if (parsed.some((p) => !p || !p.length)) return null
  const [minutes, hours, days, months, weekdays] = parsed as number[][]
  return {
    minutes,
    hours,
    days: new Set(days),
    months: new Set(months),
    // Sunday is 0 and 7.
    weekdays: new Set(weekdays.map((d) => d % 7)),
    either: !fields[2].startsWith('*') && !fields[4].startsWith('*')
  }
}

/** A 29th of February can be eight years away. */
const MAX_DAYS = 366 * 8 + 2

/**
 * The first time after `after` (ms) that a cron expression names, in this machine's time; null when it is no cron
 * expression, or names no day that exists (the 31st of February).
 */
export function nextCronTime(schedule: string, after: number): number | null {
  const cron = parseCron(schedule)
  if (!cron || !Number.isFinite(after)) return null
  const from = new Date(after)
  // Whole minutes, and never the one `after` is in.
  const first = new Date(from.getFullYear(), from.getMonth(), from.getDate(), from.getHours(), from.getMinutes() + 1)
  for (let i = 0; i < MAX_DAYS; i++) {
    const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i)
    if (!cron.months.has(day.getMonth() + 1)) continue
    const inMonth = cron.days.has(day.getDate())
    const inWeek = cron.weekdays.has(day.getDay())
    if (cron.either ? !inMonth && !inWeek : !inMonth || !inWeek) continue
    for (const h of cron.hours) {
      if (i === 0 && h < first.getHours()) continue
      for (const m of cron.minutes) {
        if (i === 0 && h === first.getHours() && m < first.getMinutes()) continue
        const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime()
        // An hour the clocks skip or repeat lands beside itself: never at or before where the search started.
        if (t > after) return t
      }
    }
  }
  return null
}

/**
 * When a reminder comes due: its one time (which may be past: it is overdue, and the agent runs it once it can), or
 * the next time of one that repeats; null when its expression could not be read.
 */
export function reminderTime(r: TerminalReminder, now: number): number | null {
  return r.schedule ? nextCronTime(r.schedule, r.recurring ? now : r.since) : null
}

// ── In words ───────────────────────────────────────────────────────────────

const dayStart = (t: number): number => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/**
 * A time in words, for the middle of a sentence: "today at 18:33", "tomorrow at 9:00", "on Wed, Dec 2 at 9:00". The
 * hour is written as the system writes it (`locale`: tests).
 */
export function whenText(at: number, now: number, locale?: string): string {
  const time = new Date(at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  const days = Math.round((dayStart(at) - dayStart(now)) / 86_400_000)
  if (days === 0) return `today at ${time}`
  if (days === 1) return `tomorrow at ${time}`
  if (days === -1) return `yesterday at ${time}`
  const date = new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(Math.abs(days) > 300 ? { year: 'numeric' } : {}) })
  return `on ${date} at ${time}`
}

/** The earliest of several reminders' times that is still to come, else the latest one that passed; null when none is known. */
function nextOf(list: readonly TerminalReminder[], now: number): number | null {
  const times = list.map((r) => reminderTime(r, now)).filter((t): t is number => t !== null)
  const ahead = times.filter((t) => t > now)
  if (ahead.length) return Math.min(...ahead)
  return times.length ? Math.max(...times) : null
}

/**
 * What an agent has set for later, as the start of a sentence would name it: "a reminder for tomorrow at 9:00",
 * "a repeating task (next: today at 18:35)", "3 scheduled tasks (next: tomorrow at 9:00)"; '' for none.
 */
export function remindersText(list: readonly TerminalReminder[], now: number, locale?: string): string {
  if (!list.length) return ''
  const at = nextOf(list, now)
  const when = at === null ? '' : whenText(at, now, locale)
  if (list.length > 1) return `${list.length} scheduled tasks${at === null ? '' : at > now ? ` (next: ${when})` : ` (one was due ${when})`}`
  if (list[0].recurring) return `a repeating task${when ? ` (next: ${when})` : ''}`
  if (at === null) return 'a reminder'
  return at > now ? `a reminder for ${when}` : `a reminder that was due ${when}`
}

/** The same in the few words a terminal's header has room for: "tomorrow at 9:00", "3 · tomorrow at 9:00", "due today at 18:33". */
export function remindersShort(list: readonly TerminalReminder[], now: number, locale?: string): string {
  if (!list.length) return ''
  const at = nextOf(list, now)
  const count = list.length > 1 ? `${list.length} · ` : ''
  if (at === null) return list.length > 1 ? `${list.length} scheduled` : list[0].recurring ? 'repeating task' : 'reminder'
  return `${count}${at > now ? '' : 'due '}${whenText(at, now, locale)}`
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * What the mark on a terminal says: "A reminder for tomorrow at 9:00, set by Claude Code. It only runs while this
 * terminal stays open."
 */
export function reminderTitle(list: readonly TerminalReminder[], who: string, now: number, locale?: string): string {
  if (!list.length) return ''
  return `${capital(remindersText(list, now, locale))}, set by ${who || 'an agent'}. ${list.length === 1 ? 'It only runs' : 'They only run'} while this terminal stays open.`
}

/** How what was set for later is had back: Claude Code restores it with the session (a single time, only before it passed). */
export const RESUME_COMMAND = 'claude --resume'

/**
 * What closing terminals would lose besides the programs in them, as a sentence: "A reminder for tomorrow at 9:00
 * will be lost with it, unless that session is resumed before then (claude --resume)."; '' when none of them has
 * anything set for later.
 */
export function lostReminders(terminals: ReadonlyArray<{ reminders: readonly TerminalReminder[] }>, now: number, locale?: string): string {
  const waiting = terminals.filter((t) => t.reminders.length)
  const all = waiting.flatMap((t) => t.reminders)
  if (!all.length) return ''
  // A single time is only kept for a session resumed before it; one that repeats goes on from whenever that is.
  const inTime = all.length === 1 && !all[0].recurring ? ' before then' : ''
  const resumed = waiting.length === 1 ? `that session is resumed${inTime}` : 'those sessions are resumed'
  return `${capital(remindersText(all, now, locale))} will be lost with it, unless ${resumed} (${RESUME_COMMAND}).`
}

/** The same for where each terminal has its own line (quitting): one sentence after them all. */
export const RESUME_HINT = `What an agent set for later comes back when its session is resumed in time (${RESUME_COMMAND}).`

/**
 * The same for quitting, a line for each terminal: "A reminder for tomorrow at 9:00, set by Claude Code in landing"
 * (`where` names the place a terminal is in).
 */
export function reminderLines(
  terminals: ReadonlyArray<{ reminders: readonly TerminalReminder[]; name: string; owner: string }>,
  where: (owner: string) => string,
  now: number,
  locale?: string
): string[] {
  return terminals.filter((t) => t.reminders.length).map((t) => `${capital(remindersText(t.reminders, now, locale))}, set by ${t.name || 'an agent'} in ${where(t.owner)}`)
}
