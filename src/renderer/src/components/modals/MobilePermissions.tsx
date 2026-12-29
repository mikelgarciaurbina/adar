import { useState } from 'react'
import { Folder, ShieldAlert, Terminal } from 'lucide-react'
import { Button } from '@renderer/components/common/Button'
import { confirm } from '@renderer/components/common/dialogs'
import {
  desktopGrantNames, grants, MAX_SHARED_PROJECTS,
  type AdminRequest, type AdminState, type Device, type Grant, type LocalProject, type Selection
} from '@shared/mobile'
import { Segmented, SettingGroup, SettingRow, Switch } from './controls'
import { addedRisks, aggregate, available, levels, projectGroups, setLevel, share, type CheckState, type Level } from './mobileAccess'

const descriptions: Record<Grant, string> = {
  status: 'File names, commits and agent activity. Required for this folder.',
  files: 'Full contents, including ignored files. May include secrets.',
  output: 'Commands and output may include secrets or work outside the project.',
  edit: 'Create, save and discard. Code changed here could run on this Mac.',
  git: 'Stage, commit and manage branches. With terminal access, open and close desktop tabs. Git may run hooks.',
  publish: 'Push, edit remotes, comment and merge using your accounts.',
  agents: 'Start agents with their own tools and access to this Mac.',
  terminal: 'High risk. Can access everything your account can on this Mac.'
}

const titles = { read: 'Read', edit: 'Edit', run: 'Run & publish' }
const details = {
  read: 'Read files, diffs and terminal output. Ignored files and commands can contain secrets.',
  edit: 'Read, create and change files. Edited code may run on this Mac.',
  run: 'Run commands, direct agents, use Git and publish as you. Includes terminal output.'
}
type Mode = 'all' | 'groups' | 'custom'

function Check({ label, value, busy, onChange }: {
  label: string; value: CheckState; busy: boolean; onChange: (enabled: boolean) => void
}) {
  return <input type="checkbox" aria-label={label} disabled={busy || value === 'unavailable'}
    ref={el => { if (el) el.indeterminate = value === 'mixed' }}
    checked={value === true} onChange={e => {
      // A click clears the native mixed state even if the user then cancels the warning.
      if (value === 'mixed') e.currentTarget.indeterminate = true
      onChange(e.currentTarget.checked)
    }} />
}

function projectCount(projects: LocalProject[], inGroup = false) {
  const terminals = projects.filter(p => p.groupSession).length
  const folders = projects.length - terminals
  return [
    folders > 0 && folders + (folders === 1 ? ' project' : ' projects'),
    terminals > 0 && (inGroup ? 'Group terminals' : 'Terminals in ' + terminals + (terminals === 1 ? ' group' : ' groups'))
  ].filter(Boolean).join(' · ')
}

function CustomPermissions({ projects, scope, busy, update }: {
  projects: LocalProject[]; scope: Selection[]; busy: boolean; update: (next: Selection[]) => void
}) {
  const [focus, setFocus] = useState(() => scope.find(row => projects.some(p => p.id === row.project))?.project)
  const folder = projects.find(p => p.id === focus) ?? projects[0]
  const selected = scope.find(s => s.project === folder?.id)
  const set = (grant: Grant, enabled: boolean) => {
    update(scope.map(s => s === selected
      ? { ...s, grants: enabled ? [...s.grants, grant] : s.grants.filter(key => key !== grant) } : s))
  }
  return <div className="md-mobile-custom">
    <div className="md-mobile-folders">
      {projects.map(p => (
        <div className="md-mobile-folder" key={p.id} data-selected={folder === p}>
          <Check label={'Share ' + (p.groupSession ? 'group terminals for ' + p.group + ' ' : '') + p.path}
            value={scope.some(s => s.project === p.id)} busy={busy} onChange={value => {
              setFocus(p.id)
              update(share(scope, [p], value))
            }} />
          <button type="button" disabled={busy} onClick={() => setFocus(p.id)} data-tip={p.path}>
            {p.groupSession ? <Terminal size={14} /> : <Folder size={14} />} {p.name}
            <span className="md-row-desc">{p.group && p.group + ' · '}{p.path}</span>
          </button>
        </div>
      ))}
    </div>
    <SettingGroup title={folder?.name ?? 'Permissions'}>
      {folder?.groupSession && <p className="md-row-desc">Only terminals owned by this group. Its repositories and files are shared separately.</p>}
      {(folder ? available(folder) : grants).map(g => (
        <SettingRow key={g} label={desktopGrantNames[g]} description={descriptions[g]}>
          <Switch label={desktopGrantNames[g]} checked={!!selected?.grants.includes(g)} disabled={!selected || g === 'status' || busy} onChange={v => set(g, v)} />
        </SettingRow>
      ))}
      {selected?.grants.includes('terminal') && !selected.grants.includes('output') && <p className="md-mobile-warn">Allow terminal output too before this device can type.</p>}
    </SettingGroup>
  </div>
}

export const formatCode = (code: string) => code.slice(0, code.length / 2) + ' ' + code.slice(code.length / 2)
export const remaining = (expires: number) => Math.max(0, Math.ceil((expires - Date.now()) / 1000)) + ' s'

export type Send = (command: AdminRequest) => Promise<boolean>

export function MobilePermissions({ state, device, busy, send, close }: {
  state: AdminState; device?: Device; busy: boolean; send: Send; close: () => void
}) {
  const request = device ? undefined : state.pending
  const { projects } = state
  const [scope, setScope] = useState<Selection[]>(device?.access ?? [])
  const [mode, setMode] = useState<Mode>(() => {
    if (!scope.length) return 'all'
    if (scope.length !== projects.length || aggregate(projects, scope) !== true) return 'custom'
    return levels.some(level => aggregate(projects, scope, level) === 'mixed') ? 'custom' : 'all'
  })
  const [matched, setMatched] = useState(false)
  const byId = new Map(scope.map(row => [row.project, row]))
  const shared = projects.filter(p => byId.has(p.id))
  const access = shared.map(p => byId.get(p.id)!)
  const missing = scope.length - access.length
  const overLimit = access.length > MAX_SHARED_PROJECTS
  const update = async (next: Selection[]) => {
    const risk = addedRisks(scope, next)
    if (risk.size && !await confirm({
      title: 'Allow ' + (device?.name ?? request?.name) + ' to ' + (risk.has('terminal') ? 'run commands on this Mac?' : 'use these permissions?'),
      startOnCancel: true, danger: true, confirmLabel: 'Allow access',
      message: [
        risk.has('terminal') && 'Terminal control can run commands as you, read secrets and change files outside shared folders, even with Edit off.',
        risk.has('agents') && 'Agents can use their own tools outside shared folders.',
        risk.has('git') && 'Git can run hooks.',
        risk.has('publish') && 'This device can push and merge using your accounts.',
        'Only allow a device you control.'
      ].filter(Boolean).join(' ')
    })) return
    setScope(next)
  }
  const save = async () => {
    if (device && missing && !await confirm({
      title: 'Stop sharing unavailable folders with ' + device.name + '?',
      message: 'Saving will remove ' + missing + ' unavailable ' + (missing === 1 ? 'folder.' : 'folders.') +
        ' To keep sharing them, open them on this Mac first.',
      confirmLabel: 'Remove and save', danger: true, startOnCancel: true
    })) return
    if (device && await send({ action: 'change', device: device.id, access })) close()
    else if (request && matched) await send({ action: 'approve', request: request.id, access })
  }
  const membership = (targets: LocalProject[], label: string) =>
    <Check label={label} value={aggregate(targets, scope)} busy={busy} onChange={v => setScope(share(scope, targets, v))} />
  const permission = (targets: LocalProject[], level: Level, group?: string) =>
    <Check label={group ? titles[level] + ' for ' + group : titles[level]} value={aggregate(targets, scope, level)} busy={busy}
      onChange={v => void update(setLevel(scope, targets, level, v))} />
  const groups = mode === 'groups' ? projectGroups(projects) : []
  return (
    <div className="md-mobile-grid">
      {device && state.pending && <p role="status" className="md-mobile-warn">
        {state.pending.name} is waiting to link. Save or cancel your changes to review the request. {remaining(state.pending.expires)} left.
      </p>}
      <SettingGroup title={request ? `Match the code on ${request.name}` : device?.name}>
        {request && <>
          <div className="md-mobile-code">{formatCode(request.compare)}</div>
          <p className="md-row-desc">{request.kind === 'ios' ? 'iOS or iPadOS' : 'Android'} · {remaining(request.expires)} left. Reject if the codes differ.</p>
          <label className="md-mobile-check"><input type="checkbox" disabled={busy} checked={matched} onChange={e => setMatched(e.target.checked)} /> The codes match</label>
        </>}
        <h3 className="md-group-title">You will share</h3>
        <div aria-live="polite">
          {shared.length ? <span className="md-row-label">{projectCount(shared)}</span> : <p className="md-row-desc">No folders. You can share them later.</p>}
        </div>
        {!!shared.length && <>
          <p className="md-row-desc">Closing a tab keeps sharing its folder while Adar runs. New projects stay private.</p>
          <details className="md-mobile-review">
            <summary>Review access</summary>
            {shared.map(p => <div key={p.id} className="md-mobile-summary">
              <span className="md-row-label">{p.group && p.group + ' / '}{p.name}</span>
              <span className="md-row-desc">{p.path}</span>
              <div className="md-row-desc">{byId.get(p.id)!.grants.map(g => desktopGrantNames[g]).join(' · ')}</div>
            </div>)}
          </details>
        </>}
        {!!missing && <p className="md-mobile-warn">{missing} {missing === 1 ? 'folder is' : 'folders are'} unavailable. Open them in Adar to include them.</p>}
        {overLimit && <p role="alert" className="md-mobile-warn">Select up to {MAX_SHARED_PROJECTS} projects and group terminal sets in total.</p>}
      </SettingGroup>
      <div className="md-mobile-editor">
        <Segmented<Mode> ariaLabel="Share access" disabled={busy} value={mode} onChange={setMode}
          options={[{ value: 'all', label: 'All projects' }, { value: 'groups', label: 'By group' }, { value: 'custom', label: 'Custom' }]} />
        <label className="md-mobile-all">
          {membership(projects, 'Select all projects')}
          <span>
            <span className="md-row-label">Select all projects</span>
            <span className="md-row-desc">{projects.length ? projectCount(projects) + ' · Includes status and history.' : 'Open a folder in Adar to share it.'}</span>
          </span>
        </label>
        {mode === 'all' && levels.map(level => (
          <label key={level} className="md-row">
            {permission(projects, level)}
            <span className="md-row-text">
              <span className="md-row-label">{titles[level]} {level === 'run' && <ShieldAlert size={14} />}</span>
              <span className="md-row-desc">{details[level]}</span>
            </span>
          </label>
        ))}
        {mode === 'groups' && <div className="md-mobile-groups">
          <div className="md-mobile-group-row md-group-title">
            <span>Group</span>
            {levels.map(level => <span key={level} data-tip={details[level]}>{titles[level]}</span>)}
          </div>
          {groups.map(({ key, name, members }) => {
            const duplicate = groups.some(g => g.name === name && g.key !== key)
            const label = duplicate ? name + ' · ' + members[0].path : name
            return <div key={key} className="md-mobile-group-row">
              <label>
                {membership(members, 'Share ' + label)}
                <span>
                  <span className="md-row-label">{name}</span>
                  <span className="md-row-desc">{duplicate && members[0].path + ' · '}{projectCount(members, true)}</span>
                </span>
              </label>
              {levels.map(level => <label key={level} data-tip={details[level]}>{permission(members, level, label)}</label>)}
            </div>
          })}
        </div>}
        {mode === 'custom' ? <CustomPermissions projects={projects} scope={scope} busy={busy} update={update} />
          : <p className="md-row-desc md-mobile-hint">Permissions apply to selected projects only. Turning off Read leaves just status and history.</p>}
      </div>
      <div className="md-mobile-actions">
        <Button variant="ghost" disabled={busy} onClick={() => request ? void send({ action: 'cancel' }) : close()}>{request ? 'Reject' : 'Cancel'}</Button>
        <Button variant="primary" loading={busy} disabled={busy || overLimit || !!request && !matched} onClick={() => void save()}>{request ? 'Link with this access' : 'Save access'}</Button>
      </div>
    </div>
  )
}
