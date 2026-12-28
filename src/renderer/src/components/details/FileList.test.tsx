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
  const kinds = ['dir', 'file', 'dir', 'file'].map((kind) => ({ kind: kind as 'dir' | 'file' }))
  it('goes from a file to the next file, past a folder, or back to the last one', () => {
    expect(nextFocus(kinds, 2, true)).toBe(3)
    expect(nextFocus(kinds, 9, true)).toBe(3)
    expect(nextFocus(kinds.slice(0, 3), 2, true)).toBe(1)
  })
  it('stays where it was from a folder, or with no file in sight', () => {
    expect(nextFocus(kinds, 2, false)).toBe(2)
    expect(nextFocus(kinds.slice(0, 1), 5, true)).toBe(0)
  })
})
