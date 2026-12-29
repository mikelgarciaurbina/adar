// Static app-owned HTML, never file:// or a remote document. The document's
// CSP permits only its bundled script. There is no bridge to router or IPC.
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { View } from 'react-native'
import { WebView } from 'react-native-webview'
import { Busy, Button, Empty, fill } from './ui'
import { useTheme } from '../theme'

export interface LocalPort { send(message: { type: string; [key: string]: unknown }): void; focus(): void }
interface LocalViewProps {
  html: string
  loading: string
  port: RefObject<LocalPort | null>
  onMessage: (type: string, value: unknown, instance?:number) => void
  onReady: (port: LocalPort) => void
  onReset: () => void
  label: string
}

export function LocalView(props: LocalViewProps) {
  const [generation, mount] = useState(0)
  const [failed, fail] = useState(false)
  function retry() { mount(n => n+1); fail(false) }
  if (failed) return <Empty title="La vista local se detuvo" note="Puedes abrirla de nuevo sin repetir la última acción.">
    <Button onPress={retry}>Volver a abrir</Button>
  </Empty>
  // Only retry a native crash automatically if the very first page never
  // became interactive. A terminal with control always goes back to reading.
  return <Surface key={generation} {...props} retry={retry}
    stopped={duringStartup => duringStartup && generation===0 ? retry() : fail(true)} />
}

function Surface({ html, port, onMessage, onReady, onReset, label, loading, retry, stopped }: LocalViewProps & {
  retry: () => void
  stopped: (duringStartup: boolean) => void
}) {
  const view = useRef<WebView<unknown>>(null)
  const t = useTheme()
  const [started, show] = useState(false)
  const [slow, wait] = useState(false)
  const source = useMemo(() => ({ html, baseUrl: 'about:blank' }),[html])
  const ready = useRef(false)
  const closed = useRef(false)
  function reset() {
    if (!ready.current) return
    ready.current = false
    port.current = null
    onReset()
  }
  function stop(terminated = false) {
    if (closed.current) return
    const startup = !ready.current
    closed.current = true
    reset()
    stopped(terminated && startup)
  }
  useLayoutEffect(() => {
    closed.current = false
    // A cold WebView may still finish loading on a busy device. Give the
    // user a way to restart without discarding a late ready event.
    const timer = setTimeout(() => { if (!closed.current && !ready.current) wait(true) }, 12_000)
    return () => { clearTimeout(timer); closed.current = true; reset() }
  },[])
  // xterm and CodeMirror measure their own cells and have independent
  // font controls. Android's system zoom would rescale only the glyphs.
  return <View style={fill}>
    <WebView<unknown> ref={view} source={source} accessibilityLabel={label}
      accessibilityElementsHidden={!started} importantForAccessibility={started ? 'auto' : 'no-hide-descendants'}
      textZoom={100} minimumFontSize={4}
      style={{ flex: 1, backgroundColor: t.bg }} containerStyle={{ flex: 1, backgroundColor: t.bg }}
      javaScriptEnabled domStorageEnabled={false} cacheEnabled={false} incognito sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false} allowFileAccess={false} allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false} mixedContentMode="never" allowsLinkPreview={false}
      javaScriptCanOpenWindowsAutomatically={false} setSupportMultipleWindows onOpenWindow={() => {}}
      originWhitelist={['*']} onShouldStartLoadWithRequest={r => r.url === 'about:blank'}
      bounces={false} overScrollMode="never" automaticallyAdjustContentInsets={false}
      keyboardDisplayRequiresUserAction={false} hideKeyboardAccessoryView textInteractionEnabled
      onContentProcessDidTerminate={()=>stop(true)} onRenderProcessGone={()=>stop(true)} onError={()=>stop()}
      onMessage={e => {
        if (closed.current) return
        const raw = e.nativeEvent.data
        if (!raw || raw.length > 12_000_000) return
        let event: { type?: string; value?: unknown; instance?:number }
        try { event = JSON.parse(raw) } catch { return }
        if (!event || typeof event.type !== 'string') return
        if (event.type === 'error') { stop(); return }
        if (event.type === 'ready') {
          if (ready.current) reset()
          ready.current = true
          show(true)
          const current: LocalPort = {
            send(message) { if (!closed.current && port.current===current) view.current?.postMessage(JSON.stringify(message)) },
            focus() { if (!closed.current && port.current===current) view.current?.requestFocus() }
          }
          port.current = current
          // A reload can batch reset and ready into one React update. Use the
          // new port as the identity of the page, even when it kept the same URL.
          onReady(current)
          return
        }
        if (ready.current) onMessage(event.type,event.value,event.instance)
      }} />
    {!started && <View style={{ position:'absolute',inset:0,backgroundColor:t.bg }}>
      {slow ? <Empty title={loading} note="La vista está tardando en abrirse. Puedes esperar o volver a intentarlo.">
        <Button onPress={()=>{ if (!ready.current && !closed.current) retry() }}>Volver a abrir</Button>
      </Empty> : <Busy label={loading}/>}
    </View>}
  </View>
}
