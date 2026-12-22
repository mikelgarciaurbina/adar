// Small pieces of the terminals' UI used outside their own view too (the tab bar, the toolbar).

import { useEffect, useState } from 'react'
import { AlarmClock } from 'lucide-react'
import type { AgentRunState } from '@shared/terminal'
import { remindersShort, reminderTitle, type TerminalReminder } from '@shared/reminders'
import { STATE_TITLE } from './model'
import './terminal.css'

/** Shape alone says the state, since any colour can be a project's: `--dot`, else the accent. */
export function StateDot({ state, title, color }: { state: AgentRunState; title?: string; color?: string }) {
  const label = title ?? STATE_TITLE[state]
  return <span className={`tm-dot tm-dot-${state}`} style={color ? ({ '--dot': color } as React.CSSProperties) : undefined} role="img" aria-label={label} data-tip={label} />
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
    <span className="tm-reminder" data-tip={title} {...(words ? {} : { role: 'img', 'aria-label': title })}>
      <AlarmClock size={12} aria-hidden="true" />
      {words && <span className="tm-reminder-when">{remindersShort(reminders, now)}</span>}
    </span>
  )
}
