import { FoldActions } from '../components/foldActions'
import { projectLabel } from './projectModel'
import { useMemo, useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { Check, ChevronLeft, ChevronRight, Ellipsis, FileText, RotateCcw, RotateCw } from 'lucide-react-native'
import { nextConflictPath, type ChunkChoice, type Side } from '@adar/core/conflicts'
import type { Data, Project, Workspace } from '@adar/mobile-protocol'
import { AccessNote, Banner, Button, Card, Denied, Dock, Empty, Hint, IconButton, Label, Scroll, TextBox, Title, fill, inset, row } from '../components/ui'
import { usePanel } from '../components/panels'
import { choose, confirm } from '../components/dialogs'
import { notify, permitted, useLink, useOnline, useRead } from '../connection/session'
import { here, put, selectProject, show, useNavigation } from '../stores/navigation'
import { usePreferences } from '../stores/preferences'
import { useTheme } from '../theme'
import { decisions, forInput, initial, observedFiles, parseFile, preview, resolutionKey, resolutionState,
  selectVersion, sideTitle, type Cursor, type Decisions, type Resolution } from './conflictModel'
import { Wait, baseName, copy, getWorkspace, git, join, short, useWorkspace } from './git'
import { operationMenu } from './operations'

export function Conflict({p,path}:{p:Project;path:string}) {
  const q = useWorkspace(p)
  const canRead = permitted(p,'files')
  const active=q.data?.status.conflicted.some(c=>c.path===path)
  const saved=useNavigation(s=>s.resolutions[resolutionKey(p.id,path)])
  const f = useRead(p.id,{kind:'conflicts',path},canRead && active===true)
  if (!canRead) return <><Title title={baseName(path)} /><Denied grant="files" /></>
  if (!q.data) return <Wait title={path} query={q} />
  if (!active) return <><Title title={baseName(path)} /><Empty title="Este conflicto ya no está pendiente"
    note={saved?.base?'La operación cambió en el Mac. Conservamos tu edición local sin guardarla.':'El estado de la carpeta ha cambiado.'}>
    {saved?.base && !saved.base.binary && saved.whole!=='delete' &&
      <Button onPress={()=>copy(preview(saved.base!,saved).text??'')}>Copiar resultado local</Button>}
    <Button onPress={()=>selectProject(p.id,'changes')}>Ver cambios</Button>
  </Empty></>
  if (!f.data) return <Wait title={path} query={f} />
  return <Editor key={p.id+path} p={p} w={q.data} file={f.data} saved={saved}/>
}

function ResultText({code,full,value,editable,cursor,onChange,onCursor}:{
  code:number;full:boolean;value:string;editable:boolean;cursor?:Cursor
  onChange:(value:string)=>void;onCursor:(cursor:Cursor)=>void
}) {
  const {h}=usePanel()
  // Supply an initial selection only. Controlling it on each keystroke can
  // move the IME's composition range while typing or dictating.
  const [restore,clear]=useState(cursor)
  return <TextBox multiline mono accessibilityLabel="Resultado editable del conflicto" editable={editable}
    style={{fontSize:code,minHeight:116,maxHeight:full?h*.72:h*.45,borderRadius:0}}
    value={value} selection={restore} onChangeText={onChange}
    onSelectionChange={e=>{
      const s=e.nativeEvent.selection
      if (restore) clear(undefined)
      onCursor(s)
    }}/>
}

function Editor({p,w,file,saved}:{p:Project;w:Workspace;file:Data['conflicts'];saved?:Resolution}) {
  const t = useTheme()
  const online = useOnline()
  const {width,scale,h} = usePanel()
  const sideBySide = width/scale>=680
  const code = usePreferences(s=>s.code)
  const state=saved??initial
  const key=resolutionKey(p.id,file.path)
  const {base,operation,stale}=resolutionState(w,file,saved)
  const past=saved?.undo??[]
  const next=saved?.redo??[]
  const [busy,working] = useState(false)
  const typed=useRef(0)
  const order=useRef(w.status.conflicted.map(c=>c.path))
  const epoch=useLink(s=>s.epoch)
  const {index,choices,manual,whole,regions} = state
  const parsed=useMemo(()=>parseFile(base),[base])
  const model=useMemo(()=>preview(base,state,parsed),[parsed,index,choices,manual,whole,regions])
  const {chunks,pending,text,choiceOnly,markers,region,first} = model
  const chunk = chunks[index]
  const mayWrite = permitted(p,'git','edit','files') && !base.symlink
  const full=!!saved?.full
  const inRegion=!full && region!=null && !choiceOnly
  const entry=inRegion?region:forInput(text??'')
  function persist(value:Resolution|undefined) {
    if (epoch===useLink.getState().epoch) put('resolutions',key,value)
  }
  function change(update:Decisions,checkpoint=true,typing=false) {
    if (!typing) typed.current=0
    const history=checkpoint?[...past.slice(-15),decisions(state)]:past
    persist({base,operation,full,...update,undo:history,redo:[],cursor:typing?saved?.cursor:undefined})
  }
  function undo(redo=false) {
    const target=(redo?next:past).at(-1)
    if (!target || busy) return
    typed.current=0
    const undo=redo?[...past,decisions(state)]:past.slice(0,-1)
    const future=redo?next.slice(0,-1):[...next,decisions(state)]
    persist({base,operation,full:target.manual!=null || full,...target,undo,redo:future})
  }
  function move(i:number) {
    typed.current=0
    persist({...saved,...state,base,operation,index:i,cursor:undefined})
  }
  function toggle() {
    typed.current=0
    persist({...saved,...state,base,operation,full:!full,cursor:undefined})
  }
  function edit(value:string) {
    const now=Date.now()
    const checkpoint=now-typed.current>900 || Math.abs(value.length-entry.length)>1 || value.endsWith('\n')!==entry.endsWith('\n')
    if (checkpoint) typed.current=now
    change(inRegion?{index,choices,regions:{...regions,[index]:value}}:{index,choices,regions,manual:value},checkpoint,true)
  }
  function cursor(s:Cursor) {
    const current=useNavigation.getState().resolutions[key]
    if (current && current.index===index && (current.cursor?.start!==s.start || current.cursor.end!==s.end))
      persist({...current,cursor:{start:s.start,end:s.end}})
  }
  async function select(side:ChunkChoice|'delete') {
    if (!mayWrite || busy) return
    const all=choiceOnly || !chunk || full || side==='delete'
    const replaces=manual!=null || (all?Object.keys(regions??{}).length>0:regions?.[index]!=null)
    if (replaces && !await confirm('Sustituir la edición manual',all?'Se cambiará el resultado del archivo completo.':'Se cambiará el resultado de esta región.','Sustituir',true)) return
    if (all) {
      if (side!=='ours' && side!=='theirs' && side!=='delete') return
      change({index,choices,regions,whole:side==='delete'||base[side]==null?'delete':side})
    } else change(selectVersion(state,side))
  }
  const rebase = w.state==='rebase' || w.state==='rebase-interactive'
  const version = (side:Side) => stale || w.state==='revert' ? undefined : side==='ours'?w.head.sha:w.step?.sha
  const name = (side:Side) => join(rebase && (side==='ours'?'Base':'Commit'),
    sideTitle(side==='ours'?base.oursLabel:base.theirsLabel,version(side)))
  function pane(side:Side) {
    const ink = side==='ours'?t.accent:t.good
    const label=name(side)
    const source = base[side]
    const value = full || choiceOnly || !chunk ? source : chunk[side].join('')
    const chosen = manual==null && (whole ? whole===side || (whole==='delete' && source==null):chunk && regions?.[index]==null && choices[index]===side)
    const sha=version(side)
    const action=chosen?'Elegido':source==null?'Eliminar':full?'Usar archivo':'Usar'
    return <Card style={[sideBySide && fill,{alignSelf:'stretch',backgroundColor:ink+'0c'}]}>
      <View style={[row,{padding:9,gap:5,backgroundColor:ink+'12'}]}>
        <View style={fill}>
          <Label color={ink} mono size={13}>{label}</Label>
          {!!sha && <Hint mono size={11}>{short(sha)}</Hint>}
        </View>
        <Button small icon={chosen?Check:undefined} label={join(action,label)} onPress={()=>select(side)} disabled={!mayWrite || busy}>
          {action}
        </Button>
      </View>
      <View style={{maxHeight:full?h*.55:h*.25}}>
        <ScrollView key={String(full)+index} nestedScrollEnabled contentContainerStyle={{padding:11}}>
          <Label selectable mono size={code}>{source===null?'Archivo ausente':base.nonUtf8?'Texto con otra codificación':base.binary?'Contenido binario':value?.replace(/\r?\n$/,'') || (value?' ':'Sin líneas')}</Label>
        </ScrollView>
      </View>
    </Card>
  }
  async function more() {
    const opt = await choose('Versiones de '+baseName(base.path),[
      {label:full?'Ir a la región':'Ver archivo completo',value:'full'},
      {label:'Ver ancestro común',value:'base',disabled:base.base==null || base.binary},
      {label:'Vaciar esta región',value:'none',disabled:!mayWrite || !chunk || full || choiceOnly},
      {label:'Eliminar el archivo',value:'delete',danger:true,disabled:!mayWrite},
      {label:'Volver al resultado inicial',value:'initial',disabled:!mayWrite},
      {label:'Ver operación en curso',value:'operation',disabled:w.state==='none'}
    ],base.path)
    if (opt==='full') toggle()
    if (opt==='base') await confirm('Ancestro común',base.base ?? '','Cerrar')
    if (opt==='initial') change(initial)
    if (opt==='delete' || opt==='none') return select(opt)
    if (opt==='operation') return operationMenu(p,w)
  }
  async function save() {
    if (!model.valid || busy || stale || !mayWrite || !online) return
    const path = base.path
    const note = join(projectLabel(p),path)+'\n'+(whole==='delete'?'Se eliminará el archivo en el Mac.':
      whole?'Archivo completo de '+name(whole):'Se guardará y preparará el resultado revisado.')+
      (w.state!=='none'?'\nEl resto de la operación seguirá pendiente.':'')
    const page=here()
    if (!await confirm('Marcar como resuelto',note,'Guardar',whole==='delete') || page!==here()) return
    working(true)
    try {
      await git(p,w,{kind:'resolve',path,version:base.version,resolution:whole ?? 'content',content:whole?undefined:text ?? ''},{quiet:true})
      if (epoch!==useLink.getState().epoch) return
      persist(undefined)
      put('conflicts',p.id,observedFiles(w,useNavigation.getState().conflicts[p.id],path))
      const live=await getWorkspace(p)
      if (here()!==page || epoch!==useLink.getState().epoch) return
      const next = nextConflictPath(order.current,path,live.status.conflicted.map(c=>c.path))
      if (next) show({kind:'conflict',path:next},p.id,'changes',true)
      else {
        selectProject(p.id,'changes')
        if (live.state==='none') notify('Conflictos resueltos.')
      }
    } finally { working(false) }
  }
  const other=pending.find(c=>c.index>index) ?? pending[0]
  return <>
    <Title title={baseName(base.path)} subtitle={join(chunk && !full && 'Región '+(index+1)+' de '+chunks.length,projectLabel(p))} end={
      <View style={[row,{gap:0}]}>
        <IconButton label={full?'Ir a la región':'Ver archivo completo'} icon={FileText} selected={full} onPress={toggle} />
        <IconButton label="Más opciones del conflicto" icon={Ellipsis} onPress={more} />
      </View>} />
    {stale && <Banner title="El archivo o el paso cambió en el Mac. Conservamos tu resultado sin guardarlo."
      action={<Button small onPress={async ()=>{
        if (!await confirm('Recargar versiones','Se perderá esta edición local.','Recargar',true)) return
        persist(undefined)
      }}>Recargar</Button>}/>}
    {!mayWrite && !base.symlink && <AccessNote grant={permitted(p,'git')?'edit':'git'}/> }
    <Scroll style={[inset,{paddingVertical:14,gap:12}]}>
      {stale && !base.binary && text!=null && <Button onPress={()=>copy(text)}>Copiar resultado local</Button>}
      {base.symlink && <Banner title="Conflicto en un enlace. Resuélvelo en el Mac." />}
      {base.merged===null && !base.symlink && <Banner title="El archivo ya no está en la carpeta. Elige una de las versiones o confirma su eliminación."/>}
      {chunks.length>1 && !full && <View style={row}>
        <IconButton label="Región anterior" icon={ChevronLeft} onPress={()=>move(index-1)} disabled={!index} />
        <Hint style={fill}>{pending.length===1?'1 región por resolver':pending.length+' regiones por resolver'}</Hint>
        <IconButton label="Región siguiente" icon={ChevronRight} onPress={()=>move(index+1)} disabled={index>=chunks.length-1} />
      </View>}
      <View style={{flexDirection:sideBySide?'row':'column',gap:12}}>
        {pane('ours')}{pane('theirs')}
      </View>
      {!choiceOnly && !full && chunk && <Button disabled={!mayWrite || busy} onPress={async ()=>{
        const order = await choose('Usar ambas versiones',[
          {label:'Primero '+name('ours'),value:'both-ours-first'},{label:'Primero '+name('theirs'),value:'both-theirs-first'}
        ] as const)
        if (order) await select(order)
      }}>Usar ambas versiones…</Button>}
      <Card>
        <View style={[row,{paddingLeft:12,paddingRight:4,gap:0}]}>
          <View style={fill}>
            <Label medium>Resultado</Label>
            {inRegion && <Hint size={12}>Región {index+1} · línea {first}</Hint>}
            {!inRegion && !choiceOnly && <Hint size={12}>Archivo completo</Hint>}
          </View>
          <IconButton label="Deshacer" icon={RotateCcw} onPress={()=>undo()} disabled={!past.length || busy}/>
          <IconButton label="Rehacer" icon={RotateCw} onPress={()=>undo(true)} disabled={!next.length || busy}/>
        </View>
        {whole==='delete' || choiceOnly ? <Hint style={{padding:12}}>{whole==='delete'?'Eliminar archivo':whole?name(whole):'Elige una versión'}</Hint> :
          <ResultText key={base.version+':'+index+':'+inRegion} code={code} full={!inRegion}
            editable={mayWrite && !busy} value={entry} onChange={edit} cursor={saved?.cursor} onCursor={cursor}/>}
      </Card>
      {markers && (!pending.length || regions?.[index]!=null && pending.some(c=>c.index===index)) &&
        <Banner title="Quita todos los marcadores de conflicto antes de guardar." />}
    </Scroll>
    <FoldActions extra={mayWrite && <>
      {(['ours','theirs'] as const).map(side=><Button key={side} style={{margin:9}} onPress={()=>select(side)}>
        {(base[side]==null?'Eliminar como en ':'Usar ')+name(side)}
      </Button>)}
      <Button style={{margin:9}} variant="quiet" icon={RotateCcw} onPress={()=>undo()} disabled={!past.length}>Deshacer</Button>
    </>}>
    {mayWrite && <Dock>
      {other && other.index!==index && !full ? <Button style={fill} variant="main" onPress={()=>move(other.index)}>Siguiente región pendiente</Button> :
        <Button style={fill} variant={whole==='delete'?'danger':'main'} busy={busy} onPress={save}
          disabled={!model.valid || !online || stale}>{whole==='delete'?'Eliminar y marcar resuelto':'Guardar y marcar resuelto'}</Button>}
    </Dock>}
    </FoldActions>
  </>
}
