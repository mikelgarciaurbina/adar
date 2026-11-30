// What an agent set for later in a terminal: the list its hook passes on, when a cron expression next comes due, and
// the words Adar puts on both.

import { describe, expect, it } from 'vitest'
import { lostReminders, MAX_REMINDERS, nextCronTime, parseReminders, reminderLines, remindersShort, remindersText, reminderTime, whenText, type TerminalReminder } from './reminders'

/** A moment of this machine's own time, so the tests read the same in any time zone. */
const at = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0): number => new Date(y, mo - 1, d, h, mi, s).getTime()
const day = (t: number | null): string => {
  if (t === null) return 'never'
  const d = new Date(t)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}
// Monday 30 November 2026, 18:31:20.
const NOW = at(2026, 11, 30, 18, 31, 20)
const once = (schedule: string, since = NOW, id = 'a1'): TerminalReminder => ({ id, schedule, recurring: false, since })
const again = (schedule: string, id = 'b2'): TerminalReminder => ({ id, schedule, recurring: true, since: NOW })

describe('the reminders a hook passes on', () => {
  it('reads the list, and leaves what follows it on the line', () => {
    const line = '[{"id":"a1b2c3d4","schedule":"33 18 30 11 *","recurring":false,"prompt":""},{"id":"e5f6","schedule":"7 9 * * *","recurring":true,"prompt":""}]}'
    expect(parseReminders(line)).toEqual([
      { id: 'a1b2c3d4', schedule: '33 18 30 11 *', recurring: false },
      { id: 'e5f6', schedule: '7 9 * * *', recurring: true }
    ])
    expect(parseReminders('[]}')).toEqual([])
    // Keys after the list, whatever they hold, are not part of it.
    expect(parseReminders('[{"id":"a","schedule":"0 9 * * *","recurring":true}],"later":[{"id":"z","schedule":"1 1 1 1 *"}]}')).toEqual([{ id: 'a', schedule: '0 9 * * *', recurring: true }])
  })

  it('is not thrown by brackets and quotes inside its strings', () => {
    const line = '[{"id":"a","schedule":"0 9 * * *","recurring":false,"prompt":"say \\"]}\\" and [{ \\\\"},{"id":"b","schedule":"*/5 * * * *","recurring":true,"prompt":"}"}]}'
    expect(parseReminders(line)?.map((r) => r.id)).toEqual(['a', 'b'])
  })

  it('keeps the whole ones of a list cut short, and nothing of what is no list', () => {
    expect(parseReminders('[{"id":"a","schedule":"0 9 * * *","recurring":false,"prompt":""},{"id":"b","sched')).toEqual([{ id: 'a', schedule: '0 9 * * *', recurring: false }])
    expect(parseReminders('[{"id":"a","sched')).toBeNull()
    expect(parseReminders('')).toBeNull()
    expect(parseReminders('{"id":"a"}')).toBeNull()
    expect(parseReminders('nonsense')).toBeNull()
  })

  it('counts a reminder whose time it cannot read, without the time', () => {
    expect(parseReminders('[{"id":"a","schedule":"@daily","recurring":true},{"schedule":"0 9 * * MON"},{"id":7,"schedule":" 5  9 * * * "},"text",[1]]')).toEqual([
      { id: 'a', schedule: '', recurring: true },
      { id: '0 9 * * MON', schedule: '', recurring: false },
      { id: '5 9 * * *', schedule: '5 9 * * *', recurring: false }
    ])
    // What it shows is cleaned, and the list has an end.
    expect(parseReminders('[{"id":"a\\u0007b\\u001b[31m","schedule":"0 9 * * *"}]')?.[0].id).toBe('a b [31m')
    const many = `[${Array.from({ length: 80 }, (_, i) => `{"id":"r${i}","schedule":"0 9 * * *"}`).join(',')}]`
    expect(parseReminders(many)).toHaveLength(MAX_REMINDERS)
  })
})

describe('when a cron expression comes due', () => {
  it('finds a single time, this year or the next', () => {
    expect(day(nextCronTime('33 18 30 11 *', NOW))).toBe('2026-11-30 18:33')
    expect(day(nextCronTime('0 9 1 12 *', NOW))).toBe('2026-12-01 09:00')
    // Past for this year.
    expect(day(nextCronTime('33 18 30 11 *', at(2026, 11, 30, 18, 33, 5)))).toBe('2027-11-30 18:33')
    // Never the minute it is asked in.
    expect(day(nextCronTime('31 18 30 11 *', NOW))).toBe('2027-11-30 18:31')
    expect(day(nextCronTime('32 18 30 11 *', NOW))).toBe('2026-11-30 18:32')
  })

  it('finds the next time of one that repeats', () => {
    expect(day(nextCronTime('*/15 * * * *', NOW))).toBe('2026-11-30 18:45')
    expect(day(nextCronTime('*/5 * * * *', at(2026, 11, 30, 23, 58)))).toBe('2026-12-01 00:00')
    expect(day(nextCronTime('7 9 * * *', NOW))).toBe('2026-12-01 09:07')
    expect(day(nextCronTime('0 9,18 * * *', at(2026, 11, 30, 10)))).toBe('2026-11-30 18:00')
    expect(day(nextCronTime('5/20 * * * *', NOW))).toBe('2026-11-30 18:45')
    expect(day(nextCronTime('0-30/10 8-9 * * *', NOW))).toBe('2026-12-01 08:00')
    // Weekdays: Friday evening leads to Monday; Sunday is 0 and 7.
    expect(day(nextCronTime('0 9 * * 1-5', at(2026, 12, 4, 19)))).toBe('2026-12-07 09:00')
    expect(day(nextCronTime('0 9 * * 7', NOW))).toBe('2026-12-06 09:00')
    expect(day(nextCronTime('0 9 * * 0', NOW))).toBe('2026-12-06 09:00')
    expect(day(nextCronTime('0 0 1 1 *', NOW))).toBe('2027-01-01 00:00')
  })

  it('takes either a day of the month or a day of the week when both are named', () => {
    // The 13th or a Friday: Friday 4 December comes first.
    expect(day(nextCronTime('0 0 13 * 5', NOW))).toBe('2026-12-04 00:00')
    expect(day(nextCronTime('0 0 2 * 5', NOW))).toBe('2026-12-02 00:00')
    // Only one of them named: both must hold.
    expect(day(nextCronTime('0 0 13 * *', NOW))).toBe('2026-12-13 00:00')
  })

  it('reaches a 29th of February, and names no day that does not exist', () => {
    expect(day(nextCronTime('0 12 29 2 *', NOW))).toBe('2028-02-29 12:00')
    expect(nextCronTime('0 0 31 2 *', NOW)).toBeNull()
    expect(nextCronTime('0 0 30 2 *', NOW)).toBeNull()
  })

  it('reads nothing that is no cron expression', () => {
    for (const bad of ['', 'tomorrow', '60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '* * * * 8', '* * * *', '* * * * * *', '5-1 * * * *', '*/0 * * * *', '0 9 * * MON', '@daily', '1,,2 * * * *']) {
      expect(nextCronTime(bad, NOW), bad).toBeNull()
    }
    expect(nextCronTime('* * * * *', Number.NaN)).toBeNull()
  })

  it('keeps a single reminder at its one time once that passed, and moves one that repeats on', () => {
    const r = once('33 18 30 11 *')
    expect(day(reminderTime(r, NOW))).toBe('2026-11-30 18:33')
    // Later that evening it is overdue, not next year's.
    expect(day(reminderTime(r, at(2026, 11, 30, 21)))).toBe('2026-11-30 18:33')
    expect(day(reminderTime(again('7 9 * * *'), at(2026, 12, 1, 12)))).toBe('2026-12-02 09:07')
    expect(reminderTime(once(''), NOW)).toBeNull()
  })
})

describe('reminders in words', () => {
  const gb = 'en-GB'

  it('says a time as a sentence would', () => {
    expect(whenText(at(2026, 11, 30, 18, 33), NOW, gb)).toBe('today at 18:33')
    expect(whenText(at(2026, 12, 1, 9), NOW, gb)).toBe('tomorrow at 9:00')
    expect(whenText(at(2026, 11, 29, 9), NOW, gb)).toBe('yesterday at 9:00')
    expect(whenText(at(2026, 12, 2, 9), NOW, gb)).toBe('on Wed, Dec 2 at 9:00')
    expect(whenText(at(2027, 11, 30, 18, 33), NOW, gb)).toBe('on Tue, Nov 30, 2027 at 18:33')
    // The hour as the system writes it.
    expect(whenText(at(2026, 12, 1, 9), NOW, 'en-US')).toMatch(/^tomorrow at 9:00\sAM$/)
    // Just after midnight, an hour ago was yesterday.
    expect(whenText(at(2026, 11, 30, 23, 50), at(2026, 12, 1, 0, 10), gb)).toBe('yesterday at 23:50')
  })

  it('names what a terminal has set for later', () => {
    expect(remindersText([], NOW, gb)).toBe('')
    expect(remindersText([once('0 9 1 12 *')], NOW, gb)).toBe('a reminder for tomorrow at 9:00')
    expect(remindersText([again('*/5 * * * *')], NOW, gb)).toBe('a repeating task (next: today at 18:35)')
    expect(remindersText([once('0 9 1 12 *'), again('*/5 * * * *'), once('0 9 2 12 *', NOW, 'c3')], NOW, gb)).toBe('3 scheduled tasks (next: today at 18:35)')
    // Its time passed and it is still there: overdue.
    expect(remindersText([once('33 18 30 11 *')], at(2026, 11, 30, 21), gb)).toBe('a reminder that was due today at 18:33')
    expect(remindersText([once('33 18 30 11 *'), once('40 18 30 11 *', NOW, 'c3')], at(2026, 11, 30, 21), gb)).toBe('2 scheduled tasks (one was due today at 18:40)')
    // A time Adar could not read.
    expect(remindersText([once('')], NOW, gb)).toBe('a reminder')
    expect(remindersText([{ ...again(''), id: 'x' }], NOW, gb)).toBe('a repeating task')
    expect(remindersText([once(''), again('')], NOW, gb)).toBe('2 scheduled tasks')
  })

  it('says it in the few words a header has room for', () => {
    expect(remindersShort([], NOW, gb)).toBe('')
    expect(remindersShort([once('0 9 1 12 *')], NOW, gb)).toBe('tomorrow at 9:00')
    expect(remindersShort([once('0 9 1 12 *'), again('*/5 * * * *')], NOW, gb)).toBe('2 · today at 18:35')
    expect(remindersShort([once('33 18 30 11 *')], at(2026, 11, 30, 21), gb)).toBe('due today at 18:33')
    expect(remindersShort([once('')], NOW, gb)).toBe('reminder')
    expect(remindersShort([again('')], NOW, gb)).toBe('repeating task')
    expect(remindersShort([once(''), again('')], NOW, gb)).toBe('2 scheduled')
  })

  it('says what closing terminals or quitting would lose', () => {
    const claude = { name: 'Claude Code', owner: '/p/landing', reminders: [once('0 9 1 12 *')] }
    const loop = { name: '', owner: 'group:g1', reminders: [again('*/5 * * * *')] }
    const shell = { name: '', owner: '/p/landing', reminders: [] }
    expect(lostReminders([shell], NOW, gb)).toBe('')
    // A single time comes back only with a session resumed before it; one that repeats, whenever that is.
    expect(lostReminders([claude, shell], NOW, gb)).toBe('A reminder for tomorrow at 9:00 will be lost with it, unless that session is resumed before then (claude --resume).')
    expect(lostReminders([loop], NOW, gb)).toBe('A repeating task (next: today at 18:35) will be lost with it, unless that session is resumed (claude --resume).')
    expect(lostReminders([{ reminders: [...claude.reminders, ...loop.reminders] }], NOW, gb)).toBe(
      '2 scheduled tasks (next: today at 18:35) will be lost with it, unless that session is resumed (claude --resume).'
    )
    expect(lostReminders([claude, loop], NOW, gb)).toBe('2 scheduled tasks (next: today at 18:35) will be lost with it, unless those sessions are resumed (claude --resume).')
    const where = (owner: string) => (owner.startsWith('group:') ? 'Basoa · group' : 'landing')
    expect(reminderLines([claude, shell, loop], where, NOW, gb)).toEqual([
      'A reminder for tomorrow at 9:00, set by Claude Code in landing',
      'A repeating task (next: today at 18:35), set by an agent in Basoa · group'
    ])
  })
})
