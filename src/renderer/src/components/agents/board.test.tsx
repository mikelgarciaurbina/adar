import { describe, expect, it } from 'vitest'
import type { TerminalInfo } from '@shared/terminal'
import type { WorkingStatus } from '@shared/types'
import { buildBoard, changedFiles, howLong, type BoardTab } from './board'

const info = (id: string, over: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id, owner: '/p/adar', cwd: '/p/adar', launcher: 'claude', name: 'Claude Code', process: 'claude', title: '', command: '', busy: true, state: null, message: '', reminders: [], startedAt: 1, ...over
})
const status = { staged: [{ path: 'b' }], unstaged: [{ path: 'b' }, { path: 'a' }], conflicted: [{ path: 'c' }], ahead: 2 } as unknown as WorkingStatus
const tab = (path: string): BoardTab => ({ path, name: path.split('/').pop() ?? '', status, refs: { head: { branch: 'main' } } as BoardTab['refs'] })
const board = (...list: TerminalInfo[]) => buildBoard(Object.fromEntries(list.map((i) => [i.id, i])), [tab('/p/adar'), tab('/p/adar/sub'), tab('/p/web')], [{ id: 'g', name: 'Basoa', color: 'fern', repos: [], collapsed: false }])

describe('buildBoard', () => {
  it('lists only agents, what needs the user first and the latest first', () => {
    const b = board(
      info('sh', { name: '', process: 'vim' }),
      info('ended', { busy: false }),
      info('w1', { state: 'working', since: 5 }),
      info('w2', { state: 'working', since: 9, owner: '/p/web', cwd: '/p/web' }),
      info('q', { state: 'needs-you' }),
      info('i')
    )
    expect(b.lanes.map((l) => [l.lane, l.rows.map((r) => r.id)])).toEqual([['needs-you', ['q']], ['working', ['w2', 'w1']], ['idle', ['i']]])
    expect([b.count, b.projects]).toEqual([4, 2])
  })

  it('finds the repository around the folder, also for a group’s terminal', () => {
    const [lane] = board(info('a', { owner: 'group:g', cwd: '/p/adar/sub/src', startedAt: 3 }), info('b', { owner: 'group:g', cwd: '/p/adar-old' })).lanes
    expect(lane.rows.map((r) => [r.repo, r.place, r.branch, r.files])).toEqual([['/p/adar/sub', 'sub', 'main', 3], [null, 'Basoa · group', null, 0]])
  })
})

it('counts a file once, and says how long in few words', () => {
  expect(changedFiles(status).map((f) => [f.path, f.status])).toEqual([['a', undefined], ['b', undefined], ['c', 'conflicted']])
  expect([0, 59, 61 * 60, 50 * 3600].map((s) => howLong(0, s * 1000))).toEqual(['now', 'now', '1 h', '2 d'])
})
