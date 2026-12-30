import { useState } from 'react'
import { FlatList, View } from 'react-native'
import { Clock, GitBranch, GitFork, History, Redo2, Search, Undo2 } from '../components/icons'
import type { Data, Project, Workspace } from '@adar/mobile-protocol'
import { Banner, Bar, Button, Card, Dock, Empty, Hint, Label, Options, Row, Scroll, Section, Title, age, fill, inset, row } from '../components/ui'
import { pluralize } from '@adar/core/plural'
import { choose, confirm } from '../components/dialogs'
import { notify, permitted, read, run, useOnline, useRead } from '../connection/session'
import { here, trackMove, useFilter, useNavigation } from '../stores/navigation'
import { useTheme } from '../theme'
import { Beside, Wait, askName, commitCount, confirmGit, finder, getWorkspace, join, locate, newBranch, openCommit, short, useWorkspace } from './git'
import { planMove } from './historyModel'
import { revert } from './commitActions'
import { Problem } from '../connection/transport'
import { projectLabel } from './projects'

type Group=Data['lost']['groups'][number]
const causes:Record<string,string> = {
  deleted:'Al borrar una rama',reset:'Al hacer un reset',detached:'Con HEAD separado',rewritten:'Al reescribir el historial',other:'Sin rama'
}
export function Undo({p,w}:{p:Project;w:Workspace}) {
  const snapshot = useNavigation(s=>s.checkout[p.id])
  const online=useOnline()
  const t=useTheme()
  const move=snapshot?.move
  if (!move || snapshot.pending || !permitted(p,'git')) return null
  const plan=planMove(w,move)
  if (!plan) return null
  const {from,to,fromBranch,toBranch,title}=plan
  if ('reason' in plan) {
    if (plan.reason==='published') return <Card style={{margin:14}}>
      <Row icon={GitFork} title={'Publicado · '+(move.target??short(from))}
        note="Para quitar un cambio, crea un commit que lo invierta. El historial publicado se conserva."
        onPress={()=>openCommit(p,from)} />
      {move.single?<Button small variant="link" disabled={!online} onPress={async()=>{
        const page=here()
        const info=await read(p.id,{kind:'details',sha:from})
        if (page===here()) await revert(p,w,info.commit)
      }}>Revertir {short(from)}</Button>:<Button small variant="link" onPress={()=>locate(p,from)}>Ver en el grafo</Button>}
    </Card>
    if (plan.reason==='moved' || plan.reason==='branch' || plan.reason==='changed' || plan.reason==='unknown') return <Card style={{margin:14}}>
      <Row icon={GitFork} color={t.warn} title={plan.reason==='branch'?toBranch+' ha cambiado o está en uso':
        plan.reason==='changed'?'Cambió lo preparado. Para conservarlo, puedes crear otra rama.':
        plan.reason==='unknown'?'No se pudo comprobar si este commit está publicado.':fromBranch+' se ha movido'}
        note={'Ver en el grafo · '+short(w.head.sha)} onPress={()=>locate(p,w.head.sha??from)} />
      <Button small variant="link" disabled={!online} onPress={()=>newBranch(p,w,to)}>Crear rama en {short(to)}</Button>
    </Card>
    return <Banner title={plan.reason==='index'?'Para '+title.toLowerCase()+', guarda antes lo preparado.':
      'Guarda los cambios para volver a '+toBranch+'.'} />
  }
  const {action,effect}=plan
  const ref=fromBranch===toBranch ? fromBranch+' · '+short(from)+' → '+short(to) :
    fromBranch+' ('+short(from)+') → '+toBranch+' ('+short(to)+')'
  async function apply() {
    const page=here()
    const active=()=>page===here() && useNavigation.getState().checkout[p.id]?.move===move
    const ok=await confirm(title,projectLabel(p)+'\n'+ref+'\n'+effect+' El remoto no cambiará.',title,true)
    if (!ok || !active() || useNavigation.getState().checkout[p.id]?.pending) return
    try {
      await run(p.id,action,w.stamp,id=>trackMove(p.id,id,'reverse'))
      notify(toBranch+' · '+short(to))
    } catch (error) {
      if (!(error instanceof Problem) || !['HEAD_MOVED','STALE'].includes(error.code) || !active()) throw error
      const next=await getWorkspace(p)
      if (!active()) return
      if (next.head.sha!==from || next.head.branch!==fromBranch) {
        locate(p,next.head.sha??from)
        notify('La rama se movió en el Mac. Revisa el grafo.')
      } else notify('Cambió el proyecto en el Mac. Revisa los cambios antes de continuar.')
    }
  }
  return <Card style={{margin:14}}>
    <Row icon={move.done?Redo2:Undo2} title={title} label={title} note={ref+'\n'+effect} onPress={apply} disabled={!online} />
  </Card>
}
const expiry=(days?:number|null)=>days!=null && (days>0?'Git puede borrarlo en '+pluralize(days,'día'):'Git puede borrarlo ya')
export function Rescue({p}:{p:Project}) {
  const q = useWorkspace(p)
  if (!q.data) return <Wait title="Recuperar commits" query={q} />
  return <Recovery p={p} w={q.data} />
}
function Recovery({p,w}:{p:Project;w:Workspace}) {
  const [mode,set] = useFilter(p.id+'.recover','lost')
  const [ref,select] = useFilter(p.id+'.logref')
  const [deeper,search]=useState(false)
  const lost=useRead(p.id,{kind:'lost'},mode==='lost')
  const log=useRead(p.id,{kind:'reflog',ref:ref || null},mode==='log')
  const dangling=useRead(p.id,{kind:'dangling'},deeper && mode==='lost')
  const active=permitted(p,'git')
  const t=useTheme()
  async function recover(c:{sha:string;subject:string},name?:string) {
    const branch=name || await askName('Crear una rama de recuperación','Nombre','recovered/'+short(c.sha),{mono:true})
    if (!branch) return
    const result=await confirmGit(p,w,{kind:'branch',name:branch,from:c.sha,checkout:false},
      name?'Restaurar '+branch:'Crear '+branch,join(short(c.sha),c.subject)+'\nNo cambiará la carpeta de trabajo.')
    if (result) locate(p,c.sha)
  }
  async function restore(g:Group) {
    const c=g.commits[0]
    const b=w.refs.branches.find(b=>b.name===g.branch)
    if (g.canRestore && g.branch && !b) return recover(c,g.branch)
    if (g.canMoveBack && b) {
      const mode=await choose('Recuperar '+b.name,[
        {label:'Devolver la rama a '+short(c.sha),value:'advance',note:'Solo mediante avance directo'},
        {label:'Crear otra rama',value:'recover'}
      ],join(b.name,short(b.sha))+' → '+short(c.sha))
      if (mode==='advance') return confirmGit(p,w,{kind:'advance',branch:b.name,to:c.sha},'Recuperar '+b.name,
        short(b.sha)+' → '+short(c.sha)+'\nGit se detendrá si hay cambios incompatibles.')
      if (!mode) return
    }
    return recover(c)
  }
  const action=(c:{sha:string;subject:string})=><Button small disabled={!active} label={'Recuperar '+c.subject} onPress={()=>recover(c)}>Recuperar</Button>
  return <>
    <Title title="Recuperar commits" subtitle={projectLabel(p)} />
    <View style={[inset,{paddingVertical:12}]}>
      <Options value={mode} values={[['lost','Perdidos'],['log','Movimientos']]} onChange={set} />
    </View>
    <Undo p={p} w={w} />
    {mode==='log'?<>
      <Row icon={History} title={ref || 'HEAD'} onPress={async ()=>{
        const name=await choose('Movimientos de…',[{label:'HEAD',value:''},...w.refs.branches.map(b=>({label:b.name,value:b.name}))],
          undefined,finder(w.refs.branches,'Buscar rama'))
        if (name!=null) select(name)
      }} />
      {!log.data?<Wait query={log} />:<FlatList style={fill} data={log.data} keyExtractor={(c,i)=>c.sha+i} renderItem={({item:c})=>
        <Beside button={c.lost && action(c)}><Row title={c.subject} color={c.lost?t.warn:t.text}
          note={join(short(c.sha),age(c.date),c.kind,c.detail,c.lost && 'Sin rama')} onPress={()=>openCommit(p,c.sha)} end={c.lost?false:undefined} /></Beside>}
        ListEmptyComponent={<Empty title="Sin movimientos" />} />}
    </>:!lost.data?<Wait query={lost} />:<Scroll id={p.id+'.lost'}>
      {lost.data.groups.map((g,i)=><View key={i}>
        <Section title={causes[g.kind] ?? g.kind} end={<Hint>{age(g.date)}</Hint>} />
        <Beside button={<Button small disabled={!active} label={'Restaurar '+(g.branch || g.commits[0]?.subject)} onPress={()=>restore(g)}>Restaurar</Button>}>
          <Row icon={GitBranch} title={g.branch || g.commits[0]?.subject} note={join(commitCount(g.commits.length),g.move,expiry(g.daysLeft))} /></Beside>
        {g.commits.map(c=><Beside key={c.sha} button={g.commits.length>1 && action(c)}>
          <Row title={c.subject} note={join(short(c.sha),c.author,age(c.date))} onPress={()=>openCommit(p,c.sha)}
            end={g.commits.length>1?false:undefined} /></Beside>)}
      </View>)}
      {!lost.data.groups.length && <Row icon={Clock} title="No hay commits perdidos en el reflog" />}
      <View style={[inset,{paddingVertical:16,gap:12}]}>
        <Button icon={Search} onPress={()=>deeper?dangling.refetch():search(true)} busy={dangling.isFetching}>Buscar más a fondo</Button>
        <Hint>Git borra con el tiempo los commits que no están en ninguna rama. Abre un commit para revisar sus cambios antes de recuperarlo en una rama.</Hint>
      </View>
      {deeper && dangling.isError && <Wait query={dangling}/>}
      {deeper && dangling.data && <Section title={pluralize(dangling.data.length,'commit')+' sin rama'} />}
      {dangling.data?.map(c=><Beside key={c.sha} button={action(c)}><Row title={c.subject} note={join(c.stash && 'Stash',short(c.sha),age(c.date))}
        onPress={()=>openCommit(p,c.sha)} end={false} /></Beside>)}
    </Scroll>}
  </>
}
