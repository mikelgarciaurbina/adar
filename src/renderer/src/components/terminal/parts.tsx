// Small pieces of the terminals' UI used outside their own view too (the tab bar, the toolbar, the status bar).

import { useEffect, useState } from 'react'
import { AlarmClock } from 'lucide-react'
import type { AgentRunState } from '@shared/terminal'
import { remindersShort, reminderTitle, type TerminalReminder } from '@shared/reminders'
import { showTerminal } from '@renderer/actions/terminal'
import { useApp } from '@renderer/store/appStore'
import { STATE_TITLE, whereOf } from './model'
import { useTerminals } from './terminalStore'
import './terminal.css'

/** The dot for what an agent is doing: violet and pulsing while it works, amber when it needs you, green when done. */
export function StateDot({ state, title }: { state: AgentRunState; title?: string }) {
  const label = title ?? STATE_TITLE[state]
  return <span className={`tm-dot tm-dot-${state}`} role="img" aria-label={label} title={label} />
}

/** Now, looked at again each minute while `on`: what a time reads as ("tomorrow at 9:00") changes with the day. */
function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [on])
  return now
}

/**
 * The mark of a terminal whose agent has something set for later (a reminder, a task that repeats): a clock, with
 * when in words where there is room (`words`). Nothing else on screen says that closing the terminal loses it.
 */
export function ReminderMark({ reminders, who, words }: { reminders: readonly TerminalReminder[]; who: string; words?: boolean }) {
  const now = useMinute(reminders.length > 0)
  if (!reminders.length) return null
  const title = reminderTitle(reminders, who, now)
  return (
    <span className="tm-reminder" title={title} {...(words ? {} : { role: 'img', 'aria-label': title })}>
      <AlarmClock size={12} aria-hidden="true" />
      {words && <span className="tm-reminder-when">{remindersShort(reminders, now)}</span>}
    </span>
  )
}

/**
 * The status bar's word about terminals: the one that needs the user, else one that finished, wherever it is.
 * A click goes there.
 */
export function TerminalAttention() {
  const infos = useTerminals((s) => s.infos)
  const tabs = useApp((s) => s.tabs)
  const groups = useApp((s) => s.settings.tabGroups)
  const all = Object.values(infos)
  const pick = all.find((t) => t.state === 'needs-you') ?? all.find((t) => t.state === 'finished')
  if (!pick?.state) return null
  const who = pick.name || pick.process || 'A terminal'
  const text = `${who} ${pick.state === 'needs-you' ? 'needs you' : 'finished'} in ${whereOf(pick.owner, tabs, groups)}`
  return (
    <button className={`tb-status-item tb-status-btn tm-status tm-state-${pick.state}`} title={pick.message || 'Show that terminal'} onClick={() => showTerminal(pick.owner, pick.id)}>
      <StateDot state={pick.state} />
      {text}
    </button>
  )
}
