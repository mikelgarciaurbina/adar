// Cmd+Q / closing the app asks the renderer first when work would be lost (running git
// operations, commit drafts, unsaved conflict edits). Programmatic quits that already asked
// (update restart, e2e capture) bypass the guard.

import { basename } from 'node:path'
import { reminderLines, RESUME_HINT } from '@shared/reminders'
import { isGroupOwner, type TerminalInfo } from '@shared/terminal'

let bypass = false

export function bypassQuitGuard(): void {
  bypass = true
}

export function isQuitGuardBypassed(): boolean {
  return bypass
}

/**
 * With no window to ask in (it was closed, and Adar goes on with its terminals): what quitting would lose that
 * nobody is looking at, for a dialog of the system's own; '' when there is nothing to ask. That is what an agent set
 * for later in a terminal, the reason such a terminal was left running.
 */
export function quitQuestion(terminals: readonly TerminalInfo[], now: number, locale?: string): string {
  const lines = reminderLines(terminals, (owner) => (isGroupOwner(owner) ? 'a tab group' : basename(owner) || owner), now, locale)
  return lines.length ? `Its terminals end with it. This would be lost:\n\n${lines.map((l) => `• ${l}`).join('\n')}\n\n${RESUME_HINT}` : ''
}
