import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RepoTab, ReviewMode } from '@renderer/store/appStore'
import { WORK_FEATURES, type WorkReviewRange } from '@shared/review'
import { DEFAULT_SETTINGS, type FileChange } from '@shared/types'

vi.mock('@renderer/api/client', async (original) => ({
  ...(await original<typeof import('@renderer/api/client')>()),
  api: new Proxy({}, { get: () => () => new Promise(() => undefined) }),
  onAdarEvent: () => () => undefined
}))
const { useApp } = await import('@renderer/store/appStore')
const { EMPTY_ENTRY, entryKey, useReview } = await import('./reviewStore')
const { ReviewView } = await import('./ReviewView')
const { WorkReviewPanel } = await import('./WorkReviewPanel')
const { fileGroups, fileOrder } = await import('./model')

const REPO = '/p/widgets'
const tab = { path: REPO, name: 'widgets', center: { kind: 'graph' }, selection: { kind: 'none' }, commits: [] } as unknown as RepoTab
const files = (n: number): FileChange[] => Array.from({ length: n }, (_, i) => ({ path: `src/f${i}.ts`, status: 'modified', additions: i + 1, deletions: 0 }))
const range: WorkReviewRange = { base: 'b', head: 'h', since: null, sinceState: 'none', sinceCommits: 0, onlyMerges: false, branch: 'fix-login', baseRef: 'origin/main', tip: 't', uncommitted: 0, uncommittedLeftOut: 0 }

function show(changed: FileChange[], work: Partial<WorkReviewRange> = {}, mode: ReviewMode = 'all', since: { sha: string; tip: string; how: 'review'; at: string } | null = null) {
  const now = { ...range, ...work }
  const data = { number: 0, nodeId: '', features: WORK_FEATURES, viewer: '', title: '', body: '', author: '', headSha: 'h', baseSha: 'b', viewed: {}, threads: [], reviews: [], comments: [], timeline: [], reviewers: [], pendingOnService: null }
  Object.assign(useReview.getInitialState(), { entries: { [entryKey(REPO, 'work')]: { ...EMPTY_ENTRY, data, range: now, work: now, files: changed, sinceFiles: changed.slice(0, 1), commits: [], since, at: Date.now() } } })
  return renderToStaticMarkup(<ReviewView tab={tab} view={{ kind: 'work-review', mode, tab: 'files' }} />)
}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('reviewing work', () => {
  beforeEach(() => void Object.assign(useApp.getInitialState(), { settings: DEFAULT_SETTINGS, tabs: [tab], activePath: REPO }))

  it('says in one line what is reviewed against what', () => {
    expect(text(show(files(2)))).toContain('Review fix-login against main')
    expect(text(show(files(2), { branch: 'main', baseRef: null }))).toContain('Review what is not committed on main')
  })

  it('counts viewed files and offers a filter only with more than ten', () => {
    expect(show(files(10))).not.toContain('rv-progress')
    expect(text(show(files(11)))).toContain('0 of 11 viewed')
  })

  it('lists many files by folder, and goes through them in the order they show', () => {
    const many = [...files(9), { path: 'src/lib/a.ts', status: 'modified' as const }, { path: 'src/lib/b.ts', status: 'modified' as const }]
    const names = (html: string) => [...html.matchAll(/det-row-name[^>]*>([^<]*)</g)].map((m) => m[1])
    expect(names(show(many)).slice(0, 4)).toEqual(['src', 'lib', 'a.ts', 'b.ts'])
    expect(fileOrder(fileGroups(many, null), false, 'tree').slice(0, 3).map((f) => f.path)).toEqual(['src/lib/a.ts', 'src/lib/b.ts', 'src/f0.ts'])
    expect(show(many)).toMatch(/det-row-active"[^>]*data-path="src\/lib\/a\.ts"/)
    expect(names(show(files(10)))[0]).toBe('f0.ts')
  })

  it('offers what changed since the review only after one', () => {
    expect(show(files(2))).not.toContain('Since your review')
    const since = { sha: 's', tip: 't', how: 'review' as const, at: new Date().toISOString() }
    expect(show(files(2), { since: 's', sinceState: 'ancestor' }, 'since', since)).toContain('Since your review')
  })

  it('says a file with only additions by them alone', () => {
    const html = text(show(files(1)))
    expect(html).toContain('+1')
    expect(html).not.toContain('−0')
  })

  it('asks for the notes in the field itself, and has nothing to finish without files', () => {
    show(files(1))
    const html = renderToStaticMarkup(<WorkReviewPanel tab={tab} />)
    expect(html).toContain('placeholder="Notes for the agent. Click + on a line to add one there."')
    expect(html).not.toContain('<p')
    show([])
    expect(renderToStaticMarkup(<WorkReviewPanel tab={tab} />)).toMatch(/disabled=""[^>]*>(?:<[^>]+>)*Mark as reviewed/)
  })
})
