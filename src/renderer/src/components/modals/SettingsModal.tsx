// Preferences. Every control applies immediately through store.updateSettings
// (persisted, debounced, by the store). The Git section edits the global identity.

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Download, FileDiff, GitBranch, GitGraph, Plug, Plus, RefreshCw, Search, Settings, SlidersHorizontal, SquareTerminal, X } from 'lucide-react'
import { api, cli, isElectron, isMac } from '@renderer/api/client'
import { installCliCommand, uninstallCliCommand } from '@renderer/actions/cli'
import { openConnect, turnOffAzure, turnOffBitbucket, turnOffGithubServer, turnOffGitlab, turnOffPullRequests } from '@renderer/actions/pulls'
import { GITLAB_COM } from '@shared/hosting'
import { usePulls } from '@renderer/components/pulls/pullStore'
import type { CliStatus } from '@shared/cli'
import { Button, Spinner } from '@renderer/components/common/Button'
import { ColourPicker, HexField } from '@renderer/components/common/ColourPicker'
import { Modal } from '@renderer/components/common/Modal'
import { toast } from '@renderer/components/common/toast'
import { formatGitVersion } from '@renderer/components/layout/chrome'
import { checkForUpdatesNow, installUpdate, startUpdate } from '@renderer/components/update/UpdateNotice'
import { useUpdates } from '@renderer/components/update/updateStore'
import { LauncherIcon } from '@renderer/components/terminal/LauncherIcon'
import { lookUpLaunchers, useTerminals } from '@renderer/components/terminal/terminalStore'
import { pluralize } from '@renderer/lib/format'
import { SettingsSearchContext, wordsOf, type SettingsSearch } from './settingsSearch'
import { GROUP_COLOR_LABELS, groupLine } from '@renderer/lib/groupColors'
import { useApp, useSettings } from '@renderer/store/appStore'
import { isCustomGroupColor } from '@shared/groupColor'
import { TAB_GROUP_COLORS, type AppSettings, type CustomGroupColor, type DiffViewMode, type GroupColor, type Identity, type PullMode, type ThemeSetting } from '@shared/types'
import { MAX_TERMINAL_LAUNCHERS, type TerminalLauncher } from '@shared/terminal'
import { closeIfTopmost, Segmented, Select, SettingGroup, SettingRow, Switch } from './controls'
import { validateIdentity } from './identity'
import { describeUpdateStatus, type UpdateAction } from './updates'

type SectionId = 'general' | 'graph' | 'diff' | 'terminal' | 'integrations' | 'git'

const SECTIONS: Array<{ id: SectionId; label: string; icon: React.ReactNode }> = [
  { id: 'general', label: 'General', icon: <SlidersHorizontal size={15} /> },
  { id: 'graph', label: 'Graph', icon: <GitGraph size={15} /> },
  { id: 'diff', label: 'Diff', icon: <FileDiff size={15} /> },
  { id: 'terminal', label: 'Terminal', icon: <SquareTerminal size={15} /> },
  { id: 'integrations', label: 'Integrations', icon: <Plug size={15} /> },
  { id: 'git', label: 'Git', icon: <GitBranch size={15} /> }
]

function isSection(s: string | undefined): s is SectionId {
  return !!s && SECTIONS.some((x) => x.id === s)
}

const AUTO_FETCH_OPTIONS = [0, 1, 2, 5, 10, 15, 30, 60]
const PAGE_SIZES = [500, 1000, 2000, 5000, 10000]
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

/** Graph data depends on these settings: reload logs of open tabs. */
function updateGraphData(patch: Partial<AppSettings>) {
  update(patch)
  const s = useApp.getState()
  for (const t of s.tabs) void s.refresh(t.path, ['log'])
}

const PAGES: Record<SectionId, () => React.ReactNode> = {
  general: () => <GeneralSection />,
  graph: () => <GraphSection />,
  diff: () => <DiffSection />,
  terminal: () => <TerminalSection />,
  integrations: () => <IntegrationsSection />,
  git: () => <GitSection />
}

export function SettingsModal({ section, initialQuery = '' }: { section?: string; initialQuery?: string }) {
  const [active, setActive] = useState<SectionId>(isSection(section) ? section : 'general')
  const [query, setQuery] = useState(initialQuery)
  const [count, setCount] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  const current = SECTIONS.find((s) => s.id === active) ?? SECTIONS[0]
  const words = useMemo(() => wordsOf(query), [query])
  const found = useCallback((by: 1 | -1) => setCount((n) => n + by), [])
  const searching = words.length > 0

  const close = () => {
    if (query && document.activeElement === field.current) setQuery('')
    else closeIfTopmost('md-settings')
  }

  return (
    <Modal
      title={
        <span className="md-title">
          <Settings size={16} /> Settings
        </span>
      }
      className="md-modal md-settings"
      width={860}
      onClose={close}
    >
      <div className="md-settings-layout">
        <nav className="md-settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => {
            const here = !searching && active === s.id
            return (
              <button
                key={s.id}
                className={`md-settings-nav-item${here ? ' md-active' : ''}`}
                onClick={() => {
                  setQuery('')
                  setActive(s.id)
                }}
                aria-current={here ? 'page' : undefined}
              >
                {s.icon}
                <span>{s.label}</span>
              </button>
            )
          })}
        </nav>
        <div className="md-settings-body">
          <div className="md-find">
            <Search size={15} aria-hidden="true" />
            <input
              ref={field}
              className="ui-input"
              autoFocus={!section}
              placeholder="Search settings"
              aria-label="Search settings"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="md-find-clear"
                aria-label="Clear the search"
                onClick={() => {
                  setQuery('')
                  field.current?.focus()
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          {searching ? (
            <>
              <p className="md-find-count" role="status">
                {count ? pluralize(count, 'setting') : 'No setting by that name'}
              </p>
              <div className={`md-results${count ? '' : ' md-results-none'}`}>
                <div className="md-results-list">
                  {SECTIONS.map((s) => (
                    <FoundIn key={s.id} words={words} section={s.label} found={found}>
                      {PAGES[s.id]()}
                    </FoundIn>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <h2 className="md-page-title">{current.label}</h2>
              {PAGES[active]()}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

function FoundIn({ words, section, found, children }: SettingsSearch & { children: React.ReactNode }) {
  const value = useMemo(() => ({ words, section, found }), [words, section, found])
  return <SettingsSearchContext.Provider value={value}>{children}</SettingsSearchContext.Provider>
}

const THEMES: Array<{
  value: ThemeSetting
  name: string
  meaning?: string
  note: string
}> = [
  { value: 'dark', name: 'Gaua', meaning: 'night', note: 'The default' },
  {
    value: 'light',
    name: 'Eguna',
    meaning: 'day',
    note: 'Soft paper, deeper inks'
  },
  { value: 'system', name: 'System', note: 'Follows macOS' }
]

/** A tiny window in one theme: side panel, two lanes with HEAD on top, details panel. */
function ThemeMiniature({ theme }: { theme: 'dark' | 'light' }) {
  return (
    <span className={`md-tp md-tp-${theme}`}>
      <span className="md-tp-side" />
      <span className="md-tp-graph">
        <span className="md-tp-lane md-tp-lane-1" />
        <span className="md-tp-lane md-tp-lane-2" />
        <span className="md-tp-head" />
      </span>
      <span className="md-tp-side" />
    </span>
  )
}

/** Theme cards, Basque name first (gaua = night, eguna = day), each with a miniature of the app. */
function ThemePicker({ value }: { value: ThemeSetting }) {
  return (
    <div className="md-themes" role="radiogroup" aria-label="Theme">
      {THEMES.map((t) => (
        <button
          key={t.value}
          type="button"
          role="radio"
          aria-checked={value === t.value}
          className={`md-theme${value === t.value ? ' md-theme-on' : ''}`}
          onClick={() => update({ theme: t.value })}
        >
          <span className="md-theme-preview" aria-hidden="true">
            {t.value === 'system' ? (
              <>
                <ThemeMiniature theme="dark" />
                <ThemeMiniature theme="light" />
              </>
            ) : (
              <ThemeMiniature theme={t.value} />
            )}
          </span>
          <span className="md-theme-name">
            {t.meaning ? (
              <>
                <span lang="eu">{t.name}</span> · {t.meaning}
              </>
            ) : (
              t.name
            )}
          </span>
          <span className="md-theme-note">{t.note}</span>
        </button>
      ))}
    </div>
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
              title={name}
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

function GeneralSection() {
  const s = useSettings()
  const appInfo = useApp((st) => st.appInfo)
  const desktop = appInfo?.isElectron ?? isElectron
  const fetchId = useId()
  const pullId = useId()
  return (
    <>
      <SettingGroup title="Appearance">
        <SettingRow label="Theme" description="Gaua and Eguna are Basque for night and day." stacked>
          <ThemePicker value={s.theme} />
        </SettingRow>
        <SettingRow label="Accent" description="Projects and groups with a colour of their own use that one." stacked>
          <AccentPicker value={s.accentColor} />
        </SettingRow>
        <SettingRow label="Zoom">
          <Segmented
            ariaLabel="Zoom"
            value={String(s.zoom || 1)}
            onChange={(z) => update({ zoom: Number(z) })}
            options={[
              { value: '0.9', label: '90%' },
              { value: '1', label: '100%' },
              { value: '1.1', label: '110%' },
              { value: '1.25', label: '125%' }
            ]}
          />
        </SettingRow>
        <SettingRow label="Dates" description="In the graph and the details.">
          <Segmented
            ariaLabel="Date format"
            value={s.dateFormat}
            onChange={(dateFormat) => update({ dateFormat })}
            options={[
              { value: 'relative', label: 'Today 11:24' },
              { value: 'absolute', label: 'Oct 19, 11:24' }
            ]}
          />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Behaviour">
        <SettingRow label="Auto-fetch" description="Every open repository, in the background." htmlFor={fetchId}>
          <Select id={fetchId} value={s.autoFetchMinutes} onChange={(e) => update({ autoFetchMinutes: Number(e.target.value) })}>
            {(AUTO_FETCH_OPTIONS.includes(s.autoFetchMinutes) ? AUTO_FETCH_OPTIONS : [...AUTO_FETCH_OPTIONS, s.autoFetchMinutes].sort((a, b) => a - b)).map((m) => (
              <option key={m} value={m}>
                {m === 0 ? 'Off' : `Every ${m} minute${m === 1 ? '' : 's'}`}
              </option>
            ))}
          </Select>
        </SettingRow>
        <SettingRow label="Default pull" description="What the Pull button does." htmlFor={pullId}>
          <Select id={pullId} value={s.defaultPullMode} onChange={(e) => update({ defaultPullMode: e.target.value as PullMode })}>
            <option value="merge">Fast-forward if possible (merge)</option>
            <option value="ff-only">Fast-forward only</option>
            <option value="rebase">Rebase</option>
          </Select>
        </SettingRow>
        <SettingRow label="Confirm dangerous actions" description="Force push, hard reset, discarding changes.">
          <Switch label="Confirm dangerous actions" checked={s.confirmDangerous} onChange={(confirmDangerous) => update({ confirmDangerous })} />
        </SettingRow>
        <SettingRow label="Gravatar avatars" description="Pictures from gravatar.com, which gets a hash of each email.">
          <Switch label="Gravatar avatars" checked={s.gravatar} onChange={(gravatar) => update({ gravatar })} />
        </SettingRow>
        <SettingRow
          label="Pictures from GitHub, GitLab and Bitbucket"
          description="When Gravatar has none, where pull requests are on."
        >
          <Switch label="Pictures from GitHub, GitLab and Bitbucket" checked={s.providerAvatars} onChange={(providerAvatars) => update({ providerAvatars })} />
        </SettingRow>
        {desktop && appInfo?.platform === 'darwin' && (
          <SettingRow label="Menu bar icon" description="The project in front, its latest commits, Pull and Push.">
            <Switch label="Menu bar icon" checked={s.menuBarIcon} onChange={(menuBarIcon) => update({ menuBarIcon })} />
          </SettingRow>
        )}
      </SettingGroup>
      <SettingGroup title="Notifications">
        {desktop && (
          <SettingRow label="New commits" description="A fetch brought commits to one of your branches.">
            <Switch label="Notify about new commits" checked={s.notifyNewCommits} onChange={(notifyNewCommits) => update({ notifyNewCommits })} />
          </SettingRow>
        )}
        {desktop && (
          <SettingRow label="Review requests" description="Someone asks for your review.">
            <Switch label="Review requests" checked={s.notifyReviewRequests} onChange={(notifyReviewRequests) => update({ notifyReviewRequests })} />
          </SettingRow>
        )}
        {desktop && (
          <SettingRow label="Pull requests you follow" description="New commits and replies to you.">
            <Switch label="Pull requests you follow" checked={s.notifyFollowedPulls} onChange={(notifyFollowedPulls) => update({ notifyFollowedPulls })} />
          </SettingRow>
        )}
        {desktop && (
          <SettingRow label="Your pull requests" description="Reviews, comments, failed checks, ready to merge.">
            <Switch label="Your pull requests" checked={s.notifyOwnPulls} onChange={(notifyOwnPulls) => update({ notifyOwnPulls })} />
          </SettingRow>
        )}
        <SettingRow
          label="Follow what you review or comment on"
          description="Off: only the ones you follow with the bell."
        >
          <Switch label="Follow what you review or comment on" checked={s.followParticipated} onChange={(followParticipated) => update({ followParticipated })} />
        </SettingRow>
      </SettingGroup>
      <UpdateSettings />
    </>
  )
}

const FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 18, 20]
const SCROLLBACKS = [1000, 5000, 10000, 50000, 100000]

/** Terminals: what a new one can start with, how they look and behave, and what they notify. */
function TerminalSection() {
  const s = useSettings()
  const appInfo = useApp((st) => st.appInfo)
  const mac = (appInfo?.platform ?? (isMac ? 'darwin' : '')) === 'darwin'
  const fontId = useId()
  const sizeId = useId()
  const scrollId = useId()
  if (!(appInfo?.isElectron ?? isElectron)) {
    return (
      <SettingGroup>
        <SettingRow label="Terminals need the desktop app" description="A shell behind the browser bridge would be a remote shell, so Adar has none here.">
          <span />
        </SettingRow>
      </SettingGroup>
    )
  }
  return (
    <>
      <SettingGroup title="Launchers" description="Buttons over a terminal that run a program in it.">
        <SettingRow label="Programs" stacked>
          <LauncherEditor value={s.terminalLaunchers} />
        </SettingRow>
        <SettingRow
          label="Let agents say what they are doing"
          description="The dot on a tab. Adar starts Claude Code with hooks of its own and Codex with its notifications on."
        >
          <Switch label="Let agents say what they are doing" checked={s.terminalAgentState} onChange={(terminalAgentState) => update({ terminalAgentState })} />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Appearance">
        <SettingRow label="Font" description="Empty for Geist Mono." htmlFor={fontId}>
          <input
            id={fontId}
            className="ui-input"
            placeholder="Geist Mono"
            spellCheck={false}
            defaultValue={s.terminalFontFamily}
            onBlur={(e) => update({ terminalFontFamily: e.target.value.trim().slice(0, 80) })}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </SettingRow>
        <SettingRow label="Font size" htmlFor={sizeId}>
          <Select id={sizeId} value={s.terminalFontSize} onChange={(e) => update({ terminalFontSize: Number(e.target.value) })}>
            {(FONT_SIZES.includes(s.terminalFontSize) ? FONT_SIZES : [...FONT_SIZES, s.terminalFontSize].sort((x, y) => x - y)).map((n) => (
              <option key={n} value={n}>
                {n} px
              </option>
            ))}
          </Select>
        </SettingRow>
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
        <SettingRow label="Blinking cursor">
          <Switch label="Blinking cursor" checked={s.terminalCursorBlink} onChange={(terminalCursorBlink) => update({ terminalCursorBlink })} />
        </SettingRow>
        <SettingRow label="Dim the panes without focus" description="The pane with the keyboard stands out.">
          <Switch label="Dim the panes without focus" checked={s.terminalDimUnfocused} onChange={(terminalDimUnfocused) => update({ terminalDimUnfocused })} />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Behaviour">
        <SettingRow label="Scrollback" description="Kept per terminal." htmlFor={scrollId}>
          <Select id={scrollId} value={s.terminalScrollback} onChange={(e) => update({ terminalScrollback: Number(e.target.value) })}>
            {(SCROLLBACKS.includes(s.terminalScrollback) ? SCROLLBACKS : [...SCROLLBACKS, s.terminalScrollback].sort((x, y) => x - y)).map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString('en-US')} lines
              </option>
            ))}
          </Select>
        </SettingRow>
        {mac && (
          <>
            <SettingRow label="Option key as Meta" description="⌥← and ⌥→ move by words; ⌥ types no characters.">
              <Switch label="Option key as Meta" checked={s.terminalOptionAsMeta} onChange={(terminalOptionAsMeta) => update({ terminalOptionAsMeta })} />
            </SettingRow>
            <SettingRow
              label="Hold a key for its accents"
              description="Hold n and press 1 for ñ. Off, a held key repeats, as vim expects."
            >
              <Switch label="Hold a key for its accents" checked={s.terminalPressAndHold} onChange={(terminalPressAndHold) => update({ terminalPressAndHold })} />
            </SettingRow>
          </>
        )}
        <SettingRow
          label="Follow the shell’s folder and commands"
          description="Tabs name what runs and new panes start in the same folder. zsh, new terminals."
        >
          <Switch label="Follow the shell’s folder and commands" checked={s.terminalShellIntegration} onChange={(terminalShellIntegration) => update({ terminalShellIntegration })} />
        </SettingRow>
        <SettingRow
          label="Complete file and folder names in any case"
          description="“cd adar” and Tab finds Adar. zsh."
        >
          <Switch
            label="Complete file and folder names in any case"
            disabled={!s.terminalShellIntegration}
            checked={s.terminalShellIntegration && s.terminalCompleteAnyCase}
            onChange={(terminalCompleteAnyCase) => update({ terminalCompleteAnyCase })}
          />
        </SettingRow>
        <SettingRow label="Copy on select">
          <Switch label="Copy on select" checked={s.terminalCopyOnSelect} onChange={(terminalCopyOnSelect) => update({ terminalCopyOnSelect })} />
        </SettingRow>
        {appInfo?.platform !== 'win32' && (
          <SettingRow
            label="Reopen terminals when Adar opens"
            description={`${
              s.terminalAgentState
                ? 'Claude Code and Codex go back to their conversations; nothing else runs again.'
                : 'In their folders. Agents go back to their conversations only if they say what they are doing.'
            }`}
          >
            <Switch label="Reopen terminals when Adar opens" checked={s.terminalReopen} onChange={(terminalReopen) => update({ terminalReopen })} />
          </SettingRow>
        )}
        <SettingRow label="Show what changes while an agent works" description="The files, branches and commits since you asked, over its terminal.">
          <Switch label="Show what changes while an agent works" checked={s.terminalActivity} onChange={(terminalActivity) => update({ terminalActivity })} />
        </SettingRow>
        <SettingRow label="Ask before closing a terminal with a program running">
          <Switch label="Ask before closing a terminal with a program running" checked={s.terminalConfirmClose} onChange={(terminalConfirmClose) => update({ terminalConfirmClose })} />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Notifications">
        <SettingRow label="An agent needs you" description="It asks something in a terminal you are not looking at.">
          <Switch label="Notify when an agent needs you" checked={s.notifyTerminalNeedsYou} onChange={(notifyTerminalNeedsYou) => update({ notifyTerminalNeedsYou })} />
        </SettingRow>
        <SettingRow label="An agent finishes its task" description="In a terminal you are not looking at.">
          <Switch label="Notify when an agent finishes its task" checked={s.notifyTerminalFinished} onChange={(notifyTerminalFinished) => update({ notifyTerminalFinished })} />
        </SettingRow>
        <SettingRow label="An agent commits or pushes" description="In a project that is not in front.">
          <Switch label="Notify when an agent commits or pushes" checked={s.notifyAgentCommits} onChange={(notifyAgentCommits) => update({ notifyAgentCommits })} />
        </SettingRow>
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
        <span key={l.id} className="md-prefix">
          <LauncherIcon launcher={l} />
          {l.name} → <code>{l.command}</code>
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
          <Button size="sm" variant="primary" disabled={!ok} onClick={add}>
            Add
          </Button>
          <Button size="sm" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </span>
      ) : (
        <button type="button" className="md-prefix md-prefix-new" disabled={value.length >= MAX_TERMINAL_LAUNCHERS} onClick={() => setAdding(true)}>
          <Plus size={11} /> Add
        </button>
      )}
    </div>
  )
}

function runUpdateAction(action: UpdateAction) {
  if (action === 'update' || action === 'retry') void startUpdate()
  else if (action === 'install' || action === 'open-installer') void installUpdate()
}

function UpdateSettings() {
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
    <SettingGroup title="Updates">
      <SettingRow label="Check for updates automatically" description="Asks GitHub in the background.">
        <Switch label="Check for updates automatically" checked={s.checkForUpdates} onChange={(checkForUpdates) => update({ checkForUpdates })} />
      </SettingRow>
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
          <Button size="sm" icon={<RefreshCw size={13} />} loading={checking} disabled={!desktop || summary.busy} onClick={() => void checkNow()}>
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
    </SettingGroup>
  )
}

function GraphSection() {
  const s = useSettings()
  const pageId = useId()
  return (
    <>
      <SettingGroup title="In the graph">
        <SettingRow label="Remote branches" description="The origin/… ones.">
          <Switch label="Show remote branches" checked={s.graphShowRemotes} onChange={(v) => updateGraphData({ graphShowRemotes: v })} />
        </SettingRow>
        <SettingRow label="Tags">
          <Switch label="Show tags" checked={s.graphShowTags} onChange={(v) => update({ graphShowTags: v })} />
        </SettingRow>
        <SettingRow label="Stashes">
          <Switch label="Show stashes" checked={s.graphShowStashes} onChange={(v) => update({ graphShowStashes: v })} />
        </SettingRow>
        <SettingRow label="Columns" description="Beside the commit message.">
          <div className="md-chips" role="group" aria-label="Graph columns">
            {(['author', 'date', 'hash'] as const).map((col) => (
              <button
                key={col}
                type="button"
                aria-pressed={s.graphColumns[col]}
                className={`md-chip${s.graphColumns[col] ? ' md-chip-active' : ''}`}
                onClick={() =>
                  update({
                    graphColumns: {
                      ...s.graphColumns,
                      [col]: !s.graphColumns[col]
                    }
                  })
                }
              >
                {col === 'hash' ? 'SHA' : col[0].toUpperCase() + col.slice(1)}
              </button>
            ))}
          </div>
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Performance">
        <SettingRow label="Commits per page" description="More load as you scroll. Lower is faster on huge repositories." htmlFor={pageId}>
          <Select id={pageId} value={s.graphPageSize} onChange={(e) => updateGraphData({ graphPageSize: Number(e.target.value) })}>
            {(PAGE_SIZES.includes(s.graphPageSize) ? PAGE_SIZES : [...PAGE_SIZES, s.graphPageSize].sort((a, b) => a - b)).map((n) => (
              <option key={n} value={n}>
                {n.toLocaleString()}
              </option>
            ))}
          </Select>
        </SettingRow>
      </SettingGroup>
    </>
  )
}

function DiffSection() {
  const s = useSettings()
  const ctxId = useId()
  return (
    <>
      <SettingGroup title="Layout">
        <SettingRow label="Layout" description="One column, or side by side.">
          <Segmented<DiffViewMode>
            ariaLabel="Diff layout"
            value={s.diffViewMode}
            onChange={(diffViewMode) => update({ diffViewMode })}
            options={[
              { value: 'unified', label: 'Unified' },
              { value: 'split', label: 'Split' }
            ]}
          />
        </SettingRow>
        <SettingRow label="Show full file by default" description="Not only what changed.">
          <Switch label="Show full file by default" checked={s.diffFullFile} onChange={(diffFullFile) => update({ diffFullFile })} />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Changes">
        <SettingRow label="Ignore whitespace" description="Hides changes that are only spaces.">
          <Switch label="Ignore whitespace" checked={s.diffIgnoreWhitespace} onChange={(diffIgnoreWhitespace) => update({ diffIgnoreWhitespace })} />
        </SettingRow>
        <SettingRow label="Context lines" description="Around each change, 0 to 50." htmlFor={ctxId}>
          <input
            id={ctxId}
            type="number"
            className="ui-input md-number"
            min={0}
            max={50}
            value={s.diffContextLines}
            onChange={(e) => {
              const n = Math.round(Number(e.target.value))
              if (Number.isFinite(n)) update({ diffContextLines: Math.max(0, Math.min(50, n)) })
            }}
          />
        </SettingRow>
      </SettingGroup>
    </>
  )
}

/** Settings → Integrations: one row per place pull requests come from. */
function PullRequestSettings() {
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
  const reopen = () => useApp.getState().openModal({ kind: 'settings', section: 'integrations' })
  const status = (text: string, error?: boolean) => <span className={error ? 'md-update-status md-update-error' : undefined}>{text}</span>

  const githubOn = !!connection?.method
  const how = connection?.method === 'gh' ? 'Through the GitHub CLI' : connection?.method === 'browser' ? 'Signed in on GitHub' : 'With a personal access token'
  const githubText = !connection
    ? 'Checking…'
    : !githubOn
      ? 'See, create and merge pull requests. Adar talks to GitHub only while this is on.'
      : (connection.error ?? `${how}${connection.login ? ` as ${connection.login}` : ''}. Checked when Adar fetches.`)

  const cloud = bitbucket?.cloud ?? null
  const cloudTarget = { provider: 'bitbucket-cloud' as const, host: 'bitbucket.org' }
  const cloudText = !bitbucket
    ? 'Checking…'
    : !cloud
      ? 'With an API token. Adar talks to Bitbucket only while this is on.'
      : (cloud.error ?? `As ${cloud.login ?? cloud.email}${cloud.login ? ` (${cloud.email})` : ''}, with an API token.`)

  const gitlabHow = (method: 'token' | 'glab' | 'git') =>
    method === 'glab' ? 'through the GitLab CLI' : method === 'git' ? 'with the token git uses' : 'with a personal access token'
  const gitlabCom = gitlab?.servers.find((x) => x.url === GITLAB_COM) ?? null
  const gitlabTarget = { provider: 'gitlab' as const, server: GITLAB_COM, host: 'gitlab.com' }
  const gitlabText = !gitlab
    ? 'Checking…'
    : !gitlabCom
      ? 'Merge requests on gitlab.com. Adar talks to GitLab only while this is on.'
      : (gitlabCom.error ?? `As ${gitlabCom.login ?? 'you'}, ${gitlabHow(gitlabCom.method)}.`)

  return (
    <SettingGroup
      title="Pull requests"
      description="GitHub Enterprise, GitLab and Bitbucket Data Center servers, and Azure DevOps organizations, are turned on from one of their repositories."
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
          <Button size="sm" variant="primary" disabled={!connection} onClick={() => openConnect(null, reopen)}>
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
          <Button size="sm" variant="primary" disabled={!gitlab} onClick={() => openConnect(gitlabTarget, reopen)}>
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
          <Button size="sm" variant="primary" disabled={!bitbucket} onClick={() => openConnect(cloudTarget, reopen)}>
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
    </SettingGroup>
  )
}

function IntegrationsSection() {
  const s = useSettings()
  const platform = useApp((st) => st.appInfo?.platform)
  const editorId = useId()
  const termId = useId()
  const listId = useId()
  const terminals = TERMINALS.includes(s.terminalApp) || !s.terminalApp ? TERMINALS : [...TERMINALS, s.terminalApp]
  return (
    <>
      <PullRequestSettings />
      <SettingGroup title="Open in…">
        <SettingRow
          label="Editor"
          description="The command “Open in editor” runs. Empty for the system’s text editor."
          htmlFor={editorId}
        >
          <div className="md-editor">
            <input
              id={editorId}
              className="ui-input ui-mono md-editor-input"
              list={listId}
              placeholder="system default"
              value={s.editorCommand}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => update({ editorCommand: e.target.value })}
            />
            <datalist id={listId}>
              {EDITORS.map((e) => (
                <option key={e.cmd} value={e.cmd}>
                  {e.label}
                </option>
              ))}
            </datalist>
            <div className="md-chips">
              {EDITORS.slice(0, 4).map((e) => (
                <button
                  key={e.cmd}
                  type="button"
                  className={`md-chip${s.editorCommand === e.cmd ? ' md-chip-active' : ''}`}
                  onClick={() => update({ editorCommand: e.cmd })}
                  title={`${e.label} (${e.cmd})`}
                >
                  {e.label}
                </button>
              ))}
            </div>
          </div>
        </SettingRow>
        <SettingRow
          label="Terminal"
          description={
            platform && platform !== 'darwin'
              ? 'Only on macOS; elsewhere the system’s.'
              : 'For “Open in terminal”.'
          }
          htmlFor={termId}
        >
          <Select id={termId} value={s.terminalApp || 'Terminal'} onChange={(e) => update({ terminalApp: e.target.value })}>
            {terminals.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </SettingRow>
      </SettingGroup>
      {isElectron && <CliSetting />}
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
  const description = status.installedAt
    ? `Run "adar" in a folder to open it here. Installed at ${status.installedAt}${status.onPath ? '' : ' (that folder is not on your PATH)'}.`
    : 'Run "adar" in a folder to open it here.'
  return (
    <SettingGroup title="Command line">
      <SettingRow label="Command line tool" description={description}>
        {status.installedAt ? (
          <Button size="sm" onClick={() => void run(uninstallCliCommand)} loading={busy}>
            Uninstall
          </Button>
        ) : (
          <Button size="sm" variant="primary" onClick={() => void run(() => installCliCommand())} loading={busy}>
            Install “adar” command
          </Button>
        )}
      </SettingRow>
    </SettingGroup>
  )
}

function GitSection() {
  const appInfo = useApp((s) => s.appInfo)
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

  const gitVersion = formatGitVersion(appInfo?.gitVersion)

  return (
    <>
      <SettingGroup title="Global identity" description="For repositories without one of their own (git config --global).">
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
              {(dirty || !identity.name || !identity.email) && error && <small className="ui-error">{error}</small>}
              {identity.scope === 'none' && <small className="ui-hint">No identity is configured yet.</small>}
              <Button type="submit" variant="primary" size="sm" loading={saving} disabled={!dirty || !!error}>
                Save identity
              </Button>
            </div>
          </form>
        )}
      </SettingGroup>
      <SettingGroup title="Git">
        <SettingRow label="Git executable" description="The one on your system, with your configuration and keys.">
          <span className="md-value">{gitVersion ? `git ${gitVersion}` : 'unknown version'}</span>
        </SettingRow>
      </SettingGroup>
    </>
  )
}
