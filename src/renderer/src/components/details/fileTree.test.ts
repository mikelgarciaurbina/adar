import { describe, expect, it } from 'vitest'
import type { FileChange } from '@shared/types'
import {
  allDirPaths,
  bigFolders,
  buildRows,
  buildTree,
  comparePaths,
  displayOrder,
  fileBaseName,
  fileDirName,
  filesUnder,
  flattenTree,
  foldersOver,
  sortByPath
} from './fileTree'

const f = (path: string, status: FileChange['status'] = 'modified'): FileChange => ({ path, status })

describe('path helpers', () => {
  it('splits base and dir names, tolerating trailing slashes', () => {
    expect(fileBaseName('src/a/b.ts')).toBe('b.ts')
    expect(fileDirName('src/a/b.ts')).toBe('src/a')
    expect(fileBaseName('README.md')).toBe('README.md')
    expect(fileDirName('README.md')).toBe('')
    expect(fileBaseName('build/out/')).toBe('out')
    expect(fileDirName('build/out/')).toBe('build')
  })

  it('compares naturally and case-insensitively', () => {
    expect(comparePaths('file2', 'file10')).toBeLessThan(0)
    expect(comparePaths('B.ts', 'a.ts')).toBeGreaterThan(0)
    expect(comparePaths('a', 'a')).toBe(0)
  })

  it('sortByPath does not mutate its input', () => {
    const input = [f('b'), f('a')]
    const sorted = sortByPath(input)
    expect(sorted.map((x) => x.path)).toEqual(['a', 'b'])
    expect(input.map((x) => x.path)).toEqual(['b', 'a'])
  })
})

describe('buildTree', () => {
  const files = [f('src/renderer/src/App.tsx'), f('src/renderer/src/main.tsx'), f('src/main/index.ts'), f('README.md'), f('package.json')]

  it('nests folders, sorts folders and files, and counts files', () => {
    const root = buildTree(files, false)
    expect(root.count).toBe(5)
    expect(root.dirs.map((d) => d.name)).toEqual(['src'])
    expect(root.files.map((x) => x.path)).toEqual(['package.json', 'README.md'])
    const src = root.dirs[0]
    expect(src.dirs.map((d) => d.name)).toEqual(['main', 'renderer'])
    expect(src.count).toBe(3)
  })

  it('compacts single-child folder chains', () => {
    const root = buildTree(files)
    const src = root.dirs[0]
    expect(src.name).toBe('src')
    const names = src.dirs.map((d) => d.name)
    expect(names).toEqual(['renderer/src'])
    const rendererSrc = src.dirs[0]
    expect(rendererSrc.path).toBe('src/renderer/src')
    expect(rendererSrc.files.map((x) => fileBaseName(x.path))).toEqual(['App.tsx', 'main.tsx'])
  })

  it('compacts a chain starting at the top level', () => {
    const root = buildTree([f('a/b/c/d.txt'), f('a/b/c/e.txt')])
    expect(root.dirs).toHaveLength(1)
    expect(root.dirs[0].name).toBe('a/b/c')
    expect(root.dirs[0].path).toBe('a/b/c')
    expect(root.dirs[0].count).toBe(2)
  })

  it('lists all directory paths', () => {
    expect(allDirPaths(buildTree(files))).toEqual(['src', 'src/renderer/src'])
  })

  it('gives the file of a folder with no other to the folder above, however deep', () => {
    const root = buildTree([f('a/b/c/only.ts'), f('x/one/i.ts'), f('x/two/i.ts'), f('x/z.ts')])
    expect(root.files.map((x) => x.path)).toEqual(['a/b/c/only.ts'])
    expect(root.dirs.map((d) => [d.name, d.count, d.files.map((x) => x.path)])).toEqual([['x', 3, ['x/one/i.ts', 'x/two/i.ts', 'x/z.ts']]])
  })
})

describe('a list that is a part of another', () => {
  const all = [f('docs/1.md'), f('docs/2.md'), f('docs/3.md'), f('src/a.ts'), f('src/lib/x.ts'), f('src/lib/y.ts'), f('alone/z.ts')]
  const order = (files: FileChange[], among?: FileChange[]) => displayOrder(files, 'tree', among).map((x) => x.path)

  it('moves no file while the others are staged one by one', () => {
    const whole = order(all, all)
    expect(whole).toEqual(order(all))
    for (let n = 0; n < whole.length; n++) expect(order(all.filter((x) => whole.indexOf(x.path) >= n), all)).toEqual(whole.slice(n))
  })

  it('keeps the row of a folder of several with one left, and gives none to one that only had one', () => {
    const rows = buildRows([f('docs/3.md'), f('alone/z.ts')], 'tree', new Set(), false, all)
    expect(rows.map((r) => (r.kind === 'dir' ? `${r.name}/` : `${r.folder}|${fileBaseName(r.file.path)}`))).toEqual(['docs/', '|3.md', 'alone|z.ts'])
  })

  it('counts once a file that is staged in part', () => {
    expect(buildRows([f('alone/z.ts')], 'tree', new Set(), false, [f('alone/z.ts'), f('alone/z.ts')])[0].kind).toBe('file')
  })
})

describe('flattenTree / buildRows', () => {
  const files = [f('src/b.ts'), f('src/a.ts'), f('src/lib/x.ts'), f('top.md')]

  it('produces depth-first rows with folders before files', () => {
    const rows = flattenTree(buildTree([...files, f('src/lib/y.ts')]), new Set())
    expect(rows.map((r) => (r.kind === 'dir' ? `D:${r.path}@${r.depth}` : `F:${r.file.path}@${r.depth}`))).toEqual([
      'D:src@0',
      'D:src/lib@1',
      'F:src/lib/x.ts@2',
      'F:src/lib/y.ts@2',
      'F:src/a.ts@1',
      'F:src/b.ts@1',
      'F:top.md@0'
    ])
  })

  it('hides children of collapsed folders', () => {
    const rows = flattenTree(buildTree(files), new Set(['src']))
    expect(rows.map((r) => r.key)).toEqual(['d:src', 'f:top.md'])
    const dir = rows[0]
    expect(dir.kind === 'dir' && dir.collapsed).toBe(true)
    expect(dir.kind === 'dir' && dir.count).toBe(3)
  })

  it('path mode is a sorted flat list', () => {
    const rows = buildRows(files, 'path', new Set())
    expect(rows.every((r) => r.kind === 'file' && r.depth === 0)).toBe(true)
    expect(rows.map((r) => r.key)).toEqual(['f:src/a.ts', 'f:src/b.ts', 'f:src/lib/x.ts', 'f:top.md'])
  })

  it('displayOrder matches the visible order of each mode', () => {
    expect(displayOrder(files, 'path').map((x) => x.path)).toEqual(['src/a.ts', 'src/b.ts', 'src/lib/x.ts', 'top.md'])
    expect(displayOrder(files, 'tree').map((x) => x.path)).toEqual(['src/a.ts', 'src/b.ts', 'src/lib/x.ts', 'top.md'])
    const more = [...files, f('src/lib/y.ts')]
    expect(displayOrder(more, 'tree').map((x) => x.path)).toEqual(['src/lib/x.ts', 'src/lib/y.ts', 'src/a.ts', 'src/b.ts', 'top.md'])
  })

  it('says of each file the folder its row is not under', () => {
    const folders = (rows: ReturnType<typeof buildRows>) => rows.flatMap((r) => (r.kind === 'file' ? [`${r.folder}|${fileBaseName(r.file.path)}`] : []))
    expect(folders(buildRows(files, 'tree', new Set()))).toEqual(['|a.ts', '|b.ts', 'lib|x.ts', '|top.md'])
    expect(folders(buildRows(files, 'path', new Set(), true))).toEqual(['src|b.ts', 'src|a.ts', 'src/lib|x.ts', '|top.md'])
  })

  it('handles an empty list', () => {
    expect(buildRows([], 'tree', new Set())).toEqual([])
    expect(buildRows([], 'path', new Set())).toEqual([])
  })
})

describe('bigFolders', () => {
  const many = (dir: string, n: number) => Array.from({ length: n }, (_, i) => f(`${dir}/f${i}.ts`))
  const big = (files: FileChange[], was = new Set<string>()) => [...bigFolders(buildTree(files), was)]

  it('folds a folder of more than ten files, but none at the top', () => {
    expect(big([...many('a/big', 11), ...many('a/small', 10), ...many('b', 40)])).toEqual(['a/big'])
  })

  it('folds the big ones inside another, which stays open unless it has many files of its own', () => {
    const inside = [...many('top/race/assets', 11), ...many('top/race/pipeline', 12), ...many('top/race', 4), f('top/x.ts')]
    expect(big(inside)).toEqual(['top/race/assets', 'top/race/pipeline'])
    expect(big(inside, new Set(['top/race']))).toEqual(['top/race/assets', 'top/race/pipeline'])
    expect(big([...many('top/race/assets', 11), ...many('top/race', 11), f('top/x.ts')])).toEqual(['top/race/assets', 'top/race'])
    expect(big([...many('top/race/a', 6), ...many('top/race/b', 6), f('top/x.ts')])).toEqual(['top/race'])
  })

  it('keeps it folded when it comes to the top, once what was beside it is committed', () => {
    const img = many('src/assets/img', 30)
    const was = big([...img, f('src/a.ts'), f('src/b.ts'), f('README.md')])
    expect(was).toEqual(['src/assets/img'])
    expect(big([...img, f('README.md')])).toEqual([])
    expect(big([...img, f('README.md')], new Set(was))).toEqual(['src/assets/img'])
  })

  it('keeps it folded while its files are committed', () => {
    const files = [...many('a/big', 4), f('a/x.ts')]
    expect(big(files)).toEqual([])
    expect(big(files, new Set(['a/big']))).toEqual(['a/big'])
  })

  it('knows the folders over a file', () => {
    expect(foldersOver('a/b/c.ts')).toEqual(['a/b', 'a'])
    expect(foldersOver('c.ts')).toEqual([])
  })
})

describe('filesUnder', () => {
  it('matches folder prefixes exactly', () => {
    const files = [f('src/a.ts'), f('src2/b.ts'), f('src/x/y.ts')]
    expect(filesUnder(files, 'src').map((x) => x.path)).toEqual(['src/a.ts', 'src/x/y.ts'])
    expect(filesUnder(files, '').length).toBe(3)
  })
})
