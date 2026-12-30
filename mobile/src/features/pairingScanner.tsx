import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react'
import { ActivityIndicator, AppState, Linking, Platform, ScrollView, View, type NativeSyntheticEvent, type ViewProps } from 'react-native'
import { requireNativeView } from 'expo'
import { StatusBar } from 'expo-status-bar'
import { Camera, CameraView } from 'expo-camera'
import { CameraOff, X } from '../components/icons'
import { cameraAccess, scanAttempt, type ScanSignal } from '../connection/scanner'
import { Busy, Button, Empty, IconButton, Label, Tap, center, fill, inset } from '../components/ui'
import { touch, useSize } from '../theme'
import { night } from '../theme/palette'
import { scannerFrame } from '../theme/geometry'

const NativeScanner: ComponentType<ViewProps & { onScannerSignal: (e: NativeSyntheticEvent<ScanSignal>) => void }> | null =
  Platform.OS === 'ios' ? requireNativeView('AdarScanner') : null
const cameraStyle = { width: '100%', height: '100%' } as const
type Failure = 'failed' | 'denied'

function Opening() {
  return <View pointerEvents="none" style={[center, { position: 'absolute', inset: 0, backgroundColor: night.panel }]}>
    <ActivityIndicator color={night.accent} accessibilityLabel="Abriendo la cámara" />
  </View>
}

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
    {!ready && <Opening />}
  </>
}

interface ScannerProps {
  read: (data: string) => void
  manual: () => void
  cancel: () => void
  busy: boolean
}

export function PairingScanner({ read, manual, busy, cancel }: ScannerProps) {
  const { w, h, scale, fold, insets, controls } = useSize()
  const [access, setAccess] = useState<'asking' | 'allowed' | Failure>('asking')
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [session, renew] = useState(0)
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
  const failed = access === 'failed' || access === 'denied'
  const denied = access === 'denied'
  const { size, sideBySide } = scannerFrame(w, h, scale, fold)
  const safe = { paddingTop: insets.top, paddingBottom: insets.bottom }
  const close = <View style={{ minHeight: 56, paddingLeft: controls + 4, justifyContent: 'center' }}>
    <IconButton label="Cancelar" icon={X} onPress={cancel} color={busy || failed ? undefined : night.mid} />
  </View>
  if (busy || failed) return <View style={[fill, safe]}>
    {close}
    {busy ? <Busy label="Conectando con el Mac…" /> :
      <Empty icon={CameraOff} title={denied ? 'Adar no puede usar la cámara' : 'No se pudo iniciar la cámara'}
        note={denied ? 'Solo la necesita para leer el QR. Puedes permitirla en Ajustes o escribir el código.' : 'Comprueba que la cámara trasera esté disponible. También puedes vincular el Mac con el código.'}>
        {denied && <Button onPress={() => Linking.openSettings()}>Abrir Ajustes</Button>}
        <Button onPress={() => setAccess('asking')}>{denied ? 'Volver a comprobar' : 'Reintentar'}</Button>
        <Button variant="main" onPress={manual}>Escribir el código a mano</Button>
      </Empty>}
  </View>

  // The camera has a dark surround in both themes. Keep the two exits
  // outside the scroll area so they stay visible at large text sizes.
  return <View style={[fill, safe, { backgroundColor: '#050505' }]}>
    <StatusBar style="light" />
    {close}
    <ScrollView style={fill} contentContainerStyle={[center, {
      flexGrow: 1, flexDirection: sideBySide ? 'row' : 'column', gap: sideBySide ? 24 : 40,
      paddingHorizontal: 24, paddingBottom: sideBySide ? 0 : 24
    }]}>
      <View style={{ width: size, height: size, overflow: 'hidden', borderRadius: 37,
        borderWidth: 3, borderColor: night.accent, backgroundColor: night.panel }}>
        {access === 'allowed' && active ? <Preview key={session} read={read} fail={setAccess} /> : <Opening />}
      </View>
      <View style={[center, { gap: 22, maxWidth: 380, flexShrink: sideBySide ? 1 : 0 }]}>
        <Label strong size={20} color={night.text} accessibilityRole="header" style={{ textAlign: 'center' }}>Apunta al QR de tu Mac</Label>
        <Label size={15} color={night.mid} style={{ textAlign: 'center' }}>Está en Adar, en Settings → Mobile. Caduca a los 2 minutos.</Label>
      </View>
    </ScrollView>
    <View style={[inset, { paddingTop: 14, paddingBottom: 18, width: '100%', maxWidth: 500, alignSelf: 'center' }]}>
      <Tap onPress={manual} label="Escribir el código a mano" style={[center, {
        minHeight: touch, paddingVertical: 6, paddingHorizontal: 15, backgroundColor: night.hover,
        borderColor: '#444', borderWidth: 1, borderRadius: 12
      }]}>
        <Label medium color={night.text} size={15} style={{ textAlign: 'center' }}>Escribir el código a mano</Label>
      </Tap>
    </View>
  </View>
}
