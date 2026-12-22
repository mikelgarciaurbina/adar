import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type Ref } from '@shared/types'

const getLog = vi.hoisted(() => vi.fn())
vi.mock('@renderer/api/client', () => ({ api: { getLog }, setZoom: () => undefined, onAdarEvent: () => () => undefined }))

import { refTips, useApp, type RepoTab } from './appStore'

const ref = (name: string, sha: string, type: Ref['type'] = 'branch'): Ref => ({ name, fullName: `${type === 'tag' ? 'refs/tags' : type === 'remote' ? 'refs/remotes' : 'refs/heads'}/${name}`, type, sha })
const tab = (over: Partial<RepoTab> = {}) =>
  ({ hiddenRefs: [], soloRef: null, refs: { branches: [ref('maintenance', 'a'), ref('main', 'b')], remotes: [ref('origin/main', 'c', 'remote')], tags: [ref('v1', 'd', 'tag')] }, ...over }) as unknown as RepoTab
const settings = { ...DEFAULT_SETTINGS, graphShowRemotes: true }

describe('finding a branch or a tag in the graph', () => {
  it('finds those whose name has the text, the one of that very name first', () => {
    expect(refTips(tab(), settings, ' MAIN ')).toEqual(['b', 'a', 'c'])
    expect(refTips(tab(), settings, 'v1')).toEqual(['d'])
    expect(refTips(tab(), settings, ' ')).toEqual([])
  })

  it('leaves out what the graph does not show', () => {
    expect(refTips(tab(), { ...settings, graphShowRemotes: false }, 'main')).toEqual(['b', 'a'])
    expect(refTips(tab({ hiddenRefs: ['refs/heads/main'] }), settings, 'main')).toEqual(['a', 'c'])
    expect(refTips(tab({ soloRef: 'refs/heads/maintenance' }), settings, 'main')).toEqual(['a'])
  })

  it('puts them before the commits found, each once', async () => {
    getLog.mockResolvedValue({ commits: [{ sha: 'x' }, { sha: 'b' }], hasMore: false })
    const search = { open: true, query: 'main', mode: 'all' as const, results: [], index: 0, loading: false }
    useApp.setState({ tabs: [{ ...tab(), path: '/p', search } as RepoTab], settings })
    await useApp.getState().runSearch('/p')
    expect(useApp.getState().tabs[0].search.results).toEqual(['b', 'a', 'c', 'x'])
  })
})
