// Server-side render smoke tests: make sure the conflict UI renders the
// expected structure without throwing (no DOM library is available, so effects
// and interactions are not exercised here).

import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import type { ConflictVersions, RepoOperationState, WorkingStatus } from '@shared/types'
import { ConflictChooser } from './ConflictChooser'
import { ConflictView, MergeEditor, saveResolution } from './ConflictView'
import { hasConflictMarkers, parseConflicts } from './conflictParser'
import { OperationBanner } from './OperationBanner'

function makeTab(state: RepoOperationState, conflicted: WorkingStatus['conflicted']): RepoTab {
  return {
    path: '/repo',
    name: 'repo',
    info: {
      path: '/repo',
      name: 'repo',
      gitDir: '/repo/.git',
      isBare: false,
      head: { sha: 'a'.repeat(40), branch: 'main', detached: false, unborn: false },
      state,
      remotes: []
    },
    refs: null,
    commits: [],
    hasMore: false,
    status: { staged: [], unstaged: [], conflicted, branch: 'main', upstream: null, ahead: 0, behind: 0 },
    loading: { log: false, refs: false, status: false, more: false },
    error: null,
    selection: { kind: 'none' },
    multiSelect: [],
    center: { kind: 'graph' },
    search: { open: false, query: '', mode: 'message', results: [], index: 0, loading: false },
    hiddenRefs: [],
    soloRef: null,
    undoStack: [],
    redoStack: [],
    draft: { summary: '', description: '', amend: false },
    lastFetch: null
  }
}

const TWO = [
  { path: 'src/a.ts', kind: 'both-modified' as const },
  { path: 'b.txt', kind: 'deleted-by-them' as const }
]

const text = (html: string) => html.replaceAll('<!-- -->', '')

describe('OperationBanner', () => {
  it('renders nothing without an operation', () => {
    expect(renderToString(<OperationBanner tab={makeTab('none', [])} />)).toBe('')
  })

  it('says what is merged into what, and offers the first conflict', () => {
    const tab = makeTab('merge', TWO)
    tab.info!.operation = { what: 'feature/login', onto: 'main' }
    const html = text(renderToString(<OperationBanner tab={tab} />))
    expect(html).toContain('Merging <b>feature/login</b> into <b>main</b>')
    expect(html).toContain('>Resolve<')
    expect(html).not.toContain('Skip')
    expect(html).not.toMatch(/\d+ conflict/)
  })

  it('leaves Commit merge under its message, and has it where the message is not in sight', () => {
    const waiting = makeTab('merge', [])
    const banner = (tab: RepoTab) => renderToString(<OperationBanner tab={tab} />)
    expect(banner(waiting)).not.toContain('Commit merge')
    expect(banner({ ...waiting, selection: { kind: 'commit', sha: 'a'.repeat(40) } })).toContain('Commit merge')
    expect(banner({ ...waiting, center: { kind: 'history', path: 'a.ts' } })).toContain('Commit merge')
    Object.assign(useApp.getInitialState(), { rightCollapsed: true })
    expect(banner(waiting)).toContain('Commit merge')
    Object.assign(useApp.getInitialState(), { rightCollapsed: false })
    expect(banner(makeTab('rebase', []))).toContain('Continue')
  })

  it('offers Skip for rebases and shows where one stopped to amend', () => {
    const tab = makeTab('rebase-interactive', [])
    const html = text(renderToString(<OperationBanner tab={tab} />))
    expect(html).toContain('Rebasing')
    expect(html).toContain('Stopped at <b>aaaaaaa</b>')
    expect(html).toContain('Skip')
    expect(html).toContain('Continue')
    tab.status!.staged = [{ path: 'a.txt', status: 'modified' }]
    expect(renderToString(<OperationBanner tab={tab} />)).not.toContain('Stopped at')
  })

  it('has no Resolve while the tool shows a conflicted file, nor once there are none', () => {
    const tab = makeTab('cherry-pick', TWO)
    tab.center = { kind: 'conflict', path: 'src/a.ts' }
    expect(renderToString(<OperationBanner tab={tab} />)).not.toContain('>Resolve<')
    expect(renderToString(<OperationBanner tab={makeTab('merge', [])} />)).not.toContain('>Resolve<')
  })

  it('has no Continue/Skip for bisect', () => {
    const html = renderToString(<OperationBanner tab={makeTab('bisect', [])} />)
    expect(html).toContain('Bisecting')
    expect(html).not.toContain('Continue')
    expect(html).toContain('Abort')
  })
})

describe('ConflictView', () => {
  it('renders the header and a loading state before versions arrive', () => {
    const html = renderToString(<ConflictView tab={makeTab('merge', TWO)} path="src/a.ts" />)
    expect(html).toContain('a.ts')
    expect(html).not.toContain('Both modified')
    expect(html).toContain('ui-spinner')
  })
})

describe('MergeEditor', () => {
  const merged = ['top', '<<<<<<< HEAD', 'mine', '=======', 'theirs', '>>>>>>> feature', 'mid', '<<<<<<< HEAD', '=======', 'added', '>>>>>>> feature', ''].join('\n')
  const versions: ConflictVersions = {
    path: 'src/a.ts',
    kind: 'both-modified',
    base: 'top\nbase\nmid\n',
    ours: 'top\nmine\nmid\n',
    theirs: 'top\ntheirs\nmid\nadded\n',
    merged,
    oursLabel: 'main',
    theirsLabel: 'feature',
    binary: false
  }

  it('says how many conflicts are left, and resolves from the bar', () => {
    const html = renderToString(
      <MergeEditor
        repo="/repo"
        path="src/a.ts"
        versions={versions}
        segments={parseConflicts(merged)}
        oursLabel="main"
        theirsLabel="feature"
        resolving={false}
        bar={(what, tools) => (
          <header>
            {what}
            {tools}
          </header>
        )}
      />
    )
    expect(html).toContain('--ed-font:var(--font-mono);--ed-font-size:13px')
    expect(html).toContain('2 conflicts left')
    expect(html).toContain('aria-label="Next conflict (N)"')
    expect(html).toContain('Mark resolved')
  })

  it('explains when the working copy has no markers', () => {
    const html = renderToString(
      <MergeEditor
        repo="/repo"
        path="src/a.ts"
        versions={{ ...versions, merged: 'clean\n' }}
        segments={parseConflicts('clean\n')}
        oursLabel="main"
        theirsLabel="feature"
        resolving={false}
      />
    )
    expect(html).toContain('no conflict markers')
  })

  it('never takes a conflict it cannot split for a file without markers', () => {
    const heading = ['<<<<<<< HEAD', 'Mine', '=======', 'text', '=======', 'Theirs', '=======', 'text', '>>>>>>> feature', ''].join('\n')
    const html = renderToString(
      <MergeEditor
        repo="/repo"
        path="README.md"
        versions={{ ...versions, path: 'README.md', merged: heading }}
        segments={parseConflicts(heading)}
        oursLabel="main"
        theirsLabel="feature"
        resolving={false}
        bar={(what, tools) => (
          <header>
            {what}
            {tools}
          </header>
        )}
      />
    )
    expect(html).toContain('Conflict markers left')
    expect(html).toContain('cannot tell the two sides apart')
    expect(html).not.toContain('no conflict markers')
    expect(html).not.toContain('ui-btn-primary')
  })
})

describe('saveResolution (what "Mark resolved" sends)', () => {
  const crlfMerged = ['top', '<<<<<<< HEAD', 'mine', '=======', 'theirs', '>>>>>>> feature', 'end', ''].join('\r\n')
  const crlf = { merged: crlfMerged }

  it('restores CRLF on hand-edited output of a CRLF file (the editor holds LF only)', () => {
    const typed = 'top\nmine and theirs\nend\n'
    const r = saveResolution(typed, crlfMerged, crlf, '\r\n')
    expect(r.content).toBe('top\r\nmine and theirs\r\nend\r\n')
    expect(hasConflictMarkers(r.content)).toBe(false)
  })

  it('carries the working-tree text it was built from as `expected` (null when the file was missing)', () => {
    expect(saveResolution('x\n', crlfMerged, crlf, '\r\n').expected).toBe(crlfMerged)
    expect(saveResolution('x\n', 'x\n', { merged: null }, '\n')).toEqual({ kind: 'content', content: 'x\n', expected: null })
  })
})

describe('ConflictChooser', () => {
  const chooser = (patch: Partial<ConflictVersions>) =>
    renderToString(
      <ConflictChooser
        versions={{
          path: 'legacy.properties',
          kind: 'both-modified',
          base: '',
          ours: '',
          theirs: '',
          merged: '',
          oursLabel: 'main',
          theirsLabel: 'feature',
          binary: true,
          ...patch
        }}
        oursLabel="main"
        theirsLabel="feature"
        busy={false}
        onResolve={() => undefined}
      />
    )

  it('explains why a non-UTF-8 text file only offers whole-side choices', () => {
    const html = chooser({ nonUtf8: true })
    expect(html).toContain('not UTF-8 text')
    expect(html).toContain('Mark resolved as it is')
    expect(html).not.toContain('binary file')
    expect(html).toContain('Keep the one on main')
    expect(html).not.toContain('Restore it')
  })

  it('explains symbolic-link conflicts', () => {
    const html = chooser({ symlink: true })
    expect(html).toContain('symbolic link')
    expect(html).not.toContain('binary file')
  })

  it('still calls a plain binary file binary', () => {
    expect(chooser({})).toContain('This binary file cannot be merged line by line.')
  })

  it('explains a delete/modify conflict and offers only the side that has the file', () => {
    const html = renderToString(
      <ConflictChooser
        versions={{
          path: 'b.txt',
          kind: 'deleted-by-them',
          base: 'x\n',
          ours: 'x\ny\n',
          theirs: null,
          merged: 'x\ny\n',
          oursLabel: 'main',
          theirsLabel: 'feature',
          binary: false
        }}
        oursLabel="main"
        theirsLabel="feature"
        busy={false}
        onResolve={() => undefined}
      />
    )
    expect(html).toContain('modified this file')
    expect(html).toContain('deleted this file')
    expect(html).toContain('Keep the one on main')
    expect(html).toContain('Delete the file')
    expect(html).not.toContain('Keep the one on feature')
  })

  it('offers restoring the base when both sides deleted the file', () => {
    const html = renderToString(
      <ConflictChooser
        versions={{
          path: 'gone.txt',
          kind: 'both-deleted',
          base: 'old\n',
          ours: null,
          theirs: null,
          merged: null,
          oursLabel: 'main',
          theirsLabel: 'feature',
          binary: false
        }}
        oursLabel="main"
        theirsLabel="feature"
        busy={false}
        onResolve={() => undefined}
      />
    )
    expect(html).toContain('Restore it')
    expect(html).toContain('Recommended')
  })
})
