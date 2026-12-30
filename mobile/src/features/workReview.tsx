import { useState } from 'react'
import { View } from 'react-native'
import { accessHelp } from '../connection/permissions'
import { Bot, Check, ChevronRight, LockKeyhole, MessageSquare, Plus, RefreshCw } from '../components/icons'
import type { Data, Project } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { Banner, Button, Card, Denied, Dock, Empty, Hint, IconButton, Label, Options, Row, Scroll, Section, Tag, TextBox, Title, fill, inset, row } from '../components/ui'
import { confirm } from '../components/dialogs'
import { invalidate, notify, permitted, read, sessionName, useLink, useOnline, useRead } from '../connection/session'
import { agentKey, useBuffers, useText } from '../stores/buffers'
import { composerText, eligibleAgent } from '../stores/workMessages'
import { here, pop, put, selectProject, show, useFilter, useNavigation } from '../stores/navigation'
import { useTheme } from '../theme'
import { AgentMark, agentStatus, goAgent } from './agents'
import { Wait, join, short } from './git'
import { projectLabel } from './projects'
import { ReviewFiles, useNotes } from './reviewFiles'
import { agentMessage, currentSource, privateKey, rangeLabel, otherVersion, workPair, type WorkMessage, type WorkSource } from './reviewModel'

export function WorkReview({p,session,selected,finish}:{p:Project;session?:string;selected?:string;finish?:string}) {
  const scope=privateKey(p)
  const previous=useNavigation(s=>s.work[scope])
  const allowed=permitted(p,'files') && !p.plain
  const result=useRead(p.id,{kind:'work',since:previous},allowed && !!p.sha && !p.conflicts)
  const [mode,filter]=useFilter(scope+'/changes','all')
  const t=useTheme()
  const notes=useNotes(scope)
  const pending=notes.filter(n=>!n.prepared).length
  const earlier=useNavigation(s=>s.pages.findLast(page=>page.project===p.id && page.detail?.kind==='work')?.detail)
  const target=session??(selected && earlier?.kind==='work'?earlier.session:undefined)
  const range=result.data
  const onlyNew=mode==='new' && range?.sinceState==='ancestor' && !!range.since
  function mark() {
    if (!range) return
    put('work',scope,{head:range.head,tip:range.tip})
    filter('new')
    notify('Revisión privada marcada en este dispositivo.')
  }
  if (finish && range && allowed && p.sha && !p.conflicts) {
    const back=()=>show({kind:'work',session:target},p.id,undefined,true)
    if (finish!==workPair(scope,range)) return <>
      <Title title="Revisar en privado" subtitle={projectLabel(p)} back={back}/>
      <Empty title="El trabajo cambió en el Mac" note="Comprueba los cambios antes de terminar. Conservas tus notas privadas.">
        <Button onPress={back}>Volver al diff</Button>
      </Empty>
    </>
    return <FinishReview key={scope} p={p} scope={scope} range={range} id={target} mark={mark} back={back}/>
  }
  return <>
    <Title title="Revisar en privado" subtitle={projectLabel(p)} end={<View style={row}>
      <Tag>Solo tú</Tag><IconButton icon={RefreshCw} label="Actualizar comparación" onPress={()=>result.refetch()} disabled={!allowed || !p.sha || !!p.conflicts}/>
    </View>}/>
    {!allowed?<Denied grant="files"/>:!p.sha?<Empty title="Crea primero un commit" note="Cuando haya un punto de partida podrás revisar incluso lo que siga sin commit."/>:
      p.conflicts?<Empty title="Resuelve los conflictos para revisar el trabajo"><Button onPress={()=>selectProject(p.id,'changes')}>Ver conflictos</Button></Empty>:
      !range?<Wait query={result}/>:<>
        <ReviewFiles key={mode} id={scope+'/'+mode} p={p} scope={scope} from={onlyNew?range.since!:range.base} head={range.head} selected={selected} header={<>
          <View style={[inset,{gap:10,paddingTop:14,paddingBottom:6}]}>
            <View style={row}><LockKeyhole color={t.dim} size={16}/>
              <Label style={fill} size={15}>{(range.baseRef || short(range.base))+' frente a tu carpeta en el Mac'}</Label></View>
            <Hint mono>{join(short(range.base)+' → '+short(range.head),range.uncommitted+' sin commit')}</Hint>
            {range.sinceState==='ancestor' && !!range.since && <Options value={mode} values={[['all','Todo'],['new','Desde mi revisión']]} onChange={filter}/>}
          </View>
          {!!range.uncommittedLeftOut && <Banner title={pluralize(range.uncommittedLeftOut,'archivo sin commit se ha quedado fuera por su tamaño. Revísalo','archivos sin commit se han quedado fuera por su tamaño. Revísalos')+' en el Mac.'}/>}
          {!!rangeLabel(range) && <Banner title={rangeLabel(range)} color={t.info}/>}
        </>}>
          <Hint style={[inset,{paddingVertical:16}]}>Añade notas tocando una línea en el diff. Aquí solo las ves tú.</Hint>
        </ReviewFiles>
        <Dock>
          <Hint style={fill}>{pluralize(pending,'nota pendiente','notas pendientes')+
            (pending<notes.length?' · '+(notes.length-pending)+' en terminal':'')}</Hint>
          <Button variant="main" onPress={()=>show({kind:'work',session:target,finish:workPair(scope,range)},p.id,undefined,!selected)}>Terminar</Button>
        </Dock>
      </>}
  </>
}
function FinishReview({p,range,scope,id,mark,back}:{
  p:Project;range:Data['work'];scope:string;id?:string;mark:()=>void;back:()=>void
}) {
  const notes=useNotes(scope)
  const available=useLink(s=>s.data?.terminals)?.filter(t=>t.project===p.id && t.agent && t.agentRun) ?? []
  const [chosen,set]=useFilter(scope+'/agent/'+(id??''),id)
  const [checking,check]=useState(false)
  const agent=eligibleAgent(available,p.id,chosen)
  const [draft,edit]=useText(scope+'/message')
  const source=useNavigation(s=>s.sources[scope])
  const previous=useNavigation(s=>s.work[scope])
  const pending=notes.filter(n=>!n.prepared)
  const current:WorkSource={head:range.head,base:range.base,tip:range.tip,notes:pending}
  const changed=!!draft && !currentSource(source,current)
  const message=draft?draft.slice(1):agentMessage(pending,range.baseRef || short(range.base))
  const online=useOnline()
  const allowed=permitted(p,'agents','output','terminal','files')
  const t=useTheme()
  const workspace=useRead(p.id,{kind:'workspace'})
  const stale=pending.some(n=>otherVersion(n,range.head,workspace.data?.stamp))
  const {value,problem}=composerText('',message)
  const ready=!checking && !changed && online && allowed && !!value && !problem
  function change(text:string) {
    if (!draft) put('sources',scope,current)
    edit('\n'+text)
  }
  async function prepare(launch=false) {
    if (!ready || (!agent && !launch)) return
    const page=here()
    const {epoch}=useLink.getState()
    const label=agent && sessionName(agent)
    const transfer:WorkMessage={...current,scope,draft,message,previous}
    if (!launch && agent && !await confirm('Preparar para '+label,
      join(projectLabel(p),short(range.head),new Date(agent.startedAt).toLocaleTimeString('es'))+'\n'+value+
      '\n\nRevisa el borrador en la terminal. Solo se enviará al pulsar Intro con el control de esta sesión.','Ir al agente')) return
    if (page!==here() || epoch!==useLink.getState().epoch) return
    check(true)
    try {
      const now=await read(p.id,{kind:'work'})
      const live=useLink.getState()
      const next=live.data?.projects.find(q=>q.id===p.id)
      if (page!==here() || epoch!==live.epoch || live.status!=='online' || !next ||
        !permitted(next,'files','agents','output','terminal')) return
      const fresh=(useNavigation.getState().notes[scope]??[]).filter(n=>!n.prepared)
      if (workPair(scope,range)!==workPair(privateKey(next),now) || !currentSource(current,{...now,notes:fresh}) ||
          (useBuffers.getState().messages[scope+'/message']??'')!==draft) {
        invalidate(p.id,true)
        notify('El trabajo o las notas han cambiado. Revisa la comparación antes de preparar el mensaje.')
        return
      }
      if (launch) return show({kind:'launcher',prompt:message,work:transfer},p.id)
      const recipient=eligibleAgent(live.data?.terminals??[],p.id,chosen)
      if (!recipient || recipient.agent!==agent?.agent) {
        notify('La sesión elegida terminó o cambió de agente. El mensaje sigue aquí.')
        return
      }
      goAgent(recipient,message,transfer)
    } finally {check(false)}
  }
  async function done() {
    if (checking || !online) return
    const page=here()
    const {epoch}=useLink.getState()
    if (notes.length && !await confirm('Terminar en privado','Las notas siguen en este dispositivo y no se envía ningún mensaje.','Marcar como revisado')) return
    if (here()!==page || epoch!==useLink.getState().epoch) return
    check(true)
    try {
      const now=await read(p.id,{kind:'work'})
      const live=useLink.getState()
      const next=live.data?.projects.find(q=>q.id===p.id)
      if (here()!==page || epoch!==live.epoch || live.status!=='online' || !next || !permitted(next,'files')) return
      if (workPair(scope,range)!==workPair(privateKey(next),now)) {
        invalidate(p.id,true)
        notify('El trabajo ha cambiado. Revisa la nueva comparación antes de terminar.')
        return
      }
      mark()
      pop()
    } finally {check(false)}
  }
  return <>
    <Title title="Preparar mensaje" subtitle={projectLabel(p)} back={back}/>
    <Scroll style={[inset,{gap:12}]}>
      <Section title="Quién lo recibe" style={{paddingHorizontal:0}}/>
      <Card>
        {available.map(s=><Row key={s.id} title={<View style={row}><AgentMark name={s.agent!}/><Label medium style={fill}>{sessionName(s)}</Label></View>}
          radio selected={s===agent} note={join(s.name,agentStatus(s),new Date(s.startedAt).toLocaleTimeString('es'))} onPress={()=>set(agentKey(s))} disabled={checking}
          end={s===agent?<Check size={18} color={t.accent}/>:<ChevronRight size={16} color={t.dim}/>}/>)}
        <Row title="Lanzar un agente" icon={Plus} disabled={!ready} onPress={()=>prepare(true)}/>
      </Card>
      {!!chosen && !agent && <Banner title="La sesión elegida ya no está disponible. Elige otra para continuar."/>}
      {!allowed && <Banner icon={Bot} title={accessHelp(['agents','output','terminal','files'],p)}/>}
      {stale && <Banner title="Hay notas de otra versión. Comprueba las líneas antes de enviarlas."/>}
      {!!problem && <Banner title={problem}/>}
      <Hint>Mensaje</Hint>
      <TextBox multiline value={message} onChangeText={change} editable={!checking} style={{minHeight:170}} accessibilityLabel="Mensaje de revisión"/>
      {changed && <Banner title="Cambió la comparación o editaste las notas. Revisa el texto antes de continuar."
        action={<Button small onPress={()=>put('sources',scope,current)}>Conservar mi texto</Button>}/>}
      {!!draft && <Button small variant="link" disabled={checking} onPress={()=>{edit('');put('sources',scope,undefined)}}>Regenerar desde las notas</Button>}
      <View style={row}><LockKeyhole size={15} color={t.dim}/><Hint style={fill}>Solo lo recibirá la sesión elegida en tu Mac. No se publica en el proveedor.</Hint></View>
      <Button onPress={done} disabled={checking || !online}>Terminar sin enviar</Button>
    </Scroll>
    <Dock><Button style={fill} variant="main" icon={MessageSquare} onPress={()=>prepare()} busy={checking} disabled={!agent || !ready}>
      {agent?'Preparar para '+sessionName(agent):'Elige un agente'}
    </Button></Dock>
  </>
}
