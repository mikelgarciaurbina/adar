// Preferences. Every control applies immediately through store.updateSettings
// (persisted, debounced, by the store). The Graph section edits the global identity.

import { useEffect, useId, useRef, useState } from 'react'
import { Download, Plus, RefreshCw, X } from 'lucide-react'
import { api, cli, isElectron, isMac } from '@renderer/api/client'
import { installCliCommand, uninstallCliCommand } from '@renderer/actions/cli'
import { openMarkdownWithAdar } from '@renderer/actions/markdown'
import { openConnect, turnOffAzure, turnOffBitbucket, turnOffGithubServer, turnOffGitlab, turnOffPullRequests } from '@renderer/actions/pulls'
import { GITLAB_COM } from '@shared/hosting'
import { usePulls } from '@renderer/components/pulls/pullStore'
import type { CliStatus } from '@shared/cli'
import { Button, IconButton, Spinner } from '@renderer/components/common/Button'
import { ColourPicker, HexField } from '@renderer/components/common/ColourPicker'
import { Modal } from '@renderer/components/common/Modal'
import { toast } from '@renderer/components/common/toast'
import { checkForUpdatesNow, installUpdate, startUpdate } from '@renderer/components/update/UpdateNotice'
import { useUpdates } from '@renderer/components/update/updateStore'
import { LauncherIcon } from '@renderer/components/terminal/LauncherIcon'
import { lookUpLaunchers, useTerminals } from '@renderer/components/terminal/terminalStore'
import { GROUP_COLOR_LABELS, groupLine } from '@renderer/lib/groupColors'
import { shortcutLabel } from '@renderer/lib/keys'
import { useApp, useSettings } from '@renderer/store/appStore'
import { isCustomGroupColor } from '@shared/groupColor'
import { DEFAULT_SETTINGS, TAB_GROUP_COLORS, type AppSettings, type ChangesLists, type CustomGroupColor, type GroupColor, type Identity, type PullMode, type ThemeSetting } from '@shared/types'
import { FROM_ANY_APP } from '@shared/shortcuts'
import { MAX_TERMINAL_LAUNCHERS, type TerminalLauncher } from '@shared/terminal'
import { closeIfTopmost, Segmented, Select, SettingGroup, SettingRow, Switch } from './controls'
import { identityProblem, validateIdentity } from './identity'
import { describeUpdateStatus, type UpdateAction } from './updates'

import { MobileSection } from './MobileSection'

type SectionId = 'general' | 'terminal' | 'graph' | 'files' | 'accounts' | 'mobile'

const SECTIONS: Array<{ id: SectionId; label: string; page: () => React.ReactNode }> = [
  { id: 'general', label: 'General', page: () => <GeneralSection /> },
  { id: 'terminal', label: 'Terminal', page: () => <TerminalSection /> },
  { id: 'graph', label: 'Graph', page: () => <GraphSection /> },
  { id: 'files', label: 'Files', page: () => <FilesSection /> },
  { id: 'accounts', label: 'Accounts', page: () => <AccountsSection /> },
  ...(isMac && isElectron ? [{ id: 'mobile' as const, label: 'Mobile', page: () => <MobileSection /> }] : [])
]

const EDITORS = [
  { cmd: 'code', label: 'VS Code' },
  { cmd: 'cursor', label: 'Cursor' },
  { cmd: 'zed', label: 'Zed' },
  { cmd: 'subl', label: 'Sublime Text' },
  { cmd: 'idea', label: 'IntelliJ IDEA' },
  { cmd: 'webstorm', label: 'WebStorm' }
]
const TERMINALS = ['Terminal', 'iTerm', 'Warp', 'Ghostty']

function update(patch: Partial<AppSettings>) {
  void useApp.getState().updateSettings(patch)
}

export function SettingsModal({ section }: { section?: string }) {
  const [active, setActive] = useState(() => SECTIONS.find((s) => s.id === section) ?? SECTIONS[0])
  return (
    <Modal title="Settings" className="md-modal md-settings" width={active.id === 'mobile' ? 1104 : 760} onClose={() => closeIfTopmost('md-settings')}>
      <div className="md-settings-layout">
        <nav className="md-settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <button key={s.id} className={`md-settings-nav-item${s === active ? ' md-active' : ''}`} onClick={() => setActive(s)} aria-current={s === active ? 'page' : undefined}>
              {s.label}
            </button>
          ))}
        </nav>
        <div className="md-settings-body" key={active.id}>
          {active.page()}
        </div>
      </div>
    </Modal>
  )
}

export function AccentPicker({ value }: { value: GroupColor }) {
  const custom = isCustomGroupColor(value)
  const [own, setOwn] = useState<CustomGroupColor>(() => (custom ? value : (useApp.getState().settings.recentGroupColors[0] ?? '#e8559a')))
  const pick = (accentColor: GroupColor) => {
    if (isCustomGroupColor(accentColor)) setOwn(accentColor)
    update({ accentColor })
  }
  return (
    <div className="md-accent">
      <div className="tb-colour-swatches" role="radiogroup" aria-label="Accent">
        {[...TAB_GROUP_COLORS, custom ? value : own].map((c) => {
          const name = isCustomGroupColor(c) ? 'Custom…' : GROUP_COLOR_LABELS[c]
          return (
            <button
              key={isCustomGroupColor(c) ? 'custom' : c}
              type="button"
              role="radio"
              aria-checked={value === c}
              aria-label={name}
              data-tip={name}
              className={`tb-colour-swatch${value === c ? ' tb-colour-swatch-on' : ''}${name === 'Custom…' && !custom ? ' md-accent-any' : ''}`}
              style={{ '--swatch': groupLine(c) } as React.CSSProperties}
              onClick={() => pick(c)}
            />
          )
        })}
      </div>
      {custom && (
        <>
          <ColourPicker value={value} onChange={pick} />
          <HexField value={value} onChange={pick} />
        </>
      )}
    </div>
  )
}

type OnOff = { [K in keyof AppSettings]: AppSettings[K] extends boolean ? K : never }[keyof AppSettings]

/** One switch for settings kept apart: on while any of them is, so a choice made before they were one stays. */
function SwitchRow({ label, description, of }: { label: string; description?: string; of: OnOff | readonly OnOff[] }) {
  const keys = typeof of === 'string' ? [of] : of
  const on = useApp((s) => keys.some((k) => s.settings[k]))
  return (
    <SettingRow label={label} description={description}>
      <Switch label={label} checked={on} onChange={(v) => update(Object.fromEntries(keys.map((k) => [k, v])))} />
    </SettingRow>
  )
}

function GeneralSection() {
  const s = useSettings()
  const appInfo = useApp((st) => st.appInfo)
  const desktop = appInfo?.isElectron ?? isElectron
  return (
    <>
      <SettingGroup title="Appearance">
        <SettingRow label="Theme">
          <Segmented<ThemeSetting>
            ariaLabel="Theme"
            value={s.theme}
            onChange={(theme) => update({ theme })}
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
              { value: 'system', label: 'System' }
            ]}
          />
        </SettingRow>
        <SettingRow label="Accent">
          <AccentPicker value={s.accentColor} />
        </SettingRow>
      </SettingGroup>
      {desktop && (
        <SettingGroup title="Notify me about">
          <SwitchRow label="Commits" of="notifyNewCommits" />
          <SwitchRow label="Pull requests" of={['notifyReviewRequests', 'notifyFollowedPulls', 'notifyOwnPulls']} />
          <SwitchRow label="Agents" of={['notifyTerminalNeedsYou', 'notifyTerminalFinished', 'notifyAgentCommits']} />
        </SettingGroup>
      )}
      <SettingGroup title={appInfo?.platform === 'darwin' ? 'On this Mac' : 'On this computer'}>
        {desktop && appInfo?.platform === 'darwin' && <SwitchRow label="Menu bar icon" of="menuBarIcon" />}
        {desktop && appInfo?.platform === 'darwin' && <SwitchRow label="Shortcut from any app" description={`${shortcutLabel(FROM_ANY_APP)} shows Adar, or hides it.`} of="globalShortcut" />}
        {isElectron && <CliSetting />}
        <UpdateRows />
      </SettingGroup>
      <TrustedRepos />
    </>
  )
}

const FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20]

function FontRow({ family, size }: { family: 'terminalFontFamily' | 'editorFontFamily'; size: 'terminalFontSize' | 'editorFontSize' }) {
  const s = useSettings()
  const id = useId()
  return (
    <SettingRow label="Font" htmlFor={id}>
      <input
        id={id}
        className="ui-input ui-mono md-font"
        placeholder="Geist Mono"
        spellCheck={false}
        defaultValue={s[family]}
        onBlur={(e) => update({ [family]: e.target.value.trim().slice(0, 80) })}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <Select className="md-font-size" aria-label="Font size" value={s[size]} onChange={(e) => update({ [size]: Number(e.target.value) })}>
        {[...new Set([...FONT_SIZES, s[size]])].sort((x, y) => x - y).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </Select>
    </SettingRow>
  )
}

function ExternalTerminalRow() {
  const app = useApp((s) => s.settings.terminalApp)
  const mac = useApp((s) => s.appInfo?.platform === 'darwin')
  const id = useId()
  if (!mac) return null
  return (
    <SettingRow label="Open in Terminal uses" htmlFor={id}>
      <Select id={id} value={app || 'Terminal'} onChange={(e) => update({ terminalApp: e.target.value })}>
        {[...new Set([...TERMINALS, ...(app ? [app] : [])])].map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </Select>
    </SettingRow>
  )
}

function TerminalSection() {
  const s = useSettings()
  const appInfo = useApp((st) => st.appInfo)
  const mac = (appInfo?.platform ?? (isMac ? 'darwin' : '')) === 'darwin'
  if (!(appInfo?.isElectron ?? isElectron)) {
    return (
      <>
        <p className="md-settings-none">Terminals need the desktop app.</p>
        <ExternalTerminalRow />
      </>
    )
  }
  return (
    <>
      <SettingGroup title="Agents">
        <LauncherEditor value={s.terminalLaunchers} />
        <SwitchRow label="Show what changes while an agent works" of="terminalActivity" />
      </SettingGroup>
      <SettingGroup title="Look">
        <FontRow family="terminalFontFamily" size="terminalFontSize" />
        <SettingRow label="Cursor">
          <Segmented
            ariaLabel="Cursor"
            value={s.terminalCursor}
            onChange={(terminalCursor) => update({ terminalCursor })}
            options={[
              { value: 'block', label: 'Block' },
              { value: 'bar', label: 'Bar' },
              { value: 'underline', label: 'Underline' }
            ]}
          />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Keyboard and mouse">
        {mac && <SwitchRow label="Option key as Meta" description="⌥ then types no characters." of="terminalOptionAsMeta" />}
        {mac && <SwitchRow label="Hold a key for its accents" description="Off, a held key repeats, as vim expects." of="terminalPressAndHold" />}
        <SwitchRow label="Copy on select" of="terminalCopyOnSelect" />
      </SettingGroup>
      <SettingGroup title="Sessions">
        {appInfo?.platform !== 'win32' && (
          <SwitchRow label="Reopen terminals when Adar opens" description="Claude Code and Codex go back to their conversations; nothing else runs again." of="terminalReopen" />
        )}
        <SwitchRow label="Ask before closing a running program" of="terminalConfirmClose" />
        {appInfo?.platform !== 'win32' && (
          <SwitchRow label="zsh integration" description="Tabs say what runs, agents typed by hand included, and file names complete in any case. New terminals." of="terminalShellIntegration" />
        )}
        <ExternalTerminalRow />
      </SettingGroup>
    </>
  )
}

function LauncherEditor({ value }: { value: TerminalLauncher[] }) {
  const missing = useTerminals((t) => t.missing)
  useEffect(() => void lookUpLaunchers(), [])
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [command, setCommand] = useState('')
  const set = (terminalLaunchers: TerminalLauncher[]) => update({ terminalLaunchers })
  const ok = !!name.trim() && !!command.trim() && value.length < MAX_TERMINAL_LAUNCHERS
  const add = () => {
    if (!ok) return
    // An id of its own: the name in lower case, numbered when taken.
    const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'launcher'
    let id = base
    for (let n = 2; id === 'shell' || value.some((l) => l.id === id); n++) id = `${base}-${n}`
    set([...value, { id, name: name.trim(), command: command.trim() }])
    setName('')
    setCommand('')
    setAdding(false)
  }
  return (
    <div className="md-prefixes">
      {value.map((l) => (
        <span key={l.id} className="md-prefix" data-tip={l.name}>
          <LauncherIcon launcher={l} />
          <code>{l.command}</code>
          {missing?.includes(l.id) && <span className="ui-tag">not installed</span>}
          <button type="button" aria-label={`Remove ${l.name}`} onClick={() => set(value.filter((x) => x.id !== l.id))}>
            <X size={11} />
          </button>
        </span>
      ))}
      {adding ? (
        <span className="md-prefix-add">
          <input className="ui-input" autoFocus placeholder="Aider" aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <span>→</span>
          <input className="ui-input" placeholder="aider --model sonnet" aria-label="Command" spellCheck={false} value={command} onChange={(e) => setCommand(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <Button size="sm" disabled={!ok} onClick={add}>
            Add
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </span>
      ) : (
        <IconButton label="Add a launcher" disabled={value.length >= MAX_TERMINAL_LAUNCHERS} onClick={() => setAdding(true)}>
          <Plus size={14} />
        </IconButton>
      )}
    </div>
  )
}

function runUpdateAction(action: UpdateAction) {
  if (action === 'update' || action === 'retry') void startUpdate()
  else if (action === 'install' || action === 'open-installer') void installUpdate()
}

function UpdateRows() {
  const s = useSettings()
  const appInfo = useApp((st) => st.appInfo)
  const status = useUpdates((u) => u.status)
  const [checking, setChecking] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const desktop = appInfo?.isElectron ?? isElectron
  const summary = describeUpdateStatus(status, {
    isElectron: desktop,
    checking,
    automatic: s.checkForUpdates
  })
  const version = status?.currentVersion || appInfo?.version || '—'
  const hasNotes = !!status?.info && ['available', 'downloading', 'downloaded'].includes(status.state)

  const checkNow = async () => {
    setChecking(true)
    try {
      await checkForUpdatesNow()
    } finally {
      if (mounted.current) setChecking(false)
    }
  }

  return (
    <>
      <SwitchRow label="Check for updates automatically" of="checkForUpdates" />
      <SettingRow label={`Adar ${version}`} description={<span className={`md-update-status md-update-${summary.tone}`}>{summary.text}</span>}>
        <div className="md-update-actions">
          {hasNotes && (
            <Button size="sm" variant="ghost" onClick={() => useUpdates.getState().setNotesOpen(true)}>
              What&apos;s new
            </Button>
          )}
          {summary.action && (
            <Button
              size="sm"
              variant="primary"
              icon={summary.action === 'install' || summary.action === 'open-installer' ? <RefreshCw size={13} /> : <Download size={13} />}
              loading={summary.busy}
              onClick={() => runUpdateAction(summary.action)}
            >
              {summary.actionLabel}
            </Button>
          )}
          <Button size="sm" loading={checking} disabled={!desktop || summary.busy} onClick={() => void checkNow()}>
            Check now
          </Button>
        </div>
      </SettingRow>
      {s.skippedUpdateVersion && (
        <SettingRow label={`Skipped version ${s.skippedUpdateVersion}`} description="Check now still finds it.">
          <Button size="sm" onClick={() => update({ skippedUpdateVersion: '' })}>
            Reset
          </Button>
        </SettingRow>
      )}
    </>
  )
}

function AccountsSection() {
  const connection = usePulls((st) => st.connection)
  const bitbucket = usePulls((st) => st.bitbucket)
  const gitlab = usePulls((st) => st.gitlab)
  const azure = usePulls((st) => st.azure)
  useEffect(() => {
    void usePulls.getState().loadConnection()
    void usePulls.getState().loadBitbucket()
    void usePulls.getState().loadGitlab()
    void usePulls.getState().loadAzure()
  }, [])
  const reopen = () => useApp.getState().openModal({ kind: 'settings', section: 'accounts' })
  const status = (text: string, error?: boolean) => text && <span className={error ? 'md-update-status md-update-error' : undefined}>{text}</span>

  const githubOn = !!connection?.method
  const how = connection?.method === 'gh' ? 'Through the GitHub CLI' : connection?.method === 'browser' ? 'Signed in on GitHub' : 'With a personal access token'
  const githubText = !connection
    ? 'Checking…'
    : !githubOn
      ? ''
      : (connection.error ?? `${how}${connection.login ? ` as ${connection.login}` : ''}. Checked when Adar fetches.`)

  const cloud = bitbucket?.cloud ?? null
  const cloudTarget = { provider: 'bitbucket-cloud' as const, host: 'bitbucket.org' }
  const cloudText = !bitbucket
    ? 'Checking…'
    : !cloud
      ? ''
      : (cloud.error ?? `As ${cloud.login ?? cloud.email}${cloud.login ? ` (${cloud.email})` : ''}, with an API token.`)

  const gitlabHow = (method: 'token' | 'glab' | 'git') =>
    method === 'glab' ? 'through the GitLab CLI' : method === 'git' ? 'with the token git uses' : 'with a personal access token'
  const gitlabCom = gitlab?.servers.find((x) => x.url === GITLAB_COM) ?? null
  const gitlabTarget = { provider: 'gitlab' as const, server: GITLAB_COM, host: 'gitlab.com' }
  const gitlabText = !gitlab
    ? 'Checking…'
    : !gitlabCom
      ? ''
      : (gitlabCom.error ?? `As ${gitlabCom.login ?? 'you'}, ${gitlabHow(gitlabCom.method)}.`)

  return (
    <SettingGroup
      title="Pull requests"
      description="Your own servers and Azure DevOps are turned on from one of their repositories."
    >
      <SettingRow label="GitHub" description={status(githubText, !!connection?.error)}>
        {githubOn ? (
          <div className="md-row-buttons">
            {connection?.error && (
              <Button size="sm" onClick={() => openConnect(null, reopen)}>
                Sign in again…
              </Button>
            )}
            <Button size="sm" onClick={() => void turnOffPullRequests()}>
              Turn off
            </Button>
          </div>
        ) : (
          <Button size="sm" disabled={!connection} onClick={() => openConnect(null, reopen)}>
            Turn on…
          </Button>
        )}
      </SettingRow>
      {connection?.servers.map((server) => (
        <SettingRow
          key={server.url}
          label={server.host}
          description={status(
            server.error ?? `GitHub Enterprise, ${server.method === 'gh' ? 'through the GitHub CLI' : 'with a personal access token'}${server.login ? ` as ${server.login}` : ''}.`,
            !!server.error
          )}
        >
          <div className="md-row-buttons">
            {server.error && (
              <Button size="sm" onClick={() => openConnect({ provider: 'github', server: server.url, host: server.host }, reopen)}>
                Sign in again…
              </Button>
            )}
            <Button size="sm" onClick={() => void turnOffGithubServer(server.url)}>
              Turn off
            </Button>
          </div>
        </SettingRow>
      ))}
      <SettingRow label="GitLab" description={status(gitlabText, !!gitlabCom?.error)}>
        {gitlabCom ? (
          <div className="md-row-buttons">
            {gitlabCom.error && (
              <Button size="sm" onClick={() => openConnect(gitlabTarget, reopen)}>
                Sign in again…
              </Button>
            )}
            <Button size="sm" onClick={() => void turnOffGitlab(GITLAB_COM)}>
              Turn off
            </Button>
          </div>
        ) : (
          <Button size="sm" disabled={!gitlab} onClick={() => openConnect(gitlabTarget, reopen)}>
            Turn on…
          </Button>
        )}
      </SettingRow>
      {gitlab?.servers
        .filter((server) => server.url !== GITLAB_COM)
        .map((server) => (
          <SettingRow
            key={server.url}
            label={server.host}
            description={status(server.error ?? `GitLab${server.login ? `, as ${server.login}` : ''}, ${gitlabHow(server.method)}.`, !!server.error)}
          >
            <div className="md-row-buttons">
              {server.error && (
                <Button size="sm" onClick={() => openConnect({ provider: 'gitlab', server: server.url, host: server.host }, reopen)}>
                  Sign in again…
                </Button>
              )}
              <Button size="sm" onClick={() => void turnOffGitlab(server.url)}>
                Turn off
              </Button>
            </div>
          </SettingRow>
        ))}
      <SettingRow label="Bitbucket Cloud" description={status(cloudText, !!cloud?.error)}>
        {cloud ? (
          <div className="md-row-buttons">
            {cloud.error && (
              <Button size="sm" onClick={() => openConnect(cloudTarget, reopen)}>
                Sign in again…
              </Button>
            )}
            <Button size="sm" onClick={() => void turnOffBitbucket({ kind: 'cloud' })}>
              Turn off
            </Button>
          </div>
        ) : (
          <Button size="sm" disabled={!bitbucket} onClick={() => openConnect(cloudTarget, reopen)}>
            Turn on…
          </Button>
        )}
      </SettingRow>
      {bitbucket?.servers.map((server) => (
        <SettingRow
          key={server.url}
          label={server.host}
          description={status(server.error ?? `Bitbucket Data Center${server.login ? `, as ${server.login}` : ''}, with an HTTP access token.`, !!server.error)}
        >
          <div className="md-row-buttons">
            {server.error && (
              <Button size="sm" onClick={() => openConnect({ provider: 'bitbucket-server', server: server.url, host: server.host }, reopen)}>
                Sign in again…
              </Button>
            )}
            <Button size="sm" onClick={() => void turnOffBitbucket({ kind: 'server', url: server.url })}>
              Turn off
            </Button>
          </div>
        </SettingRow>
      ))}
      {azure?.organizations.map((org) => (
        <SettingRow
          key={org.url}
          label={`Azure DevOps · ${org.name}`}
          description={status(org.error ?? `${org.login ? `As ${org.login}, w` : 'W'}ith a personal access token.`, !!org.error)}
        >
          <div className="md-row-buttons">
            {org.error && (
              <Button size="sm" onClick={() => openConnect({ provider: 'azure', server: org.url, host: 'dev.azure.com' }, reopen)}>
                Sign in again…
              </Button>
            )}
            <Button size="sm" onClick={() => void turnOffAzure(org.url)}>
              Turn off
            </Button>
          </div>
        </SettingRow>
      ))}
      <SwitchRow label="Follow what you review or comment on" description="Off: only the ones you follow with the bell." of="followParticipated" />
    </SettingGroup>
  )
}

const OTHER = 'other'
const isListed = (command: string): boolean => !command || EDITORS.some((e) => e.cmd === command)

export const editorChoice = (value: string, command: string, written: string): string => (value === OTHER ? written || command : value)

export function EditorRows({ command }: { command: string }) {
  const editorId = useId()
  const commandId = useId()
  const [typing, setTyping] = useState(false)
  const [written, setWritten] = useState(isListed(command) ? '' : command)
  const other = typing || !isListed(command)
  const choose = (value: string) => {
    setTyping(value === OTHER)
    const next = editorChoice(value, command, written)
    if (next !== command) update({ editorCommand: next })
  }
  return (
    <>
      <SettingRow label="Open in Editor uses" htmlFor={editorId}>
        <Select id={editorId} value={other ? OTHER : command} onChange={(e) => choose(e.target.value)}>
          <option value="">The system’s</option>
          {EDITORS.map((e) => (
            <option key={e.cmd} value={e.cmd}>
              {e.label}
            </option>
          ))}
          <option value={OTHER}>Other…</option>
        </Select>
      </SettingRow>
      {other && (
        <SettingRow label="Editor command" htmlFor={commandId}>
          <input
            id={commandId}
            className="ui-input ui-mono md-text"
            value={command}
            autoFocus={typing}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setTyping(true)
              setWritten(e.target.value)
              update({ editorCommand: e.target.value })
            }}
          />
        </SettingRow>
      )}
    </>
  )
}

function FilesSection() {
  const command = useApp((s) => s.settings.editorCommand)
  const platform = useApp((s) => s.appInfo?.platform)
  return (
    <>
      <SettingGroup title="Editor">
        <FontRow family="editorFontFamily" size="editorFontSize" />
      </SettingGroup>
      <SettingGroup title="Outside Adar">
        <EditorRows command={command} />
        {isElectron && platform === 'darwin' && (
          <SettingRow label="Markdown files">
            <Button size="sm" onClick={() => void openMarkdownWithAdar()}>
              Open with Adar…
            </Button>
          </SettingRow>
        )}
      </SettingGroup>
    </>
  )
}

/** `adar` command-line tool: status + install/uninstall. */
function CliSetting() {
  const [status, setStatus] = useState<CliStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const reload = () => void cli.cliStatus().then(setStatus, () => setStatus(null))
  useEffect(reload, [])
  if (!status?.available) return null
  const run = async (fn: () => Promise<boolean>) => {
    setBusy(true)
    try {
      await fn()
    } finally {
      setBusy(false)
      reload()
    }
  }
  return (
    <SettingRow
      label="Command line"
      description={status.installedAt && !status.onPath ? `Installed at ${status.installedAt}, which is not on your PATH.` : 'Run “adar” in a folder to open it here.'}
    >
      {status.installedAt ? (
        <Button size="sm" onClick={() => void run(uninstallCliCommand)} loading={busy}>
          Uninstall
        </Button>
      ) : (
        <Button size="sm" onClick={() => void run(() => installCliCommand())} loading={busy}>
          Install
        </Button>
      )}
    </SettingRow>
  )
}

function GraphSection() {
  const s = useSettings()
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [saving, setSaving] = useState(false)
  const nameId = useId()
  const emailId = useId()

  useEffect(() => {
    let alive = true
    api.getIdentity(null).then(
      (id) => {
        if (!alive) return
        setIdentity(id)
        setName(id.name)
        setEmail(id.email)
      },
      (err) => alive && setLoadError(err instanceof Error ? err.message : String(err))
    )
    return () => {
      alive = false
    }
  }, [])

  const error = validateIdentity(name, email)
  const problem = identity && identityProblem(name, email, identity)
  const dirty = !!identity && (name.trim() !== identity.name || email.trim() !== identity.email)

  const save = async () => {
    if (error || saving) return
    setSaving(true)
    try {
      await api.setIdentity(null, name.trim(), email.trim())
      const fresh = await api.getIdentity(null).catch(() => ({
        name: name.trim(),
        email: email.trim(),
        scope: 'global' as const
      }))
      setIdentity(fresh)
      toast.success('Global Git identity saved')
    } catch (err) {
      toast.error(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <SettingGroup title="Commits">
        <SwitchRow label="Author pictures" description="From your pull requests’ service." of="providerAvatars" />
        <SwitchRow label="Gravatar" description="gravatar.com gets a hash of each email." of="gravatar" />
      </SettingGroup>
      <SettingGroup title="Changes">
        <SettingRow label="Lists">
          <Segmented<ChangesLists>
            ariaLabel="Lists"
            value={s.changesLists}
            onChange={(changesLists) => update({ changesLists })}
            options={[
              { value: 'one', label: 'One list' },
              { value: 'two', label: 'Changes and Staged' }
            ]}
          />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Remote">
        <SettingRow label="Fetch in the background">
          <Switch label="Fetch in the background" checked={s.autoFetchMinutes > 0} onChange={(on) => update({ autoFetchMinutes: on ? DEFAULT_SETTINGS.autoFetchMinutes : 0 })} />
        </SettingRow>
        <SettingRow label="Pull">
          <Segmented<PullMode>
            ariaLabel="Pull"
            value={s.defaultPullMode}
            onChange={(defaultPullMode) => update({ defaultPullMode })}
            options={[
              { value: 'ff-only', label: 'Fast-forward' },
              { value: 'merge', label: 'Merge' },
              { value: 'rebase', label: 'Rebase' }
            ]}
          />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Global identity" description="For repositories without one of their own.">
        {loadError ? (
          <div className="md-alert md-alert-error">Could not read the Git configuration: {loadError}</div>
        ) : !identity ? (
          <div className="md-loading">
            <Spinner size="sm" /> Loading…
          </div>
        ) : (
          <form
            className="md-identity-form"
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <SettingRow label="Name" htmlFor={nameId}>
              <input id={nameId} className="ui-input md-text" value={name} placeholder="Jane Doe" spellCheck={false} onChange={(e) => setName(e.target.value)} />
            </SettingRow>
            <SettingRow label="Email" htmlFor={emailId}>
              <input
                id={emailId}
                className="ui-input md-text"
                type="email"
                value={email}
                placeholder="jane@example.com"
                spellCheck={false}
                onChange={(e) => setEmail(e.target.value)}
              />
            </SettingRow>
            <div className="md-form-actions">
              {problem && <small className="ui-error">{problem}</small>}
              {!problem && dirty && error && <small className="ui-hint">{error}</small>}
              {!dirty && identity.scope === 'none' && <small className="ui-hint">No identity is configured yet.</small>}
              <Button type="submit" variant="primary" size="sm" loading={saving} disabled={!dirty || !!error}>
                Save identity
              </Button>
            </div>
          </form>
        )}
      </SettingGroup>
    </>
  )
}

function TrustedRepos() {
  const [paths, setPaths] = useState<string[]>([])
  useEffect(() => {
    void api.trustedRepos().then(setPaths, (err) => toast.error(err))
  }, [])
  if (!paths.length) return null
  return (
    <SettingGroup title="Trusted repositories">
      <p className="md-settings-none">Revoking trust restores Git configuration checks next time you open the repository. Open tabs stay active. Worktrees also inherit trust from their main repository.</p>
      {paths.map((path) => (
        <SettingRow key={path} label={path}>
          <Button size="sm" onClick={() => void api.revokeTrust(path).then(
            () => setPaths((current) => current.filter((p) => p !== path)),
            (err) => toast.error(err)
          )}>Revoke</Button>
        </SettingRow>
      ))}
    </SettingGroup>
  )
}
