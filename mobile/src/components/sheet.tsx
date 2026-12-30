import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { PanResponder, Pressable, View } from 'react-native'
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { here, holdsText, pop, type Page } from '../stores/navigation'
import { PaneId, useWindowState } from '../stores/window'
import { useSize, useTheme } from '../theme'
import { sheetHeight } from '../theme/geometry'
import { useKeyboard } from './keyboard'
import { Feedback, Offline } from './navigation'
import { SheetContext, focusTap, lastTap, type TapRef } from './ui'

export const sheetPane = 'sheet'
// A palette stays the same one when it searches in another project.
const paneOf = ({ project, detail }: Page) =>
  detail?.kind === 'palette' || detail?.kind === 'connection' ? detail.kind : project + '-' + detail?.kind
const close = () => { pop() }
// How far down from the top edge a finger can start to drag the sheet away.
const GRIP = 64

// The page on top, over the one it was opened from. Not a native modal: the
// questions this page asks are, and they have to open above it. It draws the
// page itself, so its receipts, its draft and Back are those of any page.
export function PageSheet({ page, available, children }: { page: Page; available: number; children: ReactNode }) {
  const t = useTheme()
  const { insets } = useSize()
  const keyboard = useKeyboard()
  const kind = page.detail?.kind
  const tall = kind === 'palette'
  const height = sheetHeight(available, insets.top)
  const origin = useRef(lastTap())
  const target: TapRef = useRef(null)
  const pane = paneOf(page)
  const frame = useMemo(() => ({ close, target, tall }), [tall])
  const top = useRef(0)
  const shift = useSharedValue(0)
  const dragged = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value }] }))
  const [pan] = useState(() => {
    const back = () => { shift.value = withTiming(0, { duration: 160 }) }
    // The distance starts again at zero when the sheet takes the gesture, and
    // a quick one can be over by then.
    let taken = 0
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, { moveY, dx, dy }) => {
        taken = dy
        return moveY - dy - top.current < GRIP && dy > 8 && dy > Math.abs(dx) * 2
      },
      onPanResponderMove: (_, { dy }) => { shift.value = Math.max(0, taken + dy) },
      onPanResponderRelease: (_, { dy, vy }) => { if ((taken + dy > 90 || vy > .8) && !holdsText(here())) close(); else back() },
      onPanResponderTerminate: back
    })
  })
  // The next page is a sheet of its own size, in the same place.
  useEffect(() => { shift.value = 0 }, [pane, shift])
  useEffect(() => {
    // The palette gives the keyboard to its own field.
    if (tall) return
    const next = requestAnimationFrame(() => { if (!useWindowState.getState().modal) focusTap(target) })
    return () => cancelAnimationFrame(next)
  }, [pane, tall])
  useEffect(() => () => {
    requestAnimationFrame(() => { if (!useWindowState.getState().modal) focusTap(origin.current) })
  }, [])
  return <View accessibilityViewIsModal onAccessibilityEscape={close}
    style={{ position: 'absolute', inset: 0, zIndex: 10, justifyContent: 'flex-end' }}>
    <Animated.View entering={FadeIn.duration(115)} style={{ position: 'absolute', inset: 0, backgroundColor: t.overlay }}>
      <Pressable accessible={false} focusable={false} style={{ flex: 1 }} onPress={() => { if (!holdsText(here())) pop() }} />
    </Animated.View>
    <Animated.View entering={FadeInDown.duration(160)} onLayout={e => { top.current = e.nativeEvent.layout.y }}
      style={{ alignSelf: 'center', width: '100%', maxWidth: 780, maxHeight: height, height: tall ? height : undefined }}>
    <Animated.View {...pan.panHandlers} style={[{
      flexGrow: tall ? 1 : 0, flexShrink: 1, overflow: 'hidden', backgroundColor: t.panel, borderColor: t.edge, borderWidth: 1, borderBottomWidth: 0,
      borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: keyboard ? 0 : insets.bottom
    }, dragged]}>
      <View style={{ alignSelf: 'center', width: 32, height: 4, borderRadius: 2, marginTop: 6, backgroundColor: t.edge }} />
      {kind !== 'connection' && <Offline />}
      <SheetContext.Provider value={frame}>
        <PaneId.Provider key={pane} value={sheetPane}>{children}</PaneId.Provider>
      </SheetContext.Provider>
    </Animated.View>
    </Animated.View>
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top, left: 0, right: 0, bottom: 0 }}><Feedback /></View>
  </View>
}
