import { Dimensions, useColorScheme, useWindowDimensions, Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { halves, panelCount } from './geometry'
import { useWindowState } from '../stores/window'
import { usePreferences } from '../stores/preferences'
import { night, paper } from './palette'
export { type Theme, hue, pillBackground, syntaxInk } from './palette'

export const android = Platform.OS === 'android'
export const touch = android ? 48 : 44
export const fonts = { normal: 'Geist', medium: 'GeistMedium', strong: 'GeistSemiBold', mono: 'GeistMono', monoStrong: 'GeistMonoSemiBold' }
export function useTheme() {
  const scheme = useColorScheme()
  const theme = usePreferences(s => s.theme)
  return (theme === 'system' ? scheme : theme) === 'light' ? paper : night
}
// How much text grows, counting both the device's setting and Adar's own.
export function useScale() {
  const { fontScale } = useWindowDimensions()
  return usePreferences(s => s.scale) * Math.max(.9, fontScale)
}
export function useSize() {
  const { width, height, fontScale } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const scale = usePreferences(s => s.scale) * Math.max(.9, fontScale)
  const w = width - insets.left - insets.right
  const h = height - insets.top - insets.bottom
  const division = useWindowState(s => s.division)
  const fold = halves(width,height,insets,division)
  const book = fold?.axis === 'vertical' ? fold : undefined
  const table = fold?.axis === 'horizontal' ? fold : undefined
  const panels = panelCount(w,h,scale,fold)
  // iPadOS places its window controls inside the leading edge of a custom
  // toolbar. A floating window's safe-area inset alone does not clear them.
  const screen = Dimensions.get('screen')
  const controls = Platform.OS==='ios' && Platform.isPad && parseInt(String(Platform.Version),10)>=26 &&
    (width < screen.width-1 || height < screen.height-1) ? 76 : 0
  return { w, h, book, table, fold, panels, scale, insets, controls, compact: panels === 1, wide: panels === 3 }
}
