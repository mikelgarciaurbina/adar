import { checkRemote } from '../connection/receipts'
import { useState } from 'react'
import { Alert, Linking, Platform, View } from 'react-native'
import { router } from 'expo-router'
import * as LocalAuthentication from 'expo-local-authentication'
import {
  Activity, Battery, Bell, BellOff, Check, ChevronRight, CircleAlert, Clock, ExternalLink, Eye, FolderGit2, GitBranch, Info,
  Keyboard, Laptop, LockKeyhole, Minus, Plug, Plus, RefreshCw, Settings as Cog, Shield, Smartphone, X
} from '../components/icons'
import { action, localGitName, type Project, type Snapshot } from '@adar/mobile-protocol'
import { Banner, Button, Card, Dock, Empty, Hint, IconButton, Label, Line, Options, Row, Scroll, Section,
  Tag, Toggle, Title, age, fill, inset, row } from '../components/ui'
import { ask, choose, confirm } from '../components/dialogs'
import {
  check, currentSession, disconnect, invalidate, notify, permitted, reconnect, resolveChecked, run, sync, useLink, useOnline, useRead, type Job
} from '../connection/session'
import { StopButton } from './progress'
import { forgetWarning, jobName, publishedLater, unsettled, visibleJobs } from '../connection/receipts'
import { pop, selectProject, show, useHeld, useNavigation } from '../stores/navigation'
import { prefer, setLocalLock, usePreferences } from '../stores/preferences'
import { useTheme } from '../theme'
import { PRIVACY } from '../links'
import { accessCount, accessHelp } from '../connection/permissions'
import { GrantList } from './pairing'
import { projectLabel } from './projects'
import { shortProject } from './projectModel'
import { Since } from './since'
import type { InboxData } from './inbox'
import { LOCALE } from '../components/dates'

export function Connection({ data }: { data: Snapshot }) {
  const reason = useLink(s => s.reason), online = useOnline()
  const t = useTheme()
  const { power } = data
  const [picked, set] = useHeld<string | undefined>('connection',data.projects[0]?.id)
  async function leave(remove: boolean) {
    const pending=useLink.getState().jobs.filter(unsettled).length
    if (!await confirm((remove ? 'Forget ' : 'Disconnect from ') + data.mac, (remove
      ? forgetWarning(pending)+'This device will delete its link. To revoke it on the Mac too, use Settings → Mobile. '
      : 'You can connect again without another QR code. ') + 'Sessions on the Mac stay open. Unsaved edits and drafts on this device will be lost.',
      remove ? 'Forget Mac' : 'Disconnect', remove)) return
    if (useLink.getState().identity?.id!==data.deviceId) return
    try { await disconnect(remove) }
    catch {
      Alert.alert('The connection was closed',remove?
        'Could not confirm that the link was deleted. Try again in Your Macs. You can revoke it on the Mac, in Settings → Mobile.':
        'Could not save which Mac you used last. Check your device’s storage.')
    }
    router.replace({pathname:'/',params:{picker:'1'}})
  }
  return <>
    <Title title={data.mac} subtitle={data.device} end={<IconButton icon={RefreshCw} label="Check connection" onPress={online ? sync : reconnect} />} />
    <Scroll style={[inset,{ gap:8,paddingTop:10 }]}>
      <View style={[row,{ minHeight:38 }]}>
        <Hint style={fill}>Connection</Hint><Label medium size={15} color={online ? t.good : t.warn}>{online ? 'Online, over Tailscale' : 'Offline'}</Label>
      </View>
      {!online && <Card>
        <Row title={reason ?? 'Checking the connection to the Mac…'}
          note="Check the network and Tailscale on both devices. The Mac must be awake, with Adar open and Mobile turned on. Your actions will not be repeated." />
        <Button onPress={reconnect}>Reconnect</Button>
      </Card>}
      <Line />
      <View style={[row,{ minHeight:38 }]}><Hint style={fill}>Last reading</Hint><Label size={15}>{new Date(data.at).toLocaleTimeString(LOCALE)}</Label></View>
      <Card><Row icon={power.onBattery ? Battery : Plug} color={power.preventingSleep ? t.good : t.warn}
        title={power.preventingSleep ? 'The Mac stays awake' : power.onBattery ? 'On battery · it can sleep' : 'On power · it can sleep'}
        note={(power.awake && power.acOnly ? 'Prevents idle sleep only on power. ' : '') +
          'Closing the lid or choosing Sleep can interrupt access. Quitting with ⌘Q disconnects.'} /></Card>
      <Card>
        <Row icon={Bell} title="Since your last visit" onPress={() => show({kind:'activity'})} />
        <Line /><Row icon={Activity} title="Operations and results" onPress={() => show({kind:'activityResult'})} />
        <Line /><Row icon={Cog} title="Settings for this device" onPress={() => show({kind:'settings'})} />
      </Card>
      <Hint medium style={{ marginTop:14 }}>Shared with {data.device}</Hint>
      {data.projects.map(p => <View key={p.id}>
        <Row icon={FolderGit2} title={p.name} note={p.group} onPress={() => set(picked === p.id ? undefined : p.id)}
          expanded={picked === p.id} end={<Tag>{accessCount(p)}</Tag>} style={{ borderRadius:12,backgroundColor:picked === p.id ? t.selected : undefined }} />
        {picked === p.id && <View style={{ padding: 8 }}><GrantList project={p} /></View>}
      </View>)}
      <Hint>Permissions are changed on the Mac, in Settings → Mobile → Access. Keep Tailscale and Adar open there.</Hint>
    </Scroll>
    <Dock><Button style={fill} variant="danger" onPress={() => leave(true)}>Forget Mac</Button><Button style={fill} onPress={() => leave(false)}>Disconnect</Button></Dock>
  </>
}

function Stepper({ name, field, min, max, step = 1 }: {
  name:string;field: 'scale'|'code'|'font'|'lanes'; min:number;max:number;step?:number
}) {
  const t = useTheme()
  const value = usePreferences(s => s[field])
  const update = (add: number) => prefer({ [field]: Math.max(min,Math.min(max,Number((value + add).toFixed(2)))) })
  return <Row title={name} end={<View style={[row,{ gap:2 }]}>
    <IconButton icon={Minus} label={'Decrease ' + name} disabled={value <= min} onPress={() => update(-step)} />
    <Label mono size={14} color={t.accent}>{field === 'scale' ? Math.round(value * 100) + '%' : value}</Label>
    <IconButton icon={Plus} label={'Increase ' + name} disabled={value >= max} onPress={() => update(step)} />
  </View>} />
}
export function Settings({ data }: { data: Snapshot }) {
  const t = useTheme()
  const s = usePreferences()
  const muted=data.projects.filter(p=>s.muted.includes(p.id))
  async function silence() {
    const id=await choose('Muted projects',data.projects.map(p=>({
      label:p.name,note:[p.group,p.location,p.branch].filter(Boolean).join(' · '),
      checked:s.muted.includes(p.id),value:p.id
    })),'Tap a project to mute it or turn its alerts back on. It stays in the lists.')
    if (!id || useLink.getState().identity?.id!==data.deviceId) return
    const list=usePreferences.getState().muted
    await prefer({muted:list.includes(id)?list.filter(v=>v!==id):[...list,id]})
  }
  async function lock(value: boolean) {
    const before=useLink.getState().identity
    try {
      const result = await LocalAuthentication.authenticateAsync({ promptMessage:'Confirm Adar’s lock',cancelLabel:'Cancel' })
      if (useLink.getState().identity!==before) return
      if (result.success) await setLocalLock(value)
      else notify('Check your device’s passcode or biometrics.')
    } catch { notify('The local lock is not available on this device.') }
  }
  return <>
    <Title title="Settings" subtitle="On this device only" />
    <Scroll id="preferences">
      <Section title="Theme" />
      <View style={inset}><Options value={s.theme} values={[['system','System'],['dark','Dark'],['light','Light']]} onChange={theme => prefer({ theme })} /></View>
      <Section title="Reading" />
      <Stepper name="Text size" field="scale" min={.9} max={1.6} step={.1} />
      <Stepper name="Code" field="code" min={9} max={26} />
      <Stepper name="Graph lanes" field="lanes" min={2} max={20} />
      <Toggle title="Wrap lines" value={s.wrap} change={wrap => prefer({ wrap })} />
      <Toggle title="Side-by-side diff" note="When there is room" value={s.side} change={side => prefer({ side })} />
      <Toggle title="Two lists in Changes" value={s.twoLists} change={twoLists => prefer({ twoLists })} />
      <Toggle title="Adaptive panels" note="Show several views when the window gets larger" value={s.autoSplit} change={autoSplit => prefer({ autoSplit })} />
      <Section title="Terminal" />
      <View style={inset}><Options value={s.family} values={[['geist','Geist Mono'],['system','System font']]} onChange={family=>prefer({family})}/></View>
      <Stepper name="Terminal size" field="font" min={8} max={24} />
      <Hint medium style={[inset,{paddingBottom:8}]}>Cursor</Hint>
      <View style={inset}><Options value={s.cursor} values={[['block','Block'],['bar','Bar'],['underline','Line']]} onChange={cursor => prefer({ cursor })} /></View>
      <Toggle title="Use Alt as Meta" note="With a hardware keyboard in the terminal" value={s.alt} change={alt=>prefer({alt})}/>
      <Section title="Alerts inside Adar"/>
      <Toggle title="Alerts in Adar" note="Only while the app is visible and connected" value={s.notices} change={notices => prefer({ notices })} />
      {s.notices && <>
        <Toggle title="An agent needs you" value={s.alerts.needs} change={needs=>prefer({alerts:{...s.alerts,needs}})}/>
        <Toggle title="An agent has finished" value={s.alerts.finished} change={finished=>prefer({alerts:{...s.alerts,finished}})}/>
        <Toggle title="A pull request you follow changes" value={s.alerts.reviews} change={reviews=>prefer({alerts:{...s.alerts,reviews}})}/>
        <Row title="Muted projects" note={muted.length ? muted.map(shortProject).join(' · ') : 'None'}
          onPress={silence} icon={BellOff} lines={2}/>
      </>}
      <Section title="Privacy"/>
      <Toggle title="Local lock" note="Ask who you are when you come back" value={s.lock} change={lock} />
      <Row icon={Shield} title="Privacy policy" note="What this app handles and where it goes" onPress={() => Linking.openURL(PRIVACY)}
        end={<ExternalLink color={t.dim} size={18} />} />
      <Section title="Hardware keyboard" />
      <Toggle title="Shortcuts" value={s.shortcuts} change={shortcuts => prefer({ shortcuts })} />
      {s.shortcuts && <Hint style={inset}>{Platform.OS==='ios'?
        '⌘P opens the palette. ⌥⌘1–4 opens Terminal, Graph, Files or Agents. ⇧⌘J goes to the next agent waiting. ⌘F finds in the view, ⌘D splits the terminal and ⌘. turns on focus mode. F6 or ⌘] changes panel.':
        'Ctrl+P opens the palette. Alt+1–4 opens Terminal, Graph, Files or Agents. Ctrl+Shift+J goes to the next agent waiting. Ctrl+F finds, Ctrl+Shift+D splits the terminal and Ctrl+. turns on focus mode. F6 changes panel. While you type in a terminal, Ctrl belongs to the terminal.'}</Hint>}
      <Section title="Connected Mac" />
      <Row icon={Laptop} title={data.mac} note="Permissions and connection" onPress={() => show({kind:'connection'})} />
      <Hint style={inset}>Manage launchers, integrations, accounts, trust, the adar command and updates on the Mac.</Hint>
    </Scroll>
  </>
}

export function RepoSettings({ p }: { p: Project }) {
  const q = useRead(p.id,{ kind: 'workspace' },!p.plain)
  const w = q.data
  const muted = usePreferences(s => s.muted)
  const online=useOnline()
  const editable=permitted(p,'git')
  async function identity() {
    const device=useLink.getState().identity?.id
    if (!w || !editable || !device || !online) return
    const live=currentSession(device)
    const name=(await ask('Git name','Only in this repository',w.identity.name,{
      validate:value=>localGitName.safeParse(value).success ? undefined : 'Use a name of up to 200 characters, without < or >.'
    }))?.trim()
    if (!name || !live()) return
    const email=(await ask('Git email','Email for commits',w.identity.email,{
      keyboard:'email-address',validate:value=>action.safeParse({kind:'identity',name,email:value.trim()}).success ? undefined : 'Check the email address.'
    }))?.trim()
    if (!email || !live() || !await confirm('Change local identity',projectLabel(p) + '\n' + name + ' <' + email + '>','Save on the Mac') || !live()) return
    const result=await run(p.id,{kind:'identity',name,email},w.stamp)
    if (live()) notify(result.message)
  }
  return <>
    <Title title="Project settings" subtitle={projectLabel(p)} />
    <Scroll>
      <Toggle title="Alerts on this device" value={!muted.includes(p.id)} change={enabled => prefer({
        muted:enabled ? muted.filter(id => id !== p.id) : [...muted,p.id]
      })} />
      <Row icon={FolderGit2} title="Organize and change alias" onPress={() => show({ kind:'organize' },p.id)} />
      {!p.plain && <>
        <Section title="In this repository on the Mac" />
        <Row icon={GitBranch} title="Git identity" note={w ? [w.identity.name,w.identity.email,{none:'Not set',local:'This repository only',system:'System',global:'Global on the Mac'}[w.identity.scope]].filter(Boolean).join(' · ') : 'No identity available'} onPress={identity} disabled={!w || !editable || !online} />
        {!editable && <Hint style={inset}>{accessHelp(['git'],p)}</Hint>}
        <Row title="Branches and cleanup rules" onPress={() => show({kind:'refs'},p.id)} />
        <Row title="Remotes and tracking" onPress={() => show({kind:'refs',section:'remotes'},p.id)} />
      </>}
      <View style={[inset,{ paddingVertical:12 }]}><GrantList project={p} /></View>
    </Scroll>
  </>
}

function Receipt({ job, p, superseded }: { job: Job; p?: Project; superseded:boolean }) {
  const t = useTheme()
  const online = useOnline()
  const [busy, checking] = useState(false)
  const { result } = job
  const { status, message } = result ?? { status:'running',message:'Waiting for the Mac…' }
  const done = status === 'done'
  const unknown = status === 'unknown'
  const canCancel = status === 'running' && (job.kind === 'commit' || job.kind === 'clone' || job.kind==='submodules' && !job.module)
  async function verify() {
    if (!online || busy) return
    checking(true)
    try {
      if (checkRemote(job) && unknown) {
        const verified=await resolveChecked(job,'verifyPush')
        if (verified?.code!=='PUSH_MANUAL') return
      } else {
        const current = await check(job)
        if (current?.status !== 'unknown' || checkRemote(job)) return
      }
      const review = Object.entries(useNavigation.getState().attempts).find(([,a]) => a?.id === job.id)
      if (p && review?.[1]) {
        const [scope, attempt] = review
        show({kind:'submitReview',scope,number:attempt!.number,head:attempt!.head,base:attempt!.base,baseSha:attempt!.baseSha},p.id)
        return
      }
      const evidence=useLink.getState().jobs.find(j=>j.id===job.id)?.result
      const choice = await choose('Still unconfirmed',[
        { label: 'Keep pending',value:'later' },
        { label: 'I checked that it was completed',value:'done' },
        ...(job.kind==='review' ? [{label:'Part of it was published. I have already looked at it',value:'partial'}] : []),
        { label: 'I checked that it did not run',value:'none' }
      ], (evidence?.code==='PUSH_MANUAL'?evidence.message+'\n':'')+'Check the actual state on the Mac or on the service. If only part was published, check each item separately. Nothing will be sent again.')
      if (choice && choice !== 'later') await resolveChecked(job,choice === 'done' ? 'done' : choice === 'partial' ? 'partial' : 'none')
    } finally { checking(false) }
  }
  return <Card style={{ marginVertical:6 }}>
    <Row title={jobName(job) + (p ? ' · ' + [p.group,p.name].filter(Boolean).join(' / ') : '')} note={new Date(job.at).toLocaleString(LOCALE)} icon={done ? Check : unknown ? CircleAlert : Activity}
      color={superseded?t.dim:done ? t.good : unknown || status==='paused' ? t.warn : status === 'failed' ? t.bad : t.info} />
    <Label style={inset} size={15}>{superseded?'This attempt was not confirmed. The same commit was pushed to that destination later.':job.stopping && status==='running'?'Cancellation requested. Waiting for Git.':message}</Label>
    {job.kind==='submodules' && result?.modules?.map(m=>
      <Hint key={m.path} mono selectable style={inset}>{m.path+' · '+m.message}</Hint>)}
    {job.kind==='submodules' && result?.path && !result.modules && <Hint mono selectable style={inset}>{result.path}</Hint>}
    {result?.sha && <Hint mono selectable style={inset}>{result.sha}</Hint>}
    <View style={[row,inset,{ marginVertical:9,flexWrap:'wrap' }]}>
      {(unknown || status === 'running') && <Button small busy={busy} disabled={!online} onPress={verify}>Check result</Button>}
      {p && job.kind==='submodules' && status==='failed' && <Button small onPress={()=>show({kind:'refs',section:'modules'},p.id)}>Review submodules</Button>}
      {p && status==='paused' && <Button small onPress={()=>selectProject(p.id,'changes')}>Review the step</Button>}
      {p && canCancel && <StopButton small job={job} p={p}/>}
      {p && done && !!result?.sha && <Button small onPress={() => show({kind:'commit',sha:result.sha!},p.id)}>View commit</Button>}
      {p && !superseded && job.kind==='push' && result?.code==='PUSH_MISSING' && !!result.sha &&
        <Button small onPress={()=>show({kind:'sync',mode:'push',source:result.sha!},p.id)}>Review push</Button>}
      {p && job.kind==='push' && result?.code==='PUSH_HISTORY' && p.grants.includes('git') &&
        <Button small onPress={()=>show({kind:'sync',mode:'fetch'},p.id)}>Review fetch</Button>}
      {p && done && !!result?.number && <Button small onPress={() => show({kind:'review',number:result.number!},p.id)}>View review</Button>}
    </View>
  </Card>
}
export function ActivityView({ data, results, inbox, receipt }: { data: Snapshot; results?: boolean; inbox:InboxData; receipt?:string }) {
  const allJobs = useLink(s => s.jobs), lastVisit = useLink(s => s.lastVisit), initGrants = useLink(s => s.initGrants)
  const online = useOnline()
  const visible = visibleJobs(allJobs, data.projects, initGrants)
  const jobs = visible.filter(job=>!receipt||job.id===receipt)
  async function refresh() {
    if (!online) return reconnect()
    await sync()
    if (results) await Promise.all(jobs.filter(unsettled).map(check))
    else invalidate()
  }
  return <>
    <Title title={results ? 'Operations and results' : 'Since your last visit'}
      subtitle={lastVisit && !results ? new Date(lastVisit).toLocaleString(LOCALE)+' · '+data.mac : data.mac}
      end={<IconButton icon={RefreshCw} label="Update" onPress={refresh} />} />
    <Scroll id={results?receipt??'operations':'since'} style={[results && inset,{paddingTop:results?14:0}]}>
      {!results && <Since data={data} inbox={inbox}/>}
      {results && jobs.map(job => {
        const p = data.projects.find(p => p.id === job.project)
        return <Receipt key={job.id} job={job} p={p} superseded={publishedLater(job,visible)}/>
      })}
      {results && !jobs.length && <Hint>{receipt?'This result is no longer available. Check the state on the Mac before repeating the action.':'The results of your operations will show here.'}</Hint>}
    </Scroll>
  </>
}
