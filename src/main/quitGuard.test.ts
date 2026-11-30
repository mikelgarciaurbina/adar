// Quitting with no window to ask in: what the system's dialog says would be lost.

import { describe, expect, it } from 'vitest'
import type { TerminalInfo } from '@shared/terminal'
import { quitQuestion } from './quitGuard'

const terminal = (over: Partial<TerminalInfo>): TerminalInfo => ({
  id: 't1',
  owner: '/Users/ana/Projects/landing',
  cwd: '/Users/ana/Projects/landing',
  launcher: 'claude',
  name: 'Claude Code',
  process: 'claude',
  title: '',
  command: '',
  busy: true,
  state: null,
  message: '',
  reminders: [],
  startedAt: 0,
  ...over
})

describe('quitting with no window', () => {
  // Monday 30 November 2026, 18:31.
  const now = new Date(2026, 10, 30, 18, 31).getTime()

  it('asks nothing when no agent has anything set for later', () => {
    expect(quitQuestion([], now)).toBe('')
    expect(quitQuestion([terminal({}), terminal({ id: 't2', name: '', process: 'npm', launcher: 'shell' })], now)).toBe('')
  })

  it('names what each terminal would lose, and where', () => {
    const text = quitQuestion(
      [
        terminal({ reminders: [{ id: 'a1', schedule: '0 9 1 12 *', recurring: false, since: now }] }),
        terminal({ id: 't2' }),
        terminal({ id: 't3', owner: 'group:g1', name: '', reminders: [{ id: 'b2', schedule: '*/5 * * * *', recurring: true, since: now }] })
      ],
      now,
      'en-GB'
    )
    expect(text).toBe(
      'Its terminals end with it. This would be lost:\n\n• A reminder for tomorrow at 9:00, set by Claude Code in landing\n• A repeating task (next: today at 18:35), set by an agent in a tab group\n\n' +
        'What an agent set for later comes back when its session is resumed in time (claude --resume).'
    )
  })
})
