import { useCallback, useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { MonitorSmartphone, RefreshCw, ShieldAlert } from 'lucide-react'
import { api, mobileAdmin } from '@renderer/api/client'
import { Button, Spinner } from '@renderer/components/common/Button'
import { confirm } from '@renderer/components/common/dialogs'
import { PIN_PREFIX, type AdminState } from '@shared/mobile'
import { SettingGroup, SettingRow, Switch } from './controls'
import { MobilePermissions, formatCode, remaining, type Send } from './MobilePermissions'
import './mobile.css'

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
  if (device || state.pending) return <MobilePermissions key={device?.id ?? state.pending?.id} device={device}
    state={state} busy={busy} send={send} close={() => setEdit('')} />
  return (
    <>
      <SettingGroup title="Adar Mobile" description="Keep Adar open and your Mac awake. You can close the window and lock the screen. Quitting with ⌘Q disconnects every device.">
        <SettingRow label="Remote access" description={state.running ? state.host : state.enabled ? state.problem ? 'Not available right now' : 'Starting…' : 'Requires Tailscale on both devices.'}>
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
