import { useEffect, useState } from 'react'
import { pluralize } from '@adar/core/plural'
import { View } from 'react-native'
import {
  Activity, ArrowDown, ArrowUp, Bell, Bot, CloudDownload, Columns2, FileCode, FileDiff, FolderOpen, GitBranch,
  GitCommitHorizontal, GitFork, GitPullRequest, History, Laptop, Maximize, Plus, Search, Settings, SquareTerminal, Tags
} from '../components/icons'
import type { Project, Snapshot } from '@adar/mobile-protocol'
import { Bar, Button, Dot, Empty, Find, Hint, Row, Scroll, Section, Title, inset, type Icon } from '../components/ui'
import { branch, toggleFocus } from '../components/navigation'
import { permitted, sessionName, useRead } from '../connection/session'
import { here, home, navigate, pop, put, selectProject, show, useHeld, type Detail, type Section as Tab, type StatusPage } from '../stores/navigation'
import { agentIcon, agents, goAgent } from './agents'
import { pickProject, projectLabel } from './projects'
import { documentPage } from './files'
import { openTerminal } from './terminal'
import { allRefs, join, openCommit, short } from './git'
import { matchActions, matchingFiles } from './paletteModel'

interface Command { label:string; note?:string; icon:Icon; run:() => unknown }
export function Palette({ data,p }: { data:Snapshot; p?:Project }) {
  // A palette search is scoped to the visible project. A query from the
  // home screen never fans out to repositories or their hosting services.
  const [query,set]=useHeld('palette','')
  const text=query.trim()
  const [needle,search]=useState('')
  useEffect(()=>{
    const timer=setTimeout(()=>search(text),280)
    return ()=>clearTimeout(timer)
  },[text])
  const ready=!!p && p.available && !p.groupSession
  const git=ready && !p.plain
  const reading=ready && permitted(p,'files')
  const w=useRead(p?.id??'',{kind:'workspace'},git)
  const files=useRead(p?.id??'',{kind:'files'},reading && text.length>1)
  const canSearch=git && text.length>=2 && text.length<=512
  const active=canSearch && needle===text
  const log=useRead(p?.id??'',{kind:'log',limit:10,skip:0,search:{mode:'all',text:needle}},active)
  const searching=canSearch && (!active || log.isFetching)
  async function scope() {
    const page=here()
    const target=await pickProject('Buscar en el proyecto',data.projects)
    if (target && here()===page && p?.id!==target.id)
      navigate({home:page.home,project:target.id,detail:{kind:'palette'}},true)
  }
  const commands: Command[] = []
  function add(label:string,icon:Icon,detail:Detail|StatusPage,note?:string) {
    commands.push({ label,icon,note,run:() => show(detail,p?.id) })
  }
  function section(p:Project,name:string,icon:Icon,tab:Tab) {
    commands.push({ label:name,icon,note:p.name,run:() => selectProject(p.id,tab) })
  }
  if (p?.available) {
    if (git) {
      add('Commit',GitCommitHorizontal,{kind:'commitForm'},pluralize(p.changes,'cambio') + ' · ' + branch(p))
      add('Push de ' + branch(p),ArrowUp,{kind:'sync',mode:'push'},p.upstream ?? 'Elegir destino')
      add('Pull',ArrowDown,{kind:'sync',mode:'pull'},p.upstream ?? '')
      add('Fetch',CloudDownload,{kind:'sync',mode:'fetch'})
      add('Ramas y referencias',GitBranch,{kind:'refs'})
      add('Worktrees',Columns2,{kind:'refs',section:'worktrees'})
      add('Tags',Tags,{kind:'refs',section:'tags'})
      add('Stashes',FolderOpen,{kind:'refs',section:'stashes'})
      add('Remotos',CloudDownload,{kind:'refs',section:'remotes'})
      add('Recuperar commits y reflog',History,{kind:'rescue'})
      add('Revisar el trabajo',FileDiff,{kind:'work'})
      add('Crear solicitud de cambios',GitPullRequest,{kind:'newPull'})
      section(p,'Grafo',GitFork,'graph')
      section(p,'Cambios',FileDiff,'changes')
    }
    section(p,'Terminales',SquareTerminal,'terminal')
    if (!p.groupSession) section(p,'Archivos',FileCode,'files')
    add('Nueva terminal',Plus,{kind:'launcher',shell:true})
    add('Lanzar un agente',Bot,{kind:'launcher'})
    if (!p.groupSession) add('Ajustes del proyecto',Settings,{kind:'repoSettings'})
    add('Organizar grupo',Columns2,{kind:'organize'})
    commands.push({ label:'Modo concentración',icon:Maximize,run:toggleFocus })
  }
  add('Nuevo proyecto',FolderOpen,{kind:'newProject'})
  add('Conexión y permisos',Laptop,{kind:'connection'},data.mac)
  add('Actividad',Bell,{kind:'activity'})
  add('Operaciones y resultados',Activity,{kind:'activityResult'})
  add('Ajustes del dispositivo',Settings,{kind:'settings'})
  commands.push({ label:'Revisiones',icon:GitPullRequest,run:() => home('reviews') })
  const byId=new Map(data.projects.map(p=>[p.id,p]))
  function session(s:Snapshot['terminals'][number]):Command {
    const project=byId.get(s.project)
    return {label:sessionName(s),note:join(project && projectLabel(project),s.agent?s.name:'Terminal',
      new Date(s.startedAt).toLocaleTimeString('es',{hour:'2-digit',minute:'2-digit'})),
      icon:s.agent?agentIcon(s.agent):SquareTerminal,run:()=>s.agent?goAgent(s):openTerminal(s)}
  }
  const pending=agents(data).filter(t=>t.state==='needs-you').map(session)
  const terminals=data.terminals.filter(t=>!(t.agent && t.state==='needs-you')).map(session)
  const projects=data.projects.map(project=>({
    label:project.name,note:projectLabel(project),icon:FolderOpen,run:()=>selectProject(project.id)
  }))
  const entries:Command[]=[]
  if (p && git && w.data) {
    for (const ref of allRefs(w.data)) entries.push({
      label:ref.name, note:join(ref.isHead && 'Rama actual',short(ref.sha),p.name),icon:GitBranch,
      run:()=>openCommit(p,ref.sha)
    })
  }
  const paths=p && reading && files.data ? matchingFiles(files.data.files,text).map(path=>({
    label:path,icon:FileCode,note:projectLabel(p),run:()=>documentPage(p,path)
  })):[]
  const commits:Command[]=p && active && log.data ? log.data.commits.map(c=>({
    label:c.subject||'(sin mensaje)',note:join(short(c.sha),c.authorName,p.name),icon:GitCommitHorizontal,
    run:()=>openCommit(p,c.sha)
  })):[]
  if (p && active && log.data?.hasMore) commits.push({
    label:'Ver todos en el grafo',icon:GitFork,note:text,run(){
      const key='graph.'+p.id
      put('filters',key,text)
      put('filters',key+'.by','all')
      put('filters',key+'.scope','')
      put('filters',key+'.ref','')
      put('filters','locate.'+p.id,'')
      selectProject(p.id,'graph')
    }
  })
  const groups:[string,Command[]][]=[
    ['Te esperan',matchActions(pending,text)],['Acciones',matchActions(commands,text,false)],
    ['Archivos y ramas',[...paths,...matchActions(entries,text).slice(0,20)]],
    ['Commits',commits],['Terminales',matchActions(terminals,text)],['Proyectos',matchActions(projects,text)]
  ]
  function execute(item:Command) {
    if (here().detail?.kind!=='palette' || !pop()) return
    return item.run()
  }
  const first=groups.find(([,items])=>items.length)?.[1][0]
  return <>
    <Title title="Buscar y ejecutar" subtitle={p?projectLabel(p):data.mac}
      end={<Button small variant="link" label="Elegir proyecto de búsqueda" onPress={scope}>{p?'Cambiar':'Proyecto'}</Button>}/>
    <Bar><Find autoFocus placeholder="Proyecto, sesión, archivo, rama o commit" value={query} set={set} onSubmit={()=>first && execute(first)}/></Bar>
    {!p && !!text && <Button variant="link" small onPress={scope}>Elegir proyecto para buscar archivos, ramas y commits</Button>}
    {!!searching && <Hint style={inset}>Buscando en el historial…</Hint>}
    {active && log.isError && <Button small variant="link" onPress={()=>log.refetch()}>No se pudo buscar en el historial. Reintentar</Button>}
    {!first && !searching && !files.isFetching ? <Empty icon={Search} title="Sin coincidencias" note={query}/> :
      <Scroll>{groups.map(([group,items])=>!!items.length && <View key={group}>
        <Section title={group}/>
        {items.map((item,i)=><Row key={i} title={item.label} icon={item.icon} note={item.note}
          onPress={()=>execute(item)} end={group==='Te esperan'?<Dot halo/>:undefined}/>)}
      </View>)}</Scroll>}
  </>
}
