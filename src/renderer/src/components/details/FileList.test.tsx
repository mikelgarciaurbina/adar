import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { repeats } from '@renderer/components/common/tip'
import type { FileChange } from '@shared/types'
import { FileList, nextFocus } from './FileList'

const f = (path: string, more: Partial<FileChange> = {}): FileChange => ({ path, status: 'modified', ...more })
const rows = (files: FileChange[], mode: 'path' | 'tree') =>
  renderToStaticMarkup(<FileList files={files} mode={mode} ariaLabel="Files" onRowClick={() => undefined} />)
    .split('data-row-index=')
    .slice(1)
    .map((row) => ({ tip: /data-tip="([^"]*)"/.exec(row)![1], reads: row.replace(/^[^>]*>/, '').replace(/<[^>]*data-row-index.*|<[^>]*>/g, '') }))

describe('what a row says', () => {
  it('is its whole path in order, so that its tooltip shows only when it is cut', () => {
    const [flat] = rows([f('src/lib/a.ts')], 'path')
    expect(flat.reads).toContain('src/lib/a.ts')
    const alone = rows([f('src/drive/racer.ts'), f('src/a.ts')], 'tree')[2]
    expect(alone.reads).toContain('drive/racer.ts')
    for (const row of [flat, alone]) expect(repeats(row.tip, row.reads)).toBe(true)
  })

  it('names what a renamed file was, with its folder when it was in another one', () => {
    expect(rows([f('src/b.ts', { oldPath: 'src/a.ts' })], 'path')[0].reads).toContain('a.ts→src/b.ts')
    expect(rows([f('src/b.ts', { oldPath: 'old/a.ts' })], 'path')[0].reads).toContain('old/a.ts→src/b.ts')
  })
})

describe('the focus when its row leaves the list', () => {
  const at = (...keys: string[]) => keys.map((key) => ({ key, kind: key.startsWith('d:') ? ('dir' as const) : ('file' as const) }))
  const was = at('d:a', 'f:a/1', 'f:a/2', 'd:b', 'f:b/1', 'f:b/2')
  it('goes from a file to the file that came after it, past a folder, or back to the last one', () => {
    expect(nextFocus(was, at('d:a', 'f:a/2', 'd:b', 'f:b/1', 'f:b/2'), 'f:a/1')).toBe('f:a/2')
    expect(nextFocus(was, at('d:a', 'f:a/1', 'd:b', 'f:b/1', 'f:b/2'), 'f:a/2')).toBe('f:b/1')
    expect(nextFocus(was, at('d:a', 'f:a/1', 'd:b', 'f:b/1'), 'f:b/2')).toBe('f:b/1')
  })
  it('finds it where it is now, also when its folder lost its row or it moved', () => {
    expect(nextFocus(was, at('d:b', 'f:b/1', 'f:b/2'), 'f:a/2')).toBe('f:b/1')
    expect(nextFocus(was, at('d:b', 'f:b/1', 'f:b/2', 'f:a/2'), 'f:a/1')).toBe('f:a/2')
  })
  it('goes from a folder to what came after it, and stays about where it was with nothing left of before', () => {
    expect(nextFocus(was, at('d:a', 'f:a/1', 'f:a/2', 'f:b/1'), 'd:b')).toBe('f:b/1')
    expect(nextFocus(was, at('f:x', 'f:y'), 'f:b/2')).toBe('f:y')
    expect(nextFocus(was, at('d:c'), 'f:a/1')).toBe('d:c')
  })
})
