import { useEffect, useRef, useState, type ComponentType, type RefAttributes } from 'react'
import { ActivityIndicator, Linking, View, type NativeSyntheticEvent, type ViewProps } from 'react-native'
import { requireNativeView } from 'expo'
import { ArrowLeft, ArrowRight, ExternalLink, Globe, LockKeyhole, RotateCw, X } from 'lucide-react-native'
import { SERVICE_PORT, type Project } from '@adar/mobile-protocol'
import { confirm, inform } from '../components/dialogs'
import { Bar, Button, Dock, Empty, Hint, IconButton, Label, Tap, Title, fill, inset, row } from '../components/ui'
import { notify, useLink } from '../connection/session'
import { guardBack, pop, show, type Detail } from '../stores/navigation'
import { useTheme } from '../theme'
import { pageAddress, type Site } from './webModel'

type WebPage=Extract<Detail,{kind:'web'}>
type Command='back'|'forward'|'reload'|'stop'
type Controls={navigate(command:Command):Promise<void>}
type State={url:string;loading:boolean;back:boolean;forward:boolean}
type Message=({kind:'state'} & State) | {kind:'committed';url:string} | {kind:'offer'|'failed'|'blocked'|'unsupported';url:string}
type PageProps=ViewProps & {address:string;servicePort:number;onPageSignal(e:NativeSyntheticEvent<Message>):void}
// This native component deliberately has no messaging or script API.
const ExternalPage:ComponentType<PageProps & RefAttributes<Controls>>=requireNativeView('AdarPage')
const initial=(url:string):State=>({url,back:false,forward:false,loading:true})
const back=()=>pop(true)

export function PageView({p,url,origin}:{p:Project;url:string;origin?:WebPage['origin']}) {
  const adar=useLink(s=>s.identity?.url)
  const page=pageAddress(url,adar)
  const header=<Title title="Vista web" subtitle={origin?'Desde la terminal de '+p.name:p.name} back={back}
    end={origin && <Button small onPress={back}>Volver a la terminal</Button>}/>
  return <>
    {header}
    {page.kind==='external'?<Website key={page.href} p={p} page={page} adar={adar} origin={origin}/>:
      <Empty title={page.kind==='local'?'Esta página solo está disponible en el Mac':
        page.kind==='adar'?'Puerto reservado para Adar':'Enlace no admitido'} icon={Globe}
        note={page.kind==='local'?'Usa el enlace HTTPS del servicio privado si ya está disponible. Adar no publica el puerto.':'Usa una dirección web sin credenciales.'}>
        <Button onPress={back}>Volver</Button>
      </Empty>}
  </>
}
function Website({p,page,adar,origin}:{p:Project;page:Site;adar?:string;origin?:WebPage['origin']}) {
  const t=useTheme()
  const ref=useRef<Controls>(null)
  const [location,locate]=useState(()=>initial(page.href))
  const [source,load]=useState('')
  const [error,setError]=useState<''|'failed'|'blocked'|'unsupported'>('')
  const [outside,offer]=useState('')
  const [loaded,ready]=useState(false)
  const committed=useRef(false)
  const lastNotice=useRef(0)
  const [stopped,stop]=useState(false)

  async function external() {
    const site=pageAddress(location.url,adar)
    if (site.kind!=='external' || site.origin!==page.origin) return
    if (!await confirm('Abrir fuera de Adar',site.href+'\nEl navegador o la app de este dispositivo usará sus propias cookies.','Abrir enlace')) return
    try { await Linking.openURL(site.href) } catch { notify('El dispositivo no pudo abrir el enlace.') }
  }
  function start(value:string) {
    locate(initial(value))
    offer('')
    setError('')
    committed.current=false
    ready(false)
    stop(false)
    load(value)
  }
  function navigate(command:Command) {
    if (command==='stop') {
      locate(v=>({...v,loading:false}))
      if (!committed.current) stop(true)
    } else stop(false)
    void ref.current?.navigate(command).catch(()=>setError('failed'))
  }
  function dismissOffer() {
    offer('')
    if (!committed.current) stop(true)
  }
  useEffect(()=>guardBack(()=>{
    if (outside) { dismissOffer();return true }
    if (location.back && !error && !stopped) { navigate('back');return true }
    return false
  }))
  function incoming({nativeEvent:e}:NativeSyntheticEvent<Message>) {
    if (error || stopped) return
    if (e.kind==='state' || e.kind==='committed') {
      const current=pageAddress(e.url,adar)
      if (current.kind!=='external' || current.origin!==page.origin) { setError('failed');return }
      if (e.kind==='committed') {
        committed.current=true
        ready(true)
        locate(v=>({...v,url:current.href}))
        return
      }
      locate({url:current.href,back:e.back,forward:e.forward,loading:e.loading})
      return
    }
    locate(v=>({...v,loading:false}))
    if (e.kind==='offer') {
      const site=pageAddress(e.url,adar)
      if (site.kind==='external') { offer(first=>first||site.href);return }
    }
    if ((e.kind==='offer'||e.kind==='blocked') && committed.current) {
      if (Date.now()-lastNotice.current>2500) {
        notify(e.kind==='offer'?'La vista web no admite esa dirección.':'La vista web bloqueó la navegación o el acceso a archivos.')
        lastNotice.current=Date.now()
      }
      return
    }
    setError(e.kind==='offer'?'blocked':e.kind)
  }
  if (!source) return <Empty icon={Globe} title={page.secure?'Abrir en este dispositivo':'Esta página usa HTTP'}
    note={page.href+'\n'+(page.secure?'La página se abrirá aislada de la terminal y los archivos.':'Solo puedes abrirla en tu navegador. La conexión no está cifrada.')}>
    {page.secure && <Button variant="main" onPress={()=>start(page.href)}>Abrir vista web</Button>}
    <Button icon={ExternalLink} onPress={external}>Abrir en el navegador</Button>
  </Empty>
  const unavailable=!!error || stopped
  return <>
    <Bar panel style={{paddingHorizontal:4,gap:0}}>
      <IconButton icon={ArrowLeft} disabled={!location.back||unavailable} label="Página anterior" onPress={()=>navigate('back')}/>
      <IconButton icon={ArrowRight} disabled={!location.forward||unavailable} label="Página siguiente" onPress={()=>navigate('forward')}/>
      <Tap label={'Dirección · '+location.url} style={[row,fill,{backgroundColor:t.input,borderRadius:10,padding:10}]}
        onPress={()=>inform('Dirección de la página',<Label mono selectable size={13} style={inset}>{location.url}</Label>,'Volver')}>
        {location.loading && !unavailable?<ActivityIndicator color={t.mid} size="small"/>:
          loaded && !unavailable?<LockKeyhole color={t.dim} size={15}/>:<Globe color={t.dim} size={15}/>}
        <View style={fill}>
          <Label mono size={12} lines={1} ellipsizeMode="head">{page.origin.slice(8)}</Label>
          {location.url.length>page.origin.length+1 && <Hint size={11} lines={1}>{location.url.slice(page.origin.length)}</Hint>}
        </View>
      </Tap>
      {location.loading && !unavailable?<IconButton icon={X} label="Detener carga" onPress={()=>navigate('stop')}/>:
        <IconButton icon={RotateCw} label="Recargar" onPress={()=>unavailable?start(location.url):navigate('reload')}/>}
    </Bar>
    {!!outside && <View style={{padding:14,gap:8}}>
      <Label medium>La página quiere abrir otro sitio</Label>
      <Label mono size={14} lines={1} ellipsizeMode="head">{new URL(outside).host}</Label>
      <Hint lines={2}>{outside}</Hint><View style={row}>
        <Button small onPress={dismissOffer}>Cancelar</Button>
        <Button small onPress={()=>show({kind:'web',url:outside,origin},p.id,undefined,true)}>Revisar enlace</Button>
      </View>
    </View>}
    {unavailable?<Empty title={stopped?'Carga detenida':error==='unsupported'?'Este dispositivo necesita un navegador externo':
      error==='blocked'?'Acción bloqueada en la vista web':'No se pudo abrir esta página'}
      note={error==='unsupported'?'El sistema no ofrece un perfil aislado. Puedes abrir el enlace fuera de Adar.':
        error==='blocked'?'La dirección o el acceso a archivos no están permitidos en esta vista.':stopped?'':'Comprueba la conexión y el certificado del sitio.'}>
      {error!=='unsupported' && error!=='blocked' && <Button onPress={()=>start(location.url)}>Volver a intentar</Button>}
    </Empty>:<ExternalPage ref={ref} style={fill} address={source} servicePort={SERVICE_PORT} onPageSignal={incoming}/>}
    <Dock><Hint style={fill}>En este dispositivo · sin acceso a los controles de Adar</Hint>
      <Button small icon={ExternalLink} onPress={external}>Navegador</Button></Dock>
  </>
}
