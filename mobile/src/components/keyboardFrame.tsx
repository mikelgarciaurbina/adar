import { useEffect, useState, type ReactNode } from 'react'
import { Keyboard, KeyboardAvoidingView, Platform, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { keyboardPadding } from '../theme/geometry'

interface Props { children: ReactNode; style?: StyleProp<ViewStyle> }

// Keep the full-size Android frame for the lifetime of a screen. Using the
// initial height as a baseline breaks as soon as the user resizes a window
// or unfolds the device with the IME open.
function AndroidFrame({ children, style }: Props) {
  const { height } = useWindowDimensions()
  const { bottom } = useSafeAreaInsets()
  const [frame, measure] = useState(height)
  const [ime, set] = useState(() => Keyboard.metrics()?.height ?? 0)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', event => set(event.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardDidHide', () => set(0))
    set(Keyboard.metrics()?.height ?? 0)
    return () => { show.remove(); hide.remove() }
  }, [])
  return <View style={[{ flex: 1 }, style, { paddingBottom: keyboardPadding(height, frame, bottom, ime) }]}
    onLayout={e => measure(e.nativeEvent.layout.height)}>{children}</View>
}

export function KeyboardFrame(props: Props) {
  if (Platform.OS === 'android') return <AndroidFrame {...props}/>
  return <KeyboardAvoidingView behavior="padding" style={[{ flex: 1 }, props.style]}>{props.children}</KeyboardAvoidingView>
}
