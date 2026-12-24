import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { useApp, type RepoTab } from '@renderer/store/appStore'

vi.mock('@renderer/components/terminal/TerminalView', () => ({ LoneTerminal: () => null }))

import { useActivity } from './activityStore'
import { AgentPane } from './AgentsView'
import type { AgentRow } from './board'
import type { Turn } from './turn'

const row = { id: 't1', agent: 'claude', task: '', repo: '/p/web', owner: '/p/web', place: 'web' } as AgentRow
const change = (path: string) => ({ path, status: 'modified' as const })

/** Server rendering reads zustand's initial state. */
function pane(files: string[], turn?: Partial<Turn>): string {
  const status = { staged: [], unstaged: files.map(change), conflicted: [], branch: 'main', ahead: 0, behind: 0 }
  Object.assign(useApp.getInitialState(), { tabs: [{ path: '/p/web', name: 'web', status } as unknown as RepoTab] })
  Object.assign(useActivity.getInitialState(), { turns: turn ? { t1: turn } : {} })
  return renderToStaticMarkup(<AgentPane row={row} />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

it('offers the changes of an agent that was asked nothing yet, which has no card to show them', () => {
  expect(pane(['a.ts', 'b.ts'])).toBe('web 2 files Review')
  expect(pane([])).toBe('web')
  expect(pane(['a.ts'], { repo: '/p/web', files: [change('a.ts')], commits: [] } as unknown as Partial<Turn>)).toBe('web')
})
