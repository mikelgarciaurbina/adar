import { useEffect, useRef, useState, type ComponentType, type RefAttributes } from 'react'
import { ActivityIndicator, Linking, View, type NativeSyntheticEvent, type ViewProps } from 'react-native'
import { requireNativeView } from 'expo'
import { ArrowLeft, ArrowRight, ExternalLink, Globe, LockKeyhole, RotateCw, X } from '../components/icons'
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
  const header=<Title title="Web view" subtitle={origin?'From the terminal of '+p.name:p.name} back={back}
    end={origin && <Button small onPress={back}>Back to the terminal</Button>}/>
  return <>
    {header}
    {page.kind==='external'?<Website key={page.href} p={p} page={page} adar={adar} origin={origin}/>:
      <Empty title={page.kind==='local'?'This page is only available on the Mac':
        page.kind==='adar'?'Port reserved for Adar':'Link not supported'} icon={Globe}
        note={page.kind==='local'?'Use the HTTPS link of the private service if there is one. Adar does not publish the port.':'Use a web address without credentials.'}>
        <Button onPress={back}>Back</Button>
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
    if (!await confirm('Open outside Adar',site.href+'\nThe browser or app on this device will use its own cookies.','Open link')) return
    try { await Linking.openURL(site.href) } catch { notify('The device could not open the link.') }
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
        notify(e.kind==='offer'?'The web view does not support that address.':'The web view blocked the navigation or access to files.')
        lastNotice.current=Date.now()
      }
      return
    }
    setError(e.kind==='offer'?'blocked':e.kind)
  }
  if (!source) return <Empty icon={Globe} title={page.secure?'Open on this device':'This page uses HTTP'}
    note={page.href+'\n'+(page.secure?'The page opens isolated from the terminal and the files.':'You can only open it in your browser. The connection is not encrypted.')}>
    {page.secure && <Button variant="main" onPress={()=>start(page.href)}>Open web view</Button>}
    <Button icon={ExternalLink} onPress={external}>Open in the browser</Button>
  </Empty>
  const unavailable=!!error || stopped
  return <>
    <Bar panel style={{paddingHorizontal:4,gap:0}}>
      <IconButton icon={ArrowLeft} disabled={!location.back||unavailable} label="Previous page" onPress={()=>navigate('back')}/>
      <IconButton icon={ArrowRight} disabled={!location.forward||unavailable} label="Next page" onPress={()=>navigate('forward')}/>
      <Tap label={'Address · '+location.url} style={[row,fill,{backgroundColor:t.input,borderRadius:10,padding:10}]}
        onPress={()=>inform('Page address',<Label mono selectable size={13} style={inset}>{location.url}</Label>,'Back')}>
        {location.loading && !unavailable?<ActivityIndicator color={t.mid} size="small"/>:
          loaded && !unavailable?<LockKeyhole color={t.dim} size={15}/>:<Globe color={t.dim} size={15}/>}
        <View style={fill}>
          <Label mono size={12} lines={1} ellipsizeMode="head">{page.origin.slice(8)}</Label>
          {location.url.length>page.origin.length+1 && <Hint size={11} lines={1}>{location.url.slice(page.origin.length)}</Hint>}
        </View>
      </Tap>
      {location.loading && !unavailable?<IconButton icon={X} label="Stop loading" onPress={()=>navigate('stop')}/>:
        <IconButton icon={RotateCw} label="Reload" onPress={()=>unavailable?start(location.url):navigate('reload')}/>}
    </Bar>
    {!!outside && <View style={{padding:14,gap:8}}>
      <Label medium>The page wants to open another site</Label>
      <Label mono size={14} lines={1} ellipsizeMode="head">{new URL(outside).host}</Label>
      <Hint lines={2}>{outside}</Hint><View style={row}>
        <Button small onPress={dismissOffer}>Cancel</Button>
        <Button small onPress={()=>show({kind:'web',url:outside,origin},p.id,undefined,true)}>Review link</Button>
      </View>
    </View>}
    {unavailable?<Empty title={stopped?'Loading stopped':error==='unsupported'?'This device needs an external browser':
      error==='blocked'?'Action blocked in the web view':'Could not open this page'}
      note={error==='unsupported'?'The system does not offer an isolated profile. You can open the link outside Adar.':
        error==='blocked'?'The address or access to files is not allowed in this view.':stopped?'':'Check the connection and the site’s certificate.'}>
      {error!=='unsupported' && error!=='blocked' && <Button onPress={()=>start(location.url)}>Try again</Button>}
    </Empty>:<ExternalPage ref={ref} style={fill} address={source} servicePort={SERVICE_PORT} onPageSignal={incoming}/>}
    <Dock><Hint style={fill}>On this device · without access to Adar’s controls</Hint>
      <Button small icon={ExternalLink} onPress={external}>Browser</Button></Dock>
  </>
}
