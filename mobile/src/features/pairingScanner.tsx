import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { AppState, Linking, Platform, ScrollView, View, type NativeSyntheticEvent, type ViewProps } from 'react-native'
import { requireNativeModule, requireNativeView } from 'expo'
import { Camera, CameraView } from 'expo-camera'
import { CameraOff, KeyRound } from 'lucide-react-native'
import { cameraAccess, openReader, scanAttempt, type ScanSignal, type SystemReader } from '../connection/scanner'
import { Busy, Button, Empty, Hint, Label, center } from '../components/ui'
import { useSize, useTheme } from '../theme'

const NativeScanner: ComponentType<ViewProps & { onScannerSignal: (e: NativeSyntheticEvent<ScanSignal>) => void }> | null =
  Platform.OS === 'ios' ? requireNativeView('AdarScanner') : null
const systemReader = Platform.OS === 'ios' ? requireNativeModule<SystemReader>('AdarScanner') : null
const cameraStyle = { width: '100%', height: '100%' } as const
type Failure = 'failed' | 'denied'

function Preview({ read, fail }: { read: (data: string) => void; fail: (kind: Failure) => void }) {
  const [ready, setReady] = useState(false)
  const listener = useRef({ read, fail })
  useLayoutEffect(() => { listener.current = { read, fail } }, [read, fail])
  const scanner = useRef<ReturnType<typeof scanAttempt> | null>(null)
  useLayoutEffect(() => {
    const attempt = scanAttempt(() => AppState.currentState === 'active', event => {
      switch (event.kind) {
        case 'ready': setReady(true); break
        case 'waiting': setReady(false); break
        case 'code': listener.current.read(event.data); break
        default: listener.current.fail(event.kind)
      }
    })
    scanner.current = attempt
    return () => { scanner.current = null; attempt.close() }
  }, [])
  return <>
    {NativeScanner ? <NativeScanner style={cameraStyle} onScannerSignal={e => scanner.current?.signal(e.nativeEvent)} /> :
      <CameraView style={cameraStyle} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onCameraReady={() => scanner.current?.signal({ kind: 'ready' })}
        onMountError={() => scanner.current?.signal({ kind: 'failed' })}
        onBarcodeScanned={e => scanner.current?.signal({ kind: 'code', data: e.data })} />}
    {!ready && <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}><Busy label="Abriendo la cámara…" /></View>}
  </>
}

interface ScannerProps {
  read: (data: string) => void
  manual: () => void
  cancel: () => void
  busy: boolean
}

export function PairingScanner({ read, manual, busy, cancel }: ScannerProps) {
  const t = useTheme()
  const { h, scale } = useSize()
  const [access, setAccess] = useState<'asking' | 'allowed' | Failure>('asking')
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [session, renew] = useState(0)
  const [inline, setInline] = useState(!systemReader)
  const actions = useRef({ read, manual, cancel })
  useLayoutEffect(() => { actions.current = { read, manual, cancel } }, [read, manual, cancel])
  // An iOS permission sheet can resolve before the scene is active again.
  // Never start the camera behind the sheet, or leave it running off screen.
  useEffect(() => {
    const status = AppState.addEventListener('change', state => {
      if (state === 'active') renew(id => id + 1)
      setActive(state === 'active')
    })
    setActive(AppState.currentState === 'active')
    return () => status.remove()
  }, [])
  useEffect(() => {
    if (access !== 'asking') return
    let current = true
    void cameraAccess(Camera).then(value => { if (current) setAccess(value) })
    return () => { current = false }
  }, [access])
  useEffect(() => {
    if (busy || inline || !active || access !== 'allowed' || !systemReader) return
    let close: (() => void) | undefined
    const frame = requestAnimationFrame(() => {
      if (AppState.currentState !== 'active') return
      close = openReader(systemReader, result => {
        if (AppState.currentState !== 'active') return
        switch (result.kind) {
          case 'code': actions.current.read(result.data); break
          case 'cancel': actions.current.cancel(); break
          case 'manual': actions.current.manual(); break
          case 'inline': setInline(true); break
          default: setAccess(result.kind)
        }
      })
    })
    return () => { cancelAnimationFrame(frame); close?.() }
  }, [access, active, busy, inline, session])
  if (busy) return <Busy label="Conectando con el Mac…" />
  if (access === 'failed' || access === 'denied') {
    const denied = access === 'denied'
    return <Empty icon={CameraOff} title={denied ? 'No hay acceso a la cámara' : 'No se pudo iniciar la cámara'}
      note={denied ? 'Permite el acceso en Ajustes o escribe el código del Mac.' : 'Comprueba que la cámara trasera esté disponible. También puedes vincular el Mac con el código.'}>
      {denied && <Button onPress={() => Linking.openSettings()}>Abrir Ajustes</Button>}
      <Button onPress={() => setAccess('asking')}>{denied ? 'Volver a comprobar' : 'Reintentar'}</Button>
      <Button variant="main" onPress={manual}>Usar el código</Button>
    </Empty>
  }
  if (!inline) return <View style={{ flex: 1, padding: 18 }}>
    <Busy label="Abriendo el lector de QR…" />
    <Button onPress={manual} icon={KeyRound}>Escribir el código</Button>
  </View>
  const size = Math.min(420, Math.max(164, h - 230 * scale))
  return <ScrollView contentContainerStyle={[center, { flexGrow: 1, padding: 18, gap: 16 }]}>
    <View style={[center, { width: size, maxWidth: '100%', aspectRatio: 1, borderRadius: 22, overflow: 'hidden',
      borderWidth: 3, borderColor: t.accent, backgroundColor: t.panel }]}>
      {access === 'allowed' && active ? <Preview key={session} read={read} fail={setAccess} /> : <Busy label="Preparando la cámara…" />}
    </View>
    <Label strong size={20} style={{ textAlign: 'center' }}>Apunta al QR de tu Mac</Label>
    <Hint style={{ textAlign: 'center', maxWidth: 360 }}>En Adar, abre Settings → Mobile. El QR caduca a los dos minutos.</Hint>
    <Button style={{ width: '100%', maxWidth: 420 }} onPress={manual} icon={KeyRound}>Escribir el código</Button>
  </ScrollView>
}
