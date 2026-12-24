// Smoke tests: server-render every modal with realistic store state. The shared
// Modal renders through a portal (needs a DOM), so it is replaced by a plain wrapper.

import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useApp, type AppState } from '@renderer/store/appStore'
import { DEFAULT_SETTINGS, type RepoInfo } from '@shared/types'
import { AccentPicker, editorChoice, EditorRows } from './SettingsModal'

vi.mock('@renderer/components/common/Modal', () => ({
  Modal: ({ title, children, footer, className }: { title: ReactNode; children: ReactNode; footer?: ReactNode; className?: string }) => (
    <div className={`ui-modal ${className ?? ''}`}>
      <div className="ui-modal-title">{title}</div>
      {children}
      <div className="ui-modal-footer">{footer}</div>
    </div>
  )
}))

const { ModalHost } = await import('./ModalHost')
const { CredentialDialog } = await import('./CredentialDialog')
const { useUpdates } = await import('@renderer/components/update/updateStore')
const { ReleaseNotes } = await import('@renderer/components/update/ReleaseNotes')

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
  zip: { name: 'Adar-0.2.0-arm64.zip', url: 'https://github.com/mikelgarciaurbina/adar/releases/download/v0.2.0/Adar-0.2.0-arm64.zip', size: 1 },
  dmg: null
}

function seed(patch: Partial<AppState>) {
  useApp.setState(patch)
  Object.assign(useApp.getInitialState(), patch)
}

const repo = '/Users/me/Projects/adar'
const info: RepoInfo = {
  path: repo,
  name: 'adar',
  gitDir: `${repo}/.git`,
  isBare: false,
  head: { sha: 'a'.repeat(40), branch: 'main', detached: false, unborn: false },
  state: 'none',
  remotes: [
    { name: 'origin', fetchUrl: 'git@github.com:org/adar.git', pushUrl: 'git@github.com:org/adar.git' },
    { name: 'mirror', fetchUrl: 'https://git.example.com/adar.git', pushUrl: 'ssh://git@git.example.com/adar.git' }
  ]
}

beforeEach(() => {
  seed({
    appInfo: { version: '0.1.0', platform: 'darwin', gitVersion: 'git version 2.47.1', homeDir: '/Users/me', isElectron: true, pressAndHold: false },
    settings: { ...DEFAULT_SETTINGS },
    recent: [{ path: repo, name: 'adar', lastOpened: Date.now() }],
    tabs: [{ ...(useApp.getState().tabs[0] ?? {}), path: repo, name: 'adar', info } as AppState['tabs'][number]],
    activePath: repo,
    modal: null,
    credentialQueue: []
  })
  seedUpdates({ status: null, dismissed: null, notesOpen: false })
})

const render = (modal: AppState['modal']) => {
  seed({ modal })
  return renderToStaticMarkup(<ModalHost />)
}

describe('ModalHost', () => {
  it('renders nothing without a modal', () => {
    expect(render(null)).toBe('')
  })

  it('renders the clone modal with the folder named after the repository', () => {
    const html = render({ kind: 'clone', url: 'git@github.com:org/private-repo.git' })
    expect(html).toContain('Clone a repository')
    expect(html).toContain('value="~/Projects/private-repo"')
    expect(html.match(/<input/g)).toHaveLength(2)
  })

  it('renders init, open and about', () => {
    expect(render({ kind: 'init' }).match(/<input/g)).toHaveLength(2)
    expect(render({ kind: 'open' })).toContain('Repository folder')
    const about = render({ kind: 'about' })
    expect(about).toContain('0.1.0 · git 2.47.1')
    expect(about).toContain('“Branch” and “antler” in Basque.')
  })

  it('leads to the repository, its star and an update check from about, and closes only with its ×', () => {
    const about = render({ kind: 'about' })
    expect(about).toContain('data-tip="github.com/mikelgarciaurbina/adar"')
    expect(about).toContain('aria-label="Star Adar on GitHub"')
    expect(about).toContain('Check for updates')
    expect(about).not.toContain('>Close<')
  })

  it("renders What's new: the running version and its notes, without the Install section", () => {
    const html = render({ kind: 'whats-new', from: '0.0.9' })
    expect(html).toContain('Adar 0.1.0')
    expect(html).toContain('Updated from 0.0.9')
    expect(html).toContain('<h4>')
    expect(html).not.toContain('<h4>Install</h4>')
    expect(html).toContain('All releases')
    expect(render({ kind: 'whats-new', from: '' })).toContain('Just updated')
    expect(render({ kind: 'whats-new' })).toContain('The version you are running')
  })

  it('renders release notes like GitHub: a wrapped bullet stays one item, with bold, italic and code', () => {
    const md = '### New\n- **Menu bar.** Antlers in the\n  menu bar, see *Settings*.\nlazy line\n- Two\n\nA paragraph with `code`\nand a * star.'
    expect(renderToStaticMarkup(<ReleaseNotes markdown={md} />)).toBe(
      '<div class="up-notes selectable"><h4>New</h4><ul><li><strong>Menu bar.</strong> Antlers in the menu bar, see <em>Settings</em>. lazy line</li>' +
        '<li>Two</li></ul><p>A paragraph with <code>code</code> and a * star.</p></div>'
    )
  })

  it('explains ~ expansion, offers Browse… and submits on Enter in the open modal', () => {
    const html = render({ kind: 'open' })
    expect(html).toContain('Browse…')
    expect(html).toContain('<code>~</code> is your home folder (<code>/Users/me</code>)')
    expect(html).toContain('placeholder="~/path/to/repository"')
    expect(html).toMatch(/<form[^>]*>[\s\S]*<button type="submit" hidden="">/) // Enter submits the form
  })

  it('renders the branches never cleaned up: the default branch, what GitHub protects, and the kept ones with their matches', async () => {
    const { useProtectedBranches } = await import('@renderer/actions/cleanup')
    // Server rendering reads a store's initial state.
    const said = (repos: ReturnType<typeof useProtectedBranches.getState>['repos']) => {
      useProtectedBranches.setState({ repos })
      Object.assign(useProtectedBranches.getInitialState(), { repos })
    }
    const ref = (name: string, type: 'branch' | 'remote') => ({ name, fullName: `refs/${type === 'branch' ? 'heads' : 'remotes'}/${name}`, type, sha: 'a'.repeat(40), remote: type === 'remote' ? 'origin' : undefined })
    const refs = {
      head: info.head,
      branches: ['main', 'pre', 'env/eu', 'env/us'].map((n) => ref(n, 'branch')),
      remotes: ['origin/main', 'origin/env/latam'].map((n) => ref(n, 'remote')),
      tags: [],
      stashes: [],
      submodules: []
    }
    seed({ tabs: [{ ...useApp.getState().tabs[0], info: { ...info, keptBranches: ['pre', 'env/*', 'prod'] }, refs } as AppState['tabs'][number]] })
    said({ [repo]: { service: 'GitHub', state: 'known', patterns: ['prod', 'release/*'] } })
    const html = render({ kind: 'kept-branches', repo })
    expect(html).toContain('Branches never cleaned up')
    expect(html).toContain('never offers these in <strong>adar</strong>, here or on origin')
    const rows = [...html.matchAll(/md-cleanup-name">([^<]+)<\/span><span class="md-cleanup-tag [^"]+">([^<]+)</g)].map((m) => `${m[1]}: ${m[2]}`)
    // prod is kept by the repository and protected on GitHub: it shows once, as protected.
    expect(rows).toEqual(['main: default branch', 'prod: protected on GitHub', 'release/*: protected on GitHub', 'pre: kept by you', 'env/*: kept by you'])
    expect(html).toContain('Matches <span><code>env/eu</code></span><span>, <code>env/us</code></span><span> and <code>origin/env/latam</code></span>')
    expect(html).toContain('Matches no branch yet')
    expect(html).toContain('aria-label="Stop keeping pre"')
    expect(html).not.toContain('aria-label="Stop keeping prod"')

    said({ [repo]: { service: 'GitHub', state: 'off', patterns: [] } })
    expect(render({ kind: 'kept-branches', repo })).toContain('Turn on pull requests to also keep the branches protected on GitHub.')
    said({ [repo]: { service: 'Bitbucket', state: 'hidden', patterns: [] } })
    expect(render({ kind: 'kept-branches', repo })).toContain('Bitbucket did not say which branches are protected: it tells only repository admins.')
    said({})
  })

  it('has a section for each view, each with only what cannot be changed where it shows', () => {
    const html = render({ kind: 'settings' })
    expect([...html.matchAll(/md-settings-nav-item[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(['General', 'Terminal', 'Graph', 'Files', 'Accounts'])
    for (const row of ['Theme', 'Accent', 'Commits', 'Pull requests', 'Agents']) expect(html).toContain(`>${row}</`)
    for (const gone of ['Zoom', 'Dates', 'Confirm dangerous', 'Gaua', 'Search settings']) expect(html).not.toContain(gone)
    for (const moved of ['Author pictures', 'Gravatar', 'Open in Editor uses', 'Open in Terminal uses']) expect(html).not.toContain(moved)
    const groups = (section: string) => [...render({ kind: 'settings', section }).matchAll(/<h3[^>]*>([^<]+)</g)].map((m) => m[1])
    expect(groups('terminal')).toEqual(['Agents', 'Look', 'Keyboard and mouse', 'Sessions'])
    expect(groups('graph')).toEqual(['Commits', 'Changes', 'Remote', 'Global identity'])
    expect(groups('files')).toEqual(['Editor', 'Outside Adar'])
    const terminal = render({ kind: 'settings', section: 'terminal' })
    expect(terminal).toContain('Open in Terminal uses')
    expect(terminal).toContain('<code>codex</code>')
    expect(terminal).toContain('Hold a key for its accents')
    expect(terminal).toContain('zsh integration')
    for (const gone of ['Scrollback', 'Blinking', 'Dim the panes', 'Follow the shell', 'Let agents say']) expect(terminal).not.toContain(gone)
    const graph = render({ kind: 'settings', section: 'graph' })
    expect(graph).toMatch(/aria-checked="true" aria-label="Fetch in the background"/)
    expect(graph).toContain('Author pictures')
    const files = render({ kind: 'settings', section: 'files' })
    expect(files).toContain('aria-label="Font size"')
    expect(files).toContain('Open in Editor uses')
    expect(render({ kind: 'settings', section: 'accounts' })).toContain('Follow what you review or comment on')
  })

  it('offers on each system what it can do, and in a browser what does not need the desktop app', () => {
    const appInfo = useApp.getState().appInfo!
    const on = (platform: string, desktop: boolean) => {
      seed({ appInfo: { ...appInfo, platform, isElectron: desktop } })
      return (section: string) => render({ kind: 'settings', section })
    }
    for (const platform of ['win32', 'linux', 'darwin']) {
      const at = on(platform, true)
      const mac = platform === 'darwin'
      for (const row of ['Open in Terminal uses', 'Option key as Meta', 'Hold a key for its accents']) expect(at('terminal').includes(row), `${row} on ${platform}`).toBe(mac)
      for (const row of ['Reopen terminals when Adar opens', 'zsh integration']) expect(at('terminal').includes(row), `${row} on ${platform}`).toBe(platform !== 'win32')
      for (const row of ['Menu bar icon', 'Shortcut from any app', 'On this Mac']) expect(at('general').includes(row), `${row} on ${platform}`).toBe(mac)
      expect(at('files')).toContain('Open in Editor uses')
    }
    const browser = on('darwin', false)
    expect(browser('terminal')).toContain('Terminals need the desktop app.')
    expect(browser('terminal')).toContain('Open in Terminal uses')
    expect(browser('files')).toContain('aria-label="Font size"')
    expect(on('linux', false)('terminal')).not.toContain('Open in Terminal uses')
  })

  it('has one switch for settings kept apart, on while any of them is', () => {
    const agents = (patch: object) => {
      seed({ settings: { ...DEFAULT_SETTINGS, ...patch } })
      return /aria-checked="(\w+)" aria-label="Agents"/.exec(render({ kind: 'settings' }))?.[1]
    }
    expect(agents({ notifyAgentCommits: false })).toBe('true')
    expect(agents({ notifyAgentCommits: false, notifyTerminalNeedsYou: false, notifyTerminalFinished: false })).toBe('false')
  })

  it('renders the update controls in Settings → General', () => {
    const html = render({ kind: 'settings' })
    expect(html).toContain('Check for updates automatically')
    expect(html).toMatch(/aria-checked="true" aria-label="Check for updates automatically"/)
    expect(html).toContain('Adar 0.1.0')
    expect(html).toContain('Check now')
    expect(html).not.toContain('Skipped version')
    expect(html).not.toContain('is available')
  })

  it('offers the available update and the skipped version reset in settings', () => {
    seedUpdates({ status: { state: 'available', currentVersion: '0.1.0', info: releaseInfo, canInstall: false } })
    seed({ settings: { ...DEFAULT_SETTINGS, checkForUpdates: false, skippedUpdateVersion: '0.1.5' } })
    const html = render({ kind: 'settings' })
    expect(html).toContain('Adar 0.2.0 is available')
    expect(html).toContain('>Update<')
    expect(html).toContain('What&#x27;s new')
    expect(html).toMatch(/aria-checked="false" aria-label="Check for updates automatically"/)
    expect(html).toContain('Skipped version 0.1.5')
    expect(html).toContain('>Reset<')
  })

  it('offers a download from the release page when the release has nothing to install in place (Windows, Linux)', () => {
    seedUpdates({ status: { state: 'available', currentVersion: '0.1.0', info: { ...releaseInfo, zip: null }, canInstall: false } })
    seed({ settings: DEFAULT_SETTINGS })
    const html = render({ kind: 'settings' })
    expect(html).toContain('Adar 0.2.0 is available')
    expect(html).toContain('>Download<')
    expect(html).not.toContain('>Update<')
  })

  it('lists recent repositories that are not open in the open modal, with hints for equal names', () => {
    seed({
      recent: [
        { path: repo, name: 'adar', lastOpened: 3 },
        { path: '/Users/me/a/demo', name: 'demo', lastOpened: 2 },
        { path: '/Users/me/b/demo', name: 'demo', lastOpened: 1 }
      ]
    })
    const html = render({ kind: 'open' })
    expect(html).not.toContain('data-tip="/Users/me/Projects/adar"') // already open as a tab
    expect(html).toContain('md-quick-hint">a<')
    expect(html).toContain('md-quick-hint">b<')
  })

  it('renders identity (loading) and remotes', () => {
    expect(render({ kind: 'identity', repo: null })).toContain('Reading git config')
    const remotes = render({ kind: 'remotes', repo })
    expect(remotes).toContain('git@github.com:org/adar.git')
    expect(remotes).toContain('GitHub')
    expect(remotes).toContain('ssh://git@git.example.com/adar.git') // separate push URL
  })
})

describe('CredentialDialog', () => {
  it('renders nothing when the queue is empty', () => {
    expect(renderToStaticMarkup(<CredentialDialog />)).toBe('')
  })

  it('renders a password prompt with a token hint', () => {
    seed({ credentialQueue: [{ id: 'c1', prompt: "Password for 'https://me@github.com':", kind: 'password', secret: true }] })
    const html = renderToStaticMarkup(<CredentialDialog />)
    expect(html).toContain('Password for github.com')
    expect(html).toContain('type="password"')
    expect(html).toContain('personal access token')
  })

  it('shows an SSH keyboard-interactive prompt as the server\'s words, without a spoofed GitHub target', () => {
    seed({
      credentialQueue: [{ id: 'c4', prompt: "(git@gitlab-mirror.evil.example) Password for 'https://github.com':", kind: 'password', secret: true }]
    })
    const html = renderToStaticMarkup(<CredentialDialog />)
    expect(html).toContain('Prompt from SSH server gitlab-mirror.evil.example')
    expect(html).toContain('The server says:')
    expect(html).toContain('never enter a password or token for another service')
    expect(html).toContain('type="password"')
    expect(html).not.toContain('Password for github.com')
    expect(html).not.toContain('personal access token')
    expect(html).not.toMatch(/md-cred-host">github\.com/)
  })

  it('renders yes/no buttons for host verification', () => {
    seed({
      credentialQueue: [
        { id: 'c2', prompt: 'The authenticity of host ... Are you sure you want to continue connecting (yes/no/[fingerprint])?', kind: 'yesno', secret: false },
        { id: 'c3', prompt: 'x', kind: 'other', secret: false }
      ]
    })
    const html = renderToStaticMarkup(<CredentialDialog />)
    expect(html).toContain('Verify SSH host')
    expect(html).toContain('>Yes<')
    expect(html).toContain('>No<')
    expect(html).toContain('1 more request waiting')
  })
})

describe('AccentPicker', () => {
  const chosen = (html: string) => [...html.matchAll(/aria-checked="true" aria-label="([^"]+)"/g)].map((m) => m[1])

  it('marks the one in use, and opens the picker only for a colour of your own', () => {
    const sea = renderToStaticMarkup(<AccentPicker value="sea" />)
    expect(chosen(sea)).toEqual(['Blue'])
    expect(sea).not.toContain('ui-colour-sv')
    const own = renderToStaticMarkup(<AccentPicker value="#00b8c4" />)
    expect(chosen(own)).toEqual(['Custom…'])
    expect(own).toContain('ui-colour-sv')
  })
})

describe('the editor to open files in', () => {
  it('is chosen from a list, and asks for a command only when it is another one', () => {
    const shown = (command: string) => {
      const html = renderToStaticMarkup(<EditorRows command={command} />)
      return [html.match(/<option[^>]*selected[^>]*>([^<]*)/)?.[1], html.match(/<input[^>]*value="([^"]*)"/)?.[1]]
    }
    expect(shown('')).toEqual(['The system’s', undefined])
    expect(shown('zed')).toEqual(['Zed', undefined])
    expect(shown('code -n')).toEqual(['Other…', 'code -n'])
  })
  it('gives back the command written by hand after another choice', () => {
    expect(editorChoice('zed', 'code -n', 'code -n')).toBe('zed')
    expect(editorChoice('other', 'zed', 'code -n')).toBe('code -n')
    expect(editorChoice('other', 'zed', '')).toBe('zed')
    expect(editorChoice('', 'zed', '')).toBe('')
  })
})
