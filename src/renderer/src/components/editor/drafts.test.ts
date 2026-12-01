// The drafts of a repository as the tree shows them: listed, tidied the first time, and kept in step with what is
// started, named and deleted here.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DraftInfo } from '@shared/files'

const disk = vi.hoisted(() => ({ drafts: [] as DraftInfo[], deleted: [] as string[], fail: false }))
vi.mock('@renderer/api/client', () => ({
  api: {
    listDrafts: vi.fn(async () => {
      if (disk.fail) throw new Error('Keeping drafts is only done in the desktop app')
      return disk.drafts.map((d) => ({ ...d }))
    }),
    createDraft: vi.fn(async () => {
      const draft = { path: `/adar/drafts/repo/new${disk.drafts.length}.txt`, title: '', size: 0 }
      disk.drafts.push(draft)
      return { ...draft }
    }),
    deleteDraft: vi.fn(async (_repo: string, path: string) => {
      disk.deleted.push(path)
      disk.drafts = disk.drafts.filter((d) => d.path !== path)
    })
  }
}))

import { draftsOf, dropDraft, forgetDrafts, isDraft, loadDrafts, nameDraft, startDraft, useDrafts } from './drafts'

const REPO = '/work/repo'
const draft = (name: string, title: string, size = title.length): DraftInfo => ({ path: `/adar/drafts/repo/${name}.txt`, title, size })

beforeEach(() => {
  forgetDrafts(REPO)
  useDrafts.setState({ repos: {} })
  disk.drafts = []
  disk.deleted = []
  disk.fail = false
})

describe('the drafts of a repository', () => {
  it('are listed, and the first time the ones that say nothing are deleted', async () => {
    disk.drafts = [draft('a', 'Check the rate rounding'), draft('b', ''), draft('c', '   ', 3)]
    expect((await loadDrafts(REPO)).map((d) => d.title)).toEqual(['Check the rate rounding', '   '])
    expect(disk.deleted).toEqual(['/adar/drafts/repo/b.txt'])
    expect(draftsOf(REPO)).toHaveLength(2)
    // Later, an empty one is a draft just started: it stays.
    disk.drafts.push(draft('d', ''))
    expect(await loadDrafts(REPO)).toHaveLength(3)
    expect(disk.deleted).toHaveLength(1)
  })

  it('keep an empty one that is open, the first time too', async () => {
    disk.drafts = [draft('a', ''), draft('b', '')]
    await loadDrafts(REPO, (path) => path.endsWith('/a.txt'))
    expect(draftsOf(REPO).map((d) => d.path)).toEqual(['/adar/drafts/repo/a.txt'])
    expect(disk.deleted).toEqual(['/adar/drafts/repo/b.txt'])
  })

  it('are asked for once when asked for twice at once', async () => {
    disk.drafts = [draft('a', 'one')]
    const [first, second] = await Promise.all([loadDrafts(REPO), loadDrafts(REPO)])
    expect(first).toBe(second)
  })

  it('have none where there are none to have (the browser)', async () => {
    disk.fail = true
    expect(await loadDrafts(REPO)).toEqual([])
    expect(draftsOf(REPO)).toEqual([])
  })

  it('name an open draft by what is typed, which its file is a moment behind', async () => {
    disk.drafts = [draft('a', 'old name'), draft('b', 'another')]
    await loadDrafts(REPO)
    nameDraft(REPO, '/adar/drafts/repo/a.txt', 'new name, typed just now')
    expect(draftsOf(REPO)[0].title).toBe('new name, typed just now')
    // The window comes back and the list is read again, before the draft was written.
    await loadDrafts(REPO, (path) => path.endsWith('/a.txt'))
    expect(draftsOf(REPO).map((d) => d.title)).toEqual(['new name, typed just now', 'another'])
    // One that is not open is named by its file.
    disk.drafts[1].title = 'written by something else'
    await loadDrafts(REPO, (path) => path.endsWith('/a.txt'))
    expect(draftsOf(REPO)[1].title).toBe('written by something else')
    // Naming one that is not there, or by the name it has, changes nothing.
    const before = draftsOf(REPO)
    nameDraft(REPO, '/adar/drafts/repo/zzz.txt', 'x')
    nameDraft(REPO, '/adar/drafts/repo/a.txt', 'new name, typed just now')
    expect(draftsOf(REPO)).toBe(before)
  })

  it('gain the one that is started, last, and lose the one that is dropped', async () => {
    disk.drafts = [draft('a', 'one')]
    await loadDrafts(REPO)
    const started = await startDraft(REPO)
    expect(draftsOf(REPO).map((d) => d.path)).toEqual(['/adar/drafts/repo/a.txt', started.path])
    expect(isDraft(REPO, started.path)).toBe(true)
    expect(isDraft(REPO, '/work/repo/README.md')).toBe(false)
    expect(isDraft('/work/other', started.path)).toBe(false)
    await dropDraft(REPO, '/adar/drafts/repo/a.txt')
    expect(draftsOf(REPO).map((d) => d.path)).toEqual([started.path])
    expect(disk.deleted).toEqual(['/adar/drafts/repo/a.txt'])
  })

  it('does not delete a draft started before the list was first read', async () => {
    const started = await startDraft(REPO)
    await loadDrafts(REPO)
    expect(disk.deleted).toEqual([])
    expect(draftsOf(REPO).map((d) => d.path)).toEqual([started.path])
  })

  it('are forgotten with the tab, and stay where they are kept', async () => {
    disk.drafts = [draft('a', 'one')]
    await loadDrafts(REPO)
    forgetDrafts(REPO)
    expect(draftsOf(REPO)).toEqual([])
    expect(disk.deleted).toEqual([])
    expect(disk.drafts).toHaveLength(1)
  })
})
