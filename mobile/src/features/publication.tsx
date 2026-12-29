import { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { CheckCircle, CircleAlert, GitFork } from 'lucide-react-native'
import type { Project } from '@adar/mobile-protocol'
import { Button, Hint, Label, Line, Row, Section, Title, Empty, inset, row, fill } from '../components/ui'
import type { useReviewConfirm } from '../components/dialogs'
import { pushMessage } from '../connection/receipts'
import { resolveChecked, useOnline, type Job } from '../connection/session'
import { here, pop, show } from '../stores/navigation'
import { useTheme } from '../theme'
import { useHistory } from './history'
import type { PushDirections } from './commitModel'
import { CommitRow, commitCount, join, locate, short } from './git'
import { projectLabel } from './projects'
import { codeOf, isOpen, noun, type Repository } from './reviewModel'

export function useRange(project:string,from:string|undefined,to:string|undefined,enabled:boolean) {
  const page=useHistory(project,from?{range:{from,to:to??''}}:{revisions:to?[to]:[]},enabled && !!to,60)
  const commits=page.data?.pages.flatMap(part=>part.commits)
  const more=!!page.hasNextPage
  const count=commits?.length
  const summary=count===undefined?'':commitCount(count,more)
  return {page,commits,more,count,summary}
}
type History=ReturnType<typeof useRange>
export function Range({p,list,title}:{p:Project;list:History;title:string}) {
  const {commits,more,summary,page}=list
  const [size,expand]=useState(12)
  const extra=commits && commits.length>size
  if (commits && !commits.length) return null
  return <>
    <Section title={join(title,summary)}/>
    {commits?.slice(0,size).map(c=><CommitRow key={c.sha} p={p} commit={c} note={c.authorName}/>)}
    {page.isError ? <Row title="El Mac no pudo leer el historial. Reintentar" onPress={()=>more?page.fetchNextPage():page.refetch()}/> :
      !commits ? <Row title="Leyendo commits…"/> :
      (more || extra) && <Button variant="link" busy={page.isFetchingNextPage} onPress={async()=>{
        if (!extra && more) await page.fetchNextPage()
        expand(s=>s+24)
      }}>Mostrar más commits</Button>}
  </>
}

function PushLines({list,mode}:{list:History;mode:'added'|'removed'|'new'|'compared'}) {
  const t=useTheme()
  const removed=mode==='removed'
  const {commits,more,summary}=list
  if (!commits?.length) return null
  const title=mode==='compared'?'En el Mac frente a la referencia local':removed?'Dejarán de estar en la rama remota':mode==='new'?'Historial de la rama del Mac':'Entran en la rama remota'
  return <View style={[inset,{gap:10,paddingBottom:12}]}>
    <Label color={removed?t.bad:t.mid} medium size={14}>{join(title,summary)}</Label>
    {commits.slice(0,removed?commits.length:12).map(c=><View key={c.sha} style={row}>
      <Label color={removed?t.bad:t.accent} mono>{removed?'−':'+'}</Label>
      <Label style={fill} size={14} lines={2}>{c.subject}</Label>
      <Hint mono>{short(c.sha)}</Hint>
    </View>)}
    {!removed && (more || commits.length>12) && <Hint>Se muestran los primeros 12 commits. Puedes ver el resto antes de confirmar.</Hint>}
  </View>
}
export function confirmPush(confirm:ReturnType<typeof useReviewConfirm>,args:{p:Project;branch:string;sha:string;remoteSha?:string;remote:string;target:string;directions?:PushDirections;
  account:string;warn:boolean;force:boolean;incoming:History;outgoing:History;track:boolean}) {
  const {p,branch,sha,remoteSha,remote,target,directions,account,warn,force,incoming,outgoing,track}=args
  const destination=remote+'/'+target
  const title=force?'Push forzado con lease':'Push'
  const note=[projectLabel(p),
    warn?'El destino tiene otro nombre y parece una rama principal.':'',
    force?'Git rechazará el envío si la rama remota deja de apuntar a '+short(remoteSha)+'.':'',
    directions?'Git publica en otra dirección. '+directions.notice+' El push se hará sin forzar.':'',
    track?'La rama local pasará a seguir a '+destination+'.':''].filter(Boolean).join('\n')
  const label=force?'Forzar push':directions?'Hacer push':!remoteSha?'Publicar rama':outgoing.count?'Hacer push de '+outgoing.summary:'Asignar seguimiento'
  return confirm(title,note,label,force||warn,<>
    <Line/>
    <Row title={branch} note={'Desde el Mac · '+short(sha)} mono divider/>
    <Row title={'Remoto · '+remote} note={'Rama · '+target} mono divider/>
    <Row title={directions?.read??destination} note={remoteSha?'Referencia local · '+short(remoteSha):'Sin referencia local del destino'} mono divider/>
    <Row title={directions?.write??'Acceso de Git del Mac'} mono={!!directions} note={account}/>
    {force && <PushLines list={incoming} mode="removed"/>}
    <PushLines list={outgoing} mode={directions?'compared':remoteSha?'added':'new'}/>
  </>)
}

// The only automatic request on reconnection is /result. An explicit
// action reads the remote tip. A second push always needs a new review.
export function PushOutcome({p,job,review,repo}:{p:Project;job:Job;review:()=>void;repo?:Repository|null}) {
  const online=useOnline()
  const t=useTheme()
  const [busy,checking]=useState(false)
  const {result,push}=job
  const sha=result?.sha??push?.sha
  const running=!result || result.status==='running'
  const done=result?.status==='done'
  const unknown=result?.status==='unknown'
  const destination=push?push.remote+'/'+push.target:undefined
  const needsHistory=result?.code==='PUSH_HISTORY'
  const manual=result?.code==='PUSH_MANUAL'
  const trackingWarning=done && result?.code==='UPSTREAM'
  const detail=here().detail
  const title=running?'Enviando al remoto…':trackingWarning?'Revisa el seguimiento':done?'Push confirmado':unknown?
    (sha?'Guardado en el Mac · Push sin confirmar':'Push sin confirmar'):
    result?.code==='PUSH_MISSING'?'El commit no figura en el destino':result?.code==='PUSH_NOT_SENT'?'El Mac no envió el push':'No se completó el push'
  const message=pushMessage(result,sha)
  const current=repo && repo.remote===push?.remote && repo.viewer ? repo : null
  const pr=current?.pulls.find(x=>isOpen(x) && !x.headFork && x.headRef===push?.target && x.headSha===sha)
  async function check() {
    if (!online || busy) return
    if (manual) return show({kind:'activityResult'})
    checking(true)
    try {
      const current=await resolveChecked(job,'verifyPush')
      if (current?.code==='PUSH_MANUAL' && here().project===p.id && here().detail===detail) show({kind:'activityResult'})
    } finally { checking(false) }
  }
  return <>
    <Title title="Resultado del push" subtitle={projectLabel(p)}/>
    <Empty title={title} note={message}>
      {running ? <ActivityIndicator size="large" color={t.accent}/> : done && !trackingWarning ?
        <CheckCircle size={36} color={t.good}/> : <CircleAlert size={36} color={t.warn}/>}
      {!!(destination||sha) && <Label mono size={14} style={{textAlign:'center'}}>{join(destination,sha&&short(sha))}</Label>}
      {unknown && <>
        {needsHistory && p.grants.includes('git') && <Button onPress={()=>show({kind:'sync',mode:'fetch'},p.id)}>Revisar fetch</Button>}
        <Button busy={busy} disabled={!online} variant="main" onPress={check}>{manual?'Revisar en Operaciones':'Comprobar en el Mac'}</Button>
      </>}
      {!running && !done && !unknown && <Button variant="main" onPress={review}>Revisar el destino</Button>}
      {done && current && (pr ? <Button onPress={()=>show({kind:'review',number:pr.number},p.id)}>Ver {noun(current)} {codeOf(current,pr.number)}</Button> :
        push?.target===p.branch && push?.target!==current.defaultBranch && <Button onPress={()=>show({kind:'newPull'},p.id)}>Crear {noun(current)}</Button>)}
      {!!sha && <Button icon={GitFork} onPress={()=>locate(p,sha)}>Ver en el grafo</Button>}
      {done && <Button variant="main" onPress={()=>pop()}>Listo</Button>}
    </Empty>
  </>
}
