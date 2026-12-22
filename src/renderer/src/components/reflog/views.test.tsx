import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import type { RepoTab } from '@renderer/store/appStore'
import type { LostGroup } from '@shared/types'
import { useReflog } from './reflogStore'
import { GroupRows, ReflogView } from './ReflogView'

const REPO = '/p/widgets'
const tab = { path: REPO, name: 'widgets', center: { kind: 'reflog', mode: 'lost' }, selection: { kind: 'none' }, commits: [], refs: null } as unknown as RepoTab
const sha = (c: string) => c.repeat(40)
const group = (p: Partial<LostGroup>): LostGroup => ({
  kind: 'reset',
  branch: 'main',
  date: 1,
  move: 'reset: moving to HEAD~1',
  to: sha('7'),
  commits: [{ sha: sha('a'), parents: [], subject: 'Try a shorter cache', author: 'Ana', email: 'ana@x', date: 1 }],
  daysLeft: 30,
  canMoveBack: false,
  canRestore: false,
  ...p
})
const rows = (g: LostGroup) => renderToStaticMarkup(<GroupRows repo={REPO} group={g} selected={null} onSelect={() => undefined} onMenu={() => undefined} />)

describe('lost commits', () => {
  beforeEach(() => void Object.assign(useReflog.getInitialState(), { lost: { [REPO]: { data: { groups: [], expireDays: 30 }, loading: false, error: null } }, dangling: {}, moves: {} }))

  it('says only that nothing is lost', () => {
    const html = renderToStaticMarkup(<ReflogView tab={tab} mode="lost" />)
    expect(html).toContain('Nothing lost')
    expect(html).not.toMatch(/0 commits|Git forgets|Look deeper/)
  })

  it('offers one way back: the whole branch where there is one, else each commit', () => {
    expect(rows(group({}))).toContain('Restore…')
    const back = rows(group({ canMoveBack: true }))
    expect(back).toContain('Move main back')
    expect(back).not.toContain('Restore…')
    expect(rows(group({ kind: 'deleted', branch: 'feat', canRestore: true }))).toContain('Restore feat')
  })

  it('warns that git forgets them only when it is close', () => {
    expect(rows(group({}))).not.toContain('Git forgets')
    expect(rows(group({ daysLeft: 3 }))).toContain('Git forgets them in 3 days')
  })
})
