import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@renderer/actions/git', () => ({ absPath: (r: string, p: string) => `${r}/${p}`, openInEditor: vi.fn(), copyText: vi.fn() }))
vi.mock('./prefs', async (original) => ({ ...(await original<object>()), setDiffMode: vi.fn() }))

import type { MenuItem } from '@renderer/components/common/ContextMenu'
import { diffMenuItems, FileBar } from './parts'
import { setDiffMode } from './prefs'

const prefs = { mode: 'unified', fullFile: false, ignoreWhitespace: false, contextLines: 3 } as const
const labels = (items: MenuItem[]) => items.map((i) => (i.type === 'separator' ? '-' : i.label))

describe('the bar of a file', () => {
  it('says a side with nothing by its absence', () => {
    const html = renderToStaticMarkup(<FileBar status="modified" path="src/a.ts" stats={{ additions: 4, deletions: 0 }} />)
    expect(html).toContain('+4')
    expect(html).not.toContain('−0')
    expect(renderToStaticMarkup(<FileBar path="a" stats={{ additions: 0, deletions: 0 }} />)).not.toContain('ui-lines')
  })

  it('keeps in its menu what is used now and then', () => {
    const items = diffMenuItems({ repo: '/r', path: 'a.ts', exists: true, textual: true, first: [{ label: 'Edit' }], last: [{ label: 'Discard changes…', danger: true }] }, prefs)
    expect(labels(items)).toEqual(['Edit', '-', 'Side by side', 'Whole file', 'Ignore whitespace', 'Context lines', '-', 'Open in your editor', 'Copy path', '-', 'Discard changes…'])
    const side = items.find((i) => i.type !== 'separator' && i.label === 'Side by side') as { onClick(): void }
    side.onClick()
    expect(setDiffMode).toHaveBeenCalledWith('split')
  })

  it('offers no way of showing lines for a picture', () => {
    expect(labels(diffMenuItems({ repo: '/r', path: 'a.png', exists: false }, prefs))).toEqual(['Open in your editor', 'Copy path'])
  })
})
