import { beforeEach, describe, expect, it } from 'vitest'
import { useApp } from '@renderer/store/appStore'
import { DEFAULT_SETTINGS, type FileChange, type WorkingStatus } from '@shared/types'
import { useFileViewMode } from './viewMode'
import { liveSiblings, markOf, oneList, wipSiblings } from './wipList'

const file = (path: string, status: FileChange['status'] = 'modified', more: Partial<FileChange> = {}): FileChange => ({ path, status, ...more })

describe('one list of changes', () => {
  it('joins the two sides of a file, with the lines of both', () => {
    const { files, marks } = oneList([file('a', 'modified', { additions: 2, deletions: 1 }), file('c')], [file('a', 'added', { additions: 5 }), file('b')])
    expect(files.map((f) => f.path).sort()).toEqual(['a', 'b', 'c'])
    expect(files.find((f) => f.path === 'a')).toMatchObject({ status: 'added', additions: 7, deletions: 1 })
    expect([...marks].sort()).toEqual([['a', 'part'], ['b', 'on'], ['c', 'off']])
  })

  it('shows what is on disk of a file deleted on one side', () => {
    expect(oneList([file('a', 'untracked')], [file('a', 'deleted')]).files[0].status).toBe('untracked')
    expect(oneList([file('a', 'deleted')], [file('a', 'modified')]).files[0].status).toBe('deleted')
    expect(oneList([file('a', 'deleted')], [file('a', 'added')]).files[0].status).toBe('deleted')
    expect(oneList([file('b')], [file('b', 'renamed', { oldPath: 'a' })]).files[0]).toMatchObject({ status: 'renamed', oldPath: 'a' })
  })

  it('marks a group in part unless all its files agree', () => {
    const { marks } = oneList([file('a'), file('c')], [file('a'), file('b')])
    expect([['b'], ['c'], ['b', 'c'], ['a'], []].map((paths) => markOf(paths, marks))).toEqual(['on', 'off', 'part', 'part', 'off'])
  })
})

describe('the files [ and ] go through', () => {
  const status = { unstaged: [file('c'), file('a'), file('x')], staged: [file('b'), file('a')], conflicted: [{ path: 'x', kind: 'both-modified' }] } as unknown as WorkingStatus
  const show = (changesLists: 'one' | 'two') => useApp.setState({ settings: { ...DEFAULT_SETTINGS, changesLists } })
  beforeEach(() => show('one'))

  it('are all of the one list, each on its own side, the open one on the side that is open', () => {
    const at = (kind: 'staged' | 'unstaged') => wipSiblings('/r', status, { kind, path: 'a' }).map((t) => `${t.kind} ${t.path}`)
    expect(at('unstaged')).toEqual(['unstaged a', 'staged b', 'unstaged c'])
    expect(at('staged')).toEqual(['staged a', 'staged b', 'unstaged c'])
  })

  it('are on the side they are now, not where they were when the file was opened', () => {
    const opened = [{ kind: 'unstaged', path: 'a' }, { kind: 'unstaged', path: 'b' }, { kind: 'unstaged', path: 'c' }] as const
    expect(liveSiblings('/r', status, opened[0], [...opened])).toEqual([opened[0], { kind: 'staged', path: 'b' }, opened[2]])
    const gone = { ...status, unstaged: [file('c')], staged: [file('b')] }
    expect(liveSiblings('/r', gone, opened[0], [...opened])).toEqual([opened[0], { kind: 'staged', path: 'b' }, opened[2]])
    expect(liveSiblings('/r', status, opened[0], undefined)).toBeUndefined()
  })

  it('keep their order by folder while the others of the folder are staged', () => {
    show('two')
    useFileViewMode.setState({ mode: 'tree' })
    const files = ['a/1', 'a/2', 'b/1', 'b/2'].map((path) => file(path))
    const at = (n: number) => wipSiblings('/r', { unstaged: files.slice(n), staged: files.slice(0, n), conflicted: [] } as unknown as WorkingStatus, { kind: 'unstaged', path: 'b/2' }).map((t) => t.path)
    expect([at(0), at(1), at(3)]).toEqual([['a/1', 'a/2', 'b/1', 'b/2'], ['a/2', 'b/1', 'b/2'], ['b/2']])
    useFileViewMode.setState({ mode: 'auto' })
  })

  it('are those of its own list where there are two', () => {
    show('two')
    expect(wipSiblings('/r', status, { kind: 'staged', path: 'a' })).toEqual([{ kind: 'staged', path: 'a' }, { kind: 'staged', path: 'b' }])
  })
})
