// One visible decision, tied to the snapshot and destination the user saw.
import { useEffect, useLayoutEffect, useMemo, useState, useRef, type ReactNode } from 'react'
import { FlatList, Keyboard, Modal, Pressable, ScrollView, View, type KeyboardTypeOptions } from 'react-native'
import { KeyboardFrame } from './keyboardFrame'
import { SheetWindow } from './windowView'
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated'
import { CheckSquare, Square, Check, X } from './icons'
import { create } from 'zustand'
import { useSize, useTheme } from '../theme'
import { useKeyboard } from './keyboard'
import { useWindowState } from '../stores/window'
import { sheetMargins, sheetPadding } from '../theme/geometry'
import { useLink } from '../connection/session'
import { Bar, Button, Find, Hint, IconButton, Label, Line, Row, TextBox, fill, focusTap, inset, lastTap, row, type Icon } from './ui'

export interface Choice<V extends string = string> {
  label: string
  value: V
  note?: string
  icon?: Icon
  danger?: boolean
  disabled?: boolean
  checked?: boolean
}
interface Options {
  title: string
  note?: string
  confirm?: string
  dismissOnly?: boolean
  onlineOnly?: boolean
  danger?: boolean
  content?: ReactNode
  input?: { value: string; placeholder?: string; multiline?: boolean; mono?: boolean; keyboard?: KeyboardTypeOptions; allowEmpty?: boolean; validate?:(text:string)=>string|undefined }
  choices?: Choice[]
  filterLabel?:string
  terminalControl?:string
  review?: symbol
  multiple?: { choices:Choice[]; select:(values:string[])=>void }
}
let sequence = 0
let visibleSheets = 0
type Dialog = Options & { id: number; settle: (value: string | null) => void; epoch: number }
const useDialog = create<{ dialog?: Dialog }>(() => ({}))
function open(options: Options) {
  return new Promise<string | null>(resolve => {
    closeDialog()
    useDialog.setState({ dialog: { ...options, id: ++sequence, settle: resolve, epoch: useLink.getState().epoch } })
  })
}
export function closeDialog(value: string | null = null) {
  const d = useDialog.getState().dialog
  if (d) {
    useDialog.setState({ dialog: undefined })
    d.settle(d.epoch === useLink.getState().epoch ? value : null)
  }
}
// Only dismiss the sheet that was opened with this terminal's lease.
// Losing control in a second pane must not interrupt another input.
export function closeControlDialog(session:string) {
  if (useDialog.getState().dialog?.terminalControl===session) closeDialog()
}
export const choose = <V extends string>(title: string, choices: Choice<V>[], note?: string,filterLabel?:string,terminalControl?:string) =>
  open({ title, choices, note,filterLabel,terminalControl }) as Promise<V | null>
export async function chooseMany(title:string,choices:Choice[],note?:string) {
  let selected:string[]=[]
  const result=await open({title,note,multiple:{choices,select:values=>{selected=values}}})
  return result===null?null:selected
}
export const confirm = async (title: string, note: string, label: string, danger = false, content?: ReactNode,terminalControl?:string) =>
  (await open({ title, note, confirm: label, danger, content,terminalControl })) !== null

// A confirmation belongs to one open form and the version that Git will
// check again on the Mac. Never dismiss a different pane's newer dialog.
export function useReviewConfirm(form: object, version: string, enabled: boolean) {
  const review = useMemo(() => Symbol(), [form, version, enabled])
  const active = useRef<symbol | undefined>(undefined)
  useLayoutEffect(() => {
    if (!enabled) return
    active.current = review
    return () => {
      active.current = undefined
      if (useDialog.getState().dialog?.review === review) closeDialog()
    }
  }, [review, enabled])
  return async (title: string, note: string, label: string, danger = false, content?: ReactNode) => {
    if (active.current !== review) return false
    const answer = await open({ title, note, confirm: label, danger, content, review, onlineOnly: true })
    return answer !== null && active.current === review
  }
}

export const inform = (title:string,content:ReactNode,label:string) =>
  open({title,content,confirm:label,dismissOnly:true})
export const transfer = async (title:string,content:ReactNode,label:string) =>
  (await open({title,content,confirm:label,onlineOnly:true})) !== null
export const ask = (title: string, placeholder: string, value = '', options?: Partial<NonNullable<Options['input']>> & { note?: string; confirm?: string }) =>
  open({ title, note: options?.note, input: { placeholder, value, ...options }, confirm: options?.confirm ?? 'Continuar' })

export function Sheet({ onClose, title, note, children, list, actions }: {
  onClose: () => void; title: string; note?: string; children: ReactNode; list?:boolean; actions?: ReactNode
}) {
  const t = useTheme()
  const { compact, h, insets, fold, scale } = useSize()
  const keyboard = useKeyboard()
  const margins = sheetMargins(fold,keyboard)
  // Keep the entire confirmation row visible on a tall screen. On a
  // tabletop, behind a keyboard or with a long title the user needs the
  // available height to read the content and then scroll to the actions.
  const [headerHeight, measureHeader] = useState(0)
  const [actionHeight, measureActions] = useState(0)
  const docked = !keyboard && fold?.axis !== 'horizontal' && h*.9 - headerHeight - actionHeight > 224*scale
  const footer = actions && <View onLayout={e=>measureActions(e.nativeEvent.layout.height)}>{actions}</View>
  const origin=useRef(lastTap())
  const close=useRef(null)
  useLayoutEffect(() => {
    visibleSheets++
    useWindowState.setState({modal:true})
    return () => {
      if (--visibleSheets === 0) useWindowState.setState({modal:false})
      requestAnimationFrame(()=>{if (!useWindowState.getState().modal) focusTap(origin.current)})
    }
  },[])
  return <Modal visible transparent onShow={()=>{ if (!Keyboard.isVisible()) focusTap(close) }} onRequestClose={onClose} statusBarTranslucent animationType="none">
    <SheetWindow><KeyboardFrame>
      <Animated.View entering={FadeIn.duration(115)} style={[fill, { backgroundColor: t.overlay, justifyContent: keyboard && fold?.axis==='horizontal' ? 'flex-start' : compact ? 'flex-end' : 'center', alignItems: 'center' }]}>
        <Pressable onPress={onClose} accessible={false} focusable={false} style={{ position: 'absolute', inset: 0 }} />
        <View style={[{ alignSelf:'stretch',flexShrink:1,alignItems:'center' },sheetPadding(insets,compact,fold),
          fold && { flex:1,justifyContent:keyboard && fold.axis==='horizontal'?'flex-start':'center' },margins]}>
        <Animated.View entering={FadeInDown.duration(160)} accessibilityViewIsModal
          style={{ backgroundColor: t.panel, borderWidth: 1, borderColor: t.edge, width: '100%', maxWidth: 560, maxHeight: fold ? '98%' : Math.min(h, h * .9 + 12),
            borderRadius: 19, ...(compact && !fold ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 } : {}), paddingBottom: compact && !fold ? Math.max(insets.bottom, 14) : 14 }}>
          <View onLayout={actions ? e=>measureHeader(e.nativeEvent.layout.height) : undefined}
            style={[row, { paddingLeft: 18, paddingRight: 6, paddingVertical: 6 }]}>
            <Label style={fill} size={19} strong>{title}</Label>
            <IconButton target={close} label="Cerrar" icon={X} onPress={onClose} />
          </View>
          {list?children:<ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }}>
            {!!note && <Label size={15} color={t.mid} style={[inset, { marginBottom: 15 }]}>{note}</Label>}
            {children}
            {!docked && footer}
          </ScrollView>}
          {docked && footer}
        </Animated.View>
        </View>
      </Animated.View>
    </KeyboardFrame></SheetWindow>
  </Modal>
}
function Multiple({ d, list }: {d:Dialog;list:NonNullable<Options['multiple']>}) {
  const {h}=useSize(), t=useTheme()
  const [picked,set]=useState(()=>new Set(list.choices.filter(c=>c.checked&&!c.disabled).map(c=>c.value)))
  const [search,filter]=useState('')
  const needle=search.toLocaleLowerCase().trim()
  const choices=list.choices.filter(c=>c.label.toLocaleLowerCase().includes(needle))
  function accept() {
    list.select(list.choices.filter(c=>picked.has(c.value)).map(c=>c.value))
    closeDialog('')
  }
  return <Sheet title={d.title} onClose={()=>closeDialog()} list>
    {!!d.note && <Hint style={inset} lines={2}>{d.note}</Hint>}
    <Bar><Find value={search} set={filter} placeholder="Filtrar por ruta"/></Bar>
    <FlatList keyboardShouldPersistTaps="handled" style={{flexShrink:1,flexGrow:0,height:Math.min(h*.48,430)}}
      data={choices} extraData={picked} keyExtractor={c=>c.value}
      ListEmptyComponent={<Hint style={inset}>Sin coincidencias.</Hint>}
      renderItem={({item:c})=>{
        const on=picked.has(c.value)
        return <Row title={c.label} note={c.note} mono divider label={c.label}
          checked={on} style={{backgroundColor:on?t.selected:undefined}} color={on?t.accent:undefined} disabled={c.disabled} end={false} icon={on?CheckSquare:Square}
          onPress={()=>set(before=>{
            const next=new Set(before)
            if (next.has(c.value)) next.delete(c.value)
            else next.add(c.value)
            return next
          })}/>
      }}/>
    <View style={[row,inset,{marginTop:10}]}>
      <Button variant="quiet" onPress={()=>closeDialog()}>Cancelar</Button>
      <Button style={fill} variant="main" disabled={!picked.size} onPress={accept}>
        {picked.size?'Continuar · '+picked.size:'Elige archivos'}
      </Button>
    </View>
  </Sheet>
}
function Searchable({d}:{d:Dialog}) {
  const {h}=useSize()
  const [query,filter]=useState('')
  const fold=(s:string)=>s.toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
  const needle=fold(query.trim())
  const choices=d.choices?.filter(c=>fold(c.label).includes(needle))
  return <Sheet title={d.title} onClose={()=>closeDialog()} list>
    {!!d.note && <Hint style={inset} lines={2}>{d.note}</Hint>}
    <Bar><Find value={query} set={filter} placeholder={d.filterLabel!}/></Bar>
    <FlatList keyboardShouldPersistTaps="handled" style={{flexShrink:1,flexGrow:0,height:Math.min(h*.5,460)}}
      data={choices} keyExtractor={c=>c.value}
      ListEmptyComponent={<Hint style={inset}>Sin coincidencias.</Hint>}
      renderItem={({item:c})=><Row title={c.label} note={c.note} label={c.label.trim()} icon={c.icon} disabled={c.disabled}
        radio={c.checked!==undefined} selected={c.checked} divider end={false} onPress={()=>closeDialog(c.value)}/>}/>
  </Sheet>
}
function DialogBody({ dialog: d }: { dialog: Dialog }) {
  const online=useLink(s=>s.status==='online')
  const [text, set] = useState(d.input?.value ?? '')
  const error=text.trim()?d.input?.validate?.(text):undefined
  const t = useTheme()
  if (d.multiple) return <Multiple d={d} list={d.multiple}/>
  if (d.filterLabel) return <Searchable d={d}/>
  const disabled = !!error || (d.onlineOnly && !online) || (!!d.input && !d.input.allowEmpty && !text.trim())
  const actions = d.confirm && <View style={[row, inset, { marginTop: 16, flexWrap: 'wrap' }]}>
    {!d.dismissOnly && <Button variant="quiet" onPress={() => closeDialog()}>Cancelar</Button>}
    <Button style={{flexGrow:1,flexBasis:142,flexShrink:1}} variant={d.danger ? 'danger' : 'main'}
      disabled={disabled} onPress={() => closeDialog(text)}>{d.confirm}</Button>
  </View>
  return <Sheet title={d.title} note={d.note} onClose={() => closeDialog()} actions={actions}>
    {d.choices?.map(choice => <View key={choice.value}><Line />
      <Row icon={choice.icon} color={choice.danger ? t.bad : undefined} title={choice.label} note={choice.note}
        radio={choice.checked !== undefined} selected={choice.checked} style={{ backgroundColor: undefined }}
        disabled={choice.disabled} onPress={() => closeDialog(choice.value)} end={choice.checked ? <Check size={18} color={t.accent} /> : false} />
    </View>)}
    {d.content}
    {d.input && <View style={[inset, { gap: 7 }]}>
      {!!d.input.placeholder && <Hint>{d.input.placeholder}</Hint>}
      <TextBox accessibilityLabel={d.input.placeholder ?? d.title} autoFocus value={text} onChangeText={set}
        multiline={d.input.multiline} mono={d.input.mono} keyboardType={d.input.keyboard}
        style={d.input.multiline ? { minHeight: 112, maxHeight: 300 } : {}} />
      {error && <Label size={14} color={t.bad} accessibilityLiveRegion="polite">{error}</Label>}
    </View>}
    {d.onlineOnly && !online && <Hint style={[inset,{marginTop:10}]} color={t.warn}>Esperando a que se restablezca la conexión con el Mac.</Hint>}
  </Sheet>
}
export function DialogHost() {
  const d = useDialog(s => s.dialog)
  const epoch = useLink(s => s.epoch)
  useEffect(() => () => closeDialog(), [epoch])
  return d && d.epoch === epoch ? <DialogBody key={d.id} dialog={d} /> : null
}
