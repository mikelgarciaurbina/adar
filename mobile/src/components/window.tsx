import { useRef, type ReactNode } from 'react'
import { AppState, Platform, ScrollView, View, type NativeSyntheticEvent } from 'react-native'
import { NativeWindow, WindowRef, type WindowControls } from './windowView'
import { usePreferences } from '../stores/preferences'
import { Tabs } from './navigation'
import { terminals, useLink } from '../connection/session'
import { useNavigation } from '../stores/navigation'
import { useWindowState, type Shortcut, type Rail } from '../stores/window'
import { useSize, useTheme } from '../theme'
import type { Division } from '../theme/geometry'

function press(event: NativeSyntheticEvent<{ command: Shortcut }>) {
  const { shortcut,modal } = useWindowState.getState()
  if (!modal && usePreferences.getState().shortcuts && AppState.currentState === 'active') shortcut?.(event.nativeEvent.command)
}
function divide({ nativeEvent: region }: NativeSyntheticEvent<Division>) {
  useWindowState.setState({ division: region.axis === 'none' ? undefined : region })
}
function railEvent({nativeEvent:{x,y,width,height}}:NativeSyntheticEvent<Rail>) {
  useWindowState.setState({rail:width>0 && height>0 ? {x,y,width,height} : undefined})
}
function SideBar({position}:{position:Rail}) {
  const page = useNavigation(s=>s.pages.at(-1)!)
  const data = useLink(s=>s.data)
  const t = useTheme()
  const focused = useNavigation(s=>s.focused)
  const reviews = useWindowState(s=>s.reviews)
  if (!data || focused) return null
  const p = page.section ? data.projects.find(p=>p.id===page.project) : undefined
  return <ScrollView style={{position:'absolute',top:position.y,left:position.x,width:position.width,height:position.height,
    backgroundColor:t.panel,borderColor:t.edge,borderLeftWidth:position.x>0?1:0,borderRightWidth:position.x>0?0:1}}>
    <Tabs rail page={page} data={data} project={p} pullCount={reviews}/>
  </ScrollView>
}
export function AdarWindow({ children, workspace, hidden }: { children: ReactNode; workspace: boolean; hidden: boolean }) {
  const native = useRef<WindowControls>(null)
  const { book,table,insets } = useSize()
  const enabled = usePreferences(s=>s.shortcuts)
  const { shortcut,terminalInput,modal,rail } = useWindowState()
  const standalone = !workspace && book ? book.before >= book.after
    ? { marginRight:book.after + book.gap + insets.right }
    : { marginLeft:book.before + book.gap + insets.left }
    : !workspace && table ? { height:table.before+insets.top } : undefined
  return <NativeWindow ref={native} style={{ flex:1 }} shortcuts={enabled && !hidden && !modal && !!shortcut}
    onObscured={Platform.OS==='android' ? () => terminals.release() : undefined}
    terminalInput={!!terminalInput} onDivision={divide} onShortcut={press} onRail={railEvent}>
    <View style={[standalone?.height ? undefined : { flex:1 },standalone]}>
      <WindowRef.Provider value={native}>{children}</WindowRef.Provider>
    </View>
    {rail && workspace && !hidden && <SideBar position={rail}/>}
  </NativeWindow>
}
