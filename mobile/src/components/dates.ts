// English words, with the date and the hour written as the device does: a
// 12-hour clock goes with "Dec 22", a 24-hour one with "22 Dec".
export const LOCALE = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 ? 'en-US' : 'en-GB'
// Reuse the formatters across virtualized lists. Building a new one per
// commit is especially expensive when first opening an older history.
let shortDate: Intl.DateTimeFormat | undefined
let longDate: Intl.DateTimeFormat | undefined
function day(at: number, now: number) {
  return new Date(at).getFullYear() === new Date(now).getFullYear()
    ? (shortDate ??= new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' })).format(at)
    : (longDate ??= new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' })).format(at)
}
export function age(at: number, now = Date.now()) {
  const timestamp = at < 1e12 ? at * 1000 : at
  if (!Number.isFinite(timestamp) || Math.abs(timestamp) > 8.64e15) return 'No date'
  const seconds = Math.max(0, (now - timestamp) / 1000)
  return seconds < 60 ? 'now' : seconds < 3600 ? Math.floor(seconds / 60) + ' min' :
    seconds < 86400 ? Math.floor(seconds / 3600) + ' h' : seconds < 172800 ? 'yesterday' :
    seconds < 604800 ? Math.floor(seconds / 86400) + ' d' : day(timestamp, now)
}
// When something set for later comes due: "Tomorrow at 9:00".
export function due(at: number, now = Date.now()) {
  const time = ' at ' + new Date(at).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' })
  const today = new Date(now)
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - today.setHours(0, 0, 0, 0)) / 86_400_000)
  return (days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : day(at, now)) + time
}
