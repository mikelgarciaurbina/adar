import { useState } from 'react'
import { View } from 'react-native'
import { accessHelp } from '../connection/permissions'
import { CheckCircle, Circle, Clock, GitMerge, MessageSquare, RefreshCw, ShieldAlert, TriangleAlert } from '../components/icons'
import type { ReviewEvent } from '@adar/core'
import type { Data } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { choose, confirm } from '../components/dialogs'
import { Banner, Button, Card, Dock, Empty, Hint, IconButton, Label, Row, Scroll, Section, TextBox, Title, fill, inset, row } from '../components/ui'
import { check, invalidate, notify, permitted, read, resolveChecked, run, useLink, useOnline, type Job } from '../connection/session'
import { useText } from '../stores/buffers'
import { here, pop, put, show, useFilter, useHeld, useNavigation } from '../stores/navigation'
import { useTheme } from '../theme'
import { join, short } from './git'
import { Notes, useNotes, type Service } from './reviewFiles'
import {
  account, codeOf, commentIds, destination, eventNames, isOpen, keyForPull, mergeReasons, methodNames, noteTitle, owner, provider,
  inspected, published, requestFor, reviewedPair, source, staleNote, type Attempt, type Method
} from './reviewModel'

function Interrupted({service,scope,attempt,job}:{service:Service;scope:string;attempt:Attempt;job?:Job}) {
  const {ref,review}=service
  const t=useTheme()
  const online=useOnline()
  const [busy,work]=useState(false)
  const {done,uncertain}=published(attempt,review)
  const state=job?.result?.status
  async function refresh() {
    work(true)
    try { if (job) await check(job);invalidate(ref.p.id) } finally { work(false) }
  }
  async function reconcile() {
    if (!job || !online || state!=='unknown') return
    const repo=await read(ref.p.id,{kind:'pulls'})
    const fresh=await read(ref.p.id,{kind:'review',number:ref.pr.number})
    if (!repo || keyForPull(ref.p,repo,ref.pr.number)!==scope || fresh.viewer!==review.viewer) {
      notify('Cambió el destino. Revisa los comentarios en el proveedor.');return
    }
    const now=published(attempt,fresh)
    if (now.done.length!==done.length || now.done.some((c,i)=>c.id!==done[i].id)) { invalidate(ref.p.id);notify('Hay actividad nueva. Revisa los comentarios.');return }
    const choice=await choose('¿Qué has comprobado en el proveedor?',[
      {label:'Llegó la revisión completa',value:'done',note:'Retirar el resumen y las notas enviadas de los pendientes.'},
      {label:now.done.length?'Solo llegaron los comentarios identificados':'He comprobado que no se publicó nada',value:'partial',note:'Conservar el resto para revisarlo, sin publicar nada ahora.'},
      {label:'Seguir comprobando',value:'cancel'}
    ],destination(ref))
    if (choice!=='done' && choice!=='partial') return
    if (useNavigation.getState().attempts[scope]!==attempt) return
    work(true)
    try {
      put('attempts',scope,{...attempt,verified:now.done.map(c=>c.id)})
      await resolveChecked(job,choice==='done'?'done':now.done.length?'partial':'none')
    } finally {work(false)}
  }
  return <>
    <Title title="Publicación sin confirmar" subtitle={join(provider(ref.repo),codeOf(ref.repo,ref.pr.number))}
      end={<IconButton icon={RefreshCw} label="Comprobar el resultado" disabled={!online || busy} onPress={refresh}/>}/>
    <Scroll style={{gap:10}}>
      <Hint style={inset}>{destination(ref)}</Hint>
      {review.headSha!==attempt.head && <Banner title={'Llegaron cambios. Comprueba los comentarios del commit '+short(attempt.head)+' en el proveedor.'}/>}
      <Section title={'Identificados en el proveedor · '+done.length} />
      {done.map((n,i)=><Row key={i} title={n.body} note={noteTitle(n)} icon={CheckCircle} color={t.good}/>)}
      <Section title="Sin confirmar" />
      <Row title={eventNames[attempt.event]} note={attempt.body || 'Sin resumen'} icon={Clock}/>
      {uncertain.map((n,i)=><Row key={i} title={n.body} note={noteTitle(n)} icon={MessageSquare}/>)}
      <Hint style={inset}>Compara los mensajes con la actividad de tu cuenta. Una respuesta pendiente o una edición externa pueden tardar en aparecer. Adar no repite el envío.</Hint>
      <Button variant="link" onPress={()=>show({kind:'web',url:ref.pr.url},ref.p.id)}>Abrir en {provider(ref.repo)}</Button>
    </Scroll>
    <Dock><Button onPress={pop} style={fill}>Dejar pendiente</Button>
      <Button style={fill} variant="main" disabled={!online || busy} onPress={state==='unknown'?reconcile:refresh}>
        {state==='unknown'?'Ya lo comprobé':'Comprobar'}
      </Button></Dock>
  </>
}

export function SubmitReview({service}:{service:Service}) {
  const {ref,review}=service
  const {p,repo,pr}=ref
  const t=useTheme()
  const online=useOnline()
  const scope=keyForPull(p,repo,pr.number)
  const [body,edit]=useText(scope+'/summary')
  const verdictKey=scope+'/verdict/'+reviewedPair(pr,review)
  const [choice,select]=useFilter(verdictKey,'comment')
  const event:ReviewEvent=choice==='approve'||choice==='request-changes'?choice:'comment'
  const [busy,work]=useState(false)
  const notes=useNotes(scope)
  const attempt=useNavigation(s=>s.attempts[scope])
  const jobs=useLink(s=>s.jobs)
  const job=attempt && jobs.find(j=>j.id===attempt.id)
  const previous=jobs.find(j=>j.project===p.id && j.kind==='review' && (!j.result || ['running','unknown'].includes(j.result.status)))
  const inspection=useNavigation(s=>s.inspections[scope])
  const needsReview=event!=='comment' && !inspected(inspection,pr,review)
  const stale=notes.some(n=>staleNote(n,pr,review))
  const enabled=permitted(p,'publish','files') && !!repo.viewer && isOpen(pr) && !review.pendingOnService
  const ready=enabled && !needsReview && !stale && review.features.events.includes(event) && (!pr.viewerIsAuthor || event==='comment')
    && (!!body.trim() || (event==='comment' && !!notes.length) || event==='approve')
  const sequential=repo.provider==='bitbucket-cloud' || repo.provider==='azure'
  async function submit() {
    if (!ready || busy || previous || !online) return
    const page=here()
    if (!await confirm('Publicar revisión',destination(ref)+'\n'+source(pr)+' → '+pr.baseRef+' · '+short(review.headSha)+
      '\n'+eventNames[event]+' · '+pluralize(notes.length,'comentario pendiente','comentarios pendientes')+'\n'+body+
      (sequential?'\nLos comentarios se publican uno a uno.':'')+'\nSerá visible para quien tenga acceso a este repositorio.','Publicar revisión')) return
    const current=useNavigation.getState()
    if (page!==here() || (current.notes[scope] && current.notes[scope]!==notes) ||
        (event!=='comment' && !inspected(current.inspections[scope],pr,review))) return
    work(true)
    try {
      const result=await run(p.id,{kind:'review',...requestFor(ref,review),
        action:{kind:'submit',event,commit:review.headSha,body,comments:notes}},undefined,id=>{
          put('attempts',scope,{id,body,comments:notes,event,verdictKey,head:review.headSha,number:pr.number,base:pr.baseRef,
            baseSha:review.baseSha || null,before:commentIds(review)})
        })
      notify(result.message)
      if (here()===page) pop()
    } finally { work(false) }
  }
  if (attempt && !busy && job?.result?.status!=='failed' && job?.result?.status!=='done')
    return <Interrupted service={service} scope={scope} attempt={attempt} job={job}/>
  return <>
    <Title title="Publicar revisión" subtitle={join(codeOf(repo,pr.number),pr.title)}/>
    <Scroll style={{gap:10,paddingTop:12}}>
      {needsReview && <Banner title={'Revisa '+short(review.headSha)+' y marca la versión como revisada en Archivos antes de emitir el veredicto.'}
        action={<Button small onPress={()=>show({kind:'review',number:pr.number,scope,section:'files'},p.id,undefined,true)}>Volver al diff</Button>}/>}
      <View style={[inset,{gap:10}]}>
        <Hint>Destino <Label size={14}>{owner(repo)+' '+codeOf(repo,pr.number)}</Label></Hint>
        <Hint>Cuenta <Label size={14}>{account(repo)+' · la del Mac'}</Label></Hint>
        <Hint>Lo verá quien tenga acceso a {repo.name}.</Hint>
        <Card>{review.features.events.map(option=>{
          const blocked=option!=='comment' && pr.viewerIsAuthor
          return <Row key={option} radio selected={event===option} title={eventNames[option]} onPress={()=>select(option)} disabled={blocked || busy}
            icon={event===option?CheckCircle:Circle} color={event===option?t.accent:t.text}
            note={blocked?'Es tu propia solicitud.':option==='comment'?'Sin aprobar ni pedir cambios.':undefined} end={<View/>}/>
        })}</Card>
        <TextBox multiline maxLength={60_000} value={body} onChangeText={edit} editable={!busy} placeholder="Resumen de la revisión"
          style={{minHeight:108}} accessibilityLabel="Resumen de la revisión"/>
        {event==='request-changes' && !body.trim() && <Hint>Para solicitar cambios, explica en el resumen qué hay que corregir.</Hint>}
      </View>
      {stale && <Banner title="Hay notas de otra versión. Vuelve al diff y anótalas en el último commit antes de publicar."/>}
      {review.pendingOnService && <Banner title="Hay otra revisión pendiente en el proveedor. Termínala allí antes de publicar."/>}
      {!enabled && !review.pendingOnService && <Banner icon={ShieldAlert} title={!permitted(p,'publish','files')
        ? accessHelp(['publish','files'],p) : !isOpen(pr) ? 'La solicitud ya no está abierta.' : 'Comprueba la conexión del Mac con tu proveedor.'}/>}
      {sequential && <Banner title="Este proveedor publica los comentarios uno a uno, antes del veredicto."/>}
      <Notes scope={scope} head={review.headSha} locked={busy} service={service}/>
      <Hint style={inset}>Las respuestas en hilos se publican por separado y no se repiten con esta revisión.</Hint>
    </Scroll>
    <Dock><Button style={fill} variant="main" busy={busy} onPress={submit} disabled={!ready || !online || !!previous}>Publicar revisión</Button></Dock>
  </>
}
export function MergeReview({service,checks}:{service:Service;checks?:Data['checks']}) {
  const {ref,review}=service
  const {p,pr,repo}=ref
  const t=useTheme()
  const scope=keyForPull(p,repo,pr.number)
  const online=useOnline()
  const [method,chooseMethod]=useHeld<Method|undefined>('method',repo.mergeMethods[0])
  const [busy,work]=useState(false)
  const [merged,done]=useState(false)
  const unresolved=review.threads.filter(t=>!t.resolved && !t.outdated)
  const reasons=mergeReasons(ref,checks)
  const jobs=useLink(s=>s.jobs)
  const pending=jobs.find(j=>j.project===p.id && j.kind==='mergePull' && (!j.result || ['running','unknown'].includes(j.result.status)))
  const target=pr.baseRef
  const inspection=useNavigation(s=>s.inspections[scope])
  const reviewed=inspected(inspection,pr,review)
  const ok=reviewed && permitted(p,'publish','files') && !reasons.length && method && repo.mergeMethods.includes(method) && !!repo.viewer
  const options=async()=>{
    const pick=await choose('Método de integración',repo.mergeMethods.map(m=>({label:methodNames[m],value:m,checked:m===method})),destination(ref))
    if (pick) chooseMethod(pick)
  }
  async function submit() {
    if (!ok || !online || busy || pending || !method) return
    const page=here()
    if (!await confirm('Fusionar en '+target,destination(ref)+'\n'+source(pr)+' → '+target+' · '+methodNames[method]+'\n'+review.headSha+
      (unresolved.length?'\nHilos abiertos · '+unresolved.length:'')+(repo.deleteBranchOnMerge?'\nEl proveedor puede borrar la rama de origen al fusionar.':'')+
      '\nEl Mac volverá a comprobar este commit al solicitar la integración.','Fusionar en '+target,true)) return
    if (here()!==page || !inspected(useNavigation.getState().inspections[scope],pr,review)) return
    work(true)
    try {
      await run(p.id,{kind:'mergePull',...requestFor(ref,review),method})
      done(true)
    } finally {work(false)}
  }
  return <>
    <Title title={'Fusionar '+codeOf(repo,pr.number)} subtitle={join(provider(repo),pr.title)}/>
    {merged || pr.state==='merged'?<Empty icon={GitMerge} title={'Integrada en '+target} note={join(short(review.headSha),provider(repo))}>
      <Button onPress={()=>show({kind:'refs',section:'worktrees'},p.id)}>Revisar y limpiar worktrees</Button>
      <Button variant="link" onPress={pop}>Volver</Button>
    </Empty>:<>
      <Scroll style={{gap:10,paddingTop:12}}>
        <Card style={{marginHorizontal:16}}>
          <Row title="Desde" note={source(pr)+' · '+owner(repo)}/>
          <Row title="Commit que se va a fusionar" note={<Label mono size={13} selectable>{review.headSha}</Label>}/>
          <Row title="Último commit revisado aquí" note={inspection?.head || 'Sin marcar'}/>
          <Row title="En" note={pr.baseRef+' · '+provider(repo)}/>
          <Row title="Método" note={method?methodNames[method]:'No disponible'} onPress={options}/>
          <Row title="Cuenta" note={account(repo)}/>
        </Card>
        {!reviewed && <Banner title="Vuelve al diff y marca esta versión como revisada en Archivos antes de fusionar."/>}
        {reasons.map(reason=><Banner key={reason} icon={TriangleAlert} title={reason}/>)}
        {!!unresolved.length && <Row icon={MessageSquare} color={t.warn} title={'Hilos abiertos · '+unresolved.length} note="Ver conversación"
          onPress={()=>show({kind:'review',scope,number:pr.number,section:'threads'},p.id,undefined,true)}/>}
        <Hint style={inset}>Si llega otro commit, vuelve al diff y revisa la nueva versión antes de fusionar.</Hint>
        {repo.deleteBranchOnMerge && <Banner title="El proveedor puede eliminar la rama de origen automáticamente."/>}
      </Scroll>
      <Dock>
        <Button style={fill} onPress={()=>show({kind:'review',scope,number:pr.number,section:'files'},p.id,undefined,true)}>Volver al diff</Button>
        <Button style={fill} busy={busy} variant="main" disabled={!ok || !online || !!pending} onPress={submit}>{'Fusionar en '+target}</Button>
      </Dock>
    </>}
  </>
}
