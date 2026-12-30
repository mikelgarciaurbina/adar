import { useState } from 'react'
import { pluralize } from '@adar/core/plural'
import { Keyboard, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { chooseImage, pictureLabel } from './attachment'
import { ArrowUp, Bot, Check, ChevronDown, ChevronUp, Clock, GitBranch, Keyboard as KeyboardIcon, Paperclip, Play, Plus, Square, SquareCheck, SquareTerminal, X } from '../components/icons'
import { acceptsImagePath, type MobileTerminal, type Project, type Snapshot, type Target } from '@adar/mobile-protocol'
import { MARKS } from '@adar/core/marks'
import { Banner, Bar, Button, Card, Denied, Dock, Dot, Empty, Hint, IconButton, Label, Line, Row, Scroll,
  Section, Tag, Tap, TextBox, Title, age, fill, inset, row, useLarge, type Icon } from '../components/ui'
import { due } from '../components/dates'
import { usePanel } from '../components/panels'
import { accessHelp } from '../connection/permissions'
import { launcherPlan } from './sessionModel'
import { choose, confirm, inform } from '../components/dialogs'
import { branch } from '../components/navigation'
import { notify, permitted, run, sessionName, sync, terminals, useLink, useOnline, useRead } from '../connection/session'
import { here, pop, put, selectProject, show, useFilter, useHeld, useNavigation } from '../stores/navigation'
import { Problem } from '../connection/transport'
import { agentKey, composerKey, composing, useBuffers, useText } from '../stores/buffers'
import { composerText, eligibleAgent, launchedAgent, offerMessage, trackAgentDraft } from '../stores/workMessages'
import type { WorkMessage } from './reviewModel'
import { useTheme } from '../theme'
import { pickProject, projectLabel } from './projects'
import { shortProject } from './projectModel'

import { CommitRow, FileName, Stats, join, short, useWorkspace } from './git'
import { observedFiles, state, type AgentState as State } from './turnModel'
const order: State[] = ['needs-you','working','finished','idle','unknown']
const names: Record<State,string> = {
  'needs-you': 'Necesita respuesta', working: 'Trabajando', finished: 'Ha terminado', idle: 'Inactivo', unknown: 'Estado desconocido'
}
export const agentStatus=(s:MobileTerminal)=>names[state(s)]
export function agents(data: Snapshot) {
  return data.terminals.filter(s => s.agent).sort((a,b) => order.indexOf(state(a)) - order.indexOf(state(b)) || b.since - a.since)
}
export function AgentMark({ name, size = 24 }: { name: string; size?: number }) {
  const t = useTheme()
  const path = Object.hasOwn(MARKS,name) ? MARKS[name as keyof typeof MARKS] : null
  return path ? <Svg viewBox="0 0 24 24" width={size} height={size}>
    <Path d={path} fillRule="evenodd" fill={name === 'claude' ? t.hues[4] : name === 'gemini' ? t.info : t.text} />
  </Svg> : <Bot size={size} color={t.mid} />
}
const marks = new Map<string,Icon>()
// The same component each time, or a list would draw its icons again.
export function agentIcon(name:string):Icon {
  let icon = marks.get(name)
  if (!icon) marks.set(name,icon = ({ size }) => <AgentMark name={name} size={size} />)
  return icon
}

export function goAgent(s: MobileTerminal, line?: string,work?:WorkMessage) {
  const replace = here().detail?.kind === 'agent'
  if (line) {
    const data=useLink.getState().data
    const p=data?.projects.find(p=>p.id===s.project)
    const current=eligibleAgent(data?.terminals??[],s.project,agentKey(s))
    if (!p || !permitted(p,'agents','output','terminal','files') || !current || current.agent!==s.agent) {
      notify('Cambió la sesión o el acceso. Elige un agente disponible.')
      return
    }
    offerMessage(s,line,work)
  }
  show({ kind: 'agent', session: s.id, startedAt:s.startedAt, agentRun:s.agentRun },s.project,undefined,replace)
}
export function Agents({ data, selected }: { data: Snapshot; selected?: string }) {
  const t = useTheme()
  const sessions = agents(data)
  const { narrow } = usePanel()
  const large = useLarge()
  async function launch() {
    const p = await pickProject('Lanzar en…',data.projects)
    if (p) show({ kind:'launcher' },p.id)
  }
  if (!sessions.length) return <Empty icon={Bot} title="No hay agentes activos" note="Cuando un agente necesite una respuesta, aparecerá aquí.">
    <Button icon={Plus} onPress={launch}>Lanzar un agente</Button>
  </Empty>
  return <Scroll id="agents" style={{ paddingTop: 7 }}>
    {order.map(status => {
      const current = sessions.filter(s => state(s) === status)
      if (!current.length) return null
      const next = current[(current.findIndex(s => s.id === selected)+1) % current.length]
      return <View key={status}>
        <Section title={names[status]} style={{ gap:6,paddingLeft:12 }}
          end={status === 'needs-you' && <Button small onPress={() => goAgent(next)}>Siguiente pendiente</Button>}>
          <Dot color={status === 'idle' || status === 'unknown' ? t.dim : t.accent} halo={status === 'needs-you'}
            hollow={status === 'idle'} working={status === 'working'} unknown={status === 'unknown'} />
        </Section>
        {current.map(s => {
          const p = data.projects.find(p => p.id === s.project)!
          const similarName = sessions.some(a => a.id !== s.id && a.project === s.project && a.agent === s.agent)
          const project = data.projects.some(other => other.name === p.name && other.id !== p.id) ? shortProject(p) : p.name
          const name = sessionName(s)
          const count = s.turn?.paths.length ?? 0
          return <Tap key={s.id} onPress={() => goAgent(s)} selected={s.id === selected}
            label={[name, name!==s.name && s.name, projectLabel(p), names[status], s.reopened && 'Terminal reabierta', s.message].filter(Boolean).join(', ')}
            style={[row, inset, { minHeight: 62, paddingVertical: 9, gap:12 }]}>
            <AgentMark name={s.agent!} />
            <View style={[fill, { gap:3 }]}>
              <Label medium lines={2}>{name}</Label>
              <Hint lines={narrow ? 2 : 1}>{project + ' / '}<Hint mono size={12}>{branch(p)}</Hint>
                {similarName && ' · ' + s.name + ' ' + new Date(s.startedAt).toLocaleTimeString('es',{ hour:'2-digit', minute:'2-digit' })}</Hint>
              {s.reopened && <Hint color={t.info}>Terminal reabierta</Hint>}
              {s.message ? <Label color={t.mid} lines={1} size={13}>{s.message}</Label> : !permitted(p,'output') && <Hint>Solo estado</Hint>}
              {large && <Hint>{[age(s.since),count && count + (s.turn?.truncated ? '+' : '') + (count === 1 ? ' archivo' : ' archivos')].filter(Boolean).join(' · ')}</Hint>}
            </View>
            {!large && <View style={{ alignItems: 'flex-end', gap: 5 }}>
              <Hint>{age(s.since)}</Hint>
              {!!count && <Hint color={t.mid}>{count + (s.turn?.truncated ? '+' : '') + (count === 1 ? ' archivo' : ' archivos')}</Hint>}
            </View>}
          </Tap>
        })}
      </View>
    })}
    <View style={[inset,{ marginTop:14 }]}><Button icon={Plus} onPress={launch}>Lanzar un agente</Button></View>
  </Scroll>
}
export function Launcher({ p, shell, prompt, work }: { p: Project; shell?: boolean; prompt?: string; work?:WorkMessage }) {
  const [picked,set] = useHeld('launcher',shell ? '' : p.launchers.find(l => !!l.agent)?.id)
  const [busy, running] = useState(false)
  const { width,h } = usePanel()
  const online = useOnline()
  const t = useTheme()
  const { choice, name, reason } = launcherPlan(p,picked,!!prompt)
  async function launch() {
    if (reason || !name || busy || !online) return
    const page=here()
    if (!await confirm('Iniciar ' + name, projectLabel(p) + '\nSe abrirá una nueva sesión en el Mac.' +
      (prompt ? ' Revisa el borrador cuando la sesión esté lista.\n\n'+composerText('',prompt).value : ''), 'Iniciar') || page!==here()) return
    running(true)
    try {
      const result = await run(p.id,{ kind: 'openTerminal', launcher: choice?.id,
        cols: Math.max(50, Math.min(140, Math.floor(width / 8))), rows: Math.max(18,Math.min(56,Math.floor((h - 220)/16))) })
      if (!result.session) return
      await sync()
      if (here()!==page) return
      const data=useLink.getState().data
      const current=data?.terminals.find(t=>t.id===result.session && t.project===p.id && t.startedAt===result.startedAt)
      if (prompt && (!launchedAgent(current,result,choice?.agent) ||
        !permitted(data?.projects.find(q=>q.id===p.id),'agents','terminal','files','output'))) {
        pop()
        notify('La sesión nueva no está disponible para escribir. El mensaje sigue en la revisión privada.')
        return
      }
      if (!current) {
        notify('El Mac abrió la sesión pero ya no está disponible. Comprueba las terminales.',{project:p.id})
        return
      }
      put('lastSession',p.id,{id:current.id,startedAt:current.startedAt})
      selectProject(p.id,'terminal')
      if (choice?.agent) goAgent(current,prompt,work)
    } finally { running(false) }
  }
  return <>
    <Title title={shell ? 'Nueva terminal' : 'Lanzar un agente'} subtitle={projectLabel(p)} />
    <Scroll>
      <Section title="Sesión nueva en el Mac" />
      {(prompt?p.launchers.filter(l=>l.agent):[{ id:'',name:'Terminal',agent:null },...p.launchers]).map(l => <Tap key={l.id} radio selected={picked === l.id} onPress={() => set(l.id)}
        style={[row,inset,{ minHeight: 56 }]}>
        {l.agent ? <AgentMark name={l.agent} /> : <SquareTerminal size={22} color={t.mid} />}
        <Label style={fill} medium>{l.name}</Label>
        {l.id === picked && <Check size={18} color={t.accent} />}
      </Tap>)}
      <Hint style={[inset,{ marginTop: 18 }]}>Los lanzadores usan los programas, permisos y cuentas configurados en este Mac.</Hint>
      {!!reason && <Hint style={[inset,{ marginTop: 16 }]} color={t.warn}>{reason}</Hint>}
    </Scroll>
    <Dock><Button style={fill} variant="main" busy={busy} icon={Play} disabled={!!reason || !online} onPress={launch}>{name ? 'Iniciar ' + name : 'Elige un lanzador'}</Button></Dock>
  </>
}

function Excerpt({ p,s,target,entries }: { p:Project; s:MobileTerminal; target:Target; entries:Target[] }) {
  const t=useTheme()
  const file=useRead(p.id,{kind:'diff',target,context:3},permitted(p,'files'))
  const code=file.data?.hunks[0]?.lines.slice(0,9) ?? []
  const line=code.find(l=>l.type==='add')?.newLine ?? code[0]?.newLine
  if (!permitted(p,'files')) return <Hint style={inset}>Consultar el diff requiere permiso de lectura de archivos.</Hint>
  return <View style={{backgroundColor:t.panel}}>
    <Bar>
      <Hint style={fill}>{target.kind==='staged'?'Preparado ahora':'Sin preparar ahora'}</Hint>
      <Button small onPress={()=>show({kind:'diff',target,entries},p.id)}>Ver diff</Button>
    </Bar>
    {code.map((l,i)=>{
      const color=l.type==='add'?t.good:l.type==='del'?t.bad:t.dim
      return <View key={i} style={[row,{gap:7,paddingVertical:2,backgroundColor:l.type==='context'?t.bg:color+'20'}]}>
        <Hint style={{width:42,textAlign:'right'}} mono color={color}>{l.newLine ?? l.oldLine}</Hint>
        <Label style={fill} color={l.type==='context'?t.text:color} mono size={13} lines={1}>
          {l.type==='add'?'+ ':l.type==='del'?'− ':'  '}{l.content}
        </Label>
      </View>
    })}
    {!!line && <Bar>
      <Hint style={fill} lines={2}>{'Referencia a la línea '+line}</Hint>
      <Button small onPress={()=>goAgent(s,target.path+':'+line)}>Preguntar</Button>
    </Bar>}
    {file.isError && <Hint style={inset}>No se pudo cargar el extracto.</Hint>}
  </View>
}
const hour=(at:number)=>new Date(at).toLocaleTimeString('es',{hour:'2-digit',minute:'2-digit'})
export function AgentInfo({ s,p,close }: { s: MobileTerminal; p: Project; close?: () => void }) {
  const t = useTheme()
  const w = useWorkspace(p)
  const turn=s.turn
  const {rows,entries,interrupted,others}=observedFiles(turn,w.data)
  const scope=['turn',p.id,s.id,s.startedAt,turn?.since].join('/')
  const [picked,expand]=useFilter(scope+'/file')
  const [selection,chooseFiles]=useFilter(scope+'/selected','[]')
  const saved:string[]=JSON.parse(selection)
  const selected=entries.map(e=>e.path).filter(path=>saved.includes(path))
  const preview=picked || entries[0]?.path
  const canCommit=permitted(p,'git') && !interrupted && !!entries.length
  const title=turn?'Cambios durante este turno':'Actividad del proyecto'
  const started=turn && join(hour(turn.since)+' – '+(turn.until?hour(turn.until):'ahora'),turn.worktree && 'Worktree')
  function toggle(path:string) {
    chooseFiles(JSON.stringify(selected.includes(path)?selected.filter(v=>v!==path):[...selected,path]))
  }
  return <>
    <Title title={title} subtitle={join(sessionName(s),shortProject(p))} back={close ?? false} />
    <Scroll id={scope} style={{paddingTop:10}}>
      {s.state==='needs-you' && <Banner title={s.message || 'El agente espera una respuesta en su terminal.'} color={t.accent}/>}
      <View style={[inset,{gap:6,paddingBottom:8}]}>
        <Label size={14} medium>{join(names[state(s)],started ?? age(s.since))}</Label>
        {!p.plain && <Hint>{turn?'Otra sesión o quien trabaja en el Mac también puede haber cambiado estos archivos. El diff muestra su estado actual.':'Todavía no se ha observado un turno para esta sesión.'}</Hint>}
        {!!turn?.partial && <Hint color={t.warn}>Solo se muestra la parte del turno que Adar pudo observar.</Hint>}
        {!!turn?.truncated && <Hint color={t.warn}>Hay más actividad de la que cabe en este resumen.</Hint>}
      </View>
      {!!turn && !rows.length && <Row title="Sin cambios observados" note="Los archivos ya modificados antes del turno solo aparecen si vuelven a cambiar."/>}
      {rows.map(({path,file,target,partial,conflict})=><View key={path}>
        <View style={[row,{gap:0,paddingRight:7}]}>
          <Row style={fill} title={file?<FileName file={file}/>:path} mono={!file}
            label={target?'Ver cambios de '+path:'Ver '+path}
            note={conflict?'En conflicto':partial?'Preparación parcial':!target && w.data?'Sin cambios pendientes':undefined}
            end={target && file?<View style={[row,{gap:6}]}><Stats file={file}/>{preview===path?<ChevronUp color={t.mid} size={16}/>:<ChevronDown color={t.mid} size={16}/>}</View>:undefined}
            expanded={target && file && !conflict?preview===path:undefined}
            onPress={()=>conflict?show({kind:'conflict',path},p.id):target?expand(preview===path?'-':path):show({kind:'history',path},p.id)} />
          {canCommit && !!target && <IconButton icon={selected.includes(path)?SquareCheck:Square} selected={selected.includes(path)}
            label={(selected.includes(path)?'Quitar del commit ':'Incluir en el commit ')+path} onPress={()=>toggle(path)}/>}
        </View>
        {preview===path && target && <Excerpt p={p} s={s} target={target} entries={entries}/>}
        <Line/>
      </View>)}
      {!p.plain && <>
        {interrupted && <Banner title="Revisa Cambios antes de hacer commit. Hay una operación, preparación parcial o un cambio de rama."/>}
        {!!others && <Hint style={[inset,{paddingVertical:12}]}>{others+(others===1?' archivo pendiente queda fuera':' archivos pendientes quedan fuera')+' del turno.'}</Hint>}
        <Row icon={GitBranch} title={turn?.branch ?? branch(p)} mono note={join(turn?.head && 'Inicio '+short(turn.head),
          turn?.moved && 'Ahora '+branch(p)) || undefined} end={<Tag>{p.ahead+' por subir'}</Tag>}/>
        {!!turn && <Section title={'Commits del turno · '+turn.commits.length}/>}
        {turn?.commits.map(c=><CommitRow key={c.sha} p={p} commit={c} note={hour(c.at)}/>)}
        {turn?.pushes.map((push,i)=><Row key={i} icon={ArrowUp} title={'Push a '+push.upstream} note={join(hour(push.at),pluralize(push.count,'commit'))}/>)}
        <Row title="Ver todos los cambios del proyecto" note={pluralize(p.changes,'archivo')} onPress={()=>selectProject(p.id,'changes')}/>
      </>}
      {!!s.reminders?.length && <Section title="Recordatorios activos" />}
      {s.reminders?.map(r => <Row icon={Clock} key={r.id} title={r.next ? due(r.next) : 'Hora sin confirmar'}
        note={r.recurring ? 'Se repite' : 'Una vez'} />)}
      {!!s.reminders?.length && <Hint color={t.warn} style={inset}>{s.reminders.length === 1 ? 'Al cerrar la terminal se perderá este recordatorio.' : 'Al cerrar la terminal se perderán estos recordatorios.'}</Hint>}
    </Scroll>
    {!p.plain && <Dock>
      <Button style={fill} onPress={() => show({kind:'work',session:agentKey(s)},p.id)}>Revisar</Button>
      <Button style={fill} variant="main" disabled={!canCommit || !selected.length}
        onPress={() => show({kind:'commitForm',paths:selected},p.id)}>{selected.length?'Commit · '+selected.length:'Commit'}</Button>
    </Dock>}
  </>
}

export function AgentComposer({ s,p,control,take,close,squeezed }: {
  squeezed: boolean;
  s: MobileTerminal; p: Project; control: boolean; take: () => void; close: () => void
}) {
  const t = useTheme()
  const online = useOnline()
  const key = agentKey(s)
  const [text,set] = useText(key)
  const [attachment,attach] = useText(key + '/attachment')
  const [file, name] = useText(key + '/filename')
  const [meta,describe] = useText(key+'/format')
  const busy=useBuffers(s=>!!s.preparing[key])
  const pendingDraft=useNavigation(state=>state.agentDrafts[composerKey(s)])
  const [reference,editReference]=useText(key+'/reference')
  const [editing,showReference]=useState(!!reference)
  // Through a PTY even a pasted newline can be interpreted as Enter. Show
  // the exact single-line input and wait for an explicit send in the terminal.
  const {value,problem}=composerText(text,reference)
  const session = { session: s.id, startedAt: s.startedAt, agentRun: s.agentRun ?? '' }
  const enabled = permitted(p,'agents','output','terminal')
  const images=acceptsImagePath(s.agent) && !p.groupSession
  const pending=s.pendingImages?.filter(f=>f.id!==attachment) ?? []
  const target = projectLabel(p) + '\n' + sessionName(s) + ' · ' + new Date(s.startedAt).toLocaleTimeString('es')
  function sameTarget() {
    const data=useLink.getState().data
    const t=data?.terminals.find(t=>t.id===s.id && t.startedAt===s.startedAt && t.project===p.id)
    return !!t?.agentRun && t.agentRun===s.agentRun && t.agent===s.agent &&
      permitted(data?.projects.find(q=>q.id===p.id),'files','edit','agents','output')
  }
  function selectImage(id='',file='',detail='') { attach(id);name(file);describe(detail) }
  async function pick(current:()=>boolean) {
    if (!images || !sameTarget()) return
    const selection=await chooseImage((s.agent==='codex'?'Codex':'Claude Code')+' · '+target,()=>current() && sameTarget())
    if (!selection || !current() || !sameTarget()) return
    const result=await run(p.id,{kind:'attach',...session,file:selection.file,data:selection.data})
    if (result.session && current() && sameTarget()) selectImage(result.session,selection.file,selection.meta)
  }
  async function remove(current:()=>boolean,id=attachment) {
    await run(p.id,{kind:'removeAttachment',...session,id})
    if (current() && id===attachment) selectImage()
    await sync()
  }
  async function recover(current:()=>boolean) {
    const id=await choose('Capturas sin enviar',pending.map(f=>({value:f.id,label:f.file,note:pictureLabel(f)})),target)
    const item=pending.find(f=>f.id===id)
    if (!item || !current() || !sameTarget()) return
    const action=await choose(item.file,[
      {label:'Añadir al borrador',value:'use'},
      {label:'Retirar del Mac',value:'remove',danger:true}
    ],target+'\n'+pictureLabel(item))
    if (!current() || !sameTarget()) return
    if (action==='remove') await remove(current,item.id)
    if (action==='use') selectImage(item.id,item.file,pictureLabel(item))
  }
  async function prepare(current:()=>boolean) {
    if (pendingDraft) return
    if (!enabled) {
      await inform('Permisos para escribir al agente',<View style={[inset,{gap:10}]}>
        <Label medium>{target}</Label>
        <Label>{accessHelp(['agents','output','terminal'],p)}</Label>
      </View>,'Volver al borrador')
      return
    }
    const epoch=terminals.lease(s.id)
    if (!control || !epoch) return take()
    if (problem || !value) return
    if (!await confirm('Preparar mensaje',target + '\n\n' + value + (file ? '\nAdjunto · ' + file : '') +
      '\n\nRevisa el texto en la terminal y pulsa Intro para enviarlo.', 'Preparar en la terminal')) return
    if (!current()) return
    if (terminals.lease(s.id)!==epoch) { notify('El control cambió. Vuelve a revisar el mensaje.'); return }
    const live=useLink.getState().data?.terminals.find(t=>t.id===s.id && t.startedAt===s.startedAt && t.project===p.id)
    if (!live?.agent || !live.agentRun || live.agentRun!==s.agentRun || live.agent!==s.agent || live.request || live.state==='working' || live.state==='needs-you') {
      notify('El estado del agente ha cambiado. Revisa la terminal.'); return
    }
    try {
      const result = await run(p.id,{ kind:'agentDraft',...session,epoch,text:value,attachment:attachment || undefined },undefined,
        id=>trackAgentDraft(s,id,text,reference,attachment))
      const saved=useBuffers.getState().messages
      if (current() && !saved[key] && !saved[key+'/reference'] && !saved[key+'/attachment']) close()
      notify(result.message)
    } catch (e) {
      if (current() && e instanceof Problem && e.code==='ATTACHMENT_GONE') selectImage()
      throw e
    }
  }
  const blocked = s.state === 'needs-you' || s.state === 'working'
  return <View style={{ backgroundColor:t.panel, borderTopColor:t.edge, borderTopWidth:1 }}>
    <Bar panel style={squeezed?{display:'none'}:undefined}>
      <Bot size={19} color={t.accent} />
      <View style={fill}><Label medium size={14} lines={1}>{sessionName(s)}</Label><Hint lines={1}>{projectLabel(p)}</Hint></View>
      <IconButton icon={X} label="Conservar borrador y volver a la terminal" onPress={close} />
    </Bar>
    <View style={[inset,{ gap:8, paddingVertical:9 },squeezed && {paddingHorizontal:6,paddingVertical:4}]}>
      <View style={squeezed?[row,{gap:5}]:{gap:8}}>
        {(editing || !!reference) && <TextBox multiline editable={!busy} onFocus={()=>showReference(true)} accessibilityLabel="Referencia para el agente" style={squeezed?[fill,{maxHeight:64}]:{maxHeight:110}} value={reference} onChangeText={editReference}/>}
        <TextBox multiline editable={!busy} accessibilityLabel="Mensaje para el agente" placeholder="Mensaje para el agente" value={text} onChangeText={set}
          style={squeezed?[fill,{maxHeight:64}]:{minHeight:64,maxHeight:120}} />
        {squeezed && <IconButton icon={KeyboardIcon} label="Ocultar teclado y mostrar opciones" onPress={()=>Keyboard.dismiss()}/>}
      </View>
      {!squeezed && !!file && <Row icon={Paperclip} title={file} note={join(meta,'En el Mac · sin enviar')} end={<IconButton icon={X} label="Retirar adjunto" onPress={()=>composing(key,remove)} disabled={busy || !online} />} />}
      {!squeezed && !file && !!pending.length && <Button small variant="link" disabled={!online || busy}
        onPress={()=>composing(key,recover)}>Ver capturas sin enviar en el Mac · {pending.length}</Button>}
      {!squeezed && blocked && <Hint color={t.warn}>Espera a que termine el turno o responde a la petición directamente en la terminal.</Hint>}
      {!squeezed && !!problem && <Hint color={t.warn}>{problem}</Hint>}
      {!squeezed && pendingDraft && <Button small variant="link" onPress={()=>show({kind:'activityResult',receipt:pendingDraft.id})}>Comprobar preparación en el Mac</Button>}
      <View style={[row,squeezed && {display:'none'}]}>
        {!file && images && <IconButton icon={Paperclip} label="Adjuntar captura de este dispositivo" onPress={()=>composing(key,pick)} disabled={!online || busy || !enabled || !permitted(p,'files','edit')} />}
        <Button style={fill} variant="main" busy={busy} onPress={()=>composing(key,prepare)} disabled={!online || enabled && (!value || !!problem || blocked || !!pendingDraft)}>{!enabled ? 'Ver permisos' : !control ? 'Tomar control' : 'Revisar mensaje'}</Button>
      </View>
    </View>
  </View>
}
