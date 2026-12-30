import { useState } from 'react'
import { View } from 'react-native'
import { CheckCircle, GitCommitHorizontal, RotateCcw } from '../components/icons'
import { sameCommit, type ReviewAction } from '@adar/core'
import type { Data, Project } from '@adar/mobile-protocol'
import { confirm } from '../components/dialogs'
import { Button, Card, Hint, Label, Row, Section, Tag, TextBox, age, fill, inset, row } from '../components/ui'
import { notify, permitted, read, run, useLink, useOnline } from '../connection/session'
import { useText } from '../stores/buffers'
import { here, show, trackPublication } from '../stores/navigation'
import { useTheme } from '../theme'
import { join, openCommit, short } from './git'
import { Markdown } from './markdown'
import { type Service } from './reviewFiles'
import { asTarget, destination, isOpen, keyForPull, requestFor, states, type Review, type Thread } from './reviewModel'

export const when=(value:string)=>!value || !Number.isFinite(Date.parse(value))?'':age(Date.parse(value))
type Props={service:Service;range?:Data['range']}

async function publish({ref,review}:Service,action:Extract<ReviewAction,{kind:'conversation'|'reply'|'resolve'}>,title:string,note:string,key?:string) {
  const page=here()
  if (!await confirm(title,destination(ref)+'\n'+note+'\nSe publicará ahora y será visible en el proveedor.',title)) return false
  if (page!==here()) return false
  const result=await run(ref.p.id,{kind:'review',...requestFor(ref,review),action},undefined,id=>{
    if (key && 'body' in action) trackPublication(key,id,{[key]:action.body})
  })
  notify(result.message)
  return true
}
function Answer({service,thread}:{service:Service;thread?:Thread}) {
  const {p,repo,pr}=service.ref
  const key=keyForPull(p,repo,pr.number)+'/reply/'+(thread?.id??'conversation')
  const [text,change]=useText(key)
  const [busy,sending]=useState(false)
  const t=useTheme()
  const online=useOnline()
  const blocked=useLink(s=>s.jobs.some(j=>j.project===p.id && j.kind==='review' && (!j.result||['unknown','running'].includes(j.result.status))))
  const enabled=permitted(p,'publish','files') && isOpen(pr) && !!repo.viewer
  const first=thread?.comments[0]
  const title=thread?'Publicar respuesta':'Publicar comentario'
  const allowed=enabled && (!thread || !!first && thread.canReply)
  async function send() {
    if (!text.trim() || !allowed || blocked || busy) return
    const action:ReviewAction=thread && first?
      {kind:'reply',threadId:thread.id,commentId:first.id,body:text}:{kind:'conversation',body:text}
    sending(true)
    try {
      await publish(service,action,title,(thread?thread.path+'\n':'')+text,key)
    } finally {sending(false)}
  }
  async function resolve() {
    if (!thread || blocked || busy || !enabled) return
    const action:ReviewAction={kind:'resolve',threadId:thread.id,resolved:!thread.resolved}
    sending(true)
    try {
      await publish(service,action,thread.resolved?'Reabrir hilo':'Resolver hilo',thread.path+' · '+(thread.line??thread.originalLine??''))
    } finally {sending(false)}
  }
  if (!enabled) return null
  return <>
    {allowed && <TextBox multiline maxLength={60_000} value={text} onChangeText={change} style={{minHeight:66,maxHeight:170}}
      accessibilityLabel={thread?'Responder al hilo de '+thread.path:'Comentar la solicitud'}
      placeholder={thread?'Responder':'Añadir un comentario'}/>}
    <View style={[row,{flexWrap:'wrap'}]}>
      {thread?.canResolve && <Button small variant="quiet" icon={thread.resolved?RotateCcw:CheckCircle} disabled={!online || busy || blocked}
        onPress={resolve}>{thread.resolved?'Reabrir':'Resolver'}</Button>}
      {!!text.trim() && allowed && <Button small variant="main" disabled={!online || blocked} busy={busy} onPress={send}>{title}</Button>}
    </View>
    {!!text.trim() && <Hint color={t.dim} size={12}>Se publica al instante como {repo.viewer}. No se añade a la revisión pendiente.</Hint>}
  </>
}
function Comment({p,who,at,text,verdict}:{p:Project;who:string;at:string;text:string;verdict?:string}) {
  const t=useTheme()
  return <View style={{gap:9,paddingVertical:5}}>
    <View style={row}>
      <View style={{borderRadius:15,width:30,height:30,backgroundColor:t.good+'20',alignItems:'center',justifyContent:'center'}}>
        <Label color={t.good} size={12} medium>{who.slice(0,2).toUpperCase()}</Label>
      </View>
      <Label style={fill} medium size={15}>{who}</Label>
      {!!verdict && <Tag>{verdict}</Tag>}<Hint>{when(at)}</Hint>
    </View>
    {!!text && <Markdown p={p} text={text} embedded/>}
  </View>
}
export function Discussion({service,range,thread}:{thread:Thread}&Props) {
  const {ref,review}=service
  const {p,repo,pr}=ref
  const outdated=thread.outdated || !!thread.writtenOn && !sameCommit(thread.writtenOn,review.headSha)
  const number=thread.line ?? thread.originalLine
  const location=thread.path+(number?':'+(thread.startLine?thread.startLine+'–':'')+number:'')
  async function jump() {
    const page=here()
    if (!range || outdated || !thread.line || range.head!==review.headSha) {notify('La línea ya no está en la última versión.');return}
    const files=await read(p.id,{kind:'compare',from:range.base,to:range.head})
    if (here()!==page) return
    const targets=files.map(f=>asTarget(range.base,range.head,f))
    const target=targets.find(t=>t.path===thread.path || ('oldPath' in t && t.oldPath===thread.path))
    if (!target) {notify('Esta línea ya no está en el diff.');return}
    show({kind:'diff',target,entries:targets,pull:pr.number,reviewId:keyForPull(p,repo,pr.number),base:pr.baseRef,baseSha:review.baseSha || null,line:thread.line,side:thread.side},p.id)
  }
  return <Card style={{padding:13,gap:9}}>
    <Label mono size={13} selectable>{location}</Label>
    <View style={[row,{flexWrap:'wrap'}]}>
      {thread.resolved && <Tag>Resuelto</Tag>}
      {outdated?<Tag>Versión anterior</Tag>:thread.line && <Button small variant="link" disabled={!range} onPress={jump}>{'Ir a la línea '+thread.line}</Button>}
    </View>
    {thread.comments.map(c=><Comment key={c.id} p={p} who={c.author} at={c.createdAt} text={c.body}/>)}
    <Answer service={service} thread={thread}/>
  </Card>
}
function Timeline({p,events}:{p:Project;events:Review['timeline']}) {
  return events.map((e,i)=>{
    if (e.kind==='commits') return e.commits.map(c=><Row key={i+c.sha} title={c.subject} icon={GitCommitHorizontal}
      note={join(short(c.sha),e.author,when(e.at))} onPress={()=>openCommit(p,c.sha)}/>)
    const label=e.kind==='force-push'?'reescribió la rama · '+short(e.before)+' → '+short(e.after):
      e.kind==='review-requested'?'pidió revisión a '+e.reviewer:e.kind==='ready'?'la marcó lista':e.kind==='merged'?'la fusionó':
        e.kind==='closed'?'la cerró':'la reabrió'
    return <Row key={i} title={e.actor+' '+label} note={when(e.at)}/>
  })
}
export function Threads({service,range}:Props) {
  const {review,ref:{p}}=service
  const active=review.threads.filter(t=>!t.resolved)
  const old=review.threads.filter(t=>t.resolved)
  return <>
    <Section title={'Hilos abiertos · '+active.length}/>
    <View style={[inset,{gap:13}]}>
      {active.map(thread=><Discussion key={thread.id} service={service} range={range} thread={thread}/>)}
      {!!old.length && <Hint>{'Resueltos · '+old.length}</Hint>}
      {old.map(thread=><Discussion key={thread.id} service={service} range={range} thread={thread}/>)}
    </View>
    <Section title="Conversación"/>
    <View style={[inset,{gap:12}]}>
      {review.comments.map(c=><Comment key={c.id} p={p} who={c.author} at={c.createdAt} text={c.body}/>)}
      <Answer service={service}/>
    </View>
    {!!review.reviews.length && <Section title="Revisiones publicadas"/>}
    <View style={[inset,{gap:12}]}>
      {review.reviews.map(r=><Comment key={r.id} p={p} who={r.author} at={r.submittedAt} text={r.body} verdict={states[r.verdict]}/>)}
    </View>
    {!!review.timeline.length && <Section title="Actividad"/>}
    <Timeline p={p} events={review.timeline}/>
  </>
}
