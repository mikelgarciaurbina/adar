import { useRef, useState, type ReactNode, type Ref, type ComponentRef } from 'react'
import {
  AccessibilityInfo, ActivityIndicator, Pressable, ScrollView, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle
} from 'react-native'
import { AlertCircle, ArrowLeft, ChevronRight, LockKeyhole, Search, X, type LucideIcon } from 'lucide-react-native'
import Svg, { Path } from 'react-native-svg'
import { accessHelp } from '../connection/permissions'
import { grantNames, type Grant } from '@adar/mobile-protocol'
import { usePreferences } from '../stores/preferences'
import { useShortcut } from '../stores/window'
import { pop, useNavigation } from '../stores/navigation'
import { notify } from '../connection/session'
import { message } from '../connection/transport'
import { fonts, pillBackground, touch, useTheme } from '../theme'

export type Icon = LucideIcon
export type Run = () => unknown
export const fill: ViewStyle = { flex: 1, minWidth: 0 }
export const inset: ViewStyle = { paddingHorizontal: 16 }
export const row: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 10 }
export const center: ViewStyle = { justifyContent: 'center', alignItems: 'center' }
export function perform(fn?: Run) {
  if (!fn) return
  try { Promise.resolve(fn()).catch(e => notify(message(e))) }
  catch (e) { notify(message(e)) }
}

export function Label({ size = 16, color, mono, strong, medium, style, lines, ...props }: TextProps & {
  size?: number; color?: string; mono?: boolean; strong?: boolean; medium?: boolean; lines?: number
}) {
  const t = useTheme()
  const scale = usePreferences(s => s.scale)
  const fontFamily = mono ? strong ? fonts.monoStrong : fonts.mono : strong ? fonts.strong : medium ? fonts.medium : fonts.normal
  return <Text numberOfLines={lines} {...props} style={[{ color: color ?? t.text, fontSize: size * scale,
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
export function Tap({ onPress, onLongPress, longPressLabel, children, label, style, disabled, selected, checked, expanded, radio, testID, hitSlop, target }: {
  onPress?: Run; onLongPress?: Run; longPressLabel?: string; children: ReactNode; label?: string; style?: StyleProp<ViewStyle>
  disabled?: boolean; selected?: boolean; checked?:boolean; expanded?:boolean; radio?:boolean; testID?: string; hitSlop?: number; target?:TapRef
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
    accessibilityRole={radio?'radio':checked!==undefined?'switch':onPress ? 'button' : undefined} accessibilityLabel={label}
    accessibilityState={{ disabled, selected, expanded, checked: radio ? !!selected : checked }} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
    onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
    style={({ pressed }) => [selected && { backgroundColor: t.selected }, hover && !inactive && { backgroundColor: t.hover },
      style, disabled && { opacity: .46 }, pressed && { opacity: .66 },
      focus && { outlineColor: t.accent, outlineWidth: 2, outlineOffset: -2 }]}>
    {children}
  </Pressable>
}
export function IconButton({ icon: Glyph, label, onPress, size = 20, color, selected, disabled, width = touch, style, target }: {
  icon: Icon; label: string; onPress: Run; size?: number; color?: string; selected?: boolean; disabled?: boolean
  width?: number; style?: StyleProp<ViewStyle>; target?: TapRef
}) {
  const t = useTheme()
  return <Tap target={target} label={label} onPress={onPress} disabled={disabled} selected={selected}
    style={[center, { width, height: touch, borderRadius: 10 }, style]}>
    <Glyph color={color ?? t.mid} size={size} strokeWidth={1.75} />
  </Tap>
}
type Variant = 'normal' | 'main' | 'quiet' | 'danger' | 'link'
export function Button({ children, icon: Glyph, onPress, variant = 'normal', disabled, busy, small, style, label, testID }: {
  children: ReactNode; icon?: Icon; onPress: Run; variant?: Variant; disabled?: boolean; busy?: boolean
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
    <Label style={{ flexShrink: 1, textAlign: 'center' }} size={small ? 14 : 15} color={color} strong={variant === 'main'} medium={variant !== 'main'}>{children}</Label>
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

export function Row({ icon: Glyph, color, title, note, onPress, end, selected, radio, style, mono, lines, divider, disabled, label, onLongPress }: {
  icon?: Icon; color?: string; title: ReactNode; note?: ReactNode; onPress?: Run; end?: ReactNode
  selected?: boolean; radio?:boolean; mono?: boolean; lines?: number; style?: StyleProp<ViewStyle>; divider?: boolean; disabled?: boolean; label?: string; onLongPress?: Run
}) {
  const t = useTheme()
  return <Tap onPress={onPress} radio={radio} selected={selected} disabled={disabled} label={label} onLongPress={onLongPress}
    style={[row, inset, { minHeight: touch + (note ? 14 : 4), paddingVertical: 9, borderBottomWidth: divider ? 1 : 0, borderBottomColor: t.line }, style]}>
    {Glyph && <Glyph size={20} color={color ?? t.mid} strokeWidth={1.65} />}
    <View style={[fill, { gap: 2 }]}>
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
export function Dot({ color, halo, hollow }: { color?: string; halo?: boolean; hollow?: boolean }) {
  const t = useTheme()
  const c = color ?? t.accent
  return <View style={[center, { width: 16, height: 16, borderRadius: 8, backgroundColor: halo ? c + '40' : 'transparent' }]}>
    <View style={{ height: 8, width: 8, backgroundColor: hollow ? 'transparent' : c, borderColor: c,
      borderWidth: 1, borderStyle: hollow ? 'dashed' : 'solid', borderRadius: 4 }} />
  </View>
}
export function Section({ title, children, end, style }: { title: string; children?: ReactNode; end?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme()
  return <View style={[row, inset, { minHeight: 42, marginTop: 10 }, style]}>
    {children}<Label accessibilityRole="header" style={fill} size={13} medium color={t.mid}>{title}</Label>{end}
  </View>
}
export function Bar({ children, style, panel }: { children: ReactNode; style?: StyleProp<ViewStyle>; panel?: boolean }) {
  const t = useTheme()
  return <View style={[row, { minHeight: touch + 4, paddingHorizontal: 12, paddingVertical: 4, gap: 6,
    borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: panel ? t.panel : t.bg }, style]}>{children}</View>
}
export function Title({ title, subtitle, end, back = pop }: { title: string; subtitle?: string; end?: ReactNode; back?: Run | false }) {
  return <Bar style={{ paddingLeft: back ? 2 : 16, paddingRight: 6, gap: 4 }}>
    {back && <IconButton label="Volver" icon={ArrowLeft} onPress={back} />}
    <View style={fill}><Label accessibilityRole="header" medium lines={1}>{title}</Label>{!!subtitle && <Hint lines={1}>{subtitle}</Hint>}</View>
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
  return <ScrollView horizontal={horizontal} style={horizontal ? { flexGrow: 0 } : fill}
    keyboardShouldPersistTaps="handled" keyboardDismissMode={keepKeyboard ? 'none' : 'on-drag'} automaticallyAdjustKeyboardInsets
    contentOffset={{ x: horizontal ? initial : 0, y: horizontal ? 0 : initial }}
    onScroll={id ? e => { const { x, y } = e.nativeEvent.contentOffset; useNavigation.getState().positions[id] = horizontal ? x : y } : undefined}
    scrollEventThrottle={100} contentContainerStyle={[!horizontal && { paddingBottom: 26 }, style]}>{children}</ScrollView>
}
export function Options<T extends string>({ value, values, onChange }: { value: T; values: [T, string][]; onChange: (v: T) => unknown }) {
  const t = useTheme()
  // Measure each label at its natural width. A single wrapping row avoids
  // reserving an empty second line after a font or pane size change.
  return <View style={{ flexDirection:'row', flexWrap:'wrap', gap:2, borderRadius:12,
    backgroundColor:t.panel, padding:3, borderWidth:1, borderColor:t.line }}>
    {values.map(([k, title]) => <Tap key={k} radio label={title} selected={k === value} onPress={() => onChange(k)}
      style={[center, { flexGrow: 1, minWidth: touch, maxWidth: '100%', paddingHorizontal: 6, paddingVertical: 6, borderRadius: 9, minHeight: touch }]}>
      <Label style={{ textAlign: 'center' }} size={14} color={k === value ? t.text : t.dim} medium>{title}</Label>
    </Tap>)}
  </View>
}
export function Banner({ children, title, details, icon: Glyph = AlertCircle, color, onPress, action }: {
  action?: ReactNode; children?: ReactNode; title: string; details?: ReactNode; icon?: Icon; color?: string; onPress?: Run
}) {
  const t = useTheme()
  const ink = color ?? t.warn
  // Keep the icon and the whole message together. Wrap a wide action below
  // instead of letting it take the title's last column in a narrow pane.
  const style: ViewStyle[] = [row, inset, { flexWrap: 'wrap', minHeight: onPress ? touch : 42, paddingVertical: 9,
    backgroundColor: ink+'12', borderBottomWidth: 1, borderBottomColor: ink+'47' }]
  const message: ViewStyle[] = [row, { flexBasis: 154, flexGrow: 1, flexShrink: 1, minWidth: 0 }]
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
  return <View style={[fill, center, { padding: 20, gap: 10 }]}><ActivityIndicator color={t.accent} />{!!label && <Hint>{label}</Hint>}</View>
}
export function Failure({ error, retry }: { error: unknown; retry?: Run }) {
  return <Empty title={message(error)} icon={AlertCircle}>{retry && <Button onPress={retry}>Volver a comprobar</Button>}</Empty>
}
// Reuse the formatter across virtualized lists. Building a new one per
// commit is especially expensive when first opening an older history.
let shortDate: Intl.DateTimeFormat | undefined
export function age(at: number) {
  const timestamp = at < 1e12 ? at * 1000 : at
  if (!Number.isFinite(timestamp) || Math.abs(timestamp) > 8.64e15) return 'Sin fecha'
  const seconds = Math.max(0, (Date.now() - timestamp) / 1000)
  return seconds < 60 ? 'ahora' : seconds < 3600 ? Math.floor(seconds / 60) + ' min' :
    seconds < 86400 ? Math.floor(seconds / 3600) + ' h' : seconds < 172800 ? 'ayer' :
    seconds < 604800 ? Math.floor(seconds / 86400) + ' d' :
      (shortDate ??= new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' })).format(timestamp)
}
