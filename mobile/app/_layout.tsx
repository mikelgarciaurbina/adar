import { useEffect, useState } from 'react'
import { AccessibilityInfo, AppState, Platform, Text, View } from 'react-native'
import { KeyboardFrame } from '@mobile/components/keyboardFrame'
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
import { useTheme } from '@mobile/theme'

// Do not wait for Tailscale, a paired Mac or an unlock prompt to draw the app.
void SplashScreen.preventAutoHideAsync().catch(() => undefined)

function Root() {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const workspace = useLink(s => !!s.data && !!s.identity && s.status !== 'locked' && s.status !== 'revoked' && s.status !== 'unverified' && s.status !== 'incompatible')
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [hidden, setHidden] = useState(AppState.currentState === 'background')
  const [reduceMotion, setReduceMotion] = useState(true)
  const [loaded, fontError] = useFonts({
    Geist: require('@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf'),
    GeistMedium: require('@expo-google-fonts/geist/500Medium/Geist_500Medium.ttf'),
    GeistSemiBold: require('@expo-google-fonts/geist/600SemiBold/Geist_600SemiBold.ttf'),
    GeistMono: require('@expo-google-fonts/geist-mono/400Regular/GeistMono_400Regular.ttf'),
    GeistMonoSemiBold: require('@expo-google-fonts/geist-mono/600SemiBold/GeistMono_600SemiBold.ttf')
  })
  useEffect(() => {
    if (failed || fontError || (loaded && ready)) SplashScreen.hide()
  }, [failed, fontError, loaded, ready])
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
    void initializePreferences().then(() => setReady(true), () => setFailed(true))
    // Android protects the task preview in AdarWindow. Only link and load
    // Expo's screen capture module on iOS, for its app switcher blur.
    if (Platform.OS === 'ios') void import('expo-screen-capture')
      .then(module=>module.enableAppSwitcherProtectionAsync(1)).catch(() => undefined)
    const changes = AppState.addEventListener('change', next => {
      if (next === 'active') { setHidden(false); foreground() }
      else {
        setHidden(true)
        terminals.release()
        if (next === 'background') background(usePreferences.getState().lock)
      }
    })
    const blur = Platform.OS === 'android' ? AppState.addEventListener('blur', () => {
      // Android shows a Modal in another window. Keep the lease through an
      // in-app confirmation. A real AppState change above always releases it.
      if (!useWindowState.getState().modal) terminals.release()
    }) : null
    return () => { changes.remove(); blur?.remove() }
  }, [])
  if (failed || fontError) return <View style={{ flex: 1, backgroundColor: t.bg, justifyContent: 'center', padding: 32 }}>
    <Text style={{ color: t.text }}>No se ha podido abrir el almacenamiento seguro o cargar la interfaz. Desbloquea el dispositivo y vuelve a abrir Adar.</Text>
  </View>
  return <AdarWindow workspace={workspace} hidden={hidden}><KeyboardFrame
    style={{ flex: 1, backgroundColor: t.panel, paddingLeft: insets.left, paddingRight: insets.right }}>
    <StatusBar style={t.dark ? 'light' : 'dark'} />
    {loaded && ready && <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg }, animation: reduceMotion ? 'none' : 'fade', gestureEnabled: false }} />}
    {hidden && <View accessibilityElementsHidden style={{ position: 'absolute', inset: 0, backgroundColor: t.bg }} />}
  </KeyboardFrame></AdarWindow>
}

export default function Layout() {
  return <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider><QueryClientProvider client={cache}><Root /></QueryClientProvider></SafeAreaProvider>
  </GestureHandlerRootView>
}
