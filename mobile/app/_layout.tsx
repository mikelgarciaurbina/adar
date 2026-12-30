import { useEffect, useState } from 'react'
import { AccessibilityInfo, AppState, Platform, View } from 'react-native'
import { LockKeyhole } from '../src/components/icons'
import { KeyboardFrame } from '@mobile/components/keyboardFrame'
import { Button, Empty } from '@mobile/components/ui'
import { Stack } from 'expo-router'
import { useFonts } from 'expo-font'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { QueryClientProvider } from '@tanstack/react-query'
import { useWindowState } from '@mobile/stores/window'
import { AdarWindow } from '@mobile/components/window'
import { background, cache, foreground, terminals, useLink } from '@mobile/connection/session'
import { initializePreferences, usePreferences } from '@mobile/stores/preferences'
import { pasteAsking } from '@mobile/features/pastePrompt'
import { useTheme } from '@mobile/theme'

// Do not wait for Tailscale, a paired Mac or an unlock prompt to draw the app.
void SplashScreen.preventAutoHideAsync().catch(() => undefined)

function Root() {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const workspace = useLink(s => !!s.data && !!s.identity && s.status !== 'locked' && s.status !== 'revoked' && s.status !== 'unverified' && s.status !== 'incompatible')
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, again] = useState(0)
  const [hidden, setHidden] = useState(AppState.currentState === 'background')
  const [reduceMotion, setReduceMotion] = useState(true)
  const [loaded, fontError] = useFonts({
    Geist: require('@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf'),
    GeistMedium: require('@expo-google-fonts/geist/500Medium/Geist_500Medium.ttf'),
    GeistSemiBold: require('@expo-google-fonts/geist/600SemiBold/Geist_600SemiBold.ttf'),
    GeistMono: require('@expo-google-fonts/geist-mono/400Regular/GeistMono_400Regular.ttf'),
    GeistMonoSemiBold: require('@expo-google-fonts/geist-mono/600SemiBold/GeistMono_600SemiBold.ttf')
  })
  // A font that does not load leaves the system's in its place, not the user outside.
  const drawn = loaded || !!fontError
  useEffect(() => {
    if (drawn && (failed || ready)) SplashScreen.hide()
  }, [failed, drawn, ready])
  useEffect(() => {
    let current = true
    void initializePreferences().then(() => { if (current) setReady(true) }, () => { if (current) setFailed(true) })
    return () => { current = false }
  }, [attempt])
  useEffect(() => {
    let initial=true
    const motion=AccessibilityInfo.addEventListener('reduceMotionChanged',value=>{
      initial=false
      setReduceMotion(value)
    })
    void AccessibilityInfo.isReduceMotionEnabled().then(value=>{ if (initial) setReduceMotion(value) },()=>undefined)
    return ()=>{ initial=false; motion.remove() }
  },[])
  useEffect(() => {
    // Android protects the task preview in AdarWindow. Only link and load
    // Expo's screen capture module on iOS, for its app switcher blur.
    if (Platform.OS === 'ios') void import('expo-screen-capture')
      .then(module=>module.enableAppSwitcherProtectionAsync(1)).catch(() => undefined)
    const changes = AppState.addEventListener('change', next => {
      if (next === 'active') { setHidden(false); foreground() }
      else {
        setHidden(true)
        if (!pasteAsking(next)) terminals.release()
        if (next === 'background') background(usePreferences.getState().lock)
      }
    })
    const blur = Platform.OS === 'android' ? AppState.addEventListener('blur', () => {
      // Android shows a Modal in another window. Keep the lease through an
      // in-app confirmation. A real AppState change above always releases it.
      if (!useWindowState.getState().modal) terminals.release()
    }) : null
    // Leaving with Android's Back ends the activity but not its JavaScript. The
    // next one is already active by the time it can listen for that change.
    if (AppState.currentState === 'active') foreground()
    return () => { changes.remove(); blur?.remove() }
  }, [])
  return <AdarWindow workspace={workspace} hidden={hidden}><KeyboardFrame
    style={{ flex: 1, backgroundColor: t.panel, paddingLeft: insets.left, paddingRight: insets.right }}>
    <StatusBar style={t.dark ? 'light' : 'dark'} />
    {drawn && failed && <Empty icon={LockKeyhole} title="Desbloquea el dispositivo"
      note="No se ha podido leer el almacenamiento seguro donde Adar guarda tus ajustes y tus equipos.">
      <Button variant="main" onPress={() => { setFailed(false); again(n => n + 1) }}>Volver a intentar</Button>
    </Empty>}
    {drawn && ready && <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg }, animation: reduceMotion ? 'none' : 'fade', gestureEnabled: false }} />}
    {/* Android covers itself, natively: in split screen a paused app can still be in view. */}
    {hidden && Platform.OS === 'ios' && <View accessibilityElementsHidden style={{ position: 'absolute', inset: 0, backgroundColor: t.bg }} />}
  </KeyboardFrame></AdarWindow>
}

export default function Layout() {
  return <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider><QueryClientProvider client={cache}><Root /></QueryClientProvider></SafeAreaProvider>
  </GestureHandlerRootView>
}
