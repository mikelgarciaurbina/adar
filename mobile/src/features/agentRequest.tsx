import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, AppState, View } from 'react-native'
import { MessageCircleQuestion, ShieldCheck, X } from 'lucide-react-native'
import type { Action, AgentRequest, MobileTerminal, Project } from '@adar/mobile-protocol'
import { Banner, Button, Hint, IconButton, Label, Line, Row, TextBox, fill, inset, row } from '../components/ui'
import { Sheet } from '../components/dialogs'
import { notify, run, sessionName, sync, terminals, useLink } from '../connection/session'
import { useTheme } from '../theme'
import { useFilter } from '../stores/navigation'
import { agentKey, rememberText, useBuffers, useText } from '../stores/buffers'
import { projectLabel } from './projects'
import { promptLimit, retiredRequest } from './turnModel'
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

export function AgentPrompt({s,p,inspect}:{s:MobileTerminal;p:Project;inspect:()=>void}) {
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
  if (r) return <LiveRequest key={r.id} s={s} p={p} r={r} inspect={inspect} sending={()=>remember('')}/>
  return <>
    {notice && <Banner title={notice} color={t.info}>
      <IconButton label="Cerrar aviso de la solicitud" icon={X} onPress={()=>remember('')}/>
    </Banner>}
    <RetiredAnswers s={s}/>
  </>
}

function LiveRequest({s,p,r,inspect,sending}:{
  s:MobileTerminal;p:Project;r:AgentRequest;inspect:()=>void;sending:()=>void
}) {
  const t=useTheme()
  const [open,view]=useState(false)
  const key=agentKey(s)+'/answer/'+r.id
  const [text,write]=useText(key)
  const [option,pick]=useState<string>()
  const answerText=option??text.trim()
  const [review,select]=useState<Reply>()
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
  const remaining=Math.ceil((limit-now)/1000)
  const title=q?'Pregunta de Claude Code':'Permiso para '+r.tool
  useAnnouncement(sent ? 'Respuesta enviada.' : remaining<=0 ? 'La solicitud caducó.' :
    remaining<=10 ? title+'. Quedan diez segundos o menos.' : title+'. Solicitud pendiente.',s,p)
  async function answer() {
    if (!review || submitting.current || sent) return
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
      const result=await run(p.id,{kind:'agentDecision',session:s.id,startedAt:s.startedAt,request:r.id,reply:review})
      if (q && useBuffers.getState().messages[key]===text) write('')
      done(true)
      view(false)
      notify(result.message)
    } finally {sendingFinished();void sync()}
  }
  function sendingFinished() {send(false);submitting.current=false}
  if (sent || remaining<=0) return <Banner title={sent?'Respuesta enviada. Comprueba el resultado en la terminal.':'La solicitud ha caducado. Continúa en el Mac.'}/>
  const confirm=review?.kind==='answer'?'Enviar respuesta':review?.kind==='allow'?'Permitir una vez':'Rechazar'
  return <>
    <Banner title={title} icon={q?MessageCircleQuestion:ShieldCheck} color={t.accent}>
      <Button small onPress={()=>{terminals.release(s.id);view(true)}}>Revisar</Button>
    </Banner>
    {open && <Sheet title={title} onClose={()=>{view(false);select(undefined)}}>
      <View style={[inset,{gap:8,paddingBottom:12}]}>
        <Label medium>{projectLabel(p)}</Label>
        {sessionName(s)!=='Claude Code' && <Label lines={2}>{sessionName(s)}</Label>}
        <Hint>{'Claude Code · '+new Date(s.startedAt).toLocaleTimeString('es')+' · '+(remaining>5?'≤ '+Math.ceil(remaining/5)*5:remaining)+' s'}</Hint>
        <Hint mono selectable>{r.cwd}</Hint>
        {q?<Label medium>{q.text}</Label>:<>
          <Hint color={t.warn}>Esta acción usa los permisos de tu cuenta en el Mac. Puede afectar a otras carpetas.</Hint>
          <Label mono size={14} selectable>{r.args}</Label>
        </>}
        {!review && !p.plain && <Button variant="link" onPress={()=>{view(false);inspect()}}>Ver cambios del turno</Button>}
      </View>
      <Line/>
      {!review && q && <>
        {q.options.map(o=><Row key={o.label} title={o.label} note={o.description} selected={option===o.label}
          onPress={()=>pick(option===o.label?undefined:o.label)}/>)}
        <View style={[inset,{gap:12,marginTop:10}]}>
          <TextBox accessibilityLabel="Respuesta a Claude Code" placeholder="O escribe tu respuesta" value={text}
            onFocus={()=>pick(undefined)} onChangeText={value=>{pick(undefined);write(value)}} maxLength={4000}/>
          {!!option && !!text && <Hint>Se usará la opción seleccionada. Toca tu texto para elegirlo.</Hint>}
          <Button variant="main" disabled={!answerText} onPress={()=>select({kind:'answer',text:answerText})}>Revisar respuesta</Button>
        </View>
      </>}
      {!review && !q && <View style={[row,inset,{paddingTop:14,flexWrap:'wrap'}]}>
        <Button style={{flexGrow:1}} variant="danger" onPress={()=>select({kind:'deny'})}>Rechazar</Button>
        <Button style={{flexGrow:1}} variant="main" onPress={()=>select({kind:'allow'})}>Permitir una vez</Button>
      </View>}
      {review && <View style={[inset,{gap:12,paddingTop:14}]}>
        {review.kind==='answer' && <Label>{review.text}</Label>}
        <Hint>Solo se enviará esta decisión a la solicitud abierta. Si ya se respondió en el Mac, dejará de estar disponible.</Hint>
        <View style={[row,{flexWrap:'wrap'}]}>
          <Button style={fill} disabled={busy} onPress={()=>select(undefined)}>Volver</Button>
          <Button variant={review.kind==='deny'?'danger':'main'} onPress={answer} busy={busy}>{confirm}</Button>
        </View>
      </View>}
    </Sheet>}
  </>
}
