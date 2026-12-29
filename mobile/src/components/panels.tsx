import { createContext, Fragment, useContext, useRef, useState, type ReactNode, type ComponentRef } from 'react'
import { AccessibilityInfo, PanResponder, View } from 'react-native'
import { movedDivider, paneWidths, panelSizes, type PanelLayout } from '../theme/geometry'
import { PaneId } from '../stores/window'
import { touch, useSize, useTheme } from '../theme'
import { prefer, usePreferences } from '../stores/preferences'
import { fill } from './ui'

const Bounds = createContext(0)
export function usePanel() {
  const size = useSize()
  const width = useContext(Bounds) || size.w
  return { ...size, width, narrow: width / size.scale < 500 }
}
export interface Pane { id: string; content: ReactNode }

function Divider({ width, clamp, save }: {
  width: number; clamp: (n: number) => number; save: (n: number) => void
}) {
  const t = useTheme()
  const start = useRef(width)
  const [drag, preview] = useState<number>()
  const active = drag!==undefined
  const [hover, over] = useState(false)
  const latest = useRef({width,clamp,save})
  latest.current = {width,clamp,save}
  // Move just the handle during a drag. A diff may switch between unified
  // and parallel and a live terminal may reflow when we commit the width.
  const [pan] = useState(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > Math.abs(dy),
    onPanResponderGrant: () => { start.current = latest.current.width; preview(0) },
    onPanResponderMove: (_, { dx }) => preview(latest.current.clamp(start.current + dx)-start.current),
    onPanResponderRelease: (_, { dx }) => { preview(undefined); if (Math.abs(dx)>1) latest.current.save(start.current + dx) },
    onPanResponderTerminate: () => preview(undefined)
  }))
  return <View pointerEvents="box-none" style={{width:touch,marginHorizontal:(1-touch)/2,zIndex:5,justifyContent:'center'}}>
    <View pointerEvents="none" style={{position:'absolute',top:0,bottom:0,width:1,left:(touch-1)/2+(drag??0),
      backgroundColor:active?t.accent:t.line}}/>
    <View {...pan.panHandlers} onPointerEnter={()=>over(true)} onPointerLeave={()=>over(false)} accessible accessibilityRole="adjustable" accessibilityLabel="Ancho del panel"
      accessibilityValue={{ text: Math.round(width) + ' puntos' }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => save(width + (e.nativeEvent.actionName === 'increment' ? 36 : -36))}
      style={{width:touch,height:touch+20,alignItems:'center',justifyContent:'center'}}>
      <View style={{width:active || hover?5:3,borderRadius:2,height:36,transform:[{translateX:drag??0}],
        backgroundColor:active || hover?t.accent:t.dim}} />
    </View>
  </View>
}

// A stable view per ID keeps native editors and terminals attached through folds.
export function Panels({ panes, layout, selected, touched, nativeFocus, keyboard, accent, focus }: {
  layout: PanelLayout
  panes: Pane[]
  selected: string
  touched: (id: string) => void
  nativeFocus: (id:string) => void
  keyboard: boolean
  accent: string
  focus: { current: (id: string) => void }
}) {
  const { w, scale, book } = useSize()
  const saved = usePreferences(s => s.panelSizes[layout])
  const refs = useRef(new Map<string, ComponentRef<typeof View>>())
  const count = panes.length
  const width = count === 1 && book ? Math.max(book.before,book.after) : w
  const [a,b] = saved ?? panelSizes[layout]
  const widths = paneWidths(width,scale,count,a,b,book)
  focus.current = id => {
    const target = refs.current.get(id)
    if (!target) return
    target.focus()
    AccessibilityInfo.sendAccessibilityEvent(target,'focus')
  }
  function clamp(i:number,n:number) {
    const [left,right]=movedDivider(widths,scale,i,n)
    return paneWidths(width,scale,count,left,right)[i]
  }
  function save(i:number,n:number) {
    const value=movedDivider(widths,scale,i,n)
    void prefer({panelSizes:{...usePreferences.getState().panelSizes,[layout]:value}})
  }
  return <View style={[fill, { flexDirection: 'row' }, book && count === 1 && book.after > book.before && { justifyContent:'flex-end' }]}>
    {panes.map(({ id, content }, i) => <Fragment key={id}>
      <View ref={view=>{ if (view) refs.current.set(id,view); else refs.current.delete(id) }} focusable={count>1}
        onTouchStart={()=>touched(id)} onPointerDown={()=>touched(id)} onFocusCapture={()=>nativeFocus(id)}
        style={{ width: widths[i], overflow: 'hidden' }}>
        <PaneId.Provider value={id}>
          <Bounds.Provider value={widths[i]}>{content}</Bounds.Provider>
        </PaneId.Provider>
        {selected===id && count>1 && <View pointerEvents="none" style={{
          position:'absolute', left:0, top:0, right:0, height:keyboard?3:2, backgroundColor:accent
        }}/>}
      </View>
      {i < count - 1 && (book ? <View style={{width:book.gap}}/> :
        <Divider key={[layout,count,width,scale].join('/')} width={widths[i]} clamp={n=>clamp(i,n)} save={n=>save(i,n)} />)}
    </Fragment>)}
  </View>
}
