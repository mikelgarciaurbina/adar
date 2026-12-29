import { useCallback, useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Folder, MonitorSmartphone, RefreshCw, ShieldAlert } from 'lucide-react'
import { api, mobileAdmin } from '@renderer/api/client'
import { Button, Spinner } from '@renderer/components/common/Button'
import { confirm } from '@renderer/components/common/dialogs'
import { desktopGrantNames, grants, groupGrants, PIN_PREFIX, type AdminRequest, type AdminState, type Device, type Grant, type Selection } from '@shared/mobile'
import { SettingGroup, SettingRow, Switch } from './controls'
import './mobile.css'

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
const formatCode = (code: string) => code.slice(0, code.length / 2) + ' ' + code.slice(code.length / 2)
const remaining = (expires: number) => Math.max(0, Math.ceil((expires - Date.now()) / 1000)) + ' s'

type Send = (command: AdminRequest) => Promise<boolean>
function Permissions({ state, device, busy, send, close }: {
  state: AdminState; device?: Device; busy: boolean; send: Send; close: () => void
}) {
  const request = device ? undefined : state.pending
  const [scope, setScope] = useState<Selection[]>(device?.access ?? [])
  const [focus, setFocus] = useState(() =>
    scope.find(row => state.projects.some(p => p.id === row.project))?.project ?? state.projects[0]?.id)
  const [matched, setMatched] = useState(false)
  const folder = state.projects.find(p => p.id === focus)
  const selected = folder && scope.find(s => s.project === folder.id)
  const toggle = (id: string, value: boolean) => {
    setFocus(id)
    setScope(old => value
      ? [...old.filter(s => s.project !== id), { project: id, grants: ['status'] }]
      : old.filter(s => s.project !== id))
  }
  const set = async (g: Grant, enabled: boolean) => {
    if (g === 'agents' && enabled && !(await confirm({
      title: 'Allow this device to direct agents?', startOnCancel: true, danger: true, confirmLabel: 'Allow',
      message: 'Agents can use their own tools and permissions, including access outside the selected folder.'
    }))) return
    if (g === 'terminal' && enabled && !(await confirm({
      title: 'Allow shell access on this Mac?', startOnCancel: true, danger: true, confirmLabel: 'Allow control',
      message: 'A device controlling a terminal can run commands as you, read secrets and change files outside shared folders. Only allow a device you control.'
    }))) return
    setScope(old => old.map(s => s.project === focus
      ? { ...s, grants: enabled ? [...s.grants, g] : s.grants.filter(key => key !== g) } : s))
  }
  const save = async () => {
    const access = scope.filter(s => state.projects.some(p => p.id === s.project))
    if (device && missing.length && !await confirm({
      title: 'Stop sharing unavailable folders with ' + device.name + '?',
      message: 'Saving will remove ' + missing.length + ' unavailable ' + (missing.length === 1 ? 'folder.' : 'folders.') +
        ' To keep sharing them, open them on this Mac first.',
      confirmLabel: 'Remove and save', danger: true, startOnCancel: true
    })) return
    if (device && await send({ action: 'change', device: device.id, access })) close()
    else if (request && matched) await send({ action: 'approve', request: request.id, access })
  }
  const missing = scope.filter(s => !state.projects.some(p => p.id === s.project))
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
        {scope.length === missing.length && <p className="md-row-desc">No folders. You can share them later.</p>}
        {scope.map(row => {
          const p = state.projects.find(f => f.id === row.project)
          return p && <div key={row.project} className="md-mobile-summary"><b>{p.group ? p.group + ' / ' : ''}{p.name}</b>
            <div className="md-row-desc">{row.grants.map(g => desktopGrantNames[g]).join(' · ')}</div>
          </div>
        })}
        {!!missing.length && <p className="md-mobile-warn">{missing.length} {missing.length === 1 ? 'folder is' : 'folders are'} unavailable. Open them in Adar to include them.</p>}
      </SettingGroup>
      <SettingGroup title="Shared folders" description="Closing a tab keeps sharing its folder while Adar runs.">
        {!state.projects.length && <p className="md-row-desc">Open a folder in Adar to share it.</p>}
        {state.projects.map(p => (
          <div className="md-mobile-folder" key={p.id} data-selected={focus === p.id}>
            <input type="checkbox" disabled={busy} aria-label={'Share ' + (p.groupSession?'group terminals for ':'') + p.path} checked={scope.some(s => s.project === p.id)} onChange={e => toggle(p.id, e.target.checked)} />
            <button type="button" disabled={busy} onClick={() => setFocus(p.id)} data-tip={p.path}>
              <Folder size={14} /> {p.name}
              <span className="md-row-desc">{p.group && p.group + ' · '}{p.path}</span>
            </button>
          </div>
        ))}
      </SettingGroup>
      <SettingGroup title={folder?.name ?? 'Permissions'}>
        {folder?.groupSession && <p className="md-row-desc">Only terminals owned by this group. Its repositories and files must be shared separately.</p>}
        {(folder?.groupSession ? groupGrants : grants).map(g => (
          <SettingRow key={g} label={desktopGrantNames[g]} description={descriptions[g]}>
            <Switch label={desktopGrantNames[g]} checked={!!selected?.grants.includes(g)} disabled={!selected || g === 'status' || busy} onChange={v => void set(g, v)} />
          </SettingRow>
        ))}
        {selected?.grants.includes('terminal') && !selected.grants.includes('output') && <p className="md-mobile-warn">Allow terminal output too before this device can type.</p>}
      </SettingGroup>
      <div className="md-mobile-actions">
        <Button variant="ghost" disabled={busy} onClick={() => request ? void send({ action: 'cancel' }) : close()}>{request ? 'Reject' : 'Cancel'}</Button>
        <Button variant="primary" loading={busy} disabled={busy || !!request && !matched} onClick={() => void save()}>{request ? 'Link with this access' : 'Save access'}</Button>
      </div>
    </div>
  )
}

export function MobileSection() {
  const [state, update] = useState<AdminState>()
  const [edit, setEdit] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const token = useRef(0)
  const locked = useRef(false)
  const inspecting = useRef(false)
  const send = useCallback<Send>(async command => {
    const action = command.action !== 'inspect'
    if (locked.current || (!action && inspecting.current)) {
      if (action) setError('Another change is in progress. Try again when it finishes.')
      return false
    }
    const serial = ++token.current
    if (action) { locked.current = true; setBusy(true); setError('') }
    else inspecting.current = true
    try {
      const next = await mobileAdmin(command)
      if (serial === token.current) update(next)
      return true
    } catch (e) {
      if (serial === token.current) setError(e instanceof Error ? e.message : 'Could not change mobile access.')
      return false
    } finally {
      if (action) { locked.current = false; setBusy(false) }
      else inspecting.current = false
    }
  }, [])
  useEffect(() => {
    void send({ action: 'inspect' })
    const timer = setInterval(() => void send({ action: 'inspect' }), 1000)
    return () => { clearInterval(timer); token.current++ }
  }, [send])
  return <div className="md-mobile">
    {error && <p role="alert" className="md-mobile-warn">{error}</p>}
    {state ? <MobileSettings state={state} busy={busy} send={send} edit={edit} setEdit={setEdit}/> : <Spinner />}
  </div>
}

export function MobileSettings({ state, busy, send, edit, setEdit }: {
  state: AdminState; busy: boolean; send: Send; edit: string; setEdit: (id: string) => void
}) {
  const [consent, setConsent] = useState(false)
  const device = state.devices.find(d => d.id === edit)
  const offer = state.invitation
  const power = state.power
  const expires = state.certificateExpires
  const renewing = expires != null && expires - Date.now() <= 30 * 86_400_000
  const refresh = () => { setConsent(true); void send({ action: 'probe' }) }
  if (device || state.pending) return <Permissions key={device?.id ?? state.pending?.id} device={device}
    state={state} busy={busy} send={send} close={() => setEdit('')} />
  return (
    <>
      <SettingGroup title="Adar Mobile" description="Keep Adar open and your Mac awake. You can close the window and lock the screen. Quitting with ⌘Q disconnects every device.">
        <SettingRow label="Remote access" description={state.running ? state.host : state.enabled ? 'Waiting for Tailscale' : 'Requires Tailscale on both devices.'}>
          <Switch label="Remote access" checked={state.enabled} disabled={busy} onChange={v => {
            if (v) refresh()
            else { setConsent(false); void send({ action: 'disable' }) }
          }} />
        </SettingRow>
        {busy && <Spinner />}
        {state.problem && <div role="status" className="md-mobile-warn">{state.problem}</div>}
        {((consent && !state.enabled) || (state.enabled && state.problem)) && !busy &&
          <div className="md-mobile-notice">
            <ShieldAlert size={18} />
            <div>
              <b>Private access via Tailscale</b>
              <p>Connect both devices to your tailnet. Adar listens only on this Mac’s private Tailscale IP. Allow incoming connections in Tailscale.</p>
              <p>Each linked device checks a local certificate from this Mac. The QR code includes its fingerprint. No domain or public certificate is needed.</p>
              {state.host && <code>{new URL(state.host).hostname}</code>}
              <div className="md-mobile-actions">
                <Button disabled={busy} size="sm" onClick={() => void api.openExternal('https://tailscale.com/download')}>Setup</Button>
                {!state.enabled && <Button disabled={busy} variant="ghost" size="sm" onClick={() => setConsent(false)}>Cancel</Button>}
                {state.host && !state.enabled && !state.problem && !state.identityProblem
                  ? <Button disabled={busy} size="sm" variant="primary" onClick={() => void send({ action: 'enable', consent: state.host! })}>Allow and enable</Button>
                  : <Button disabled={busy} size="sm" icon={<RefreshCw size={14} />} onClick={refresh}>Try again</Button>}
              </div>
            </div>
          </div>}
        {(state.identityProblem || renewing) && <SettingRow label="Mac identity" description={
          (renewing ? 'Certificate expires on ' + new Date(expires).toLocaleDateString() + '. ' : '') +
          'Resetting revokes every linked device. You will need to scan a new code.'
        }>
          <Button disabled={busy} size="sm" onClick={async ()=>{
            if (await confirm({title:'Reset the mobile identity of this Mac?',message:'All devices will lose access. Link them again to trust the new certificate.',danger:true,startOnCancel:true,confirmLabel:'Reset and revoke'})) {
              await send({action:'resetIdentity'})
              setConsent(true)
            }
          }}>Reset identity</Button>
        </SettingRow>}
        {state.running && (state.confirming ?
          <SettingRow label={'Waiting for ' + state.confirming.name} description={'Access starts when the device confirms. ' + remaining(state.confirming.expires) + ' left.'}>
            <Button disabled={busy} variant="ghost" size="sm" onClick={() => void send({ action: 'cancel' })}>Cancel</Button>
          </SettingRow> : offer ?
          <div className="md-mobile-notice md-mobile-pair">
            <QRCodeSVG value={JSON.stringify(offer.data)} size={212} marginSize={4} title="One-time pairing code" />
            <div className="md-mobile-invite">
              <b>Scan in Adar Mobile</b>
              <p>Or enter these three fields manually.</p>
              <dl className="md-mobile-fields">
                <dt>Tailscale IP</dt>
                <dd><code>{new URL(offer.data.url).hostname}</code></dd>
                <dt>Security fingerprint</dt>
                <dd><code>{offer.data.pin.slice(0, PIN_PREFIX).toUpperCase().match(/.{4}/g)?.join(' ')}</code></dd>
                <dt>One-time code</dt>
                <dd className="md-mobile-code"><code>{formatCode(offer.code)}</code></dd>
              </dl>
              <Button disabled={busy} variant="ghost" size="sm" onClick={() => void send({ action: 'cancel' })}>Cancel · {remaining(offer.expires)}</Button>
            </div>
          </div> :
          <SettingRow label="Link a device" description="Compare the codes and choose what to share.">
            <Button disabled={busy} variant="primary" icon={<MonitorSmartphone size={16} />} onClick={() => void send({ action: 'invite' })}>Show QR code</Button>
          </SettingRow>)}
      </SettingGroup>
      {state.controllers.length > 0 && <SettingGroup title="Remote keyboards" description="Typing on this Mac also takes back control.">
        {state.controllers.map(c => <SettingRow key={c.id} label={c.title} description={c.name}>
          <Button disabled={busy} size="sm" onClick={() => void send({ action: 'release', id: c.id })}>Take back control</Button>
        </SettingRow>)}
      </SettingGroup>}
      <SettingGroup title="Linked devices" description={!state.devices.length ? 'No devices linked yet.' : 'Revoking access disconnects the device and invalidates its key.'}>
        {state.devices.map(d => (
          <SettingRow key={d.id} label={d.name} description={`${d.online ? 'Connected' : 'Last seen ' + new Date(d.lastSeen).toLocaleString()} · ${d.access.length} shared ${d.access.length === 1 ? 'folder' : 'folders'}`}>
            <Button disabled={busy} size="sm" onClick={() => setEdit(d.id)}>Access</Button>
            <Button disabled={busy} size="sm" onClick={async () => {
              if (await confirm({ title: 'Revoke access for ' + d.name + '?', message: 'This device will need to be linked again.', confirmLabel: 'Revoke', danger: true })) await send({ action: 'revoke', device: d.id })
            }}>Revoke</Button>
          </SettingRow>
        ))}
      </SettingGroup>
      <SettingGroup title="Claude Code" description="For new Claude Code sessions started with the Adar launcher. The device needs Direct agents, Terminal output and Control terminals for the folder.">
        <SettingRow label="Answer live requests" description="Send exact tool arguments and working directory to eligible devices. Closed requests and ordinary terminal output have no approval controls.">
          <Switch label="Answer live requests" checked={state.claudeRequests} disabled={busy} onChange={async enabled=>{
            if (enabled && !await confirm({title:'Let linked devices answer Claude Code?',startOnCancel:true,danger:true,confirmLabel:'Allow requests',
              message:'Tool arguments may contain secrets. A single approval can run a command as you, including outside the shared folder. Only the first live response can be sent.'})) return
            await send({action:'claudeRequests',enabled})
          }}/>
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Power" description="The display can turn off. Closing the lid or choosing Sleep can disconnect devices.">
        <SettingRow label="Prevent idle sleep while sharing" description={power.preventingSleep
          ? power.onBattery ? 'Keeping the Mac awake on battery. This uses more power.' : 'Keeping the Mac awake on power.'
          : power.onBattery && power.acOnly ? 'On battery. The Mac can sleep.' : 'The Mac can sleep.'}>
          <Switch label="Prevent idle sleep" checked={power.awake} disabled={busy} onChange={awake => void send({ action: 'power', awake, acOnly: power.acOnly })} />
        </SettingRow>
        <SettingRow label="Only on power adapter">
          <Switch label="Only on power adapter" checked={power.acOnly} disabled={busy || !power.awake} onChange={acOnly => void send({ action: 'power', acOnly, awake: power.awake })} />
        </SettingRow>
      </SettingGroup>
    </>
  )
}
