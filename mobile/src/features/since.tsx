import { View } from 'react-native'
import { useQueries } from '@tanstack/react-query'
import { GitCommitHorizontal, GitPullRequest } from '../components/icons'
import type { Data, MobileTerminal, Project, Snapshot } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { Button, Hint, Label, Row, Section, Tap, age, fill, inset, row } from '../components/ui'
import { recentAgent, timely } from '../connection/activity'
import { openNotice, readOptions, sessionName, useLink, useOnline } from '../connection/session'
import { show } from '../stores/navigation'
import { useTheme } from '../theme'
import { AgentMark, agents, goAgent } from './agents'
import { join, openCommit, short } from './git'
import { openPull, type InboxData } from './inbox'
import { codeOf, isOpen, statusNames } from './reviewModel'

type Change = Data['recent']['entries'][number]
const moves:Record<Change['kind'],string>={
  commit:'Nuevo commit',amend:'Commit modificado','cherry-pick':'Cherry-pick',revert:'Reversión',merge:'Merge',pull:'Pull'
}
const where=(p:Project)=>join(p.name,p.group,p.location)

function Turn({item:s,p}:{item:MobileTerminal;p:Project}) {
  const t=useTheme()
  const count=s.turn?.paths.length??0
  const waiting=s.state==='needs-you'
  const detail=waiting?(s.message || 'Necesita respuesta'):s.state==='finished'?'Ha terminado':s.state==='working'?'En curso':'Actividad reciente'
  return <Tap style={[row,inset,{paddingVertical:11}]} onPress={()=>goAgent(s)}
    label={join(sessionName(s),where(p),detail,age(s.since))}>
    <AgentMark name={s.agent!}/>
    <View style={[fill,{gap:3}]}>
      <Label lines={2} medium>{sessionName(s)}</Label>
      <Hint lines={2}>{join(where(p),p.branch)}</Hint>
      <Hint color={waiting?t.accent:t.mid} lines={2}>{detail}</Hint>
    </View>
    <View style={{alignItems:'flex-end',gap:6}}>
      <Hint>{age(s.since)}</Hint>
      {!!count && <Hint>{s.turn?.truncated?count+'+ archivos':pluralize(count,'archivo')}</Hint>}
    </View>
  </Tap>
}

export function Since({data,inbox}:{data:Snapshot;inbox:InboxData}) {
  const lastVisit=useLink(s=>s.lastVisit), notices=useLink(s=>s.notices)
  const online=useOnline()
  const t=useTheme()
  const projects=data.projects.filter(p=>p.available && !p.plain && !p.groupSession && p.sha && lastVisit)
  const recent=useQueries({queries:projects.map(p=>readOptions(p.id,{kind:'recent',since:lastVisit!}))})
  const partial=recent.some(r=>r.isError) || inbox.failures.length>0
  const reading=online && (recent.some(r=>r.isFetching) || inbox.refreshing)
  const commits=recent.flatMap((r,i)=>{
    const moves=r.data as Data['recent']|undefined
    return (moves?.entries??[]).map(item=>({item,p:projects[i]}))
  }).sort((a,b)=>b.item.at-a.item.at)
  const limited=recent.some(r=>(r.data as Data['recent']|undefined)?.limited)
  const turns=agents(data).filter(s=>recentAgent(s,lastVisit))
  const pending=turns.filter(s=>s.state==='needs-you')
  const work=turns.filter(s=>s.state!=='needs-you')
  const noticeFor=(id:string,num:number,key:string)=>notices.some(n=>n.project===id && n.pull===num && n.scope===key)
  const reviews=inbox.entries.filter(({p,pr,news,key})=>noticeFor(p.id,pr.number,key) ||
    isOpen(pr) && pr.reviewRequested || !!news.relation && timely(pr.updatedAt,lastVisit,data.at))
  const other=notices.filter(n=>!n.pull && !turns.some(s=>s.id===n.session && s.startedAt===n.startedAt && s.agentRun===n.agentRun))
  const some=!!(work.length || commits.length || reviews.length || other.length)
  function turn(s:MobileTerminal) {
    const p=data.projects.find(p=>p.id===s.project)
    return p && <Turn key={s.id} p={p} item={s}/>
  }
  return <>
    {!!pending.length && <Section title="Te esperan"/>}
    {pending.map(turn)}
    {some && <Section title="Ha cambiado"/>}
    {work.map(turn)}
    {commits.map(({p,item})=><Row key={p.id+item.sha} icon={GitCommitHorizontal}
      title={join(moves[item.kind],where(p))} lines={2}
      note={join(short(item.sha),item.author,item.subject)} end={<Hint>{age(item.at)}</Hint>}
      onPress={()=>openCommit(p,item.sha)}/>)}
    {limited && <Hint style={inset}>Hasta 20 cambios por proyecto. El historial completo está en el grafo.</Hint>}
    {reviews.map(e=>{
      const {p,repo,pr,news,key}=e
      const status=!isOpen(pr)?statusNames[pr.state]:pr.reviewRequested?'Esperan tu revisión':news.label
      return <Row key={key} icon={GitPullRequest} title={join(codeOf(repo,pr.number),pr.title)} lines={2}
        note={join(where(p),status,pr.checks==='failed' && 'Fallan las comprobaciones')} onPress={()=>openPull(e)}/>
    })}
    {other.map((n,i)=><Row key={i} title={n.title} note={age(n.at)} onPress={()=>openNotice(n)}/>)}
    {reading ? <Hint style={inset}>Comprobando la actividad…</Hint> :
      !some && !pending.length && <Hint style={inset}>No hay novedades verificadas.</Hint>}
    {partial && <Hint style={inset} color={t.warn}>Algunos proyectos no han respondido. Vuelve a comprobar la actividad.</Hint>}
    <Hint style={[inset,{paddingVertical:12}]}>Solo se muestran novedades comprobadas en el Mac. Los avisos anteriores no se repiten.</Hint>
    <View style={inset}><Button variant="link" onPress={()=>show({kind:'activityResult'})}>Operaciones y resultados</Button></View>
  </>
}
