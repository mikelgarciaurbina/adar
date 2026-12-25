// Smoke tests: server-render the chrome components with realistic store state to
// catch runtime errors (no DOM / Electron needed). Portal-based UI is not covered.

import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandPalette } from '@renderer/components/palette/CommandPalette'
import { useTerminals } from '@renderer/components/terminal/terminalStore'
import { useUpdates } from '@renderer/components/update/updateStore'
import type { IconPicture } from '@renderer/lib/iconFiles'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { DEFAULT_SETTINGS, type RefsResult } from '@shared/types'
vi.mock('@renderer/lib/iconFiles', async (real) => ({ ...(await real<object>()), useKeepsColours: () => (icon?: string) => icon === 'logo.png' }))

import { colourToSave } from './GroupColourPopover'
import { LookPanel } from './LookPopover'
import { colourTarget, lookTarget, repoLifecycleItems, TabBar } from './TabBar'
import { Toolbar } from './Toolbar'
import { Welcome } from './Welcome'

const refs: RefsResult = {
  head: { sha: 'a'.repeat(40), branch: 'main', detached: false, unborn: false },
  branches: [
    { name: 'main', fullName: 'refs/heads/main', type: 'branch', sha: 'a'.repeat(40), isHead: true, upstream: 'origin/main', ahead: 2, behind: 3 },
    { name: 'feature/x', fullName: 'refs/heads/feature/x', type: 'branch', sha: 'b'.repeat(40) }
  ],
  remotes: [
    { name: 'origin/main', fullName: 'refs/remotes/origin/main', type: 'remote', sha: 'c'.repeat(40), remote: 'origin' },
    { name: 'origin/HEAD', fullName: 'refs/remotes/origin/HEAD', type: 'remote', sha: 'c'.repeat(40), remote: 'origin', isSymbolic: true }
  ],
  tags: [],
  stashes: [{ index: 0, ref: 'stash@{0}', sha: 'd'.repeat(40), baseSha: 'a'.repeat(40), message: 'WIP on main: x', date: 1_760_000_000 }],
  submodules: []
}

function makeTab(path: string, name: string): RepoTab {
  return {
    path,
    name,
    info: { path, name, gitDir: `${path}/.git`, isBare: false, head: refs.head, state: 'merge', remotes: [{ name: 'origin', fetchUrl: 'git@github.com:o/r.git', pushUrl: 'git@github.com:o/r.git' }] },
    refs,
    commits: [],
    hasMore: false,
    status: { staged: [{ path: 'a.ts', status: 'modified' }], unstaged: [{ path: 'b.ts', status: 'untracked' }], conflicted: [], branch: 'main', upstream: 'origin/main', ahead: 2, behind: 3 },
    loading: { log: false, refs: false, status: false, more: false },
    error: null,
    selection: { kind: 'none' },
    multiSelect: [],
    center: { kind: 'graph' },
    search: { open: false, query: '', mode: 'message', results: [], index: 0, loading: false },
    hiddenRefs: [],
    soloRef: null,
    undoStack: [{ label: 'Commit', undo: async () => {}, redo: async () => {} }],
    redoStack: [],
    draft: { summary: '', description: '', amend: false },
    lastFetch: Date.now() - 120_000
  }
}

/**
 * Server rendering reads zustand's *initial* state snapshot (useSyncExternalStore's
 * getServerSnapshot), so tests patch that object in place.
 */
function seed(patch: Partial<ReturnType<typeof useApp.getState>>) {
  useApp.setState(patch)
  Object.assign(useApp.getInitialState(), patch)
}

beforeEach(() => {
  const a = makeTab('/Users/me/Projects/adar', 'adar')
  const b = makeTab('/Users/me/Projects/other', 'other')
  seed({
    ready: true,
    appInfo: { version: '0.1.0', platform: 'darwin', gitVersion: 'git version 2.47.1', homeDir: '/Users/me', isElectron: false, pressAndHold: false },
    settings: { ...DEFAULT_SETTINGS, zoom: 1.1 },
    recent: [
      { path: '/Users/me/Projects/adar', name: 'adar', lastOpened: Date.now() - 3600_000 },
      { path: '/Users/me/Projects/old', name: 'old', lastOpened: 1_700_000_000 }
    ],
    tabs: [a, b],
    activePath: a.path,
    busy: { 'push:/Users/me/Projects/adar': 'Pushing…' },
    progress: { 'push-1': { message: 'Writing objects: 40% (4/10)', percent: 40, repoPath: a.path } },
    paletteOpen: true,
    modal: null
  })
  seedUpdates({ status: null })
})

function seedUpdates(patch: Partial<ReturnType<typeof useUpdates.getState>>) {
  useUpdates.setState(patch)
  Object.assign(useUpdates.getInitialState(), patch)
}

const releaseInfo = {
  currentVersion: '0.1.0',
  latestVersion: '0.2.0',
  releaseName: 'Adar 0.2.0',
  notes: '',
  releaseUrl: 'https://github.com/mikelgarciaurbina/adar/releases/tag/v0.2.0',
  publishedAt: '',
  zip: null,
  dmg: null
}

describe('chrome render smoke tests', () => {
  it('renders the tab bar with one tab per repo', () => {
    const html = renderToStaticMarkup(<TabBar />)
    expect(html).toContain('tb-tab-active')
    expect(html).toContain('>adar<')
    expect(html).toContain('>other<')
    expect(html).toContain('data-tip="/Users/me/Projects/adar"')
  })

  it('says that the automatic fetch needs the user only while it does', () => {
    const tab = useApp.getState().tabs[0]
    expect(renderToStaticMarkup(<Toolbar tab={tab} />)).not.toContain('Fetch needs you')
    expect(renderToStaticMarkup(<Toolbar tab={{ ...tab, fetchRefused: 'Authentication required for example.com' }} />)).toContain('Authentication required for example.com')
  })

  it('shows the update pill only while an update is available or downloaded', () => {
    expect(renderToStaticMarkup(<TabBar />)).not.toContain('tb-update-pill')
    seedUpdates({ status: { state: 'available', currentVersion: '0.1.0', info: releaseInfo, canInstall: false } })
    const html = renderToStaticMarkup(<TabBar />)
    expect(html).toContain('tb-update-pill')
    expect(html).toContain('Adar 0.2.0 is available')
    seedUpdates({ status: { state: 'downloaded', currentVersion: '0.1.0', info: releaseInfo, canInstall: true } })
    expect(renderToStaticMarkup(<TabBar />)).toContain('Adar 0.2.0 is ready to install')
    seedUpdates({ status: { state: 'not-available', currentVersion: '0.1.0', info: null, canInstall: false } })
    expect(renderToStaticMarkup(<TabBar />)).not.toContain('tb-update-pill')
  })

  it('offers Open by Path… in the new-tab menu (opens the path modal)', () => {
    const item = repoLifecycleItems().find((i) => 'label' in i && i.label === 'Open by Path…')
    expect(item).toBeTruthy()
    ;(item as { onClick: () => void }).onClick()
    expect(useApp.getState().modal).toEqual({ kind: 'open' })
  })

  it('reserves no traffic-light space outside the macOS desktop app', () => {
    expect(renderToStaticMarkup(<TabBar />)).not.toContain('tb-tabbar-mac')
  })

  it('tells apart tabs of repositories with the same folder name', () => {
    seed({ tabs: [makeTab('/Users/me/work/api', 'api'), makeTab('/Users/me/oss/api', 'api')], activePath: '/Users/me/work/api' })
    const html = renderToStaticMarkup(<TabBar />)
    expect(html).toContain('tb-tab-hint">work<')
    expect(html).toContain('tb-tab-hint">oss<')
  })

  it('renders tab groups: a tray with the label and tabs of each group, collapsed groups keep only the active tab', () => {
    const api = makeTab('/w/Proj/api', 'api')
    const app = makeTab('/w/Proj/app', 'app')
    const other = makeTab('/w/other', 'other')
    const group = { id: 'g1', name: 'Proj', color: 'heather' as const, repos: [api.path, app.path, '/w/Proj/landing'], collapsed: false }
    seed({ tabs: [other, api, app], activePath: app.path, settings: { ...DEFAULT_SETTINGS, tabGroups: [group] } })
    let html = renderToStaticMarkup(<TabBar />)
    expect(html).toContain('tb-group-chip')
    expect(html).toContain('class="tb-group" style="--tb-group:var(--group-heather)')
    expect(html.indexOf('>Proj<')).toBeLessThan(html.indexOf('>api<'))
    expect(html.match(/tb-tab-grouped/g)).toHaveLength(2)
    expect(html).toContain('aria-label="Group Proj, 2 tabs"')

    seed({ settings: { ...DEFAULT_SETTINGS, tabGroups: [{ ...group, collapsed: true }] } })
    html = renderToStaticMarkup(<TabBar />)
    expect(html).toContain('ui-badge">2<')
    expect(html).not.toContain('>api<')
    expect(html).toContain('>app<') // active
    expect(html).toContain('>other<')

    const openGroup = repoLifecycleItems().find((i) => 'label' in i && i.label === 'Open Group')
    expect(openGroup && 'submenu' in openGroup && openGroup.submenu?.map((x) => ('label' in x ? x.label : ''))).toEqual(['Proj (3)'])
    seed({ tabs: [], activePath: null })
    expect(renderToStaticMarkup(<Welcome />)).toContain('api, app and landing')

    seed({ tabs: [api, app], activePath: app.path, settings: { ...DEFAULT_SETTINGS, tabGroups: [{ ...group, color: '#e8559a' }] } })
    html = renderToStaticMarkup(<TabBar />)
    expect(html).toContain('--tb-group:light-dark(#e75499, #ff73b1);--tb-group-ink:light-dark(#a40161, #ff73b1)')
  })

  it('counts the tabs of a folded group from two on', () => {
    const [a, b] = [makeTab('/w/a', 'a'), makeTab('/w/b', 'b')]
    const folded = (repos: string[]) => {
      seed({ tabs: [a, b], activePath: b.path, settings: { ...DEFAULT_SETTINGS, tabGroups: [{ id: 'g', name: 'P', color: 'sea', repos, collapsed: true }] } })
      return renderToStaticMarkup(<TabBar />)
    }
    expect(folded([a.path])).not.toContain('ui-badge')
    expect(folded([a.path, b.path])).toContain('ui-badge">2<')
  })

  it("marks a single tab with its own colour, and with its group's inside a group", () => {
    const api = makeTab('/w/api', 'api')
    const other = makeTab('/w/other', 'other')
    const tabColors = { [api.path]: 'ember' as const }
    seed({ tabs: [api, other], activePath: other.path, settings: { ...DEFAULT_SETTINGS, tabColors } })
    let html = renderToStaticMarkup(<TabBar />)
    expect(html.match(/tb-tab-coloured/g)).toHaveLength(1)
    expect(html).toContain('--tb-group:var(--group-ember)')
    seed({ settings: { ...DEFAULT_SETTINGS, tabColors, tabGroups: [{ id: 'g', name: 'P', color: 'sea', repos: [api.path], collapsed: false }] } })
    html = renderToStaticMarkup(<TabBar />)
    expect(html).not.toContain('tb-tab-coloured')
    expect(html).not.toContain('group-ember')
  })

  it('has a dot on a tab only when an agent there needs the user or finished, out of sight', () => {
    const api = makeTab('/w/api', 'api')
    const other = makeTab('/w/other', 'other')
    seed({ tabs: [api, other], activePath: other.path, settings: { ...DEFAULT_SETTINGS, tabColors: { [api.path]: 'ember' } } })
    const initial = useTerminals.getInitialState()
    const before = { infos: initial.infos, told: initial.told }
    const bar = (state: string | null, told: string[] = []) => {
      Object.assign(initial, { infos: { t1: { id: 't1', owner: api.path, state } }, told })
      return renderToStaticMarkup(<TabBar />)
    }
    try {
      for (const state of ['needs-you', 'finished']) {
        expect(bar(state)).toContain(`tm-dot-${state}" style="--dot:var(--group-ember-ink)"`)
        expect(bar(state).match(/tm-dot /g)).toHaveLength(1)
        expect(bar(state, ['t1'])).not.toContain('tm-dot')
      }
      seed({ settings: { ...DEFAULT_SETTINGS, tabIcons: { [api.path]: 'rocket' } } })
      expect(bar('needs-you')).toMatch(/class="tb-tab-icon">.*<\/svg><\/span><span class="tm-dot tm-dot-needs-you"/)
      for (const state of ['working', null]) expect(bar(state)).not.toContain('tm-dot')
    } finally {
      Object.assign(initial, before)
    }
  })

  it('forgets what its colour picker was open on once the tab or the group is gone', () => {
    const one = { path: '/p/one', name: 'one' }
    const g = { id: 'g', name: '', color: 'moss' as const, repos: ['/p/two'], collapsed: false }
    expect(colourTarget({ kind: 'tab', id: '/p/one' }, [one], [g], { '/p/one': 'ember' })).toEqual({ name: 'one', color: 'ember' })
    expect(colourTarget({ kind: 'tab', id: '/p/one' }, [one], [g], {})).toEqual({ name: 'one', color: null })
    expect(colourTarget({ kind: 'tab', id: '/p/one' }, [], [g], {})).toBeNull()
    expect(colourTarget({ kind: 'tab', id: '/p/one' }, [one], [{ ...g, repos: ['/p/one'] }], {})).toBeNull()
    expect(colourTarget({ kind: 'group', id: 'g' }, [one], [g], {})).toEqual({ name: 'Unnamed group', color: 'moss' })
    expect(colourTarget({ kind: 'group', id: 'g' }, [one], [], {})).toBeNull()
  })

  it('gives a tab without a colour none when its picker is left without choosing', () => {
    expect(colourToSave('sea', null, false)).toBeNull()
    expect(colourToSave('sea', null, true)).toBe('sea')
    expect(colourToSave('ember', 'ember', true)).toBeNull()
  })

  it('shows a project’s icon in its colour instead of the line, with the agent’s dot on it', () => {
    const api = makeTab('/w/api', 'api')
    const other = makeTab('/w/other', 'other')
    const settings = { ...DEFAULT_SETTINGS, tabColors: { [api.path]: 'ember' as const }, tabIcons: { [api.path]: 'rocket' } }
    seed({ tabs: [api, other], activePath: other.path, settings })
    const html = renderToStaticMarkup(<TabBar />)
    expect(html).toContain('lucide-rocket')
    expect(html).toContain('class="ui-mark" style="width:16px;height:16px;color:var(--group-ember-ink)"')
    expect(html).not.toContain('tb-tab-coloured')
    expect(html.match(/tb-tab-icon/g)).toHaveLength(1)

    // A logo of several colours keeps them, so the line still says the project's.
    seed({ settings: { ...settings, tabIcons: { [api.path]: 'logo.png' } } })
    expect(renderToStaticMarkup(<TabBar />)).toContain('tb-tab-coloured')

    const group = { id: 'g', name: 'P', color: 'sea' as const, repos: [api.path], collapsed: false, icon: 'leaf' }
    seed({ settings: { ...settings, tabGroups: [group] } })
    const grouped = renderToStaticMarkup(<TabBar />)
    expect(grouped).toContain('lucide-leaf')
    expect(grouped).toContain('lucide-rocket')
    expect(grouped).toContain('color:var(--group-sea-ink)')
    expect(grouped).not.toContain('group-ember')
  })

  it('lets a tab in a group choose its icon only, and a group no project’s logo', () => {
    const one = { path: '/p/one', name: 'one' }
    const g = { id: 'g', name: 'G', color: 'moss' as const, repos: ['/p/one'], collapsed: false }
    const settings = { tabGroups: [], tabColors: { '/p/one': 'ember' as const }, tabIcons: { '/p/one': 'flag' } }
    expect(lookTarget({ kind: 'tab', id: '/p/one' }, [one], settings)).toEqual({ name: 'one', repo: '/p/one', color: 'ember', icon: 'flag', colours: 'any' })
    expect(lookTarget({ kind: 'tab', id: '/p/one' }, [one], { ...settings, tabGroups: [g] })).toMatchObject({ color: 'moss', colours: 'none' })
    expect(lookTarget({ kind: 'group', id: 'g' }, [one], { ...settings, tabGroups: [g] })).toEqual({ name: 'G', color: 'moss', icon: null, colours: 'required' })
    expect(lookTarget({ kind: 'tab', id: '/p/one' }, [], settings)).toBeNull()
  })

  it('offers the colours, who uses each one, the icons and the logo found', () => {
    const group = { id: 'g', name: 'Proj', color: 'moss' as const, repos: ['/w/a'], collapsed: false }
    const none = () => undefined
    const panel = (colours: 'any' | 'required' | 'none', logo: IconPicture | null = null) =>
      renderToStaticMarkup(<LookPanel name="a" color="sea" icon="flag" colours={colours} others={[group]} logo={logo} onColor={none} onCustom={none} onIcon={none} onLogo={none} onFile={none} />)
    const html = panel('any', { url: 'data:image/png;base64,AA==', ink: 'many' })
    expect(html).toContain('aria-label="Blue" data-tip="Blue" aria-pressed="true"')
    expect(html).toContain('aria-label="Mint, Used by Proj"')
    expect(html).toContain('aria-label="Flag" data-tip="Flag" aria-pressed="true"')
    expect(html).toContain('found in the project')
    expect(html).toContain('No colour')
    expect(panel('required')).not.toContain('No colour')
    expect(panel('none')).not.toContain('tb-look-colours')
    expect(panel('any')).not.toContain('found in the project')
  })

  it('shows one main button for what the branch needs, and only the tools that can do something', () => {
    const merging = useApp.getState().tabs[0]
    expect(renderToStaticMarkup(<Toolbar tab={merging} />)).toContain('tb-primary-label">Fetch<')
    const tab = { ...merging, info: { ...merging.info!, state: 'none' as const } }
    const html = renderToStaticMarkup(<Toolbar tab={tab} />)
    expect(html).toContain('>main<')
    expect(html).toContain('tb-primary-label">Pull</span><span class="tb-primary-count">3<')
    expect(html).toContain('Undo: Commit')
    expect(html).not.toContain('Redo')

    const ahead = { ...refs, branches: [{ ...refs.branches[0], behind: 0 }, refs.branches[1]], stashes: [] }
    const pushing = renderToStaticMarkup(<Toolbar tab={{ ...tab, refs: ahead, undoStack: [] }} />)
    expect(pushing).toContain('tb-primary-label">Push<')
    expect(pushing).toContain('ui-spinner')
    expect(pushing).not.toContain('Undo')
  })

  it('says on the button how far a push is, and the zoom only when it is not 100%', () => {
    const tab = useApp.getState().tabs[0]
    const ahead = { ...refs, branches: [{ ...refs.branches[0], behind: 0 }, refs.branches[1]] }
    const pushing = { ...tab, info: { ...tab.info!, state: 'none' as const }, refs: ahead }
    const html = renderToStaticMarkup(<Toolbar tab={pushing} />)
    expect(html).toContain('tb-primary-count">40%<')
    expect(html).toContain('data-tip="Writing objects: 40% (4/10)"')
    expect(html).toContain('>110%<')
    seed({ settings: { ...DEFAULT_SETTINGS, zoom: 1 } })
    expect(renderToStaticMarkup(<Toolbar tab={pushing} />)).not.toContain('100%')
  })

  it('leaves the accent to Commit: Push is grey with and without something staged', () => {
    const tab = useApp.getState().tabs[0]
    const ahead = { ...refs, branches: [{ ...refs.branches[0], behind: 0 }, refs.branches[1]] }
    const push = { ...tab, info: { ...tab.info!, state: 'none' as const }, refs: ahead }
    seed({ busy: {}, progress: {} })
    for (const staged of [tab.status!.staged, []])
      expect(renderToStaticMarkup(<Toolbar tab={{ ...push, status: { ...tab.status!, staged } }} />)).toContain('class="tb-primary"')
  })

  it('shows the git of a repository inside WSL', () => {
    const tab = useApp.getState().tabs[0]
    const wslTab = { ...tab, info: { ...tab.info!, wsl: { distro: 'Ubuntu', gitVersion: 'git version 2.43.0' } } }
    expect(renderToStaticMarkup(<Toolbar tab={wslTab} />).replace(/<!-- -->/g, '')).toContain('WSL Ubuntu · git 2.43.0')
    expect(renderToStaticMarkup(<Toolbar tab={tab} />)).not.toContain('WSL')
  })

  it('renders the welcome screen with recent repositories', () => {
    seed({ tabs: [], activePath: null })
    const html = renderToStaticMarkup(<Welcome />)
    expect(html).toMatch(/<h1 class="wl-title"><svg[^>]* role="img" aria-label="adar"/)
    expect(html).toContain('Your terminal, with the graph and the files beside it.')
    expect(html).not.toMatch(/Basque|antler/)
    expect(html).toContain('Clone a repository')
    expect(html).toContain('>old<')
    expect(html).toContain('~/Projects<')
    expect(html).toContain('Open by path') // browser dev mode
  })

  it('opens the command palette on what to do now, not on every command', () => {
    const html = renderToStaticMarkup(<CommandPalette />)
    expect(html).toContain('pal-panel')
    expect(html).toContain('>Now<')
    expect(html).toContain('>Recent<')
    expect(html).toContain('<span>other</span>')
    expect(html).not.toContain('Turn Off GitHub')
    expect(html).not.toContain('Fetch All')
  })
})
