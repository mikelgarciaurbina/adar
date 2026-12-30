import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, AppState, Keyboard, View } from 'react-native'
import { Check, MessageCircleQuestion, ShieldCheck, X } from '../components/icons'
import type { Action, AgentRequest, MobileTerminal, Project } from '@adar/mobile-protocol'
import { Banner, Button, Hint, IconButton, Label, Line, Row, TextBox, fill, inset, row } from '../components/ui'
import { Sheet } from '../components/dialogs'
import { usePanel } from '../components/panels'
import { notify, run, sessionName, sync, terminals, useLink } from '../connection/session'
import { useTheme } from '../theme'
import { useFilter, useNavigation } from '../stores/navigation'
import { useWindowState } from '../stores/window'
import { agentKey, rememberText, useBuffers, useText } from '../stores/buffers'
import { projectLabel } from './projects'
import { promptLimit, retiredRequest } from './turnModel'
import { asked, elsewhere, fits, questionFits, settled, unread, type Asked } from './requestModel'
import { copy } from './git'

type Reply=Extract<Action,{kind:'agentDecision'}>['reply']
function useAnnouncement(title:string|undefined,s:MobileTerminal,p:Project) {
  useEffect(()=>{
    if (!title) return
    let active=true
    void AccessibilityInfo.isScreenReaderEnabled().then(on=>{
      if (on && active && AppState.currentState==='active')
        AccessibilityInfo.announceForAccessibility(sessionName(s)+' en '+projectLabel(p)+'. '+title)
    })
    return ()=>{active=false}
  },[title,s.id,p.id])
}
// A response that was never submitted may be copied manually. It must not
// pre-fill a different question, even when both questions have the same text.
function RetiredAnswers({s}:{s:MobileTerminal}) {
  const [open,view]=useState(false)
  const prefix=agentKey(s)+'/answer/'
  const key=useBuffers(state=>Object.keys(state.messages).find(k=>k.startsWith(prefix) && state.messages[k]))
  const text=useBuffers(state=>key && state.messages[key])
  if (!key || !text) return null
  return <>
    <Button small variant="link" onPress={()=>view(true)}>Ver borrador de una pregunta anterior</Button>
    {open && <Sheet title="Borrador de respuesta" onClose={()=>view(false)}>
      <View style={[inset,{gap:12}]}>
        <Hint>La pregunta ya no está disponible. Comprueba en la terminal si se respondió antes de reutilizar el texto.</Hint>
        <Label selectable>{text}</Label>
        <Button onPress={()=>copy(text)}>Copiar texto</Button>
        <Button variant="danger" onPress={()=>{view(false);rememberText(key,'')}}>Eliminar borrador</Button>
      </View>
    </Sheet>}
  </>
}

export function AgentPrompt({s,p,inspect,short,typing}:{
  s:MobileTerminal;p:Project;inspect:()=>void;short:boolean;typing:boolean
}) {
  const t=useTheme()
  // Keep only an expiry across a visit to a diff. The next request always
  // has its own form, and neither its arguments nor a decision are retained.
  const [expires,remember]=useFilter(p.id+'/prompt/'+s.id+'/'+s.startedAt)
  const at=useLink(state=>state.data?.at)
  const r=s.request
  useEffect(()=>{
    if (r) remember(String(r.expires))
  },[r?.id])
  const notice=retiredRequest(Number(expires),at??0)
  useAnnouncement(!r?notice:undefined,s,p)
  if (r) return <LiveRequest key={r.id} s={s} p={p} r={r} inspect={inspect} short={short} typing={typing} sending={()=>remember('')}/>
  return <>
    {notice && <Banner title={notice} color={t.info}>
      <IconButton label="Cerrar aviso de la solicitud" icon={X} onPress={()=>remember('')}/>
    </Banner>}
    <RetiredAnswers s={s}/>
  </>
}

// A new card, another button in its place, a sheet or a dialog that closes
// over it, or the app coming back to the front can all leave it under a
// finger that was going somewhere else.
function useGuard() {
  const shown=useRef(performance.now())
  const page=useNavigation(s=>s.pages.at(-1)), modal=useWindowState(s=>s.modal)
  useLayoutEffect(()=>{shown.current=performance.now()},[page,modal])
  useEffect(()=>{
    const changes=AppState.addEventListener('change',next=>{if (next==='active') shown.current=performance.now()})
    return ()=>changes.remove()
  },[])
  return (action:()=>unknown)=>()=>settled(shown.current,performance.now())?action():undefined
}
const grow={flexGrow:1,flexShrink:1}
function Decide({deny,allow,review,busy,what}:{
  deny:()=>unknown;allow:()=>unknown;review?:()=>unknown;busy:boolean;what?:string
}) {
  const guard=useGuard()
  return <View style={[row,{flexWrap:'wrap'}]}>
    <Button style={grow} disabled={busy} onPress={guard(deny)}>Rechazar</Button>
    {review ? <Button style={grow} variant="main" disabled={busy} onPress={guard(review)}>Ver completa</Button> :
      <Button style={grow} variant="main" busy={busy} label={what && 'Permitir una vez, '+what} onPress={guard(allow)}>Permitir una vez</Button>}
  </View>
}
function Options({q,option,pick,busy}:{
  q:NonNullable<AgentRequest['question']>;option?:string;pick:(label?:string)=>void;busy:boolean
}) {
  const t=useTheme(), guard=useGuard()
  return q.options.map(o=><Row key={o.label} radio title={o.label} note={o.description || undefined} selected={option===o.label} disabled={busy}
    end={option===o.label && <Check size={18} color={t.accent}/>} onPress={guard(()=>pick(option===o.label?undefined:o.label))}/>)
}
function Source({children,lines}:{children:string;lines?:number}) {
  const t=useTheme()
  return <View style={{backgroundColor:t.bg,borderWidth:1,borderColor:t.edge,borderRadius:10,paddingHorizontal:12,paddingVertical:9}}>
    <Label mono size={14} selectable lines={lines}>{children}</Label>
  </View>
}
function Details({a}:{a:Asked}) {
  const t=useTheme()
  return a.details.map(d=><Hint key={d.key} color={d.risky?t.warn:t.dim}>
    {d.label+': '}<Hint mono={d.code} color={d.risky?t.warn:t.mid}>{d.value}</Hint>
  </Hint>)
}

function LiveRequest({s,p,r,inspect,sending,short,typing}:{
  s:MobileTerminal;p:Project;r:AgentRequest;inspect:()=>void;sending:()=>void;short:boolean;typing:boolean
}) {
  const t=useTheme()
  const {width,h,scale}=usePanel()
  const [open,view]=useState(false)
  const key=agentKey(s)+'/answer/'+r.id
  const [text,write]=useText(key)
  const [option,pick]=useState<string>()
  const [busy,send]=useState(false)
  const [sent,done]=useState(false)
  const submitting=useRef(false)
  // Use the time on the Mac at snapshot creation so a different time on
  // the phone cannot keep the action alive. The Mac checks again on submit.
  const [limit]=useState(()=>promptLimit(r.expires,useLink.getState()))
  const [now,tick]=useState(()=>performance.now())
  useEffect(()=>{
    const timer=setInterval(()=>tick(performance.now()),1000)
    return ()=>clearInterval(timer)
  },[])
  const q=r.question
  const a=useMemo(()=>asked(r),[r])
  const remaining=Math.ceil((limit-now)/1000)
  useAnnouncement(sent ? 'Respuesta enviada.' : remaining<=0 ? 'La solicitud caducó.' :
    remaining<=10 ? a.title+'. Quedan diez segundos o menos.' : a.title+'. Solicitud pendiente.',s,p)
  function review() {terminals.release(s.id);view(true)}
  async function answer(reply:Reply) {
    if (submitting.current || sent) return
    terminals.release(s.id)
    const state=useLink.getState()
    const live=state.data?.terminals.find(t=>t.id===s.id && t.startedAt===s.startedAt && t.project===p.id)
    if (performance.now()>=limit || state.status!=='online' || live?.request?.id!==r.id) {
      view(false)
      return notify('Esta solicitud ya no está disponible.')
    }
    submitting.current=true
    sending()
    send(true)
    try {
      const result=await run(p.id,{kind:'agentDecision',session:s.id,startedAt:s.startedAt,request:r.id,reply})
      if (q && useBuffers.getState().messages[key]===text) write('')
      done(true)
      view(false)
      notify(result.message)
    } finally {sendingFinished();void sync()}
  }
  function sendingFinished() {send(false);submitting.current=false}
  if (sent || remaining<=0) return <Banner title={sent?'Respuesta enviada. Comprueba el resultado en la terminal.':'La solicitud ha caducado. Continúa en el Mac.'}/>
  const icon=q?MessageCircleQuestion:ShieldCheck
  // Close the keyboard first. There is no room to read what is asked above it.
  if (typing && !open) return <Banner title={a.title} icon={icon} color={t.accent}>
    <Button small onPress={()=>{terminals.release(s.id);Keyboard.dismiss()}}>Ver</Button>
  </Banner>
  const beside=short && width>=560*scale
  const columns=(width-58-(beside?290*scale:0))/(8.4*scale)
  const room={columns,rows:short?2:Math.min(9,Math.floor(h*.28/(19*scale)))}
  const whole=q?questionFits(q,{columns,rows:short?3:Math.floor(h*.4/(21*scale))}):fits(a,room)
  const allow=()=>answer({kind:'allow'}), deny=()=>answer({kind:'deny'})
  const time=<Hint color={remaining<=10?t.warn:t.dim} accessibilityLabel={'Caduca en '+remaining+(remaining===1?' segundo':' segundos')}>
    {(remaining>10?Math.ceil(remaining/5)*5:remaining)+' s'}
  </Hint>
  const heading=<View style={row}>
    <Glyph icon={icon}/>
    <Label accessibilityRole="header" strong size={15} style={fill}>{a.title}</Label>
    {time}
  </View>
  const place=elsewhere(r.cwd,p.name) && <Hint color={t.warn} selectable>{'Carpeta: '+r.cwd}</Hint>
  const changes=!p.plain && <Button small variant="link" onPress={()=>{view(false);inspect()}}>Ver cambios del turno</Button>
  return <>
    <AskDock beside={beside} actions={q ? <View style={[row,{flexWrap:'wrap'}]}>
      <Button style={grow} disabled={busy} onPress={review}>{whole?'Otra respuesta':'Responder'}</Button>
      {whole && <Send answer={option} busy={busy} send={value=>answer({kind:'answer',text:value})}/>}
    </View> : <Decide key={String(whole)} deny={deny} allow={allow} review={whole?undefined:review} busy={busy} what={a.main}/>}>
      {heading}
      {q ? <>
        <Label medium size={15} lines={whole?undefined:3}>{q.text}</Label>
        {whole && <View style={{marginHorizontal:-16}}><Options q={q} option={option} pick={pick} busy={busy}/></View>}
      </> : <>
        <Source lines={whole?undefined:2}>{a.main}</Source>
        {whole ? <Details a={a}/> : <Hint>{unread(a)}</Hint>}
      </>}
      {place}
      {!short && !q && whole && changes}
    </AskDock>
    {open && <Sheet title={a.title} onClose={()=>view(false)}>
      <View style={[inset,{gap:8,paddingBottom:12}]}>
        <Label medium>{projectLabel(p)}</Label>
        {sessionName(s)!=='Claude Code' && <Label lines={2}>{sessionName(s)}</Label>}
        <View style={row}><Hint style={fill}>{'Claude Code · '+new Date(s.startedAt).toLocaleTimeString('es')}</Hint>{time}</View>
        <Hint mono selectable>{r.cwd}</Hint>
        {q?<Label medium>{q.text}</Label>:<>
          <Hint color={t.warn}>Esta acción usa los permisos de tu cuenta en el Mac. Puede afectar a otras carpetas.</Hint>
          <Source>{a.main}</Source>
          {a.details.map(d=>d.code && d.value ? <View key={d.key} style={{gap:5}}><Hint>{d.label}</Hint><Source>{d.value}</Source></View> :
            <Details key={d.key} a={{...a,details:[{...d,value:d.value || 'nada'}]}}/>)}
        </>}
        {changes}
      </View>
      <Line/>
      {q ? <>
        <Options q={q} option={option} pick={pick} busy={busy}/>
        <View style={[inset,{gap:12,marginTop:10}]}>
          <TextBox accessibilityLabel="Respuesta a Claude Code" placeholder="O escribe tu respuesta" value={text}
            onFocus={()=>pick(undefined)} onChangeText={value=>{pick(undefined);write(value)}} maxLength={4000}/>
          {!!option && !!text && <Hint>Se usará la opción seleccionada. Toca tu texto para elegirlo.</Hint>}
          <Send answer={option??text.trim()} busy={busy} send={value=>answer({kind:'answer',text:value})}/>
        </View>
      </> : <View style={[inset,{paddingTop:14}]}><Decide deny={deny} allow={allow} busy={busy}/></View>}
    </Sheet>}
  </>
}
function Send({answer,busy,send}:{answer?:string;busy:boolean;send:(text:string)=>unknown}) {
  const guard=useGuard()
  return <Button style={grow} variant="main" disabled={!answer} busy={busy} onPress={guard(()=>answer && send(answer))}>Enviar respuesta</Button>
}
function Glyph({icon:Icon}:{icon:typeof ShieldCheck}) {
  const t=useTheme()
  return <Icon size={20} color={t.accent} strokeWidth={1.75}/>
}
// In the place of the terminal's own dock, above it. On a short screen the
// answer sits beside what is asked.
function AskDock({beside,actions,children}:{beside:boolean;actions:ReactNode;children:ReactNode}) {
  const t=useTheme()
  return <View style={[inset,{paddingVertical:beside?9:12,gap:beside?12:10,backgroundColor:t.panel,borderTopColor:t.accent,borderTopWidth:2},
    beside && {flexDirection:'row',alignItems:'center'}]}>
    <View style={[beside && fill,{gap:beside?6:10}]}>{children}</View>
    {actions}
  </View>
}
