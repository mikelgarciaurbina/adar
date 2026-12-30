import { useRef, useState } from 'react'
import { View } from 'react-native'
import { pluralize } from '@adar/core/plural'
import { accessHelp } from '../connection/permissions'
import { randomUUID } from 'expo-crypto'
import {
  ArrowDown, ArrowUp, Bot, Building, Check, ChevronDown, ChevronRight, CircleCheck, CircleEllipsis, CircleHelp, Clock, CloudDownload, Code, Ellipsis, TriangleAlert,
  FileCode2, Folder, FolderGit2, FolderOpen, GitBranch, GitFork, GitPullRequest, History, Notebook, Palette, Plus, Search, Settings, ShoppingCart,
  SquareTerminal, Star, X, BookOpen, Camera, ChartLine, Cloud, Coffee, Database, Flag, Flame, Gamepad2, Globe,
  Heart, Laptop, Leaf, Package, Rocket, Server, Shield, Smartphone, Swords, Zap
} from '../components/icons'
import type { Project, Snapshot } from '@adar/mobile-protocol'
import { Banner, Bar, Button, Card, Dock, Dot, Empty, Find, Hint, IconButton, Label, Line, Options, Row, Scroll, Section,
  Tag, Tap, TextBox, Title, age, center, fill, inset, row, useLarge, type Icon } from '../components/ui'
import { ask, choose, confirm, type Choice } from '../components/dialogs'
import { usePanel } from '../components/panels'
import { currentSession, notify, permitted, read, run, sessionName, sync, useLink, useOnline } from '../connection/session'
import { fetchGroup, retryable, retryProjects, useFetches } from '../connection/groupFetch'
import { jobName, jobOnPage, unsettled, visibleJobs } from '../connection/receipts'
import { StopButton } from './progress'
import { splitSelection } from './sessionModel'
import { groupNote, locationsFor, matchesProject, projectAction, projectLabel, projectNote, projectRowLabel, restyle, shortProject, type Adding } from './projectModel'
import { message, Problem } from '../connection/transport'
import { here, home, put, rememberReview, selectProject, show, useFilter, useNavigation, type Detail } from '../stores/navigation'
import { arrange, assignGroup, changeGroup, closeLocal, followMac, groupList, orderGroups, resetGroup, useGroups, type Group } from '../stores/groups'
import { hue, touch, useTheme } from '../theme'

export { projectLabel }
// As in the list: a notebook has no repository and the fork is a worktree.
const projectIcon = (p: Project): Icon => p.groupSession ? SquareTerminal : p.plain ? Notebook : p.worktreeOf === undefined ? Folder : FolderGit2
export function projectChoice(p: Project): Choice {
  return { value: p.id, label: p.name, note: [p.group, projectNote(p)].filter(Boolean).join(' · '), disabled: !p.available, icon: projectIcon(p) }
}
export async function pickProject(title: string, projects: Project[], note?: string) {
  if (!projects.length) { notify('Elige una carpeta y sus permisos en Settings → Mobile en el Mac.'); return }
  const id = await choose(title, projects.map(projectChoice), note)
  return projects.find(p => p.id === id)
}
const icons: Record<string, Icon> = {
  folder: Folder, store: ShoppingCart, office: Building, star: Star, code: Code, notes: Notebook,
  flag:Flag,globe:Globe,swords:Swords,bot:Bot,terminal:SquareTerminal,rocket:Rocket,server:Server,database:Database,smartphone:Smartphone,
  'shopping-cart':ShoppingCart,'book-open':BookOpen,'chart-line':ChartLine,palette:Palette,coffee:Coffee,camera:Camera,
  'gamepad-2':Gamepad2,leaf:Leaf,zap:Zap,flame:Flame,heart:Heart,shield:Shield,cloud:Cloud,package:Package
}
const colorNames: Record<string,string> = {
  fern:'Helecho',moss:'Musgo',sea:'Mar',heather:'Brezo',ember:'Brasa',sun:'Sol',bone:'Hueso',mist:'Niebla'
}
const iconNames: Record<string,string> = { folder: 'Carpeta', store: 'Tienda', office: 'Empresa', star: 'Estrella', code: 'Código', notes: 'Notas' }

async function leaveProject(p: Project) {
  const device = useGroups.getState().device, page=here()
  const processes = useLink.getState().data?.terminals.filter(s => s.project === p.id) ?? []
  if (!await confirm('Cerrar en el móvil', projectLabel(p) + '\nSe moverá a Recientes. El proyecto, las ediciones y las sesiones seguirán abiertos en el Mac.' +
    processes.map(s => '\n· ' + sessionName(s) + (s.busy ? ' en curso' : '') + (s.reminders?.length ? ' · ' + pluralize(s.reminders.length,'recordatorio') : '')).join(''), 'Cerrar en el móvil')) return
  if (await closeLocal(device,p.id) && here()===page && page.project===p.id) home('projects')
}
export async function desktopTab(p:Project):Promise<void> {
  const device=useGroups.getState().device, page=here(), live=currentSession(device)
  const preview=await read(p.id,{kind:'tab'})
  if (!live() || here()!==page) return
  const target=projectLabel(p)
  const mode=!preview.window?'window':preview.open?'close':'open'
  const close=mode==='close'
  const title=mode==='window'?'Mostrar la ventana del Mac':close?'Cerrar pestaña en el Mac':'Abrir pestaña en el Mac'
  const affected=[target,
    ...preview.sessions.map(s=>[s.name,s.process,s.busy?'En curso':'',s.reminders?pluralize(s.reminders,'recordatorio'):''].filter(Boolean).join(' · ')),
    preview.edited?'Sin guardar en el Mac · '+(preview.names.join(', ') || pluralize(preview.edited,'documento')):'',
    preview.commitDraft?'Hay un mensaje de commit sin terminar.':''
  ].filter(Boolean).join('\n')
  if (preview.busy || close && (preview.edited || preview.commitDraft)) {
    await choose(preview.busy?'Adar está ocupado':'La pestaña sigue abierta',[
      {label:'Volver',value:'back'}
    ],affected+'\n'+(preview.busy?'Termina la operación o cierra el diálogo en Adar en el Mac.':'Guarda los cambios en el Mac antes de cerrar esta pestaña.'))
    return
  }
  if (!permitted(p,'git','terminal') || close && !permitted(p,'output')) {
    await choose('Permisos en el Mac',[{label:'Ver permisos',value:'permissions'}],
      target+'\n'+accessHelp(close?['git','terminal','output']:['git','terminal'],p)).then(value=>{
        if (value) show({kind:'repoSettings'},p.id)
      })
    return
  }
  const note=mode==='window'?'Adar sigue ejecutándose. Se mostrará su ventana en el Mac. Después podrás gestionar la pestaña.':
    close?'Se cerrará la pestaña'+(preview.sessions.length?' y terminarán las sesiones y sus recordatorios en todos los dispositivos':'')+
      '. La carpeta seguirá compartida y podrás reabrir la pestaña.':
    'Se abrirá la pestaña en el Mac. Según su configuración puede abrirse una nueva shell. Los procesos terminados no se recuperan.'
  if (!await confirm(title,affected+'\n\n'+note,title,close) || !live() || here()!==page) return
  const result=await run(p.id,{kind:'desktopTab',mode,stamp:preview.stamp}).catch(async error=>{
    if (!(error instanceof Problem && error.code==='STALE')) throw error
    if (await confirm('Cambió la pestaña','Vuelve a comprobar los procesos y ediciones antes de continuar.','Ver estado actualizado')) await desktopTab(p)
    return null
  })
  if (!result || !live()) return
  if (close) {
    if (await closeLocal(device,p.id) && here()===page && page.project===p.id) home('projects')
  } else if (mode==='open') await closeLocal(device,p.id,false)
  if (!live()) return
  notify(result.message)
  await sync()
}
export async function projectMenu(p: Project) {
  const choice = await choose(projectLabel(p), [
    { label: 'Terminales', icon: SquareTerminal, value: 'terminal' },
    { label: 'Lanzar un agente', icon: Bot, value: 'launcher' },
    ...(p.groupSession ? [] : p.plain ? [{ label: 'Iniciar repositorio', icon: GitBranch, value: 'init' }] : [
      { label: 'Grafo', icon: GitFork, value: 'graph' }, { label: 'Ramas y referencias', icon: GitBranch, value: 'refs' },
      { label: 'Revisar el trabajo', icon: GitPullRequest, value: 'work' }, { label: 'Fetch', icon: CloudDownload, value: 'fetch' }
    ]),
    ...(!p.groupSession ? [{ label: 'Archivos', icon: FileCode2, value: 'files' }] : []),
    { label: 'Organizar en el móvil', icon: Palette, value: 'organize' },
    { label: 'Ajustes del proyecto', icon: Settings, value: 'settings' },
    { label: 'Cerrar en el móvil', icon: X, value: 'close' },
    ...(!p.groupSession ? [{label:p.open?'Cerrar pestaña en el Mac…':'Abrir pestaña en el Mac…',icon:Laptop,value:'desktop'}]:[])
  ])
  switch (choice) {
    case 'terminal': case 'files': case 'graph': selectProject(p.id, choice); break
    case 'organize': case 'refs': case 'work': case 'launcher': show({ kind: choice },p.id); break
    case 'settings': show({ kind: 'repoSettings' },p.id); break
    case 'fetch': show({ kind: 'sync', mode: 'fetch' },p.id); break
    case 'init': show({ kind: 'newProject' },p.id); break
    case 'close': await leaveProject(p); break
    case 'desktop': await desktopTab(p); break
  }
}
function sessionsNote(data:Snapshot,p:Project) {
  const count=data.terminals.filter(s=>s.project===p.id).length
  return pluralize(count,'sesión','sesiones')+' en el Mac'
}
function ProjectRow({ p, data, recent }: { p: Project; data: Snapshot; recent?: boolean }) {
  const t = useTheme()
  const color = hue(t,p.color)
  const { narrow } = usePanel()
  const large = useLarge()
  const selected = useNavigation(s => s.pages.at(-1)?.project === p.id)
  const Glyph = recent ? History : projectIcon(p)
  const pending = data.terminals.some(a => a.project === p.id && a.state === 'needs-you')
  const note = p.available ? (p.groupSession ? sessionsNote(data,p) : projectNote(p)) : 'Carpeta no disponible'
  const active = p.active && !recent && <Tag>Activa en el Mac</Tag>
  const status = !recent && <View style={large ? [row,{ flexWrap: 'wrap' }] : { alignItems: 'flex-end' }}>
    <View style={[row,{ gap: 4 }]}>
      {!!p.ahead && <Hint color={color}>{'↑' + p.ahead}</Hint>}
      {!!p.behind && <Hint color={color}>{'↓' + p.behind}</Hint>}
      {pending && <Dot halo color={color} />}
    </View>
    {!!p.changes && <Hint color={p.conflicts ? t.bad : t.dim}>{p.conflicts ? pluralize(p.conflicts,'conflicto') : pluralize(p.changes,'cambio')}</Hint>}
  </View>
  async function open() {
    if (!p.available) { notify('Comprueba en el Mac que la carpeta existe y sigue compartida.'); return }
    const page=here()
    if (recent && !await closeLocal(data.deviceId,p.id,false)) return
    if (here()===page) selectProject(p.id)
  }
  return <View style={[row, { paddingLeft: 16, minHeight: 56, gap: 0, backgroundColor: selected ? t.selected : undefined }]}>
    <Tap onPress={open} label={projectRowLabel(p,note,pending,!!recent)} selected={selected}
      longPressLabel="Opciones del proyecto" onLongPress={() => projectMenu(p)} style={[row, fill, { gap: 12, paddingVertical: 8, minHeight: 54 }]}>
      <View style={[center, { borderRadius: 9, height: 36, width: 36, backgroundColor: recent ? t.hover : color + '21' }]}>
        <Glyph size={19} color={recent ? t.mid : color} strokeWidth={1.7} />
      </View>
      <View style={[fill, { gap: 2 }]}>
        <View style={[row, { gap: 6 }]}>
          <Label medium lines={large ? 2 : 1} style={{ flexShrink: 1 }}>{p.name}</Label>
          {!large && active}
        </View>
        <Hint lines={narrow ? 2 : 1} mono size={12}>{note}</Hint>
        {large && active && <View style={row}>{active}</View>}
        {large && status}
      </View>
      {!large && status}
    </Tap>
    {recent && pending && <Dot halo color={color} />}
    {recent && <Button variant="link" onPress={open} label={'Abrir '+shortProject(p)}>Abrir</Button>}
    <IconButton icon={Ellipsis} label={'Opciones de ' + shortProject(p)} onPress={() => projectMenu(p)} />
  </View>
}
function unopenedText(n:number) {
  return n===1 ? 'Queda una carpeta compartida por abrir en el Mac' : 'Quedan '+n+' carpetas compartidas por abrir en el Mac'
}
export function Projects({ data, picker = false }: { data: Snapshot; picker?: boolean }) {
  const t = useTheme()
  const state = useGroups()
  const [query, set] = useFilter(picker ? 'picker' : 'projects')
  const originals = useLink(s=>s.data?.projects)
  const visible = query.trim() ? data.projects.filter(p => matchesProject(p,originals?.find(other=>p.id===other.id),query)) : data.projects
  const groups = groupList(state,visible)
  const recent = state.closed.map(id => visible.find(p => p.id === id)).filter((p): p is Project => !!p)
  return <>
    {picker && <Title title="Cambiar de proyecto" subtitle={data.mac} end={<IconButton icon={Settings} label="Conexión y ajustes" onPress={() => show({ kind: 'connection' })} />} />}
    <Bar style={{ paddingVertical: 9, paddingHorizontal: 16, gap: 8, borderBottomWidth: 0 }}>
      <Find value={query} set={set} placeholder="Proyecto, grupo, ruta o rama" />
      <IconButton icon={Plus} label="Añadir proyecto" onPress={() => show({ kind: 'newProject' })} style={{ backgroundColor: t.hover, borderColor: t.edge, borderWidth: 1 }} />
    </Bar>
    {!!data.unopened && !!data.projects.length && <Banner title={unopenedText(data.unopened)} onPress={sync} />}
    {!data.projects.length && data.unopened ? <Empty icon={FolderOpen} title={unopenedText(data.unopened)}
      note="Vuelve a abrirlas en Adar en el Mac. Si alguna ha cambiado de ubicación, revísala en Settings → Mobile.">
      <Button onPress={sync}>Comprobar de nuevo</Button>
    </Empty> : !data.projects.length ? <Empty icon={FolderOpen} title="Todavía no hay proyectos" note="Elige las carpetas que quieres compartir en Settings → Mobile del Mac.">
      <Button onPress={sync}>Comprobar de nuevo</Button>
    </Empty> : !visible.length ? <Empty icon={Search} title="Ningún proyecto coincide" note={query}><Button onPress={() => set('')}>Borrar búsqueda</Button></Empty> :
      <Scroll id="projects">
        {groups.map(g => {
          const members = visible.filter(p => p.groupId === g.id && !state.closed.includes(p.id))
          if (!members.length) return null
          const folded = state.folded.includes(g.id) && !query
          const Glyph = icons[g.icon] ?? Folder
          const Arrow = folded ? ChevronRight : ChevronDown
          const color = hue(t,g.color)
          const held = groupNote(g,groups,data.projects)
          return <View key={g.id}>
            <View style={[row, { paddingLeft: 16, marginTop: 16, gap: 0 }]}>
              <Tap expanded={query ? undefined : !folded} label={[g.name,held,query && 'quitar filtro'].filter(Boolean).join(', ')}
                style={[row, fill, { minHeight: touch }]} onPress={() => {
                if (query) return set('')
                return arrange(data.deviceId, current => ({folded:folded ? current.folded.filter(id=>id!==g.id) : [...new Set([...current.folded,g.id])]}))
              }}>
                {!!g.id && <View style={[center, { backgroundColor: color + '22', height: 26, width: 26, borderRadius: 7 }]}>
                  <Glyph color={color} size={16} />
                </View>}
                <View style={fill}>
                  <Label size={13} medium lines={2}>{g.name}</Label>
                  {!!held && <Hint size={12} lines={1}>{held}</Hint>}
                </View>
                <Arrow size={18} color={t.mid} />
              </Tap>
              <IconButton icon={CircleEllipsis} label={'Organizar ' + g.name} size={17} onPress={() => show({ kind: 'organize' },members[0].id)} />
            </View>
            {!folded && members.map(p => <ProjectRow key={p.id} data={data} p={p} />)}
          </View>
        })}
        {!!recent.length && <Section title="Recientes" />}
        {recent.map(p => <ProjectRow key={p.id} p={p} data={data} recent />)}
      </Scroll>}
  </>
}

function GroupActivity({data,g,members}:{data:Snapshot;g:Group;members:Project[]}) {
  const t=useTheme()
  const online=useOnline()
  const summary=useFetches(s=>s.batches.get(g.id))
  const list=members.filter(project=>!project.plain)
  const ids=list.map(p=>p.id)
  const rows=summary?.rows.filter(r=>ids.includes(r.project)) ?? []
  const eligible=list.filter(p=>permitted(p,'git')).map(p=>p.id)
  const retry=summary?retryProjects(summary,eligible):[]
  const uncertain=rows.some(r=>r.status==='unknown')
  const disabled=summary?.busy || !online
  const space=members.find(p=>p.groupSession)
  const sessions=space ? data.terminals.filter(s=>s.project===space.id) : []
  async function fetch(again=false,only?:string) {
    const live=currentSession(data.deviceId)
    if (!live() || disabled) return
    const reviewed=again && summary ? retryProjects(summary,eligible,only) : ids
    const planned=list.filter(p=>reviewed.includes(p.id))
    const labels=planned.filter(p=>eligible.includes(p.id)).map(projectLabel)
    const excluded=planned.filter(p=>!eligible.includes(p.id)).map(p=>projectLabel(p)+' · '+(p.available?'Falta permiso de Git':'Carpeta no disponible'))
    if (!labels.length || !await confirm(again?'Reintentar fetch':'Fetch de '+g.name,labels.join('\n')+
      (excluded.length?'\n\nSe omitirán\n'+excluded.join('\n'):'')+
      '\n\nSe actualizarán las referencias en el Mac, sin integrar cambios en tu rama.','Traer referencias')) return
    if (!live()) { notify('Cambió la conexión. Revisa los proyectos antes de volver a intentarlo.'); return }
    // A second view may have started or finished this group in the meantime.
    const current=useFetches.getState().batches.get(g.id)
    if (current?.id!==summary?.id || current?.busy) {
      notify('Cambió el fetch del grupo. Revisa sus resultados antes de continuar.')
      return
    }
    await fetchGroup(data.deviceId,g.id,reviewed,again)
  }
  return <>
    {!!list.length && <>
      <Section title={rows.length?'Fetch de todos · '+rows.filter(r=>r.status==='done').length+' de '+rows.length+' completados':'Referencias en el Mac'}/>
      {rows.map(r=>{
        const project=list.find(p=>p.id===r.project)!
        const duplicate=list.some(p=>p!==project && p.name===project.name)
        const done=r.status==='done'
        const failed=retryable(r)
        const unknown=r.status==='unknown'
        const retry=failed && permitted(project,'git')
        return <Row key={r.project} title={duplicate?projectLabel(project):project.name}
          icon={done?CircleCheck:failed?TriangleAlert:unknown?CircleHelp:Clock} note={r.note}
          color={done?t.good:failed||unknown?t.warn:t.mid}
          end={retry?<Button small disabled={disabled} onPress={()=>fetch(true,r.project)}>Reintentar</Button>:
            unknown && permitted(project,'git')?<Button small onPress={()=>show({kind:'activityResult'})}>Comprobar</Button>:undefined}/>
      })}
      <View style={[row,inset,{flexWrap:'wrap',paddingVertical:6}]}>
        <Button icon={CloudDownload} busy={summary?.busy} disabled={disabled || uncertain || !eligible.length} onPress={()=>fetch()}>
          {rows.length?'Repetir fetch de todos':'Fetch de todos · '+eligible.length}
        </Button>
        {retry.length>1 && <Button disabled={disabled} onPress={()=>fetch(true)}>Reintentar pendientes</Button>}
      </View>
      {!rows.length && list.length>eligible.length && <Hint style={inset}>{list.length-eligible.length} sin acceso a Git o sin carpeta disponible</Hint>}
    </>}
    {space && <>
      <Section title="Terminales del grupo"/>
      {sessions.map(s=><Row key={s.id} title={sessionName(s)} note={[s.process,age(s.since)].filter(Boolean).join(' · ')}
        icon={SquareTerminal} onPress={()=>{
          put('lastSession',s.project,{id:s.id,startedAt:s.startedAt})
          show(splitSelection(s),s.project,'terminal')
        }}/>)}
      {!sessions.length && <Hint style={inset}>No hay sesiones abiertas en el grupo.</Hint>}
      {permitted(space,'terminal')?<View style={[inset,{paddingVertical:8}]}>
        <Button icon={Plus} disabled={!online} onPress={()=>show({kind:'launcher',shell:true},space.id)}>Nueva terminal</Button>
      </View>:<Hint style={inset}>Pide acceso a las terminales del grupo en Settings → Mobile del Mac.</Hint>}
    </>}
  </>
}

export function Organize({ data, p }: { data: Snapshot; p: Project }) {
  const state=useGroups()
  const device=data.deviceId
  const items=groupList(state,data.projects,true)
  const [picked,pick]=useState(p.groupId)
  const g=items.find(group=>group.id===picked) ?? items[0]
  const members=data.projects.filter(project=>project.groupId===g.id)
  const index=items.indexOf(g)
  const t=useTheme()
  const ids=items.map(x=>x.id)
  const parents=data.projects.filter(folder=>data.projects.some(child=>child.parent===folder.id && !child.plain))
  async function create() {
    const name=await ask('Nuevo grupo','Nombre del grupo')
    if (!name?.trim()) return
    const id=randomUUID()
    if (await changeGroup(device,{id,name:name.trim(),color:'fern',icon:'folder',local:true},ids)) pick(id)
  }
  async function appearance() {
    const field=await choose(g.name,[
      {label:'Nombre',value:'name',note:g.name},
      {label:'Icono',value:'icon',note:iconNames[g.icon],icon:icons[g.icon] ?? Folder},
      {label:'Color',value:'color',note:colorNames[g.color]}
    ]) as 'name'|'icon'|'color'|null
    if (!field) return
    const value=field==='name' ? (await ask('Renombrar grupo','Nombre',g.name))?.trim() :
      field==='icon' ? await choose('Icono',Object.entries(iconNames).map(([value,label])=>({icon:icons[value],value,label,checked:value===g.icon}))) :
      await choose('Color',Object.entries(colorNames).map(([value,label])=>({value,label,checked:value===g.color})))
    if (value) await changeGroup(device,restyle(g,field,value),ids)
  }
  function move(direction:number) {
    const order=ids.slice()
    order.splice(index,1)
    order.splice(index+direction,0,g.id)
    return arrange(device,current=>({order:orderGroups(order,current.order)}))
  }
  async function assign() {
    const candidates=data.projects.filter(project=>!project.groupSession && project.groupId!==g.id)
    const member=await pickProject(g.id?'Mover a '+g.name:'Sacar de su grupo',candidates)
    if (member) await assignGroup(device,g,[member.id],ids)
  }
  async function groupFolder() {
    const folder=await pickProject('Agrupar repositorios de una carpeta',parents,'Solo se incluyen repositorios que ya comparte el Mac.')
    if (!folder) return
    const children=data.projects.filter(child=>child.parent===folder.id && !child.plain)
    const name=await ask('Agrupar '+pluralize(children.length,'repositorio'),'Nombre del grupo',folder.name,
      {note:children.map(child=>child.location).join('\n')+'\nSolo en este dispositivo.'})
    if (!name?.trim()) return
    const id=randomUUID()
    const group={id,name:name.trim(),color:folder.color,icon:'folder',local:true}
    if (await assignGroup(device,group,children.map(p=>p.id),ids)) pick(id)
  }
  async function remove() {
    const button=g.local?'Eliminar grupo':'Restablecer grupo'
    const note=g.name+'\nSe quitarán la organización y el aspecto personalizados. Cada proyecto volverá a su grupo del Mac. Las sesiones seguirán abiertas.'
    if (!await confirm(button+' en el móvil',note,button,true)) return
    if (await resetGroup(device,g.id)) pick('')
  }
  async function alias(project:Project) {
    if (Object.hasOwn(state.assigned,project.id)) {
      const mode=await choose(shortProject(project),[
        {label:'Cambiar alias',value:'alias'},
        {label:'Usar el grupo del Mac',value:'reset'}
      ],'Solo en este dispositivo.')
      if (!mode) return
      if (mode==='reset') { await followMac(device,project.id); return }
    }
    const name=await ask('Alias en este dispositivo','Deja vacío para usar el nombre del Mac',project.name,{allowEmpty:true})
    if (name!==null) await arrange(device,current=>({aliases:{...current.aliases,[project.id]:name.trim()}}))
  }
  return <>
    <Title title={g.name} subtitle="Organizar en este dispositivo" end={<IconButton icon={Plus} label="Crear grupo" onPress={create}/>}/>
    <Scroll id={'organize/'+p.id}>
      <Section title="Grupos" end={<View style={row}>
        <IconButton icon={Palette} label="Editar grupo" disabled={!g.id} onPress={appearance}/>
        <IconButton icon={ArrowUp} label="Subir" disabled={!index} onPress={()=>move(-1)}/>
        <IconButton icon={ArrowDown} label="Bajar" disabled={index===items.length-1} onPress={()=>move(1)}/>
      </View>}/>
      <Scroll horizontal style={[row,inset,{paddingVertical:4}]}>
        {items.map(item=>{
          const held=groupNote(item,items,data.projects)
          return <Tap key={item.id} radio label={[item.name,held].filter(Boolean).join(', ')} selected={item.id===g.id} onPress={()=>pick(item.id)}
          style={[row,{borderRadius:10,borderWidth:1,borderColor:item.id===g.id?t.edge:t.line,gap:5,paddingHorizontal:12,minHeight:touch}]}>
          {item.id===g.id && <Check size={16} color={t.accent}/>}
          <Label medium color={hue(t,item.color)}>{item.name}</Label>
          {!!held && <Hint size={12}>{held}</Hint>}
        </Tap>})}
      </Scroll>
      <GroupActivity data={data} g={g} members={members}/>
      <Section title="Proyectos y alias"/>
      {members.map(project=><View key={project.id} style={[row,{gap:0,paddingRight:6}]}>
        <Row style={fill} title={project.name} icon={projectIcon(project)} end={false} note={projectNote(project)} onPress={()=>alias(project)}/>
        <IconButton icon={SquareTerminal} label={'Terminales de '+shortProject(project)} onPress={()=>selectProject(project.id,'terminal')}/>
      </View>)}
      {data.projects.some(project=>!project.groupSession && project.groupId!==g.id) &&
        <Row title={g.id?'Añadir proyecto al grupo':'Sacar proyecto de su grupo'} icon={Plus} onPress={assign}/>}
      {!!parents.length && <Row title="Agrupar repositorios de una carpeta" icon={FolderOpen} onPress={groupFolder}/>}
      {!!g.id && (state.groups.some(item=>item.id===g.id) || Object.values(state.assigned).includes(g.id)) &&
        <Row icon={X} title={g.local?'Eliminar grupo del móvil':'Restablecer grupo del Mac'} onPress={remove}/>}
      <Hint style={[inset,{marginTop:16}]}>Los grupos, alias y orden de esta vista son personales. Las operaciones de Git y las terminales se ejecutan en el Mac.</Hint>
    </Scroll>
  </>
}

type Form=Extract<Detail,{kind:'newProject'}>
export function NewProject({ data, initial, form }: { data: Snapshot; initial?: Project; form:Form }) {
  const t=useTheme()
  const init=initial?.plain && !initial.groupSession
  const [kind,setKind]=useState<Adding>(init?'init':'open')
  const locations=locationsFor(data.projects,kind)
  const [id,setId]=useState<string|undefined>(init?initial.id:locations[0]?.id)
  const folder=locations.find(item=>item.id===id)
  const [url,setUrl]=useState('')
  const [name,setName]=useState('')
  const [base,setBase]=useState('main')
  const [branchName,setBranchName]=useState('')
  const [selectedGroup,setGroup]=useState<string>()
  const groups=groupList(useGroups(),data.projects)
  const choice=kind==='init' && !form.submitted ? undefined : groups.find(g=>g.id===(form.submitted?form.group:selectedGroup))
  const [busy,setBusy]=useState(false)
  const lock=useRef(false)
  const title=kind==='open'?'Abrir':kind==='init'?'Iniciar repositorio':'Clonar'
  const jobs=useLink(s=>s.jobs), initGrants=useLink(s=>s.initGrants), online=useOnline()
  const job=visibleJobs(jobs,data.projects,initGrants).find(j=>j.id===form.submitted)
  const working=job && unsettled(job)
  const pending=jobs.find(j=>j.project===folder?.id && j.kind===kind && unsettled(j))
  const {value,error}=projectAction(kind,name,url,kind==='init'?base:branchName)
  const device=data.deviceId
  async function location() {
    const picked=await pickProject('Elegir ubicación',locations)
    if (picked) setId(picked.id)
  }
  async function group() {
    const value=await choose('Grupo en este dispositivo',[
      {label:'Mantener el del Mac',value:'',checked:!selectedGroup},
      ...groups.filter(g=>g.id).map(g=>({label:g.name,note:groupNote(g,groups,data.projects) || undefined,value:g.id,icon:icons[g.icon],checked:g.id===selectedGroup}))
    ],'Una vez compartido desde el Mac, podrás añadir el repositorio a este grupo en el móvil.')
    if (value!==null) setGroup(value||undefined)
  }
  async function open(p:Project,add?:Group) {
    const page=here()
    if (add && !await assignGroup(device,add,[p.id],groups.map(g=>g.id))) return
    if (await closeLocal(device,p.id,false) && page===here()) selectProject(p.id)
  }
  async function submit() {
    if (!folder || lock.current || !value || pending || here().detail!==form) return
    const live=currentSession(device)
    if (!live()) return
    lock.current=true
    const to=shortProject(folder)+(value.kind==='init'?'':' / '+value.folder)
    const details=[to,
      value.kind==='clone'?value.url:'',
      value.kind==='open'?'':'Rama inicial · '+(value.branch||'Predeterminada del remoto'),
      choice?'Grupo en el móvil · '+choice.name:'',
      value.kind==='init'?'La carpeta y sus sesiones dejarán de verse en el móvil hasta que compartas el nuevo repositorio.':'',
      'Revisa la confianza y los permisos del repositorio en el Mac antes de abrirlo en el móvil.'
    ].filter(Boolean).join('\n')
    let receipt:string|undefined
    try {
      if (!await confirm(title+' en '+data.mac,details,title) || here().detail!==form) return
      if (!live()) { notify('Cambió la conexión. Comprueba el destino antes de continuar.'); return }
      setBusy(true)
      const result=await run(folder.id,value,undefined,id=>{
        receipt=id
        rememberReview(form,{...form,submitted:id,group:choice?.id})
      })
      // Never pop a different page if the user left during a slow clone.
      const current=useLink.getState()
      if (current.identity?.id!==device) return
      const completed=visibleJobs(current.jobs,current.data?.projects,current.initGrants).find(j=>j.id===receipt)
      if (completed && !jobOnPage(completed,here())) notify(result.message)
      await sync()
    } catch (e) {
      const current=here().detail
      if (useLink.getState().identity?.id===device &&
        (!receipt || current?.kind!=='newProject' || current.submitted!==receipt)) notify(message(e))
    } finally { lock.current=false;setBusy(false) }
  }
  if (job && (working || job.result?.status==='done')) {
    const origin=data.projects.find(p=>p.id===job.project)
    const percent=job.percent==null?undefined:Math.min(100,Math.max(0,Math.round(job.percent)))
    const unknown=job.result?.status==='unknown'
    const note=job.kind==='clone'?'Clonando en el Mac…':job.kind==='open'?'Abriendo en el Mac…':'Iniciando en el Mac…'
    const label=unknown?'Sin confirmar':working?job.stopping?'Deteniendo…':note:'Listo en el Mac'
    const candidates=data.projects.filter(p=>!p.plain && p.available && p.id===job.result?.createdProject)
    return <>
      <Title title={jobName(job)} subtitle={data.mac}/>
      <Scroll style={[inset,{paddingTop:20,gap:16}]}>
        <Card style={{padding:16,gap:14}}>
          <View style={row}>
            {!working && <CircleCheck size={23} color={t.good}/>}
            <Label medium size={18} style={fill} accessibilityLiveRegion="polite">{label}</Label>
            {working && !unknown && percent!=null && <Hint mono>{percent}%</Hint>}
          </View>
          {origin && <Hint mono>{shortProject(origin)+(job.kind!=='init' && name.trim()?' / '+name.trim():'')}</Hint>}
          {working && !unknown && percent!=null && <View accessibilityRole="progressbar"
            accessibilityValue={{min:0,max:100,now:percent}} style={{height:5,borderRadius:4,backgroundColor:t.hover}}>
            <View style={{width:(percent+'%') as `${number}%`,backgroundColor:t.accent,height:5,borderRadius:4}}/>
          </View>}
          <Label size={15}>{working && !unknown?'Puedes salir de esta vista y consultar el resultado en Operaciones.':job.result?.message}</Label>
          {choice && <Hint>{'Grupo en el móvil · '+choice.name}</Hint>}
        </Card>
        {job.kind==='clone' && working && !unknown && origin && <StopButton p={origin} job={job} target={name.trim()?shortProject(origin)+' / '+name.trim():undefined}/>}
        {working && <Button onPress={()=>show({kind:'activityResult'})}>{unknown?'Comprobar resultado':'Ver operaciones'}</Button>}
        {!working && <>
          <Hint>En Adar para Mac, abre Settings → Mobile y comparte el repositorio con este dispositivo. Elige la carpeta para abrirla aquí.</Hint>
          <Button disabled={!online} onPress={sync}>Comprobar carpetas compartidas</Button>
          {!!candidates.length && <Section title={choice?'Añadir a '+choice.name+' y abrir':'Abrir un repositorio compartido'}/>}
          {candidates.map(p=><Row key={p.id} title={p.name} note={projectLabel(p)} icon={FolderGit2} onPress={()=>open(p,choice)}/>)}
        </>}
      </Scroll>
      <Dock><Button style={fill} variant="main" onPress={()=>home('projects')}>Volver a proyectos</Button></Dock>
    </>
  }
  return <>
    <Title title="Añadir proyecto" subtitle={data.mac}/>
    <Scroll style={[inset,{paddingTop:16,gap:12}]}>
      <Options value={kind} values={[['open','Abrir'],['clone','Clonar'],['init','Iniciar']]} onChange={value=>{
        if (!busy && kind!==value) {
          if (form.submitted) rememberReview(form,{kind:'newProject'})
          setKind(value)
        }
      }}/>
      {job?.result?.status==='failed' && <Banner title={job.result.message} color={t.warn}/>}
      {kind==='clone' && <>
        <Label medium>Remoto</Label>
        <TextBox accessibilityLabel="URL del repositorio" keyboardType="url" autoComplete="off" maxLength={2000}
          value={url} onChangeText={setUrl} placeholder="https://… o git@…" mono/>
        <Hint>Usa la conexión configurada en el Mac. No incluyas contraseñas ni tokens.</Hint>
      </>}
      <Label medium>Ubicación permitida en el Mac</Label>
      {locations.length?<Card><Row icon={Folder} title={folder?.name ?? 'Elegir ubicación'}
        note={folder?[folder.group,folder.location].filter(Boolean).join(' · '):'Elige una carpeta con los permisos necesarios.'}
        onPress={location}/></Card>:
        <Hint>En el Mac, abre una carpeta sin Git, compártela en Settings → Mobile y concede acceso a Git. Para iniciar o clonar también necesitas editar archivos.</Hint>}
      {kind!=='init' && <>
        <Label medium>Subcarpeta</Label>
        <TextBox accessibilityLabel="Nombre de la subcarpeta" mono value={name} onChangeText={setName} placeholder="Nombre sin barras"/>
      </>}
      {kind!=='open' && <>
        <Label medium>{kind==='init'?'Rama inicial':'Rama inicial · opcional'}</Label>
        <TextBox accessibilityLabel="Rama inicial" mono value={kind==='init'?base:branchName}
          onChangeText={kind==='init'?setBase:setBranchName} placeholder={kind==='clone'?'Predeterminada del remoto':'main'}/>
      </>}
      {kind!=='init' && groups.some(g=>g.id) && <Row title="Grupo en el móvil" note={choice?.name ?? 'Mantener el del Mac'} onPress={group}/>}
      {!!error && <Hint color={t.warn}>{error}</Hint>}
      {pending && <Banner title="Hay una operación pendiente. Comprueba su resultado." onPress={()=>show({kind:'activityResult'})}/>}
      {kind==='open' && <>
        <Section title="Repositorios ya compartidos"/>
        {data.projects.filter(p=>!p.plain).map(p=><Row key={p.id} title={p.name} note={projectLabel(p)}
          disabled={!p.available} icon={FolderOpen} onPress={()=>open(p)}/>)}
      </>}
    </Scroll>
    <Dock><Button style={fill} variant="main" busy={busy} onPress={submit} disabled={!online || !folder || !value || !!pending}>{title}</Button></Dock>
  </>
}
