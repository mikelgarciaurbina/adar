// Smoke test: server-render graph rows of every kind to catch render-time errors
// (no DOM needed). Interaction is covered by the pure model tests.

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Commit, RefsResult, Stash } from '@shared/types'
import { graphContentWidth } from './geometry'
import { GraphColumns } from './GraphColumns'
import { GraphRow, type GraphRowProps } from './GraphRow'
import { computeGraph } from './layout'
import { buildDisplayRows, buildPillMap } from './model'
import type { GraphCtx } from './types'

const commit = (sha: string, subject: string, ...parents: string[]): Commit => ({
  sha,
  shortSha: sha.slice(0, 7),
  parents,
  authorName: 'Ada Lovelace',
  authorEmail: 'ada@example.com',
  authorDate: 1_700_000_000,
  committerName: 'Ada Lovelace',
  committerEmail: 'ada@example.com',
  committerDate: 1_700_000_000,
  subject,
  body: ''
})

const commits = [
  commit('m000000000', 'Merge branch feature', 'b000000000', 'f000000000'),
  commit('f000000000', 'Add feature <b>bold</b>', 'a000000000'),
  commit('b000000000', 'Fix bug', 'a000000000'),
  commit('a000000000', 'Initial commit')
]
const stashes: Stash[] = [{ index: 0, ref: 'stash@{0}', sha: 's000000000', baseSha: 'b000000000', message: 'WIP on main: tweak', date: 1_700_000_000 }]
const refs: RefsResult = {
  head: { sha: 'm000000000', branch: 'main', detached: false, unborn: false },
  branches: [
    { name: 'main', fullName: 'refs/heads/main', type: 'branch', sha: 'm000000000', isHead: true, upstream: 'origin/main' },
    { name: 'feature', fullName: 'refs/heads/feature', type: 'branch', sha: 'f000000000' }
  ],
  remotes: [{ name: 'origin/main', fullName: 'refs/remotes/origin/main', type: 'remote', sha: 'm000000000', remote: 'origin' }],
  tags: [{ name: 'v1.0', fullName: 'refs/tags/v1.0', type: 'tag', sha: 'm000000000' }],
  stashes,
  submodules: []
}

const noop = () => undefined
const ctx: GraphCtx = {
  onRowClick: noop,
  onRowDoubleClick: noop,
  onRowContextMenu: noop,
  onPillDoubleClick: noop,
  onPillContextMenu: noop,
  onRefDrop: noop,
  onPullClick: noop
}

describe('GraphRow rendering', () => {
  const layout = computeGraph(commits)
  const model = buildDisplayRows({ commits, layout, headSha: 'm000000000', showWip: true, stashes })
  const pills = buildPillMap(refs, { hidden: new Set(), showRemotes: true, showTags: true })

  const render = (i: number, extra: Partial<GraphRowProps> = {}) => {
    const row = model.rows[i]
    return renderToStaticMarkup(
      <GraphRow
        row={row}
        index={i}
        start={i * 28}
        h={28}
        graphWidth={80}
        pills={row.kind === 'commit' ? pills.get(row.commit.sha) : undefined}
        selected={false}
        multi={false}
        match={0}
        dim={false}
        hl=""
        now={Date.now()}
        wip={row.kind === 'wip' ? { counts: { modified: 2, added: 1, deleted: 0, conflicts: 1 }, summary: '' } : undefined}
        ctx={ctx}
        {...extra}
      />
    )
  }

  it('says how many changes there are, once', () => {
    const html = render(0)
    expect(html).toContain('4 uncommitted changes')
    expect(html).not.toContain('modified')
    expect(html).not.toContain('conflict')
    expect(html).toContain('gr-wip-node')
  })

  it('renders a merge commit with a dot, merged pill and overflow badge', () => {
    const html = render(1, { selected: true })
    expect(html).toContain('gr-merge-dot')
    expect(html).toContain('gr-pill-head')
    expect(html).toContain('+1') // v1.0 tag in the overflow
    expect(html.indexOf('gr-pill-head')).toBeGreaterThan(html.indexOf('gr-c-msg'))
    expect(html.indexOf('gr-pill-head')).toBeLessThan(html.indexOf('gr-subject'))
    expect(html).toContain('gr-selected')
  })

  it('renders an avatar node, escapes text and highlights matches', () => {
    const idx = model.rows.findIndex((r) => r.key === 'f000000000')
    const html = render(idx, { match: 2, hl: 'feature' })
    expect(html).toContain('gr-node')
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;')
    expect(html).toContain('<mark class="gr-hl">feature</mark>')
    expect(html).toContain('gr-match-current')
  })

  it('renders another worktree\'s detached HEAD and a commit in no branch', () => {
    const withHead = buildPillMap({ ...refs, worktreeHeads: [{ path: '/tmp/repo-pre', name: 'repo-pre', sha: 'f000000000', missing: false }] }, { hidden: new Set(), showRemotes: true, showTags: true })
    const idx = model.rows.findIndex((r) => r.key === 'f000000000')
    const html = render(idx, { pills: withHead.get('f000000000')?.filter((p) => p.kind === 'worktree'), loose: true })
    expect(html).toContain('gr-pill-worktree')
    expect(html).toContain('<span class="gr-pill-sub"> · repo-pre</span>')
    expect(html).not.toContain('gr-pill-head')
    expect(html).not.toContain('draggable="true"')
    expect(html).toContain('gr-row-loose')
    expect(html).not.toContain('gr-row-head')
  })

  it('writes the date of the first commit of a day, and the others quietly', () => {
    expect(render(1, { dayStart: 'first' })).not.toContain('gr-date-quiet')
    expect(render(1)).toContain('gr-date-quiet')
  })

  it('renders stash rows with a dashed connector', () => {
    const idx = model.rows.findIndex((r) => r.kind === 'stash')
    const html = render(idx)
    expect(html).toContain('>WIP: tweak<')
    expect(html).not.toContain('>stash@{0}')
    expect(html).toContain('gr-node-stash')
    expect(html).toContain('stroke-dasharray')
  })

  it('pins the selected node to the edge when its lane is clipped', () => {
    const idx = model.rows.findIndex((r) => r.kind === 'commit' && r.lane > 0)
    expect(idx).toBeGreaterThan(-1)
    const row = model.rows[idx]
    const inPlace = render(idx, { selected: true, pinWidth: graphContentWidth(row.lane + 1) })
    expect(inPlace).not.toContain('gr-node-pinned')
    const pinned = render(idx, { selected: true, pinWidth: graphContentWidth(row.lane) - 4 })
    expect(pinned).toContain('gr-node-pinned')
    expect(pinned).toMatch(/data-tip="Lane \d+ is outside the graph&#x27;s column/)
    // Unselected rows never pin.
    expect(render(idx, { pinWidth: 0 })).not.toContain('gr-node-pinned')
  })

  it('pins merge and WIP nodes without drawing them in place', () => {
    const merge = render(1, { selected: true, pinWidth: 1 })
    expect(merge).toContain('gr-node-pinned-merge')
    expect(merge).not.toContain('gr-merge-dot')
    const wip = render(0, { selected: true, pinWidth: 1 })
    expect(wip).toContain('gr-node-pinned-wip')
    expect(wip).not.toContain('gr-wip-node')
  })
})

describe('GraphColumns', () => {
  const widths = { graph: 120, author: 130, date: 104, sha: 80 }
  const header = (hiddenLanes: number) => renderToStaticMarkup(<GraphColumns widths={widths} scrollbar={0} hiddenLanes={hiddenLanes} onFitLanes={noop} onResize={noop} />)

  it('shows a "+N" badge when lanes are hidden', () => {
    const html = header(6)
    expect(html).toContain('gr-lanes-more')
    expect(html).toContain('+6')
    expect(html).toContain('6 lanes hidden\nDrag to widen')
    expect(header(1)).toContain('1 lane hidden\nDrag to widen')
  })

  it('has a handle for each column and no title', () => {
    expect(header(0).match(/role="separator"/g)).toHaveLength(4)
    expect(header(0).replace(/<[^>]+>/g, '')).toBe('')
  })

  it('shows no badge when every lane fits', () => {
    expect(header(0)).not.toContain('gr-lanes-more')
  })
})
