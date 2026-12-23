// Editing files in Adar, the pure part: the tree of a repository's files, finding one by name, a file's indent.

import { describe, expect, it } from 'vitest'
import type { DraftInfo, FileListing } from '@shared/files'
import type { DiffHunk, DiffLine, WorkingStatus } from '@shared/types'
import { buildTree, changedLines, changeMarks, countLabel, detectIndent, draftRowId, findFiles, folderFor, foldersAbove, isChosen, lineOfChange, nodeAt, oddities, rowId, shownRows, startLists, targetOf, visibleRows, type ShownRow, type TreeNode } from './model'

const listing = (over: Partial<FileListing> = {}): FileListing => ({ files: [], ignored: [], folders: [], repositories: [], empty: [], truncated: false, ...over })

const names = (node: TreeNode | undefined): string[] => (node?.children ?? []).map((c) => (c.kind === 'folder' ? `${c.name}/` : c.name))

describe('the tree of a repository’s files', () => {
  const tree = buildTree(
    listing({
      files: ['src/main.ts', 'README.md', 'src/lib/b10.ts', 'src/lib/b2.ts', 'src/lib/A.ts', 'package.json', 'Zebra.txt', 'apple.txt'],
      ignored: ['.env', 'src/local.json'],
      folders: ['node_modules', 'src/dist'],
      repositories: ['vendor/lib']
    })
  )

  it('puts folders first, then files, by name as a person reads it', () => {
    expect(names(tree)).toEqual(['node_modules/', 'src/', 'vendor/', '.env', 'apple.txt', 'package.json', 'README.md', 'Zebra.txt'])
    expect(names(nodeAt(tree, 'src'))).toEqual(['dist/', 'lib/', 'local.json', 'main.ts'])
    expect(names(nodeAt(tree, 'src/lib'))).toEqual(['A.ts', 'b2.ts', 'b10.ts'])
  })

  it('shows a folder with nothing in it, which git does not list', () => {
    const hollow = buildTree(listing({ files: ['src/a.ts'], empty: ['src/money/eur', 'notes'] }))
    expect(names(hollow)).toEqual(['notes/', 'src/'])
    expect(nodeAt(hollow, 'notes')).toMatchObject({ kind: 'folder', children: [] })
    expect(nodeAt(hollow, 'notes')?.lazy).toBeUndefined()
    expect(names(nodeAt(hollow, 'src'))).toEqual(['money/', 'a.ts'])
    expect(names(nodeAt(hollow, 'src/money'))).toEqual(['eur/'])
    expect(visibleRows(hollow, new Set(['src', 'src/money', 'src/money/eur'])).map((r) => r.node.path)).toEqual(['notes', 'src', 'src/money', 'src/money/eur', 'src/a.ts'])
  })

  it('marks what git ignores, and the folders it does not look into', () => {
    expect(nodeAt(tree, '.env')).toMatchObject({ kind: 'file', ignored: true })
    expect(nodeAt(tree, 'src/local.json')).toMatchObject({ ignored: true })
    // A folder that only holds an ignored file among others is not ignored itself.
    expect(nodeAt(tree, 'src')?.ignored).toBeUndefined()
    expect(nodeAt(tree, 'node_modules')).toMatchObject({ kind: 'folder', lazy: true, ignored: true })
    expect(nodeAt(tree, 'src/dist')).toMatchObject({ lazy: true, ignored: true })
    // Another repository inside: not listed either, and not ignored.
    expect(nodeAt(tree, 'vendor/lib')).toMatchObject({ kind: 'folder', lazy: true })
    expect(nodeAt(tree, 'vendor/lib')?.ignored).toBeUndefined()
    expect(nodeAt(tree, 'nowhere/x')).toBeUndefined()
    expect(nodeAt(tree, '')).toBe(tree)
  })

  it('shows what was read of a folder it does not list, each folder inside one more to read', () => {
    const read = buildTree(listing({ folders: ['node_modules'] }), {
      node_modules: [
        { name: 'pkg', kind: 'folder' },
        { name: 'a.js', kind: 'file' },
        { name: 'link', kind: 'link' }
      ],
      'node_modules/pkg': [{ name: 'index.js', kind: 'file' }]
    })
    expect(names(nodeAt(read, 'node_modules'))).toEqual(['pkg/', 'a.js', 'link'])
    expect(nodeAt(read, 'node_modules/pkg')).toMatchObject({ lazy: true, ignored: true })
    expect(nodeAt(read, 'node_modules/pkg/index.js')).toMatchObject({ kind: 'file', ignored: true })
    expect(nodeAt(read, 'node_modules/link')).toMatchObject({ kind: 'file', special: true })
  })

  it('leaves what a listing names inside a folder it does not list to when that folder is read', () => {
    // Git calls a folder ignored when all it holds is, and names what is inside as well: no listing breaks the tree.
    const odd = listing({
      files: ['a.ts'],
      folders: ['gen', 'gen/schemas', 'gen/schemas/deep', 'out'],
      repositories: ['out/clone', 'vendor/lib'],
      empty: ['gen', 'out/cache/void', 'vendor/lib/void', 'notes']
    })
    const tree = buildTree(odd)
    expect(names(tree)).toEqual(['gen/', 'notes/', 'out/', 'vendor/', 'a.ts'])
    expect(nodeAt(tree, 'gen')).toMatchObject({ lazy: true, ignored: true })
    expect(nodeAt(tree, 'gen')?.children).toBeUndefined()
    expect(nodeAt(tree, 'out')?.children).toBeUndefined()
    expect(nodeAt(tree, 'vendor/lib')?.children).toBeUndefined()
    // Read, a folder shows what is there, once.
    const read = buildTree(odd, { gen: [{ name: 'schemas', kind: 'folder' }], 'gen/schemas': [{ name: 'deep', kind: 'folder' }] })
    expect(names(nodeAt(read, 'gen'))).toEqual(['schemas/'])
    expect(names(nodeAt(read, 'gen/schemas'))).toEqual(['deep/'])
    // The same folders named the other way round: the one above is listed by what it holds.
    const above = buildTree(listing({ folders: ['gen/schemas', 'gen'] }))
    expect(names(nodeAt(above, 'gen'))).toEqual(['schemas/'])
    expect(nodeAt(above, 'gen')?.lazy).toBeUndefined()
    expect(nodeAt(above, 'gen/schemas')).toMatchObject({ lazy: true, ignored: true })
  })

  it('lists the rows of the folders that are open, each under its own', () => {
    const rows = (open: string[]) => visibleRows(tree, new Set(open)).map((r) => `${'  '.repeat(r.depth)}${r.node.name}${r.node.kind === 'folder' ? (r.open ? ' ▾' : ' ▸') : ''}`)
    expect(rows([])).toEqual(['node_modules ▸', 'src ▸', 'vendor ▸', '.env', 'apple.txt', 'package.json', 'README.md', 'Zebra.txt'])
    expect(rows(['src', 'src/lib']).slice(1, 9)).toEqual(['src ▾', '  dist ▸', '  lib ▾', '    A.ts', '    b2.ts', '    b10.ts', '  local.json', '  main.ts'])
    // A folder open inside one that is closed shows nothing.
    expect(rows(['src/lib'])).toEqual(rows([]))
  })

  it('names the folders to open so that a file shows', () => {
    expect(foldersAbove('a/b/c.ts')).toEqual(['a', 'a/b'])
    expect(foldersAbove('c.ts')).toEqual([])
  })

  it('tells what changed, and the folders that hold a change', () => {
    const status = {
      staged: [{ path: 'src/a.ts', status: 'added' }],
      unstaged: [
        { path: 'src/lib/b.ts', status: 'modified' },
        { path: 'gone.ts', status: 'deleted' },
        { path: 'new.txt', status: 'untracked' },
        { path: 'both.ts', status: 'modified' }
      ],
      conflicted: [{ path: 'both.ts', kind: 'both-modified' }]
    } as unknown as WorkingStatus
    const marks = changeMarks(status)
    expect([...marks.files]).toEqual([
      ['src/a.ts', 'added'],
      ['src/lib/b.ts', 'modified'],
      ['new.txt', 'untracked'],
      ['both.ts', 'conflicted']
    ])
    expect([...marks.folders].sort()).toEqual(['src', 'src/lib'])
    expect(changeMarks(null).files.size).toBe(0)
  })
})

describe('finding a file by name', () => {
  const files = listing({
    files: ['src/main/index.ts', 'src/renderer/index.html', 'src/renderer/src/components/editor/FileTree.tsx', 'docs/index.md', 'README.md', 'src/main/files.ts', 'in/dex/other.txt'],
    ignored: ['.env', '.env.local', 'dist/index.js']
  })
  const found = (q: string) => findFiles(files, q).map((f) => f.path)

  it('reads the name before the folders, and what git tracks before what it ignores', () => {
    expect(found('index')).toEqual(['docs/index.md', 'src/main/index.ts', 'src/renderer/index.html', 'dist/index.js', 'in/dex/other.txt'])
    expect(found('env')).toEqual(['.env', '.env.local'])
    expect(found('ftree')).toEqual(['src/renderer/src/components/editor/FileTree.tsx'])
    expect(found('')).toEqual([])
    expect(found('zzz')).toEqual([])
  })

  it('reads a query with a slash against the whole path', () => {
    expect(found('main/ind')).toEqual(['src/main/index.ts'])
    expect(found('main/')).toEqual(['src/main/files.ts', 'src/main/index.ts'])
  })

  it('says which letters matched, in the path', () => {
    const [first] = findFiles(files, 'files')
    expect(first.path).toBe('src/main/files.ts')
    expect(first.indexes.map((i) => first.path[i]).join('')).toBe('files')
    expect(first.indexes[0]).toBe('src/main/'.length)
  })

  it('stops at the limit', () => {
    expect(findFiles(files, 'e', 2)).toHaveLength(2)
  })
})

describe('how a file is indented', () => {
  it('is read from its lines', () => {
    expect(detectIndent('function a() {\n  return 1\n}\n')).toEqual({ tabs: false, size: 2 })
    expect(detectIndent('def a():\n    if x:\n        return 1\n    return 2\n')).toEqual({ tabs: false, size: 4 })
    expect(detectIndent('a {\n\tb {\n\t\tc\n\t}\n}\n')).toEqual({ tabs: true, size: 4 })
    expect(detectIndent('no indent\nat all\n')).toEqual({ tabs: false, size: 2 })
    expect(detectIndent('')).toEqual({ tabs: false, size: 2 })
  })

  it('does not take a comment block’s stars, or one odd line, for the indent', () => {
    expect(detectIndent('/**\n * A comment\n * of three lines\n */\nfunction a() {\n    return 1\n}\nfunction b() {\n    if (x) {\n        y()\n    }\n}\n')).toEqual({ tabs: false, size: 4 })
    expect(detectIndent('a:\n  b:\n    c: 1\n  d:\n    e: 2\n   odd: 3\n')).toEqual({ tabs: false, size: 2 })
  })

  it('says only what is out of the ordinary', () => {
    const plain = { eol: '\n' as const, bom: false, indent: detectIndent('a\n  b\n  c\n') }
    expect(oddities(plain)).toEqual([])
    expect(oddities({ eol: '\r\n', bom: true, indent: detectIndent('a\n  b\n\tc\n') })).toEqual(['Windows line endings (CRLF)', 'Byte order mark (BOM)', 'Tabs and spaces mixed'])
  })

  it('reads Windows line endings the same', () => {
    expect(detectIndent('a {\r\n    b\r\n}\r\n')).toEqual({ tabs: false, size: 4 })
  })
})

describe('the line a diff’s Edit goes to', () => {
  const line = (type: DiffLine['type'], oldLine: number | null, newLine: number | null): DiffLine => ({ type, content: '', oldLine, newLine })
  const hunks: DiffHunk[] = [
    {
      header: '@@ -1,5 +1,6 @@',
      oldStart: 1,
      oldLines: 5,
      newStart: 1,
      newLines: 6,
      lines: [line('context', 1, 1), line('del', 2, null), line('add', null, 2), line('add', null, 3), line('context', 3, 4), line('del', 4, null), line('context', 5, 5)]
    },
    { header: '@@ -20,2 +20,3 @@', oldStart: 20, oldLines: 2, newStart: 20, newLines: 3, lines: [line('context', 20, 20), line('add', null, 21), line('context', 21, 22)] }
  ]

  it('is where the change the view is on starts in the file', () => {
    expect(lineOfChange(hunks, 0)).toBe(2)
    // Only lines removed: the line that follows them.
    expect(lineOfChange(hunks, 1)).toBe(5)
    expect(lineOfChange(hunks, 2)).toBe(21)
  })

  it('is the first change when the view is above them all, or names none', () => {
    expect(lineOfChange(hunks, -1)).toBe(2)
    expect(lineOfChange(hunks, 9)).toBe(2)
    expect(lineOfChange([], 0)).toBeUndefined()
  })

  it('is the top of a file whose first lines were removed', () => {
    expect(lineOfChange([{ header: '', oldStart: 1, oldLines: 2, newStart: 1, newLines: 1, lines: [line('del', 1, null), line('context', 2, 1)] }], 0)).toBe(1)
  })
})

describe('changedLines', () => {
  const line = (type: 'context' | 'add' | 'del', oldLine: number | null, newLine: number | null) => ({ type, content: '', oldLine, newLine })

  it('tells lines that replace others from new ones', () => {
    const lines = [line('del', 8, null), line('add', null, 8), line('add', null, 9)]
    expect(changedLines([{ header: '', oldStart: 8, oldLines: 1, newStart: 8, newLines: 2, lines }])).toEqual([
      { line: 8, kind: 'modified' },
      { line: 9, kind: 'added' }
    ])
  })

  it('marks removed lines on the one above, and on the first when they were at the top', () => {
    const gone = (newStart: number) => changedLines([{ header: '', oldStart: newStart + 1, oldLines: 1, newStart, newLines: 0, lines: [line('del', newStart + 1, null)] }])
    expect(gone(4)).toEqual([{ line: 4, kind: 'removed' }])
    expect(gone(0)).toEqual([{ line: 1, kind: 'removed' }])
    expect(changedLines([{ header: '', oldStart: 1, oldLines: 3, newStart: 1, newLines: 2, lines: [line('context', 1, 1), line('del', 2, null), line('context', 3, 2)] }])).toEqual([{ line: 1, kind: 'removed' }])
  })
})

describe('targetOf', () => {
  const status = { staged: [{ path: 'a', status: 'modified' }, { path: 'b', status: 'modified' }], unstaged: [{ path: 'a', status: 'modified' }, { path: 'n', status: 'untracked' }], conflicted: [] } as unknown as WorkingStatus

  it('shows what is not staged first, and nothing for a file without changes', () => {
    expect(targetOf(status, 'a')).toEqual({ kind: 'unstaged', untracked: false })
    expect(targetOf(status, 'b')).toEqual({ kind: 'staged', untracked: false })
    expect(targetOf(status, 'n')?.untracked).toBe(true)
    expect(targetOf(status, 'c')).toBeNull()
  })
})

describe('what the editor says', () => {
  it('counts the matches of a search', () => {
    expect(countLabel({ total: 12, current: 3, more: false }, 'x')).toBe('3 of 12')
    expect(countLabel({ total: 12, current: 0, more: false }, 'x')).toBe('12')
    expect(countLabel({ total: 9999, current: 1, more: true }, 'x')).toBe('1 of 9999+')
    expect(countLabel({ total: 0, current: 0, more: false }, 'x')).toBe('No results')
    expect(countLabel({ total: 0, current: 0, more: false }, '')).toBe('')
    expect(countLabel(null, 'x')).toBe('')
  })
})

describe('what the tree shows', () => {
  const files = listing({ files: ['README.md', 'src/main.ts', 'src/lib/rates.ts'], ignored: ['.env'], folders: ['node_modules'], repositories: ['vendor/lib'] })
  const root = buildTree(files, { node_modules: [{ name: 'pkg', kind: 'folder' }, { name: 'index.js', kind: 'file' }] })
  const draft = (name: string, title: string): DraftInfo => ({ path: `/adar/drafts/repo/${name}.txt`, title, size: title.length })
  const drafts = [draft('a', 'Check the rate rounding with Ane'), draft('b', ''), draft('c', 'curl -s localhost:4321/api/rooms')]
  const show = (over: Partial<Parameters<typeof shownRows>[0]> = {}): ShownRow[] => shownRows({ listing: files, root, open: new Set(['src']), query: '', drafts: [], naming: null, ...over })
  /** A row in a word: what kind it is and what it is about. */
  const told = (rows: ShownRow[]): string[] =>
    rows.map((r) => (r.kind === 'node' ? r.row.node.path : r.kind === 'found' ? `found ${r.file.path}` : r.kind === 'draft' ? `draft ${r.draft.title || '(untitled)'}` : r.kind === 'drafts' ? `drafts ${r.count}` : r.kind === 'problem' ? `problem ${r.message}` : r.kind))

  it('is the files alone when there is no draft', () => {
    expect(told(show())).toEqual(['node_modules', 'src', 'src/lib', 'src/main.ts', 'vendor', '.env', 'README.md'])
  })

  it('puts the drafts first, under their heading and with a line after them', () => {
    expect(told(show({ drafts })).slice(0, 6)).toEqual(['drafts 3', 'draft Check the rate rounding with Ane', 'draft (untitled)', 'draft curl -s localhost:4321/api/rooms', 'rule', 'node_modules'])
    // Before the files are listed, the drafts are there already.
    expect(told(shownRows({ listing: null, root: null, open: new Set(), query: '', drafts, naming: null }))).toEqual(['drafts 3', 'draft Check the rate rounding with Ane', 'draft (untitled)', 'draft curl -s localhost:4321/api/rooms', 'rule'])
  })

  it('finds a draft by the words of its name, and a file by the letters of its own', () => {
    const found = show({ drafts, query: ' RAT ' })
    // A file is found by its letters in order (r, a, t are in src/main.ts too), the best match first.
    expect(told(found)).toEqual(['drafts 1', 'draft Check the rate rounding with Ane', 'rule', 'found src/lib/rates.ts', 'found src/main.ts'])
    expect(found[1]).toMatchObject({ kind: 'draft', indexes: [10, 11, 12] })
    // "curl -s localhost…" has r, a and t in that order too, which is not how a draft is found.
    expect(told(show({ drafts, query: 'rooms' }))).toEqual(['drafts 1', 'draft curl -s localhost:4321/api/rooms', 'rule'])
    expect(told(show({ drafts, query: 'nothing like it' }))).toEqual([])
    expect(told(show({ drafts, query: 'main' }))).toEqual(['found src/main.ts'])
  })

  it('puts the row a new name is typed in first in its folder, with what is wrong under it', () => {
    expect(told(show({ naming: { dir: '' } })).slice(0, 2)).toEqual(['naming', 'node_modules'])
    const inside = show({ naming: { dir: 'src', problem: 'main.ts is already in src' } })
    expect(told(inside).slice(1, 5)).toEqual(['src', 'naming', 'problem main.ts is already in src', 'src/lib'])
    expect(inside[2]).toEqual({ kind: 'naming', depth: 1 })
    // Under the drafts, when there are some.
    expect(told(show({ drafts: [drafts[0]], naming: { dir: '' } })).slice(0, 4)).toEqual(['drafts 1', 'draft Check the rate rounding with Ane', 'rule', 'naming'])
    // Not while something is looked for: the field asks for a file, not a name.
    expect(told(show({ query: 'main', naming: { dir: '' } }))).toEqual(['found src/main.ts'])
  })

  it('names each row by its path, and what is no file by something no path can be', () => {
    const rows = show({ drafts: [drafts[0]], naming: { dir: '', problem: 'x' } })
    const ids = rows.map(rowId)
    expect(ids.slice(0, 5)).toEqual(['//drafts', draftRowId('/adar/drafts/repo/a.txt'), '//rule', '//naming', '//problem'])
    expect(new Set(ids).size).toBe(ids.length)
    expect(rows.filter(isChosen).map(rowId)).toEqual([draftRowId('/adar/drafts/repo/a.txt'), 'node_modules', 'src', 'src/lib', 'src/main.ts', 'vendor', '.env', 'README.md'])
    expect(isChosen(null)).toBe(false)
  })

  it('makes something new in the folder that was meant, and nothing where the tree did not list', () => {
    const rows = show({ drafts: [drafts[0]], open: new Set(['src', 'node_modules', 'vendor']) })
    const at = (path: string): ShownRow => rows.find((r) => rowId(r) === path)!
    expect(folderFor(at('src'), root)).toBe('src')
    expect(folderFor(at('src/main.ts'), root)).toBe('src')
    expect(folderFor(at('README.md'), root)).toBe('')
    // A file git ignores is in a folder like another.
    expect(folderFor(at('.env'), root)).toBe('')
    expect(folderFor(at('vendor'), root)).toBe('vendor')
    // An ignored folder, what was read of it, and another repository: not this tree's to add to.
    expect(folderFor(at('node_modules'), root)).toBeNull()
    expect(folderFor(at('node_modules/index.js'), root)).toBeNull()
    expect(folderFor(at('node_modules/pkg'), root)).toBeNull()
    expect(folderFor(at('vendor/lib'), root)).toBeNull()
    // A draft, or no row at all: the repository's own folder.
    expect(folderFor(rows[1], root)).toBe('')
    expect(folderFor(undefined, root)).toBe('')
    expect(folderFor(show({ query: 'rates' })[0], root)).toBe('src/lib')
  })
})

describe('what the Files view starts with', () => {
  const change = (path: string, status: 'modified' | 'deleted' | 'untracked' = 'modified') => ({ path, status })

  it('lists what changed, the latest first, without what is no longer there', () => {
    const { changed } = startLists([change('a.ts'), change('gone.ts', 'deleted'), change('b.ts', 'untracked'), change('vendor/', 'untracked')], { 'a.ts': 10, 'b.ts': 20 }, [], null)
    expect(changed).toEqual([
      { path: 'b.ts', status: 'untracked', at: 20 },
      { path: 'a.ts', status: 'modified', at: 10 }
    ])
  })

  it('lists what was opened before, once and only while it is there', () => {
    const opened = ['a.ts', 'old.ts', '.env', 'src/x.ts']
    expect(startLists([change('a.ts')], {}, opened, listing({ files: ['a.ts', 'src/x.ts'], ignored: ['.env'] })).before.map((f) => f.path)).toEqual(['.env', 'src/x.ts'])
    expect(startLists([], {}, opened, null).before).toEqual([])
    expect(startLists([], {}, ['dist/a.js', 'distant.js'], listing({ folders: ['dist'] })).before.map((f) => f.path)).toEqual(['dist/a.js'])
    expect(startLists([change('vendor/lib')], {}, [], listing({ repositories: ['vendor/lib'] })).changed).toEqual([])
    expect(startLists([], {}, opened, listing({ truncated: true })).before).toHaveLength(4)
  })
})
