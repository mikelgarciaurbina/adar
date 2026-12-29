import { createContext, useContext, useId, useLayoutEffect, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { useWindowState } from '../stores/window'
import { useSize, useTheme } from '../theme'

export const LowerNavigation = createContext<ReactNode>(null)

// Keep the same element tree when moving an editor or terminal onto one half.
// Reserve the full bottom half plus the hinge, so the flex area above the tools
// shrinks by the exact amount, including any title or connection notices.
export function FoldActions({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  const { table } = useSize()
  const id = useId()
  const t = useTheme()
  const nav = useContext(LowerNavigation)
  const open = !!table && !!nav
  useLayoutEffect(()=>{
    if (!open) return
    useWindowState.setState({ lower: id })
    return () => { if (useWindowState.getState().lower===id) useWindowState.setState({lower:undefined}) }
  },[id,open])
  return <View style={open ? { height:table.after,marginTop:table.gap,backgroundColor:t.panel } : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled scrollEnabled={open}
      style={open ? {flex:1} : {flexGrow:0,flexShrink:0}} contentContainerStyle={{flexGrow:0}}>
      {children}
      {open && extra}
    </ScrollView>
    {open && nav}
  </View>
}
