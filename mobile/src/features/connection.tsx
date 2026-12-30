import { checkRemote } from '../connection/receipts'
import { useState } from 'react'
import { Alert, Platform, View } from 'react-native'
import { router } from 'expo-router'
import * as LocalAuthentication from 'expo-local-authentication'
import {
  Activity, Battery, Bell, BellOff, Check, ChevronRight, CircleAlert, Clock, Eye, FolderGit2, GitBranch, Info,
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
import { accessCount, accessHelp } from '../connection/permissions'
import { GrantList } from './pairing'
import { projectLabel } from './projects'
import { shortProject } from './projectModel'
import { Since } from './since'
import type { InboxData } from './inbox'

export function Connection({ data }: { data: Snapshot }) {
  const reason = useLink(s => s.reason), online = useOnline()
  const t = useTheme()
  const { power } = data
  const [picked, set] = useHeld<string | undefined>('connection',data.projects[0]?.id)
  async function leave(remove: boolean) {
    const pending=useLink.getState().jobs.filter(unsettled).length
    if (!await confirm((remove ? 'Olvidar ' : 'Desconectar de ') + data.mac, (remove
      ? forgetWarning(pending)+'El dispositivo borrará el vínculo local. Para revocarlo también en el Mac, usa Settings → Mobile. '
      : 'Podrás volver a conectar sin otro QR. ') + 'Las sesiones del Mac seguirán abiertas. Las ediciones y los borradores del móvil sin guardar se perderán.',
      remove ? 'Olvidar equipo' : 'Desconectar', remove)) return
    if (useLink.getState().identity?.id!==data.deviceId) return
    try { await disconnect(remove) }
    catch {
      Alert.alert('Se cerró la conexión',remove?
        'No se pudo confirmar el borrado del vínculo. Vuelve a intentarlo en Tus equipos. Puedes revocarlo en el Mac, en Settings → Mobile.':
        'No se pudo guardar la preferencia del último equipo. Comprueba el almacenamiento del dispositivo.')
    }
    router.replace({pathname:'/',params:{picker:'1'}})
  }
  return <>
    <Title title={data.mac} subtitle={data.device} end={<IconButton icon={RefreshCw} label="Comprobar conexión" onPress={online ? sync : reconnect} />} />
    <Scroll style={[inset,{ gap:8,paddingTop:10 }]}>
      <View style={[row,{ minHeight:38 }]}>
        <Hint style={fill}>Conexión</Hint><Label medium size={15} color={online ? t.good : t.warn}>{online ? 'En línea, por Tailscale' : 'Sin conexión'}</Label>
      </View>
      {!online && <Card>
        <Row title={reason ?? 'Comprobando la conexión con el Mac…'}
          note="Comprueba la red y Tailscale en ambos dispositivos. El Mac debe estar despierto, con Adar abierto y Mobile activado. No se repetirán tus acciones." />
        <Button onPress={reconnect}>Reconectar</Button>
      </Card>}
      <Line />
      <View style={[row,{ minHeight:38 }]}><Hint style={fill}>Última lectura</Hint><Label size={15}>{new Date(data.at).toLocaleTimeString('es')}</Label></View>
      <Card><Row icon={power.onBattery ? Battery : Plug} color={power.preventingSleep ? t.good : t.warn}
        title={power.preventingSleep ? 'El Mac sigue despierto' : power.onBattery ? 'Con batería · puede entrar en reposo' : 'Con corriente · puede entrar en reposo'}
        note={(power.awake && power.acOnly ? 'Evita el reposo solo con corriente. ' : '') +
          'Cerrar la tapa o elegir Reposo puede interrumpir el acceso. Con ⌘Q se desconecta.'} /></Card>
      <Card>
        <Row icon={Bell} title="Desde tu última visita" onPress={() => show({kind:'activity'})} />
        <Line /><Row icon={Activity} title="Operaciones y resultados" onPress={() => show({kind:'activityResult'})} />
        <Line /><Row icon={Cog} title="Ajustes de este dispositivo" onPress={() => show({kind:'settings'})} />
      </Card>
      <Hint medium style={{ marginTop:14 }}>Compartido con {data.device}</Hint>
      {data.projects.map(p => <View key={p.id}>
        <Row icon={FolderGit2} title={p.name} note={p.group} onPress={() => set(picked === p.id ? undefined : p.id)}
          expanded={picked === p.id} end={<Tag>{accessCount(p)}</Tag>} style={{ borderRadius:12,backgroundColor:picked === p.id ? t.selected : undefined }} />
        {picked === p.id && <View style={{ padding: 8 }}><GrantList project={p} /></View>}
      </View>)}
      <Hint>Los permisos se cambian en el Mac, en Settings → Mobile → Access. Mantén Tailscale y Adar abiertos allí.</Hint>
    </Scroll>
    <Dock><Button style={fill} variant="danger" onPress={() => leave(true)}>Olvidar equipo</Button><Button style={fill} onPress={() => leave(false)}>Desconectar</Button></Dock>
  </>
}

function Stepper({ name, field, min, max, step = 1 }: {
  name:string;field: 'scale'|'code'|'font'|'lanes'; min:number;max:number;step?:number
}) {
  const t = useTheme()
  const value = usePreferences(s => s[field])
  const update = (add: number) => prefer({ [field]: Math.max(min,Math.min(max,Number((value + add).toFixed(2)))) })
  return <Row title={name} end={<View style={[row,{ gap:2 }]}>
    <IconButton icon={Minus} label={'Reducir ' + name} disabled={value <= min} onPress={() => update(-step)} />
    <Label mono size={14} color={t.accent}>{field === 'scale' ? Math.round(value * 100) + '%' : value}</Label>
    <IconButton icon={Plus} label={'Aumentar ' + name} disabled={value >= max} onPress={() => update(step)} />
  </View>} />
}
export function Settings({ data }: { data: Snapshot }) {
  const s = usePreferences()
  const muted=data.projects.filter(p=>s.muted.includes(p.id))
  async function silence() {
    const id=await choose('Proyectos silenciados',data.projects.map(p=>({
      label:p.name,note:[p.group,p.location,p.branch].filter(Boolean).join(' · '),
      checked:s.muted.includes(p.id),value:p.id
    })),'Toca un proyecto para silenciarlo o reactivar sus avisos. Seguirá apareciendo en las listas.')
    if (!id || useLink.getState().identity?.id!==data.deviceId) return
    const list=usePreferences.getState().muted
    await prefer({muted:list.includes(id)?list.filter(v=>v!==id):[...list,id]})
  }
  async function lock(value: boolean) {
    const before=useLink.getState().identity
    try {
      const result = await LocalAuthentication.authenticateAsync({ promptMessage:'Confirmar el bloqueo de Adar',cancelLabel:'Cancelar' })
      if (useLink.getState().identity!==before) return
      if (result.success) await setLocalLock(value)
      else notify('Comprueba el código o la biometría del dispositivo.')
    } catch { notify('El bloqueo local no está disponible en este dispositivo.') }
  }
  return <>
    <Title title="Ajustes" subtitle="Solo en este dispositivo" />
    <Scroll id="preferences">
      <Section title="Tema" />
      <View style={inset}><Options value={s.theme} values={[['system','Sistema'],['dark','Noche'],['light','Día']]} onChange={theme => prefer({ theme })} /></View>
      <Section title="Lectura" />
      <Stepper name="Tamaño del texto" field="scale" min={.9} max={1.6} step={.1} />
      <Stepper name="Código" field="code" min={9} max={26} />
      <Stepper name="Carriles del grafo" field="lanes" min={2} max={20} />
      <Toggle title="Ajustar líneas" value={s.wrap} change={wrap => prefer({ wrap })} />
      <Toggle title="Diff en paralelo" note="Cuando haya espacio" value={s.side} change={side => prefer({ side })} />
      <Toggle title="Dos listas en Cambios" value={s.twoLists} change={twoLists => prefer({ twoLists })} />
      <Toggle title="Paneles adaptables" note="Ver varias vistas al ampliar la ventana" value={s.autoSplit} change={autoSplit => prefer({ autoSplit })} />
      <Section title="Terminal" />
      <View style={inset}><Options value={s.family} values={[['geist','Geist Mono'],['system','Fuente del sistema']]} onChange={family=>prefer({family})}/></View>
      <Stepper name="Tamaño de terminal" field="font" min={8} max={24} />
      <Hint medium style={[inset,{paddingBottom:8}]}>Cursor</Hint>
      <View style={inset}><Options value={s.cursor} values={[['block','Bloque'],['bar','Barra'],['underline','Línea']]} onChange={cursor => prefer({ cursor })} /></View>
      <Toggle title="Usar Alt como Meta" note="Con teclado físico en la terminal" value={s.alt} change={alt=>prefer({alt})}/>
      <Section title="Avisos dentro de Adar"/>
      <Toggle title="Avisos en Adar" note="Solo con la app visible y conectada" value={s.notices} change={notices => prefer({ notices })} />
      {s.notices && <>
        <Toggle title="Un agente te necesita" value={s.alerts.needs} change={needs=>prefer({alerts:{...s.alerts,needs}})}/>
        <Toggle title="Un agente ha terminado" value={s.alerts.finished} change={finished=>prefer({alerts:{...s.alerts,finished}})}/>
        <Toggle title="Cambia una revisión que sigues" value={s.alerts.reviews} change={reviews=>prefer({alerts:{...s.alerts,reviews}})}/>
        <Row title="Proyectos silenciados" note={muted.length ? muted.map(shortProject).join(' · ') : 'Ninguno'}
          onPress={silence} icon={BellOff} lines={2}/>
      </>}
      <Section title="Privacidad"/>
      <Toggle title="Bloqueo local" note="Pedir identificación al volver" value={s.lock} change={lock} />
      <Section title="Teclado físico" />
      <Toggle title="Atajos" value={s.shortcuts} change={shortcuts => prefer({ shortcuts })} />
      {s.shortcuts && <Hint style={inset}>{Platform.OS==='ios'?
        '⌘P abre la paleta. ⌥⌘1–4 abre Terminal, Grafo, Archivos o Agentes. ⇧⌘J va al siguiente agente que espera. ⌘F busca en la vista, ⌘D divide la terminal y ⌘. activa la concentración. F6 o ⌘] cambia de panel.':
        'Ctrl+P abre la paleta. Alt+1–4 abre Terminal, Grafo, Archivos o Agentes. Ctrl+Mayús+J va al siguiente agente que espera. Ctrl+F busca, Ctrl+Mayús+D divide la terminal y Ctrl+. activa la concentración. F6 cambia de panel. Mientras escribes en una terminal, Ctrl es de la terminal.'}</Hint>}
      <Section title="Mac conectado" />
      <Row icon={Laptop} title={data.mac} note="Permisos y conexión" onPress={() => show({kind:'connection'})} />
      <Hint style={inset}>Gestiona lanzadores, integraciones, cuentas, confianza, comando adar y actualizaciones en el Mac.</Hint>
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
    const name=(await ask('Nombre de Git','Solo en este repositorio',w.identity.name,{
      validate:value=>localGitName.safeParse(value).success ? undefined : 'Usa un nombre de hasta 200 caracteres sin < ni >.'
    }))?.trim()
    if (!name || !live()) return
    const email=(await ask('Correo de Git','Correo para los commits',w.identity.email,{
      keyboard:'email-address',validate:value=>action.safeParse({kind:'identity',name,email:value.trim()}).success ? undefined : 'Revisa la dirección de correo.'
    }))?.trim()
    if (!email || !live() || !await confirm('Cambiar identidad local',projectLabel(p) + '\n' + name + ' <' + email + '>','Guardar en el Mac') || !live()) return
    const result=await run(p.id,{kind:'identity',name,email},w.stamp)
    if (live()) notify(result.message)
  }
  return <>
    <Title title="Ajustes del proyecto" subtitle={projectLabel(p)} />
    <Scroll>
      <Toggle title="Avisos en este dispositivo" value={!muted.includes(p.id)} change={enabled => prefer({
        muted:enabled ? muted.filter(id => id !== p.id) : [...muted,p.id]
      })} />
      <Row icon={FolderGit2} title="Organizar y cambiar alias" onPress={() => show({ kind:'organize' },p.id)} />
      {!p.plain && <>
        <Section title="En este repositorio del Mac" />
        <Row icon={GitBranch} title="Identidad de Git" note={w ? [w.identity.name,w.identity.email,{none:'Sin configurar',local:'Solo este repositorio',system:'Sistema',global:'Global del Mac'}[w.identity.scope]].filter(Boolean).join(' · ') : 'Sin identidad disponible'} onPress={identity} disabled={!w || !editable || !online} />
        {!editable && <Hint style={inset}>{accessHelp(['git'],p)}</Hint>}
        <Row title="Ramas y reglas de limpieza" onPress={() => show({kind:'refs'},p.id)} />
        <Row title="Remotos y seguimiento" onPress={() => show({kind:'refs',section:'remotes'},p.id)} />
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
  const { status, message } = result ?? { status:'running',message:'Esperando al Mac…' }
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
      const choice = await choose('Sigue sin confirmar',[
        { label: 'Mantener pendiente',value:'later' },
        { label: 'He comprobado que se completó',value:'done' },
        ...(job.kind==='review' ? [{label:'Se publicó una parte. Ya la he revisado',value:'partial'}] : []),
        { label: 'He comprobado que no se ejecutó',value:'none' }
      ], (evidence?.code==='PUSH_MANUAL'?evidence.message+'\n':'')+'Revisa el estado real en el Mac o en el proveedor. En una publicación parcial, comprueba cada elemento por separado. No se reenviará nada.')
      if (choice && choice !== 'later') await resolveChecked(job,choice === 'done' ? 'done' : choice === 'partial' ? 'partial' : 'none')
    } finally { checking(false) }
  }
  return <Card style={{ marginVertical:6 }}>
    <Row title={jobName(job) + (p ? ' · ' + [p.group,p.name].filter(Boolean).join(' / ') : '')} note={new Date(job.at).toLocaleString('es')} icon={done ? Check : unknown ? CircleAlert : Activity}
      color={superseded?t.dim:done ? t.good : unknown || status==='paused' ? t.warn : status === 'failed' ? t.bad : t.info} />
    <Label style={inset} size={15}>{superseded?'Este intento no se confirmó. El mismo commit se publicó después en ese destino.':job.stopping && status==='running'?'Cancelación solicitada. Esperando a Git.':message}</Label>
    {job.kind==='submodules' && result?.modules?.map(m=>
      <Hint key={m.path} mono selectable style={inset}>{m.path+' · '+m.message}</Hint>)}
    {job.kind==='submodules' && result?.path && !result.modules && <Hint mono selectable style={inset}>{result.path}</Hint>}
    {result?.sha && <Hint mono selectable style={inset}>{result.sha}</Hint>}
    <View style={[row,inset,{ marginVertical:9,flexWrap:'wrap' }]}>
      {(unknown || status === 'running') && <Button small busy={busy} disabled={!online} onPress={verify}>Comprobar resultado</Button>}
      {p && job.kind==='submodules' && status==='failed' && <Button small onPress={()=>show({kind:'refs',section:'modules'},p.id)}>Revisar submódulos</Button>}
      {p && status==='paused' && <Button small onPress={()=>selectProject(p.id,'changes')}>Revisar el paso</Button>}
      {p && canCancel && <StopButton small job={job} p={p}/>}
      {p && done && !!result?.sha && <Button small onPress={() => show({kind:'commit',sha:result.sha!},p.id)}>Ver commit</Button>}
      {p && !superseded && job.kind==='push' && result?.code==='PUSH_MISSING' && !!result.sha &&
        <Button small onPress={()=>show({kind:'sync',mode:'push',source:result.sha!},p.id)}>Revisar push</Button>}
      {p && job.kind==='push' && result?.code==='PUSH_HISTORY' && p.grants.includes('git') &&
        <Button small onPress={()=>show({kind:'sync',mode:'fetch'},p.id)}>Revisar fetch</Button>}
      {p && done && !!result?.number && <Button small onPress={() => show({kind:'review',number:result.number!},p.id)}>Ver revisión</Button>}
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
    <Title title={results ? 'Operaciones y resultados' : 'Desde tu última visita'}
      subtitle={lastVisit && !results ? new Date(lastVisit).toLocaleString('es')+' · '+data.mac : data.mac}
      end={<IconButton icon={RefreshCw} label="Actualizar" onPress={refresh} />} />
    <Scroll id={results?receipt??'operations':'since'} style={[results && inset,{paddingTop:results?14:0}]}>
      {!results && <Since data={data} inbox={inbox}/>}
      {results && jobs.map(job => {
        const p = data.projects.find(p => p.id === job.project)
        return <Receipt key={job.id} job={job} p={p} superseded={publishedLater(job,visible)}/>
      })}
      {results && !jobs.length && <Hint>{receipt?'Este resultado ya no está disponible. Verifica el estado en el Mac antes de repetir la acción.':'Los resultados de tus operaciones aparecerán aquí.'}</Hint>}
    </Scroll>
  </>
}
