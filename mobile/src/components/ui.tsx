import { createContext, useContext, useEffect, useRef, useState, type ComponentType, type ReactNode, type Ref, type ComponentRef } from 'react'
import {
  AccessibilityInfo, ActivityIndicator, Animated, Easing, Pressable, ScrollView, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle
} from 'react-native'
import { AlertCircle, ArrowLeft, ChevronLeft, ChevronRight, LockKeyhole, Search, X } from './icons'
import Svg, { Circle, Path } from 'react-native-svg'
import { useReducedMotion } from 'react-native-reanimated'
import { accessHelp } from '../connection/permissions'
import { grantNames, type Grant } from '@adar/mobile-protocol'
import { usePreferences } from '../stores/preferences'
import { useShortcut } from '../stores/window'
import { pop, useNavigation } from '../stores/navigation'
import { notify } from '../connection/session'
import { message } from '../connection/transport'
import { android, fonts, pillBackground, touch, useScale, useTheme } from '../theme'
import { barScale, capped, large, titleShare } from '../theme/geometry'
import { Covered } from './keyboard'
import { spoken } from './spoken'
export { age } from './dates'

// Lucide's, or a drawing of Adar's own such as an agent's mark.
export type Icon = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>
export type Run = () => unknown
// Set by the sheet that draws a page over another one on a phone. "tall" is
// a sheet of a fixed height, for a list that changes while the user types.
export const SheetContext = createContext<{ close: Run; target: TapRef; tall?: boolean } | undefined>(undefined)
// From here on, what sits at the end of a line needs a line of its own.
export const useLarge = () => useScale() >= large
export const fill: ViewStyle = { flex: 1, minWidth: 0 }
export const inset: ViewStyle = { paddingHorizontal: 16 }
export const row: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 10 }
export const center: ViewStyle = { justifyContent: 'center', alignItems: 'center' }
export function perform(fn?: Run) {
  if (!fn) return
  try { Promise.resolve(fn()).catch(e => notify(message(e))) }
  catch (e) { notify(message(e)) }
}

// "cap" is the most a label on a bar can grow, counting both the device's text
// size and Adar's own. Leave it out for anything there is to read.
export function Label({ size = 16, color, mono, strong, medium, style, lines, cap, ...props }: TextProps & {
  size?: number; color?: string; mono?: boolean; strong?: boolean; medium?: boolean; lines?: number; cap?: number
}) {
  const t = useTheme()
  const own = usePreferences(s => s.scale)
  const scale = cap ? Math.min(own, cap) : own
  const fontFamily = mono ? strong ? fonts.monoStrong : fonts.mono : strong ? fonts.strong : medium ? fonts.medium : fonts.normal
  return <Text numberOfLines={lines} maxFontSizeMultiplier={cap && cap / scale} {...props} style={[{ color: color ?? t.text, fontSize: size * scale,
    fontFamily, lineHeight: Math.round(size * scale * 1.33), letterSpacing: mono ? 0 : size >= 20 ? -.48 : -.12 }, style]} />
}
export function Hint(props: Parameters<typeof Label>[0]) {
  const t = useTheme()
  return <Label size={13} color={t.dim} {...props} />
}
export function Mark({ size = 90 }: { size?: number }) {
  const t = useTheme()
  return <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="Adar">
    <Path d="M9 8C9 20 12 26 18 31L32 44L46 31C52 26 55 20 55 8M17 44.6L32 58.5L47 44.6M18 31C18 24 20 19 22.5 14M46 31C46 24 44 19 41.5 14"
      fill="none" stroke={t.accent} strokeWidth={7.4} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
}
export type TapRef = { current:ComponentRef<typeof Pressable> | null }
let activated: TapRef | undefined
export function lastTap() { return activated }
export function focusTap(target?:TapRef) {
  if (target?.current) {
    target.current.focus()
    AccessibilityInfo.sendAccessibilityEvent(target.current,'focus')
  }
}
export function Tap({ onPress, onLongPress, longPressLabel, children, label, style, disabled, selected, checked, expanded, radio, box, testID, hitSlop, target }: {
  onPress?: Run; onLongPress?: Run; longPressLabel?: string; children: ReactNode; label?: string; style?: StyleProp<ViewStyle>
  // "checked" is a switch, or one ticked item of a list with "box".
  disabled?: boolean; selected?: boolean; checked?:boolean; expanded?:boolean; radio?:boolean; box?:boolean; testID?: string; hitSlop?: number; target?:TapRef
}) {
  const t = useTheme()
  const [focus, setFocus] = useState(false)
  const [hover, setHover] = useState(false)
  const inactive = disabled || (!onPress && !onLongPress)
  const local = useRef<ComponentRef<typeof Pressable>>(null)
  const ref = target ?? local
  function press(action:Run) { activated=ref; perform(action) }
  const alternate = !inactive && longPressLabel ? onLongPress : undefined
  return <Pressable ref={ref} accessible={!!onPress || !!onLongPress} focusable={!inactive}
    onPress={onPress ? () => press(onPress) : undefined} disabled={inactive} hitSlop={hitSlop}
    onLongPress={onLongPress ? () => press(onLongPress) : undefined} testID={testID}
    accessibilityActions={alternate ? [{ name:'secondary', label:longPressLabel }] : undefined}
    onAccessibilityAction={alternate ? e=>{ if (e.nativeEvent.actionName==='secondary') press(alternate) } : undefined}
    accessibilityLabel={label} {...spoken({ disabled,selected,checked,expanded,radio,box,press:!!onPress },!android)}
    onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
    onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
    style={({ pressed }) => [selected && { backgroundColor: t.selected }, hover && !inactive && { backgroundColor: t.hover },
      style, disabled && { opacity: .46 }, pressed && { opacity: .66 },
      focus && { outlineColor: t.accent, outlineWidth: 2, outlineOffset: -2 }]}>
    {children}
  </Pressable>
}
export function IconButton({ icon: Glyph, label, onPress, size = 20, color, selected, expanded, disabled, width = touch, style, target }: {
  icon: Icon; label: string; onPress: Run; size?: number; color?: string; selected?: boolean; expanded?: boolean; disabled?: boolean
  width?: number; style?: StyleProp<ViewStyle>; target?: TapRef
}) {
  const t = useTheme()
  return <Tap target={target} label={label} onPress={onPress} disabled={disabled} selected={selected} expanded={expanded}
    style={[center, { width, height: touch, borderRadius: 10 }, style]}>
    <Glyph color={color ?? t.mid} size={size} strokeWidth={1.75} />
  </Tap>
}
type Variant = 'normal' | 'main' | 'quiet' | 'danger' | 'link'
export function Button({ children, icon: Glyph, onPress, variant = 'normal', disabled, busy, small, style, label, cap = 2, testID }: {
  children: ReactNode; icon?: Icon; onPress: Run; variant?: Variant; disabled?: boolean; busy?: boolean; cap?: number
  small?: boolean; style?: StyleProp<ViewStyle>; label?: string; testID?: string
}) {
  const t = useTheme()
  const color = variant === 'main' ? t.ink : variant === 'danger' ? t.bad : variant === 'link' ? t.accent : t.text
  const bg = variant === 'main' ? t.fill : variant === 'normal' ? t.hover : variant === 'danger' ? t.bad + '16' : 'transparent'
  return <Tap onPress={onPress} testID={testID} disabled={disabled || busy} label={label} hitSlop={small ? (touch-36)/2 : 0}
    style={[row, center, {
      minHeight: small ? 36 : touch, gap: 7, borderRadius: small ? 10 : 12, paddingVertical: 6, paddingHorizontal: small ? 11 : 15,
      borderWidth: 1, borderColor: variant === 'normal' ? t.edge : variant === 'danger' ? t.bad + '56'
        : variant === 'main' && !t.dark ? t.accent + '70' : 'transparent', backgroundColor: bg
    }, style]}>
    {busy ? <ActivityIndicator size="small" color={color} /> : Glyph && <Glyph size={17} color={color} strokeWidth={1.85} />}
    <Label cap={cap} style={{ flexShrink: 1, textAlign: 'center' }} size={small ? 14 : 15} color={color} strong={variant === 'main'} medium={variant !== 'main'}>{children}</Label>
  </Tap>
}
export function TextBox({ style, mono, ...props }: TextInputProps & { mono?: boolean; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const t = useTheme()
  const scale = usePreferences(s => s.scale)
  return <TextInput underlineColorAndroid="transparent" autoCorrect={false} autoCapitalize="none" placeholderTextColor={t.dim} cursorColor={t.accent}
    selectionColor={t.accent + '85'} keyboardAppearance={t.dark ? 'dark' : 'light'} {...props}
    style={[{ backgroundColor: t.input, color: t.text, borderWidth: 1, borderColor: t.edge, paddingHorizontal: 12, paddingVertical: 10,
      fontFamily: mono ? fonts.mono : fonts.normal, fontSize: (mono ? 14 : 16) * scale, borderRadius: 11,
      textAlignVertical: props.multiline ? 'top' : 'center', minHeight: touch }, style]} />
}
export function Find({ value, set, placeholder, autoFocus, onSubmit }: {
  value: string; set: (value: string) => void; placeholder: string; autoFocus?: boolean; onSubmit?: Run
}) {
  const t = useTheme()
  const field = useRef<ComponentRef<typeof TextInput>>(null)
  useShortcut('find',()=>field.current?.focus())
  return <View style={[row, fill, { backgroundColor: t.input, borderRadius: 12, borderWidth: 1, borderColor: t.edge, minHeight: touch, gap: 8, paddingLeft: 12 }]}>
    <Search color={t.dim} size={17} />
    <TextBox ref={field} accessibilityLabel={placeholder} placeholder={placeholder} value={value} onChangeText={set}
      style={[fill, { fontSize: 15 * usePreferences(s => s.scale), borderWidth: 0, paddingVertical: 6, paddingHorizontal: 0, minHeight: touch - 2 }]}
      autoFocus={autoFocus} returnKeyType="search" onSubmitEditing={() => perform(onSubmit)} />
    {!!value && <IconButton label="Borrar búsqueda" icon={X} size={17} onPress={() => set('')} />}
  </View>
}
export function Line({ strong = false }: { strong?: boolean }) {
  const t = useTheme()
  return <View style={{ height: 1, backgroundColor: strong ? t.edge : t.line }} />
}
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  return <View style={[{ backgroundColor: t.panel, borderRadius: 14, borderWidth: 1, borderColor: t.edge, overflow: 'hidden' }, style]}>{children}</View>
}
export function Toggle({ title, note, value, change }: { title:string; note?:string; value:boolean; change:(value:boolean) => unknown }) {
  const t = useTheme()
  const [busy,setBusy]=useState(false)
  async function toggle() {
    if (busy) return
    setBusy(true)
    try { await change(!value) } finally { setBusy(false) }
  }
  return <Tap checked={value} onPress={toggle} disabled={busy} style={[row,inset,{minHeight:54,paddingVertical:9}]}>
    <View style={[fill,{gap:2}]}><Label medium>{title}</Label>{!!note && <Hint>{note}</Hint>}</View>
    <View style={{width:46,height:26,borderRadius:14,justifyContent:'center',paddingHorizontal:3,
      backgroundColor:value?t.accent:t.selected,borderColor:value?t.accent:t.edge,borderWidth:1}}>
      <View style={{width:19,height:19,borderRadius:10,alignSelf:value?'flex-end':'flex-start',
        backgroundColor:value?t.bg:t.text}}/>
    </View>
  </Tap>
}

export function Row({ icon: Glyph, color, title, note, onPress, end, selected, checked, radio, expanded, style, mono, lines, divider, disabled, label, onLongPress }: {
  icon?: Icon; color?: string; title: ReactNode; note?: ReactNode; onPress?: Run; end?: ReactNode
  selected?: boolean; checked?:boolean; radio?:boolean; expanded?:boolean; mono?: boolean; lines?: number; style?: StyleProp<ViewStyle>; divider?: boolean; disabled?: boolean; label?: string; onLongPress?: Run
}) {
  const t = useTheme()
  const scale = useScale()
  const wrap = scale >= large && !!end
  return <Tap onPress={onPress} radio={radio} selected={selected} checked={checked} box expanded={expanded} disabled={disabled} label={label} onLongPress={onLongPress}
    style={[row, inset, wrap && { flexWrap: 'wrap', alignContent: 'center' }, { minHeight: touch + (note ? 14 : 4), paddingVertical: 9, borderBottomWidth: divider ? 1 : 0, borderBottomColor: t.line }, style]}>
    {Glyph && <Glyph size={20} color={color ?? t.mid} strokeWidth={1.65} />}
    <View style={[fill, { gap: 2 }, wrap && { minWidth: titleShare(scale) }]}>
      {typeof title === 'string' ? <Label color={color} medium mono={mono} size={mono ? 14 : 16} lines={lines}>{title}</Label> : title}
      {typeof note === 'string' ? <Hint lines={lines}>{note}</Hint> : note}
    </View>
    {end ?? (!!onPress && <ChevronRight color={t.dim} size={18} />)}
  </Tap>
}
export function Tag({ children, color, solid, mono }: { children: ReactNode; color?: string; solid?: boolean; mono?: boolean }) {
  const t = useTheme()
  const ink = color ?? t.mid
  return <View style={{ alignSelf: 'center', maxWidth: '100%', backgroundColor: solid ? t.fill : color ? pillBackground(t,color) : t.hover,
    paddingHorizontal: 6, paddingVertical: 2, borderWidth: 1, borderColor: color ? color + '57' : t.edge, borderRadius: 5 }}>
    <Label mono={mono} color={solid ? t.ink : ink} strong={solid} size={12} lines={1}>{children}</Label>
  </View>
}
// Solid for what is there, a ring for the rest, an arc that turns while an
// agent works and a dashed ring only when its state is not known.
export function Dot({ color, halo, hollow, working, unknown }: {
  color?: string; halo?: boolean; hollow?: boolean; working?: boolean; unknown?: boolean
}) {
  const t = useTheme()
  const c = color ?? t.accent
  return <View style={[center, { width: 16, height: 16, borderRadius: 8, backgroundColor: halo ? c + '40' : 'transparent' }]}>
    {working ? <Turning color={c} /> : unknown ? <Ring color={c} dashes={[2.6, 1.69]} /> :
      <View style={hollow ? { height: 9, width: 9, borderColor: c, borderWidth: 1.5, borderRadius: 5 } :
        { height: 8, width: 8, backgroundColor: c, borderRadius: 4 }} />}
  </View>
}
// The dashes add up to a whole circle, so none is cut short.
function Ring({ color, dashes }: { color: string; dashes: [number, number] }) {
  return <Svg width={11} height={11} viewBox="0 0 11 11">
    <Circle cx={5.5} cy={5.5} r={4.1} fill="none" stroke={color} strokeWidth={1.6} strokeDasharray={dashes} />
  </Svg>
}
function Turning({ color }: { color: string }) {
  const still = useReducedMotion()
  const [turn] = useState(() => new Animated.Value(0))
  useEffect(() => {
    if (still) return
    const loop = Animated.loop(Animated.timing(turn, {
      toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true, isInteraction: false
    }))
    loop.start()
    return () => loop.stop()
  }, [still, turn])
  return <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
    <Ring color={color} dashes={[18.4, 7.36]} />
  </Animated.View>
}
// A number on a tab or a segment. It keeps its shape at any text size.
export function Count({ n, quiet }: { n: number; quiet?: boolean }) {
  const t = useTheme()
  const height = 18 * capped(useScale())
  return <View style={[center, { minWidth: height, height, paddingHorizontal: 5, borderRadius: height / 2, backgroundColor: quiet ? t.edge : t.fill }]}>
    <Label cap={barScale} color={quiet ? t.mid : t.ink} size={12} strong>{n > 99 ? '99+' : n}</Label>
  </View>
}
export function Section({ title, children, end, style }: { title: string; children?: ReactNode; end?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  // Like a banner, an action that no longer fits goes below the whole title
  // instead of leaving it a column one letter wide.
  const width = titleShare(useScale())
  return <View style={[row, inset, { flexWrap: 'wrap', alignContent: 'center', rowGap: 2, minHeight: 42, marginTop: 10 }, style]}>
    <View style={[row, fill, { gap: 6, minWidth: width }]}>
      {children}<Label accessibilityRole="header" style={fill} size={13} medium color={t.mid}>{title}</Label>
    </View>
    {end}
  </View>
}
export function Bar({ children, style, panel }: { children: ReactNode; style?: StyleProp<ViewStyle>; panel?: boolean }) {
  const t = useTheme()
  const sheet = useContext(SheetContext)
  return <View style={[row, { minHeight: touch + 4, paddingHorizontal: 12, paddingVertical: 4, gap: 6,
    borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: panel || sheet ? t.panel : t.bg }, style]}>{children}</View>
}
export const backIcon = android ? ArrowLeft : ChevronLeft
export function Title({ title, subtitle, end, back = pop }: { title: string; subtitle?: string; end?: ReactNode; back?: Run | false }) {
  const scale = useScale()
  const sheet = useContext(SheetContext)
  const inner = back && (!sheet || back !== pop) ? <IconButton label="Volver" icon={backIcon} size={android ? 20 : 24} onPress={back} /> : null
  const lines = scale >= large ? 2 : 1
  if (sheet) {
    const below = !!end && scale >= large
    return <View style={{ paddingVertical: 6, paddingLeft: inner ? 2 : 18, paddingRight: 6 }}>
      <View style={[row, { gap: 4 }]}>
        {inner}
        <View style={fill}>
          <Label accessibilityRole="header" cap={2} size={19} strong lines={2}>{title}</Label>
          {!!subtitle && <Hint cap={2} lines={lines}>{subtitle}</Hint>}
        </View>
        {!below && end}
        <IconButton target={sheet.target} label="Cerrar" icon={X} onPress={sheet.close} />
      </View>
      {below && <View style={row}>{end}</View>}
    </View>
  }
  return <Bar style={{ paddingLeft: back ? 2 : 16, paddingRight: 6, gap: 4, flexWrap: 'wrap', alignContent: 'center' }}>
    <View style={[row, fill, { gap: 4, minWidth: titleShare(scale, 33) }]}>
      {inner}
      <View style={fill}>
        <Label accessibilityRole="header" cap={2} medium lines={lines}>{title}</Label>
        {!!subtitle && <Hint cap={2} lines={lines}>{subtitle}</Hint>}
      </View>
    </View>
    {end}
  </Bar>
}
export function Dock({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  return <View style={[row, inset, { paddingVertical: 9, gap: 8, borderTopColor: t.edge, borderTopWidth: 1, backgroundColor: t.panel }, style]}>{children}</View>
}
export function Scroll({ children, style, id, horizontal, keepKeyboard }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; id?: string; horizontal?: boolean; keepKeyboard?: boolean
}) {
  const initial = id ? useNavigation.getState().positions[id] ?? 0 : 0
  const sheet = useContext(SheetContext)
  // iOS moves what a list shows when any keyboard opens, even a sheet's.
  const covered = useContext(Covered)
  // A sheet is as high as what it shows, and scrolls when that is too much.
  return <ScrollView horizontal={horizontal} style={horizontal ? { flexGrow: 0 } : sheet && !sheet.tall ? { flexGrow: 0, flexShrink: 1 } : fill}
    keyboardShouldPersistTaps="handled" keyboardDismissMode={keepKeyboard ? 'none' : 'on-drag'} automaticallyAdjustKeyboardInsets={!covered}
    contentOffset={{ x: horizontal ? initial : 0, y: horizontal ? 0 : initial }}
    onScroll={id ? e => { const { x, y } = e.nativeEvent.contentOffset; useNavigation.getState().positions[id] = horizontal ? x : y } : undefined}
    scrollEventThrottle={100} contentContainerStyle={[!horizontal && { paddingBottom: 26 }, style]}>{children}</ScrollView>
}
// The number after a title is drawn in a pill and spoken with it.
export function Options<T extends string>({ value, values, onChange }: { value: T; values: [T, string, number?][]; onChange: (v: T) => unknown }) {
  const t = useTheme()
  // Measure each label at its natural width. A single wrapping row avoids
  // reserving an empty second line after a font or pane size change.
  return <View style={{ flexDirection:'row', flexWrap:'wrap', gap:2, borderRadius:12,
    backgroundColor:t.panel, padding:3, borderWidth:1, borderColor:t.line }}>
    {values.map(([k, title, count]) => <Tap key={k} radio label={title + (count ? ', ' + count : '')} selected={k === value} onPress={() => onChange(k)}
      style={[row, center, { gap: 5, flexGrow: 1, minWidth: touch, maxWidth: '100%', paddingHorizontal: 6, paddingVertical: 6, borderRadius: 9, minHeight: touch }]}>
      <Label style={{ flexShrink: 1, textAlign: 'center' }} size={14} color={k === value ? t.text : t.dim} medium>{title}</Label>
      {!!count && <Count quiet n={count} />}
    </Tap>)}
  </View>
}
export function Banner({ children, title, details, icon: Glyph = AlertCircle, color, onPress, action }: {
  action?: ReactNode; children?: ReactNode; title: string; details?: ReactNode; icon?: Icon; color?: string; onPress?: Run
}) {
  const t = useTheme()
  const ink = color ?? t.warn
  const width = titleShare(useScale(), 40)
  // Keep the icon and the whole message together. Wrap a wide action below
  // instead of letting it take the title's last column in a narrow pane.
  const style: ViewStyle[] = [row, inset, { flexWrap: 'wrap', minHeight: onPress ? touch : 42, paddingVertical: 9,
    backgroundColor: ink+'12', borderBottomWidth: 1, borderBottomColor: ink+'47' }]
  const message: ViewStyle[] = [row, fill, { minWidth: width }]
  const text = <>
    <Glyph size={18} color={ink} />
    <View style={[fill, { gap: 4 }]}>
      <Label medium size={14} color={ink}>{title}</Label>
      {details}
    </View>
  </>
  if (onPress && !action) return <Tap style={style} onPress={onPress}><View style={message}>{text}</View>{children}</Tap>
  return <View style={style}>
    {onPress ? <Tap style={[message, { minHeight: touch }]} onPress={onPress}>{text}</Tap> : <View style={message}>{text}</View>}
    {children}
    {action}
  </View>
}
export function Empty({ title, note, icon: Glyph, children }: { title: string; note?: string; icon?: Icon; children?: ReactNode }) {
  const t = useTheme()
  return <Scroll style={[center, { flexGrow: 1, padding: 28, gap: 14 }]}>
    {Glyph && <Glyph size={32} color={t.dim} strokeWidth={1.65} />}
    <Label strong size={19} style={{ textAlign: 'center' }}>{title}</Label>
    {!!note && <Label size={15} color={t.mid} style={{ maxWidth: 430, textAlign: 'center' }}>{note}</Label>}
    {children}
  </Scroll>
}
export function AccessNote({grant}:{grant:Grant}) {
  const t=useTheme()
  return <Banner icon={LockKeyhole} color={t.mid} title={accessHelp([grant])}/>
}
export function Denied({ grant }: { grant: Grant }) {
  return <Empty icon={LockKeyhole} title={'Falta el permiso «' + grantNames[grant] + '»'} note={accessHelp([grant])} />
}
export function Busy({ label }: { label?: string }) {
  const t = useTheme()
  const sheet = useContext(SheetContext)
  return <View style={[sheet && !sheet.tall ? { minHeight: 200 } : fill, center, { padding: 20, gap: 10 }]}><ActivityIndicator color={t.accent} />{!!label && <Hint>{label}</Hint>}</View>
}
export function Failure({ error, retry }: { error: unknown; retry?: Run }) {
  return <Empty title={message(error)} icon={AlertCircle}>{retry && <Button onPress={retry}>Volver a comprobar</Button>}</Empty>
}
