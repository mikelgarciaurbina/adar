// Smoke tests: render every right-panel state to static HTML (no DOM needed) to
// catch runtime errors in render paths and check the key texts appear.

import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { DEFAULT_SETTINGS, type ChangesLists, type Commit, type CommitDetails, type RefsResult, type WorkingStatus } from '@shared/types'
import { loadCached } from './cache'
import { composerMenu } from './CommitComposer'
import { commitDetailsKey } from './selectedChanges'
import { changesMenu, wipDirMenu, wipFileMenu } from './menus'
import { RightPanel } from './RightPanel'

const REPO = '/tmp/adar-smoke'

const commit = (sha: string, subject: string, parents: string[] = []): Commit => ({
  sha,
  shortSha: sha.slice(0, 7),
  parents,
  authorName: 'Ada Lovelace',
  authorEmail: 'ada@example.com',
  authorDate: 1_700_000_000,
  committerName: 'Grace Hopper',
  committerEmail: 'grace@example.com',
  committerDate: 1_700_000_500,
  subject,
  body: subject === 'Second' ? 'Body with a link https://example.com/x.\nSecond line' : ''
})

const c1 = commit('1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'First')
const c2 = commit('2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'Second', [c1.sha])
const c3 = commit('3333333ccccccccccccccccccccccccccccccccc', 'Third', [c2.sha])

const refs: RefsResult = {
  head: { sha: c3.sha, branch: 'main', detached: false, unborn: false },
  branches: [{ name: 'main', fullName: 'refs/heads/main', type: 'branch', sha: c3.sha, isHead: true }],
  remotes: [{ name: 'origin/main', fullName: 'refs/remotes/origin/main', type: 'remote', sha: c2.sha, remote: 'origin' }],
  tags: [{ name: 'v1.0.0', fullName: 'refs/tags/v1.0.0', type: 'tag', sha: c2.sha }],
  stashes: [{ index: 0, ref: 'stash@{0}', sha: 'feedfacefeedfacefeedfacefeedfacefeedface', baseSha: c3.sha, message: 'On main: try things', branch: 'main', date: 1_700_000_900 }],
  submodules: []
}

const status: WorkingStatus = {
  staged: [{ path: 'src/app.ts', status: 'modified', additions: 3, deletions: 1 }],
  unstaged: [
    { path: 'src/app.ts', status: 'modified' },
    { path: 'docs/new file.md', status: 'untracked' },
    { path: 'lib/renamed.ts', oldPath: 'lib/old.ts', status: 'renamed' }
  ],
  conflicted: [],
  branch: 'main',
  upstream: 'origin/main',
  ahead: 0,
  behind: 0
}

function makeTab(patch: Partial<RepoTab>): RepoTab {
  return {
    path: REPO,
    name: 'adar-smoke',
    info: {
      path: REPO,
      name: 'adar-smoke',
      gitDir: `${REPO}/.git`,
      isBare: false,
      head: refs.head,
      state: 'none',
      remotes: []
    },
    refs,
    commits: [c3, c2, c1],
    hasMore: false,
    status,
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
    lastFetch: null,
    ...patch
  }
}

const render = (tab: RepoTab) => renderToStaticMarkup(<RightPanel tab={tab} />)

const showLists = (changesLists: ChangesLists) => {
  const settings = { ...DEFAULT_SETTINGS, changesLists }
  Object.assign(useApp.getInitialState(), { settings })
  useApp.setState({ settings })
}
beforeEach(() => showLists('two'))

describe('the changes in one list', () => {
  beforeEach(() => showLists('one'))
  const boxes = (html: string) => [...html.matchAll(/aria-label="([^"]*): (staged|not staged|staged in part)"/g)].map((m) => `${m[1]} ${m[2]}`)

  it('has each file once, with a box that says whether it is staged', () => {
    const html = render(makeTab({ selection: { kind: 'wip' } }))
    expect(boxes(html)).toEqual(['Every file staged in part', 'docs/new file.md not staged', 'lib/renamed.ts not staged', 'src/app.ts staged in part'])
    expect(html).toContain('aria-checked="mixed"')
    expect(html).not.toMatch(/>Staged<|>Stage<|>Unstage<|Stage all</)
  })

  it('says how many files the commit takes', () => {
    const at = (staged: WorkingStatus['staged']) => render(makeTab({ selection: { kind: 'wip' }, status: { ...status, staged } }))
    expect(at(status.staged)).toContain('Commit 1 file')
    expect(at([...status.staged, { path: 'b', status: 'added' }])).toContain('Commit 2 files')
    expect(at([])).toContain('Commit all')
  })

  it('has a box for each folder', () => {
    const files = Array.from({ length: 11 }, (_, i) => ({ path: `apps/f${i}.ts`, status: 'modified' as const }))
    expect(boxes(render(makeTab({ selection: { kind: 'wip' }, status: { ...status, unstaged: files, staged: [] } })))[1]).toBe('Folder apps not staged')
    expect(boxes(render(makeTab({ selection: { kind: 'wip' }, status: { ...status, unstaged: files.slice(1), staged: files.slice(0, 1) } })))[1]).toBe('Folder apps staged in part')
  })
})

describe('beside the Files view', () => {
  it('shows the changes, not the commit looked at before, with the open file marked', () => {
    const html = render(makeTab({ center: { kind: 'files', path: status.unstaged[0].path }, selection: { kind: 'commit', sha: 'a'.repeat(40) } }))
    expect(html).toContain('det-wip')
    expect(html).toContain('det-row-active')
  })
})

describe('RightPanel smoke', () => {
  it('shows the staging area for no selection with changes', () => {
    const html = render(makeTab({}))
    expect(html).toContain('>Changes<')
    expect(html).toContain('det-section-count">3<')
    expect(html).toContain('>Staged<')
    expect(html.match(/det-section-count/g)).toHaveLength(1)
    expect(html).toContain('data-tip="Commit what is staged')
    expect(html).toContain('data-commit-summary')
  })

  it('says that everything is committed on a clean tree, and what comes next', () => {
    const tab = makeTab({ status: { ...status, staged: [], unstaged: [] }, refs: { ...refs, branches: [{ ...refs.branches[0], upstream: 'origin/main', ahead: 1 }] } })
    tab.info = { ...tab.info!, remotes: [{ name: 'origin', fetchUrl: 'x', pushUrl: 'x' }] }
    const html = render(tab)
    expect(html).toContain('Everything is committed')
    expect(html).toContain('main has 1 commit to push')
    expect(html).toContain('Push 1 commit')
    expect(html).not.toContain('data-commit-summary')
  })

  it('renders the WIP panel in tree mode with a draft, amend and merge state', () => {
    const html = render(
      makeTab({
        selection: { kind: 'wip' },
        draft: { summary: 'x'.repeat(80), description: 'desc', amend: true },
        center: { kind: 'diff', target: { kind: 'unstaged', path: 'src/app.ts' } }
      })
    )
    expect(html).toContain('data-tip="Replace the last commit')
    expect(html).toContain('det-warn')
    expect(html).toContain('>-8<')
    const merge = render(makeTab({ selection: { kind: 'wip' }, info: { ...makeTab({}).info!, state: 'merge' } }))
    expect(merge).toContain('data-commit-summary')
    expect(merge).toMatch(/<button[^>]*data-tip="Finish the merge[^>]*>(<[^>]*>)*Commit merge/)
    expect(merge).not.toContain('ui-split')
  })

  it('shows conflicts and disables committing', () => {
    const html = render(
      makeTab({
        selection: { kind: 'wip' },
        status: { ...status, conflicted: [{ path: 'src/app.ts', kind: 'both-modified' }, { path: 'src/gone.ts', kind: 'deleted-by-them' }] }
      })
    )
    expect(html).toContain('>Conflicts<')
    expect(html).not.toContain('both modified')
    expect(html).toContain('deleted by them')
    expect(html).toContain('Resolve 2 conflicts before committing')
    expect(html).not.toContain('ui-btn-primary')
    expect(html).toContain('aria-label="Mark src/app.ts as resolved"')
  })

  it('offers bulk staging only in the section headers', () => {
    const html = render(makeTab({ selection: { kind: 'wip' } }))
    expect(html.match(/>Stage all</g)).toHaveLength(1)
    expect(html.match(/>Unstage all</g)).toHaveLength(1)
    const staged = render(makeTab({ selection: { kind: 'wip' }, status: { ...status, unstaged: [] } }))
    expect(staged).not.toContain('>Changes<')
    expect(staged).toContain('Stash, discard and how the files are listed')
  })

  it('commits everything when nothing is staged, with no colour until something is', () => {
    const html = render(makeTab({ selection: { kind: 'wip' }, status: { ...status, staged: [] } }))
    expect(html).toContain('data-tip="Stage every change and commit')
    expect(html).toContain('Commit all')
    expect(html).not.toContain('ui-btn-primary')
    expect(render(makeTab({ selection: { kind: 'wip' } })).match(/ui-btn-primary/g)).toHaveLength(2)
    const amend = render(makeTab({ selection: { kind: 'wip' }, status: { ...status, staged: [] }, draft: { summary: 's', description: '', amend: true } }))
    expect(amend).toContain('data-tip="Replace the last commit')
  })

  it('keeps what else Commit can do behind its arrow', () => {
    const base = { amend: false, forces: false, offerPush: true, pushBlocked: null, canPrimary: true, canStage: true, inFlight: false, canAmend: true, who: 'Ada' }
    const run = { push: () => undefined, stageAll: () => undefined, amend: () => undefined, identity: () => undefined }
    const items = (patch: Partial<typeof base> | { pushBlocked: string }) => composerMenu({ ...base, ...patch }, run).flatMap((i) => ('label' in i ? [i] : []))
    expect(items({}).map((i) => i.label)).toEqual(['Commit and push', 'Stage all and commit', 'Amend the last commit', 'Committing as Ada…'])
    expect(items({ forces: true })[0].label).toBe('Commit and force push')
    expect(items({ pushBlocked: 'Pull first' })[0]).toMatchObject({ label: 'Commit and push (Pull first)', disabled: true })
    expect(items({ offerPush: false })[0].label).toBe('Stage all and commit')
    expect(items({ who: '' }).at(-1)!.label).toBe('Set who commits…')
  })

  it('lists stash, discard and how to list files on the ⋯ of the changes', () => {
    const labels = (unstaged: number, staged: number) => changesMenu(REPO, unstaged, staged, unstaged + staged).flatMap((i) => ('label' in i ? [`${i.label}${'disabled' in i && i.disabled ? ' (off)' : ''}`] : []))
    expect(labels(2, 1).slice(0, 4)).toEqual(['Stash changes', 'Stash with a message…', 'Stash only what is staged', 'Discard unstaged changes…'])
    expect(labels(0, 1)[3]).toBe('Discard unstaged changes… (off)')
    expect(labels(1, 0)[2]).toBe('Stash only what is staged (off)')
    expect(labels(2, 1).slice(4)).toEqual(['One list', 'Changes and Staged', 'Folders when there are many', 'Paths', 'Folders'])
  })

  it('offers for a file staged in part both to stage the rest and to unstage it', () => {
    const labels = (stageable: string[], unstageable: string[], openStaged?: () => void) =>
      wipFileMenu({ repo: REPO, file: { path: 'a.ts', status: 'modified' }, paths: ['a.ts'], stageable, unstageable, stage: () => undefined, unstage: () => undefined, openDiff: () => undefined, openStaged }).flatMap((i) => ('label' in i ? [i.label] : []))
    expect(labels(['a.ts'], ['a.ts'], () => undefined).slice(0, 5)).toEqual(['Open diff', 'Show what is staged', 'Stage file', 'Discard unstaged changes…', 'Unstage file'])
    expect(labels([], ['a.ts']).slice(0, 3)).toEqual(['Open diff', 'Unstage file', 'Stash this file'])
    expect(labels(['a.ts'], [])).toContain('Ignore')
  })

  it('does not offer to stash half of a staged rename', () => {
    const off = (staged: WorkingStatus['staged']) => {
      useApp.setState({ tabs: [makeTab({ status: { ...status, staged } })] })
      const menu = wipDirMenu({ repo: REPO, dir: 'new', paths: ['new/x'], stageable: [], unstageable: ['new/x'], stage: () => undefined, unstage: () => undefined })
      return menu.some((i) => 'label' in i && i.label === 'Stash folder changes' && 'disabled' in i && !!i.disabled)
    }
    expect(off([{ path: 'new/x', oldPath: 'old/x', status: 'renamed' }])).toBe(true)
    expect(off([{ path: 'new/x', status: 'modified' }])).toBe(false)
  })

  it('lists many changes by folder, each staged in one go, and keeps them so while they are staged', () => {
    const files = Array.from({ length: 11 }, (_, i) => ({ path: `apps/mobile/f${i}.ts`, status: 'modified' as const }))
    const html = (unstaged: typeof files, staged: typeof files) => render(makeTab({ selection: { kind: 'wip' }, status: { ...status, unstaged, staged } }))
    expect(html(files, [])).toMatch(/data-tip="apps\/mobile".*?>Stage<\/button>/)
    expect(html(files.slice(0, 5), files.slice(5))).toContain('det-row-dir-node')
    expect(html(files.slice(1), [])).toContain('det-row-dir-node')
    expect(html(files.slice(7), [])).not.toContain('det-row-dir-node')
  })

  it('replaces the stale WIP lists with the repository error and disables committing', () => {
    const error = 'Repository folder not found: /tmp/adar-smoke'
    const draft = { summary: 'Keep my draft', description: '', amend: false }
    for (const tab of [makeTab({ selection: { kind: 'wip' }, error, draft }), makeTab({ error, draft }), makeTab({ selection: { kind: 'wip' }, error, draft, status: null })]) {
      const html = render(tab)
      expect(html).toContain('Repository unavailable')
      expect(html).toContain(error)
      expect(html).toContain('>Retry<')
      expect(html).not.toContain('>Changes<')
      expect(html).not.toContain('>Staged<')
      expect(html).not.toContain('>Stage all<')
      expect(html).not.toContain('Reading working tree')
      // The draft is kept (and editable) but the commit button is disabled with an explanation.
      expect(html).toContain('value="Keep my draft"')
      expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-tip="Commit what is staged/)
      expect(html).toContain('The repository is unavailable: committing is disabled')
    }
    // Stale operation info does not leak into the composer either.
    const merge = render(makeTab({ selection: { kind: 'wip' }, error, info: { ...makeTab({}).info!, state: 'merge' } }))
    expect(merge).not.toContain('Commit merge')
    // Once a refresh succeeds (tab.error cleared) the lists and the commit button are back.
    const ok = render(makeTab({ selection: { kind: 'wip' }, draft }))
    expect(ok).toContain('>Changes<')
    expect(ok).not.toContain('Repository unavailable')
    expect(ok).toContain('data-tip="Commit what is staged')
    expect(ok).not.toMatch(/<button[^>]*disabled=""[^>]*data-tip="Commit what is staged/)
  })

  it('keeps the merge composer reachable when the resolved merge has no file changes', () => {
    const clean = { ...status, staged: [], unstaged: [] }
    const info = { ...makeTab({}).info!, state: 'merge' as const }
    // No selection: the right panel defaults to the staging area while a merge waits for its commit.
    const html = render(makeTab({ status: clean, info, draft: { summary: 'Merge feature', description: '', amend: false } }))
    expect(html).not.toContain('Select a commit to see its details')
    expect(html).toContain('No file changes')
    expect(html).toContain('The merge changes nothing in main')
    expect(html).not.toContain('Your working tree is clean')
    expect(html).toContain('value="Merge feature"')
    // Without a merge a clean tree still shows the hint.
    expect(render(makeTab({ status: clean }))).toContain('Everything is committed')
  })

  it('commits nothing while an abort is under way', () => {
    const only = makeTab({ selection: { kind: 'wip' }, status: { ...status, staged: [] }, draft: { summary: 'Fix', description: '', amend: false } })
    const off = /<button[^>]*disabled=""[^>]*>(<[^>]*>)*Commit all/
    expect(render(only)).not.toMatch(off)
    Object.assign(useApp.getInitialState(), { busy: { [`abort:${REPO}`]: 'Aborting…' } })
    expect(render(only)).toMatch(off)
    Object.assign(useApp.getInitialState(), { busy: {} })
  })

  it('cannot amend during a merge, even with a leftover amend flag', () => {
    const info = { ...makeTab({}).info!, state: 'merge' as const }
    const conflicted = { ...status, conflicted: [{ path: 'README.md', kind: 'both-modified' as const }] }
    const html = render(makeTab({ selection: { kind: 'wip' }, info, status: conflicted, draft: { summary: 'Merge', description: '', amend: true } }))
    expect(html).not.toContain('Replace the last commit')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-tip="Resolve every conflict to finish the merge"[^>]*>(<[^>]*>)*Commit merge/)
    expect(html).not.toContain('ui-split')
    expect(html).toContain('Resolve 1 conflict first')
  })

  it('renders a loading WIP panel without status', () => {
    expect(render(makeTab({ selection: { kind: 'wip' }, status: null }))).toContain('Reading working tree')
  })

  it('renders commit details from the list while files load', () => {
    const html = render(makeTab({ selection: { kind: 'commit', sha: c2.sha } }))
    expect(html).toContain('2222222')
    expect(html).toContain('Second')
    expect(html).toContain('https://example.com/x')
    expect(html).toContain('Committed by')
    expect(html).toContain('data-tip="ada@example.com"')
    expect(html).toMatch(/data-tip="[^"]*Parent 1111111/)
    expect(html).not.toContain('v1.0.0')
    expect(html).not.toContain('>1111111<')
    expect(html).toContain('Loading files')
  })

  it('renders cached commit details with files', async () => {
    const details: CommitDetails = {
      commit: c3,
      files: [
        { path: 'src/a.ts', status: 'modified', additions: 10, deletions: 2 },
        { path: 'img/logo.png', status: 'added', binary: true },
        { path: 'b.ts', oldPath: 'a/b.ts', status: 'renamed' }
      ],
      additions: 10,
      deletions: 2
    }
    await loadCached(commitDetailsKey(REPO, c3.sha), async () => details)
    const html = render(makeTab({ selection: { kind: 'commit', sha: c3.sha } }))
    expect(html).toContain('+10')
    expect(html).not.toMatch(/[+−]0/)
    expect(html).toContain('logo.png')
    expect(html).toContain('BIN')
    expect(html).toContain('a/b.ts')
  })

  it('renders the compare and multi-select panels', () => {
    const compare = render(makeTab({ selection: { kind: 'commit', sha: c3.sha }, multiSelect: [c3.sha, c1.sha] }))
    expect(compare).toContain('Two commits compared')
    // older first
    expect(compare.indexOf('1111111')).toBeLessThan(compare.indexOf('3333333'))
    const multi = render(makeTab({ selection: { kind: 'commit', sha: c3.sha }, multiSelect: [c3.sha, c1.sha, c2.sha] }))
    expect(multi).toContain('3 commits selected')
    expect(multi).toContain('Cherry-pick 3 commits')
  })

  it('renders stash details and the missing-stash state', () => {
    const html = render(makeTab({ selection: { kind: 'stash', index: 0, sha: refs.stashes[0].sha } }))
    expect(html).toMatch(/>\s*try things\s*</)
    expect(html).not.toContain('>stash@{0}<')
    expect(html).toContain('Pop')
    expect(html).toContain('Apply')
    const gone = render(makeTab({ selection: { kind: 'stash', index: 3, sha: 'deadbeef' } }))
    expect(gone).toContain('Stash not found')
  })

  it('handles a bare repository', () => {
    const tab = makeTab({ selection: { kind: 'wip' } })
    expect(render({ ...tab, info: { ...tab.info!, isBare: true } })).toContain('Bare repository')
  })
})
