import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Commit, RefsResult } from '@shared/types'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { AWAY_MS, commitsText, newCommits, parseVisits, sinceText, tipsOf, withVisit } from './model'
import { SinceLine } from './SinceBar'
import { useSince, visitNow } from './sinceStore'

const commit = (sha: string, parents: string[], over: Partial<Commit> = {}) => ({ sha, parents, authorName: 'Ana', authorEmail: 'ana@x.dev', body: '', ...over }) as Commit
const claude = { authorEmail: 'me@x.dev', body: 'Co-Authored-By: Claude <noreply@anthropic.com>' }
const log = [commit('e', ['d'], claude), commit('d', ['b', 'c']), commit('mine', ['b'], { authorEmail: 'Me@x.dev' }), commit('c', ['a']), commit('b', ['a']), commit('a', [])]

describe('newCommits', () => {
  it('counts what the last visit did not have, without the user’s own but with their agents’', () => {
    const fresh = newCommits(log, ['b', 'gone'], 'me@x.dev')
    expect(fresh?.shas).toEqual(['e', 'd', 'c'])
    expect(fresh && commitsText(fresh)).toBe('3 new commits, 1 by Claude')
  })

  it('says nothing when it cannot tell', () => {
    expect(newCommits(log, ['gone'], 'me@x.dev')).toBeNull()
    expect(newCommits(log, [], 'me@x.dev')).toBeNull()
  })
})

it('names the day of the last visit', () => {
  const now = new Date(2026, 11, 22, 12).getTime()
  const at = (d: number, h: number) => sinceText(new Date(2026, 11, d, h).getTime(), now)
  expect([at(21, 9), at(18, 9), at(2, 9)]).toEqual(['Since yesterday', 'Since Friday', 'Since 2 Dec'])
  expect(at(22, 7)).toMatch(/^Since \d/)
})

it('keeps the latest visits, and reads only what it wrote', () => {
  const many = Array.from({ length: 60 }, (_, i) => i).reduce((v, i) => withVisit(v, `/r${i}`, { at: i, tips: [] }), {})
  expect(Object.keys(many)).toHaveLength(50)
  expect(many).not.toHaveProperty('/r0')
  expect(parseVisits('nonsense')).toEqual({})
  expect(parseVisits('{"/a":{"at":1,"tips":["x",2]},"/b":null}')).toEqual({ '/a': { at: 1, tips: ['x'] } })
})

describe('visitNow', () => {
  const refs = (sha: string) => ({ head: { sha }, branches: [], remotes: [], tags: [] }) as unknown as RefsResult
  const show = (sha: string | null) => useApp.setState({ tabs: [{ path: '/r', refs: sha && refs(sha) } as RepoTab], activePath: '/r', groupView: null })
  const kept = () => parseVisits(localStorage.getItem('adar.visits.v1'))['/r']
  beforeEach(() => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) })
    useSince.setState({ repos: {} })
  })

  it('compares with the last visit only after a while away', () => {
    show('a')
    visitNow(1000)
    show('b')
    visitNow(2000)
    expect(useSince.getState().repos).toEqual({})
    expect(kept()).toEqual({ at: 2000, tips: tipsOf(refs('b')) })
    show(null)
    visitNow(2001 + AWAY_MS)
    expect(useSince.getState().repos['/r']).toMatchObject({ at: 2000, tips: ['b'], dismissed: false })
    expect(kept().at).toBe(2000)
  })

  it('does not bring a dismissed one back while the branches load', () => {
    show('a')
    visitNow(1000)
    show(null)
    visitNow(1001 + AWAY_MS)
    useSince.setState((s) => ({ repos: { '/r': { ...s.repos['/r'], dismissed: true } } }))
    visitNow(1002 + AWAY_MS)
    expect(useSince.getState().repos['/r'].dismissed).toBe(true)
  })
})

it('shows only when there is something to say', () => {
  const props = { when: 'Since yesterday', marked: false, onShow: () => undefined, onClose: () => undefined }
  expect(renderToStaticMarkup(<SinceLine {...props} fresh={null} waiting={0} />)).toBe('')
  const html = renderToStaticMarkup(<SinceLine {...props} fresh={{ shas: ['a'], agents: new Map([['Claude', 1]]) }} waiting={2} />)
  expect(html).toContain('1 new commit by Claude')
  expect(html).toContain('2 pull requests wait for you')
  expect(html).toContain('Show it')
})
