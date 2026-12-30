import { useEffect, useRef, useState } from 'react'
import { Alert, BackHandler, Linking, Platform, ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { PairingScanner } from './pairingScanner'
import Constants from 'expo-constants'
import { ArrowLeftRight, Check, CircleCheck, FolderGit2, Laptop, Lock, Plus, ScanLine, Smartphone, Trash2 } from '../components/icons'
import { grantOptions } from '../connection/permissions'
import { grantNames, invitation, manualUrl, PIN_PREFIX, type Project, type Snapshot } from '@adar/mobile-protocol'
import { beginPair, expired, message, probe, Problem, type Identity } from '../connection/transport'
import { manualFields } from '../connection/manual'
import { native } from '../connection/native'
import * as vault from '../connection/vault'
import { forgetWarning, savedJob } from '../connection/receipts'
import { useLink } from '../connection/session'
import { Button, Card, Dock, Empty, Hint, IconButton, Label, Line, Mark, Row, Section, TextBox, Title, center, fill, inset, row } from '../components/ui'
import { hue, useSize, useTheme } from '../theme'

export function Accounts({ list, set, reason }: { list: Identity[]; set: (l: Identity[]) => void; reason?: string }) {
  const t = useTheme()
  const { insets } = useSize()
  const [busy,working]=useState(false)
  const failure=()=>Alert.alert('No se pudo cambiar el vínculo','Desbloquea el dispositivo y comprueba el almacenamiento seguro.')
  async function remove(mac:Identity) {
    let warning=''
    try { warning=forgetWarning((await vault.load('receipts.'+mac.id,savedJob.array(),[],true)).length) }
    catch { warning='Puede haber operaciones sin confirmar. Revisa el Mac antes de repetirlas. ' }
    Alert.alert('¿Olvidar '+mac.mac+'?',warning+'Tendrás que vincularlo de nuevo. Para revocar el permiso también en el Mac, abre Settings → Mobile.',[
      {text:'Cancelar',style:'cancel'},
      {text:'Olvidar',style:'destructive',onPress:()=>{
        working(true)
        void vault.forget(mac.id).then(()=>set(list.filter(item=>item.id!==mac.id)),failure).finally(()=>working(false))
      }}
    ])
  }
  return <ScrollView contentContainerStyle={[inset, { paddingTop: insets.top + 32, paddingBottom: 42, gap: 18, maxWidth: 560, width: '100%', alignSelf: 'center' }]}>
    <Mark size={52} />
    <Label strong size={25}>Tus equipos</Label>
    {reason && <Label color={t.warn}>{reason}</Label>}
    {!!list.length && <Card>{list.map(mac => <View key={mac.id} style={row}>
      <Row style={fill} icon={Laptop} title={mac.mac} disabled={busy}
        note={mac.device+' · '+mac.url.replace('https://','')+(list.some(m=>m.id!==mac.id && m.url===mac.url)?' · '+mac.id.slice(0,6):'')}
        onPress={async () => {
          working(true)
          try { await vault.last(mac.id); router.replace('/mac/' + mac.id) }
          catch { working(false); failure() }
        }} />
      <IconButton label={'Olvidar ' + mac.mac} disabled={busy} icon={Trash2} onPress={()=>remove(mac)} />
    </View>)}</Card>}
    <Button disabled={busy} icon={Plus} variant="main" onPress={() => router.replace('/link')}>Vincular otro Mac</Button>
  </ScrollView>
}
export function GrantList({ project }: { project: Project }) {
  const t = useTheme()
  return <View style={{ gap: 6 }}>
    <Row style={{ paddingHorizontal: 0 }} icon={FolderGit2} color={hue(t, project.color)} title={project.name} note={[project.group, project.branch].filter(Boolean).join(' · ')} />
    {grantOptions(project).map((g, i) => {
      const ok = project.grants.includes(g)
      const Glyph = ok ? Check : Lock
      return <View key={g}>
        {(i === 0 || i === (project.groupSession ? 2 : 3)) && <Hint medium style={{ marginVertical: 8 }}>{i ? 'Puedes hacer cambios' : 'Puedes ver'}</Hint>}
        <View style={[row, { minHeight: 31 }]}>
          <Glyph size={16} color={ok ? t.accent : t.dim} />
          <Label size={15} style={fill} color={ok ? t.text : t.dim} accessibilityLabel={grantNames[g] + (ok ? ', permitido' : ', bloqueado')}>{grantNames[g]}</Label>
        </View>
      </View>
    })}
  </View>
}

// The Mac may have accepted just before the user cancelled here. It takes the
// device off its list when it is told, whether or not its answer had arrived.
async function cancel(client: { withdraw(): Promise<boolean> }, stored?: string) {
  if (stored) await vault.forget(stored).catch(() => {})
  if (!await client.withdraw()) Alert.alert('No se pudo confirmar la cancelación',
    'Si ya habías aceptado allí, quita este dispositivo en Settings → Mobile.')
}
type Step = 'intro' | 'help' | 'camera' | 'manual' | 'match' | 'success' | 'error'
export function Pairing() {
  const t = useTheme()
  const { insets, h, controls } = useSize()
  const [step, setStep] = useState<Step>('intro')
  const [host, setHost] = useState('')
  const [fingerprint, setFingerprint] = useState('')
  const [typedCode, setKey] = useState('')
  const { pin: prefix, key, pinError, codeError, canCheck, hasCode } = manualFields(fingerprint, typedCode)
  const [name, setName] = useState((Constants.deviceName || (Platform.OS === 'ios' ? 'Mi iPhone' : 'Mi Android')).slice(0, 80))
  const [code, setCode] = useState('')
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [linked, setLinked] = useState<Snapshot>()
  const [previous, setPrevious] = useState<Identity[]>([])
  const [checked, setChecked] = useState(false)
  const inFlight = useRef<AbortController | null>(null)
  useEffect(() => {
    void vault.profiles().then(p => setPrevious(p.list),()=>fail('Desbloquea el almacenamiento del dispositivo.'))
    return () => inFlight.current?.abort()
  }, [])
  const back = () => {
    if (step === 'success' && linked) { router.replace('/mac/' + linked.deviceId); return }
    inFlight.current?.abort()
    inFlight.current = null
    setBusy(false)
    fail('')
    setChecked(false)
    setKey('')
    setFingerprint('')
    setCode('')
    if (step === 'intro') { if (previous.length) router.replace('/'); return }
    setStep('intro')
  }
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 'intro' && !previous.length) return false
      back()
      return true
    })
    return () => listener.remove()
  })
  function camera() {
    fail('')
    setStep('camera')
  }
  function address() {
    const data = manualUrl(host)
    if (!data.success) throw new Problem('ADDRESS', 'Copia la IP de Tailscale que aparece en Adar en el Mac.')
    return data.data
  }
  async function check() {
    if (inFlight.current || !canCheck) return
    const ac = inFlight.current = new AbortController()
    fail('')
    setBusy(true)
    setChecked(false)
    try {
      await probe(native, address(), prefix, ac.signal)
      if (!ac.signal.aborted) setChecked(true)
    } catch (e) { if (!ac.signal.aborted) fail(message(e)) }
    finally { if (inFlight.current === ac) { inFlight.current = null; setBusy(false) } }
  }
  async function begin(qr?: string) {
    if (inFlight.current || (qr === undefined && (!canCheck || !hasCode))) return
    const ac = inFlight.current = new AbortController()
    let pending: Awaited<ReturnType<typeof beginPair>>['client'] | undefined
    let stored: string | undefined
    fail('')
    setBusy(true)
    try {
      let url = ''
      let secret = key
      let pin: string
      if (qr !== undefined) {
        const parsed = invitation.safeParse(qr.length < 1024 ? JSON.parse(qr) : null)
        if (!parsed.success) throw expired()
        url = parsed.data.url
        secret = parsed.data.key
        pin = parsed.data.pin
      } else {
        url = address()
        pin = await probe(native, url, prefix, ac.signal)
      }
      const { client, code } = await beginPair(native, { key: secret, url, pin, name, kind: Platform.OS === 'ios' ? 'ios' : 'android' }, ac.signal)
      pending = client
      if (ac.signal.aborted) return
      setCode(code.slice(0, 3) + ' ' + code.slice(3))
      setHost(url.slice(8).split(':')[0])
      setStep('match')
      setKey('')
      const until = Date.now() + 300_000
      while (!ac.signal.aborted) {
        if (Date.now() > until) throw expired()
        try {
          await client.link(ac.signal)
          const data = await client.snapshot(ac.signal)
          if (ac.signal.aborted) return
          try { await vault.remember({ id: data.deviceId, device: data.device, mac: data.mac, url }, client.credential);stored = data.deviceId }
          catch { throw new Problem('STORAGE','No se pudo guardar el vínculo. Revoca esta entrada en Settings → Mobile del Mac y comprueba el almacenamiento de este dispositivo.') }
          if (ac.signal.aborted) return
          // Until here the user can still say no, even if the Mac said yes.
          pending = undefined
          useLink.setState({ reason: undefined })
          setLinked(data)
          setStep('success')
          return
        } catch (e) {
          if (!(e instanceof Problem) || !['PENDING','OFFLINE'].includes(e.code)) throw e
          fail(e.code === 'OFFLINE' ? 'Esperando a que vuelva la conexión…' : '')
          await new Promise(resolve => setTimeout(resolve, 1250))
        }
      }
    } catch (e) {
      if (ac.signal.aborted) return
      if (e instanceof Problem && e.code === 'REJECTED') pending = undefined
      fail(e instanceof SyntaxError ? 'Este QR no pertenece a Adar.' : message(e))
      setStep('error')
    } finally {
      if (pending) void cancel(pending, stored)
      if (inFlight.current === ac) { inFlight.current = null; setBusy(false) }
    }
  }
  const manual = () => setStep('manual')
  const safe = { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 14) }
  if (step === 'intro') return <ScrollView style={fill} keyboardShouldPersistTaps="handled" contentContainerStyle={[safe, {
    flexGrow: 1, paddingHorizontal: 24, width: '100%', maxWidth: 500, alignSelf: 'center', gap: 14
  }]}>
    {previous.length > 0 && <Button variant="link" onPress={back}>Tus equipos</Button>}
    <View style={[center, fill, { minHeight: h > 600 ? 155 : 74 }]}><Mark size={h > 600 ? 92 : 56} /></View>
    <Label strong size={22} style={{ maxWidth: 320 }}>Sigue desde aquí lo que está corriendo en tu Mac</Label>
    <Label size={15} color={t.mid}>Abre las mismas terminales, mira el grafo y contesta a tus agentes. El trabajo sigue en el Mac.</Label>
    <Card>
      <Row icon={CircleCheck} title="Conecta Tailscale" note="Aquí y en tu Mac, en la misma red privada." end={false} onPress={() => setStep('help')} />
      <Line />
      <Row icon={Laptop} title="Deja Adar abierto en el Mac" note="En Settings → Mobile, elige Show QR code." end={false} />
    </Card>
    <Button icon={ScanLine} variant="main" onPress={camera}>Escanear el QR</Button>
    <View style={[row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 0 }]}>
      <Button variant="quiet" small onPress={manual}>Usar código</Button>
      <Button variant="quiet" small onPress={() => setStep('help')}>Configurar Tailscale</Button>
    </View>
  </ScrollView>
  if (step === 'success' && linked) return <View style={[fill, { paddingTop: insets.top }]}>
    <ScrollView contentContainerStyle={[inset, { gap: 12, paddingVertical: 20, maxWidth: 640, width: '100%', alignSelf: 'center' }]}>
      <CircleCheck size={26} color={t.good} />
      <Label size={23} strong>Vinculado con {linked.mac}</Label>
      <Label size={15} color={t.mid}>Es el mismo alcance que has aceptado en el Mac.</Label>
      {linked.projects.map(p => <View key={p.id}><Line /><GrantList project={p} /></View>)}
      {!linked.projects.length && <Label>Tu Mac aún no comparte proyectos.</Label>}
      <Hint>Puedes cambiar los permisos en Settings → Mobile → Access en el Mac.</Hint>
    </ScrollView>
    <Dock style={{ paddingBottom: Math.max(12, insets.bottom) }}><Button variant="main" style={fill} onPress={back}>Entrar</Button></Dock>
  </View>
  if (step === 'match') return <View style={[fill, center, safe, { padding: 32, gap: 20 }]}>
    <Label size={22} strong style={{ maxWidth: 245, textAlign: 'center' }}>¿Sale el mismo código en el Mac?</Label>
    <Card style={[center, { padding: 22, gap: 12, maxWidth: 460, width: '100%' }]}>
      <Label mono strong size={34} selectable={false}>{code}</Label>
      <View style={[row, { flexWrap: 'wrap', justifyContent: 'center' }]}><Smartphone color={t.mid} size={16} />
        <Hint>{name}</Hint><ArrowLeftRight size={15} color={t.dim} /><Laptop color={t.mid} size={16} /><Hint>{host}</Hint></View>
    </Card>
    <Label size={15} color={t.mid}>Acepta en el Mac y elige qué compartes</Label>
    {!!error && <Hint color={t.warn}>{error}</Hint>}
    <Button style={{ width: '100%', maxWidth: 460 }} onPress={back}>No coincide</Button>
  </View>
  if (step === 'camera') return <PairingScanner manual={manual} cancel={back} busy={busy} read={begin} />
  return <View style={[fill, safe]}>
    <View style={{paddingLeft:controls}}><Title title="Vincular" back={back} /></View>
    {step === 'error' ?
      <Empty title="No se pudo vincular" note={error}>
        <Button variant="main" onPress={back}>Generar otro código en el Mac</Button>
        <Button variant="quiet" onPress={() => setStep('help')}>Revisar la conexión</Button></Empty> :
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[inset, { paddingVertical: 20, gap: 14, width: '100%', maxWidth: 540, alignSelf: 'center' }]}>
        {step === 'help' ? <>
          <Label strong size={23}>Conecta tus dos dispositivos</Label>
          <Label>1. Abre Tailscale en el Mac y en este dispositivo. Usa la misma red privada y comprueba que los dos aparecen conectados.</Label>
          <Label>2. En Adar para Mac, activa Settings → Mobile. Escanea el QR con esta app o copia la IP privada, la huella y el código temporal.</Label>
          <Label>3. Compara los códigos y acepta en el Mac. Deja Adar abierto y el Mac despierto. Puedes cerrar la ventana y bloquear la pantalla.</Label>
          <Button onPress={() => Linking.openURL('https://tailscale.com/download')}>Cómo instalar Tailscale</Button>
          <Button variant="main" onPress={manual}>Comprobar conexión</Button>
          <Button variant="quiet" onPress={camera}>Escanear QR</Button>
        </> : <>
          <Label strong size={23}>Escribe el código del Mac</Label>
          <Label size={15} color={t.mid}>En Settings → Mobile, copia los tres campos que aparecen junto al QR. La huella comprueba que conectas con el Mac correcto.</Label>
          {previous.map(item => <Row key={item.id} icon={Laptop} title={item.mac} note={new URL(item.url).hostname} onPress={() => {
            if (!busy) { setHost(new URL(item.url).hostname); setChecked(false); setFingerprint(''); setKey(''); fail('') }
          }} />)}
          <Hint accessible={false}>IP de Tailscale del Mac</Hint>
          <TextBox accessibilityLabel="IP de Tailscale del Mac" placeholder="100.64.0.1" value={host} editable={!busy} maxLength={40}
            onChangeText={value => { setHost(value); setChecked(false); fail('') }} keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'url'} />
          <Hint>Huella de seguridad · {prefix.length} de {PIN_PREFIX}</Hint>
          <TextBox accessibilityLabel="Huella de seguridad" mono placeholder="6 grupos de 4 caracteres" value={fingerprint} editable={!busy}
            maxLength={128} autoComplete="off" spellCheck={false} keyboardType={Platform.OS === 'ios' ? 'ascii-capable' : 'visible-password'}
            onChangeText={value => { setFingerprint(value); setChecked(false); fail('') }} />
          {!!pinError && <Label accessibilityLiveRegion="polite" color={t.warn} size={14}>{pinError}</Label>}
          <Button small onPress={check} disabled={!host.trim() || !canCheck} busy={busy} icon={checked ? Check : Laptop}>{checked ? 'Adar está disponible' : 'Comprobar conexión'}</Button>
          {!!error && <Label color={t.warn} size={14}>{error}</Label>}
          <Hint accessible={false}>Código de un solo uso · 8 cifras</Hint>
          <TextBox accessibilityLabel="Código de un solo uso" mono value={typedCode} editable={!busy} onChangeText={setKey} maxLength={32} autoComplete="off"
            keyboardType="number-pad" placeholder="00000000" style={{ fontSize: 24, letterSpacing: 7, textAlign: 'center' }} />
          {!!codeError && <Label accessibilityLiveRegion="polite" color={t.warn} size={14}>{codeError}</Label>}
          <Hint>Este dispositivo</Hint>
          <TextBox accessibilityLabel="Nombre de este dispositivo" value={name} editable={!busy} onChangeText={setName} maxLength={80} />
          <Hint>Después compararás un segundo código en las dos pantallas.</Hint>
          <Button variant="main" disabled={!host.trim() || !canCheck || !name.trim() || !hasCode} busy={busy} onPress={() => begin()}>Continuar</Button>
        </>}
      </ScrollView>}
  </View>
}
