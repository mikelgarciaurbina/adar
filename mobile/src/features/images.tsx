import { type ReactNode, useMemo, useState } from 'react'
import { PanResponder, PixelRatio, ScrollView, View } from 'react-native'
import { Canvas, Group, Image as Drawing, Rect, rect, Skia } from '@shopify/react-native-skia'
import { ChevronsLeftRight, Minus, Plus } from 'lucide-react-native'
import type { Data, Project } from '@adar/mobile-protocol'
import { Bar, Button, Dock, Empty, Hint, IconButton, Scroll, Title, center, fill, row } from '../components/ui'
import { useTheme, touch } from '../theme'
import { useRead } from '../connection/session'
import { revision } from './diffModel'
import { Wait } from './git'
import { photoInfo,photoLayout } from './imageModel'

type Mode = 'new'|'old'|'slide'|'overlay'|'delta'|'both'
// The Mac already returned the bytes. A native URI loader may try to open
// a URL (and fail on data: on Android). Never send it repository content.
function decode(source?:string) {
  if (!source) return
  try {
    const data=Skia.Data.fromBase64(source)
    const image=Skia.Image.MakeImageFromEncoded(data)
    if (image && image.width()*image.height()<=16_777_216) return image
  } catch { /* Unsupported format. Show the explanation below. */ }
}
export function ImagePane({ left, right, before, after, priorBytes, nextBytes }: {
  left?:string;right?:string;before?:string;after?:string;priorBytes?:number;nextBytes?:number
}) {
  const [mode,set] = useState<Mode>(left && right?'slide':right ? 'new':'old')
  const [zoom,scale] = useState(1)
  const [size,measure] = useState({width:0,height:0})
  const [amount,position] = useState(.5)
  const t = useTheme()
  const original = useMemo(()=>decode(left),[left])
  const current = useMemo(()=>decode(right),[right])
  const both = !!(original && current)
  const a=original?{width:original.width(),height:original.height()}:undefined
  const b=current?{width:current.width(),height:current.height()}:undefined
  const layout=photoLayout(size,mode==='new'?undefined:a,mode==='old'?undefined:b,zoom,mode==='both',PixelRatio.get())
  const {width,height}=layout
  const direct=both && mode==='slide' && width>=touch && height>0 && width<=size.width+.5 && height<=size.height+.5
  const track=direct?width:size.width-32
  const slider = useMemo(() => {
    const move = (x:number) => position(Math.max(0,Math.min(1,x/Math.max(1,track))))
    return PanResponder.create({
      onStartShouldSetPanResponder:() => true,
      onPanResponderGrant:e => move(e.nativeEvent.locationX),
      onPanResponderMove:e => move(e.nativeEvent.locationX)
    })
  },[track])
  const sliderProps = {
    ...slider.panHandlers, accessible:true, accessibilityRole:'adjustable' as const,
    accessibilityLabel:mode==='slide'?'Comparar imágenes':'Opacidad de la versión nueva',
    accessibilityValue:{min:0,max:100,now:Math.round(amount*100)},
    accessibilityActions:[{name:'increment'},{name:'decrement'}],
    onAccessibilityAction:({nativeEvent:{actionName}}:{nativeEvent:{actionName:string}}) => {
      if (actionName==='increment' || actionName==='decrement')
        position(n=>Math.max(0,Math.min(1,n+(actionName==='increment' ? .1 : -.1))))
    }
  }
  if ((left && !original) || (right && !current) || (!original && !current))
    return <Empty title="Imagen no disponible" note="Comprueba el formato o el tamaño en el Mac." />
  return <>
    {both && <Bar><Scroll horizontal style={row}>
      {([['both','Dos'],['slide','Deslizar'],['overlay','Superponer'],['delta','Diferencias'],['old',before ?? 'Antes'],['new',after ?? 'Después']] as const).map(([v,label]) =>
        <Button small key={v} onPress={() => set(v)} variant={v === mode ? 'normal':'quiet'}>{label}</Button>)}
    </Scroll></Bar>}
    <View style={[fill,{overflow:'hidden'}]} onLayout={e => measure({width:e.nativeEvent.layout.width,height:e.nativeEvent.layout.height})}>
        <ScrollView nestedScrollEnabled contentContainerStyle={[center,{flexGrow:1}]}>
          <ScrollView horizontal nestedScrollEnabled style={{width:size.width,flexGrow:0}} contentContainerStyle={[center,{flexGrow:1}]}>
            {width > 0 && height > 0 && <Canvas style={{ width,height }}>
              {original && layout.left && mode !== 'new' && <Group clip={mode==='slide'?rect(0,0,width*amount,height):undefined}>
                <Drawing image={original} {...layout.left} fit="contain"/>
              </Group>}
              {current && layout.right && mode !== 'old' && <Group clip={mode === 'slide' ? rect(width*amount,0,width*(1-amount),height) : undefined}
                blendMode={mode === 'delta' ? 'difference':'srcOver'} opacity={mode === 'overlay' ? amount : 1}>
                <Drawing image={current} {...layout.right} fit="contain"/>
              </Group>}
              {both && (mode==='slide' || mode==='both') && <Rect color={mode==='slide'?t.accent:t.edge} x={width*(mode==='slide'?amount:.5)-.75} y={0} width={1.5} height={height}/>}
            </Canvas>}
          </ScrollView>
        </ScrollView>
        {direct && <View {...sliderProps} style={{position:'absolute',width,height:Math.max(height,touch),
          top:(size.height-Math.max(height,touch))/2,left:(size.width-width)/2,justifyContent:'center'}}>
          <View pointerEvents="none" style={[center,{width:36,height:36,borderRadius:18,backgroundColor:t.bg,
            borderColor:t.edge,borderWidth:1,left:Math.max(0,Math.min(width-36,amount*width-18))}]}>
            <ChevronsLeftRight size={22} color={t.text}/>
          </View>
        </View>}
    </View>
    {both && !direct && (mode === 'overlay' || mode === 'slide') && <View style={{marginHorizontal:16}}>
      <View {...sliderProps} style={{height:touch,justifyContent:'center'}}>
        <View pointerEvents="none" style={{height:3,backgroundColor:t.selected}} />
        <View pointerEvents="none" style={{position:'absolute',height:20,width:20,borderRadius:10,left:(amount*100 + '%') as `${number}%`,marginLeft:-10,backgroundColor:t.accent}} />
      </View>
    </View>}
    <Dock>
      <View style={fill}>
        {a && <Hint size={12} mono>{(both?'Antes · ':'')+photoInfo(a,priorBytes)}</Hint>}
        {b && <Hint size={12} mono>{(both?'Ahora · ':'')+photoInfo(b,nextBytes)}</Hint>}
      </View>
      <IconButton label="Alejar" icon={Minus} disabled={zoom <= .5} onPress={() => scale(n => n/2)} />
      <Button small label="Ajustar a la pantalla" onPress={() => scale(1)}>{Math.round(layout.relative*100) + '%'}</Button>
      <IconButton label="Ampliar" icon={Plus} disabled={zoom >= 8 || !layout.canZoom} onPress={() => scale(n => n*2)} />
    </Dock>
  </>
}
export function FileImage({ p,path }: {p:Project;path:string}) {
  const result = useRead(p.id,{ kind:'image',path })
  return <>
    <Title title={path} subtitle={'En el Mac · ' + p.name} />
    {result.data ? <ImagePane key={result.data.version} nextBytes={result.data.size} right={result.data.url.split(';base64,')[1]}/> : <Wait query={result} />}
  </>
}
export function ImageComparison({p,path,old,left,right,images,children}:{
  p:Project;path:string;old?:string;left?:string|null;right:string;images?:Data['diff']['images'];children?:ReactNode
}) {
  const a = useRead(p.id,{ kind:'content',path:old??path,rev:left || 'INDEX',expected:images?.left },!!left)
  const b = useRead(p.id,{ kind:'content',path,rev:right,expected:images?.right })
  if (!b.data) return <Wait query={b} />
  if (left && !a.data) return <Wait query={a} />
  if (left && a.data?.exists && !a.data.base64 || b.data.exists && !b.data.base64) return <Empty title="Imagen demasiado grande o incompatible" note="Ábrela en el Mac para revisar todas las diferencias." />
  return <><ImagePane before={revision(left)} after={revision(right)} priorBytes={a.data?.size} nextBytes={b.data.size}
    left={left?a.data?.base64:undefined} right={b.data.base64}/>
    {children}</>
}
