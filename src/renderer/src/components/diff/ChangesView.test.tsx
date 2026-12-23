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
    expect(html).toContain('2 files')
    expect(html.match(/aria-expanded="(true|false)"/g)).toEqual(['aria-expanded="false"', 'aria-expanded="true"'])
    expect(html).toContain('Generated file, folded')
    expect(html).not.toContain('−0')
  })
})

describe('the bar', () => {
  const one = { ...view, files: files.slice(0, 1), targets: view.targets.slice(0, 1) }
  const html = (v: typeof view) => renderToStaticMarkup(<ChangesView tab={{ path: '/r' } as RepoTab} view={v} />)

  it('is the file of a commit of one, open, with its name on the bar instead of a count', () => {
    expect(html(one)).not.toContain('1 file')
    expect(html(one)).not.toContain('aria-expanded')
    expect(html(one).match(/package-lock\.json<\/span>/g)).toHaveLength(1)
  })

  it('may use the whole height, or go back under the graph, only where it was under it', () => {
    expect(html({ ...view, below: true })).toContain('Use the whole height')
    expect(html({ ...view, below: false })).toContain('Show the graph above')
    expect(html({ ...one, below: false })).toContain('Show the graph above')
    expect(html(view)).not.toContain('Show the graph above')
  })

  it('does not draw thousands of files because an arrow went over their commit', () => {
    const lots = Array.from({ length: 301 }, (_, i) => ({ path: `f${i}`, status: 'added' as const }))
    const drawn = html({ ...view, files: lots, targets: lots.map((f) => ({ kind: 'commit', sha: 'a', path: f.path })), below: true })
    expect(drawn).toContain('301 files')
    expect(drawn).toContain('Choose one in the list')
    expect(drawn).not.toContain('chg-file-head')
  })

  it('says so when a commit changes none', () => {
    expect(html({ ...view, files: [], targets: [], below: true })).toContain('No file changes')
  })
})
