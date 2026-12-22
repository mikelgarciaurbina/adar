import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CenterView, RepoTab } from '@renderer/store/appStore'
import { ChangesView } from './ChangesView'

const files = [
  { path: 'package-lock.json', status: 'modified' as const, additions: 214, deletions: 98 },
  { path: 'src/a.ts', status: 'added' as const, additions: 5, deletions: 0 }
]
const view = { kind: 'changes', files, targets: files.map((f) => ({ kind: 'commit', sha: 'a', path: f.path })) } as Extract<CenterView, { kind: 'changes' }>

describe('ChangesView', () => {
  it('shows every file, the generated ones folded', () => {
    const html = renderToStaticMarkup(<ChangesView tab={{ path: '/r' } as RepoTab} view={view} />)
    expect(html).toContain('2 files, one after another')
    expect(html.match(/aria-expanded="(true|false)"/g)).toEqual(['aria-expanded="false"', 'aria-expanded="true"'])
    expect(html).toContain('Generated file, folded')
    expect(html).not.toContain('−0')
  })
})
