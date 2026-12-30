import { FoldActions } from '../components/foldActions'
import { memo, type ReactNode, type Ref, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, Text, View, type ViewStyle } from 'react-native'
import {
  ArrowDown, ArrowUp, Bot, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, ClipboardCopy, Columns2,
  Ellipsis, FileCode2, FilePenLine, History, ListChecks, MessageSquare, Minus, Plus, Search, WrapText, X
} from '../components/icons'
import { supportsPartialPatch, MAX_DRAFTS } from '@adar/core'
import { randomUUID } from 'expo-crypto'
import type { Data, Project, Target, Workspace } from '@adar/mobile-protocol'
import { Banner, Bar, Button, Denied, Dock, Empty, Hint, IconButton, Label, Row, Scroll, Tag, Tap, Title, center, fill, inset, row } from '../components/ui'
import { ask, choose, inform } from '../components/dialogs'
import { SourceList } from '../components/sourceList'
import { usePanel } from '../components/panels'
import { accessHelp } from '../connection/permissions'
import { currentSession, notify, permitted, sessionName, useLink, useRead } from '../connection/session'
import { agentKey } from '../stores/buffers'
import { projectLabel } from './projectModel'
import { addNote, here, pop, put, rememberReview, show, useNavigation, type Detail } from '../stores/navigation'
import { prefer, usePreferences } from '../stores/preferences'
import { fonts, touch, useTheme } from '../theme'
import { agentStatus, goAgent } from './agents'
import { diffKey } from './changes'
import { baseName, copy, directory, finder, git, join, Stats, useWorkspace, Wait } from './git'
import { selectionFor, diffRows, diffLayout, atLine, readingLine, rowWithCell, extend, lineSelection, revision, sides,
  selectionRange, rangeSelection, neighbor, type Cell, type Diff, type DiffRow, type Selected, type Selection } from './diffModel'
import { askedFor, editorLocation, keepPlace, liveEntries, modeChange, noteStillHere, resizeSelection, nearLine, type Asked, type Kept, type ReadingPoint } from './diffLocation'
import { FileActions } from './fileActions'
import { Code, parseCode } from '../components/code'
import { syntax, type LineStyle } from './syntax'
import { privateKey, reference, suggest, type Note } from './reviewModel'
import { ReviewBar, useDiffService } from './reviewFiles'
import { ImageComparison } from './images'

export type FileDiff = Extract<Detail,{kind:'diff'}>
export async function askAgent(p:Project,reference:string) {
  const page=here()
  const { data, status } = useLink.getState()
  if (!data || status!=='online') { notify('Reconecta con el Mac para elegir el agente.'); return }
  const live = currentSession(data.deviceId)
  const source = data.projects.find(q => q.id===p.id)
  const required = ['agents','output','terminal','files'] as const
  if (!source || !permitted(source,...required)) {
    if (source) await inform('Permisos para preguntar al agente',<Label style={inset}>{accessHelp(required,source)}</Label>,'Volver')
    return
  }
  const available = data.terminals.filter(s => s.project === p.id && s.agent && s.agentRun)
  const to = await choose('Preguntar al agente',[
    ...available.map(s => ({label:sessionName(s),note:join(s.name,agentStatus(s),new Date(s.startedAt).toLocaleTimeString('es')),value:agentKey(s)})),
    { label:'Lanzar un agente', value:'new', icon:Plus }
  ],projectLabel(source) + '\n' + reference + '\nRevisa el borrador antes de enviarlo.')
  if (!to || here()!==page) return
  if (!live()) { notify('Cambió la conexión. Elige el agente de nuevo.'); return }
  if (to === 'new') show({ kind:'launcher',prompt:reference },p.id)
  else {
    const s = available.find(s => agentKey(s) === to)
    if (s) goAgent(s,reference)
  }
}
const CodeCell=memo(function CodeCell({cell, styleFor, side,selected,marked,select,open,wrap,size}: {
  cell?:Cell;styleFor:LineStyle;side?:'left'|'right';selected:boolean;marked:boolean
  select:(c:Cell)=>void;open:(c:Cell)=>void;wrap:boolean;size:number
}) {
  const t = useTheme()
  if (!cell) return <View style={{flex:1,backgroundColor:t.panel}} />
  const line = cell.line
  const add = line.type === 'add'
  const del = line.type === 'del'
  const change = add || del
  const color = add ? t.good : del ? t.bad : t.dim
  const index = side === 'left' ? line.oldLine : side === 'right' ? line.newLine : line.newLine ?? line.oldLine
  const sign = add ? '+' : del ? '−' : ' '
  const height = Math.round(size*1.52)
  const style:ViewStyle = {flexDirection:'row',minHeight:height,height:wrap?undefined:height,flex:1,backgroundColor:selected ? t.accent + '28' :
    marked ? t.info + '25' : change ? color + '19' : undefined,
    borderLeftColor:selected?t.accent:marked?t.info:'transparent',borderLeftWidth:2 }
  return <View style={style}>
    <Tap style={{ width:58, minHeight:height,flexDirection:'row',gap:4 }} label={(selected?'Quitar selección de ':'Elegir ') + 'línea ' + index + (del?' eliminada':add?' añadida':side==='left'?' anterior':side==='right'?' nueva':'' )}
      selected={selected} onPress={() => select(cell)}>
      <Text allowFontScaling={false} style={{ color:selected?t.accent:color,fontFamily:fonts.mono,fontSize:size-1,lineHeight:height,width:13,textAlign:'center' }}>{sign}</Text>
      <Text allowFontScaling={false} style={{color:selected?t.accent:color,fontFamily:fonts.mono,fontSize:size-1,lineHeight:height,width:38,textAlign:'right'}}
        numberOfLines={1} adjustsFontSizeToFit>{index}</Text>
    </Tap>
    <Tap style={[fill,{paddingHorizontal:6}]} onPress={() => open(cell)} onLongPress={() => select(cell)}
      longPressLabel={selected?'Quitar selección de línea':'Elegir línea'}
      label={(del?'Eliminada ':add?'Añadida ':'Línea ') + index + ' ' + line.content}>
      <Text allowFontScaling={false} numberOfLines={wrap ? undefined : 1} style={{color:t.text,fontFamily:fonts.mono,fontSize:size,lineHeight:height}}>
        <Code value={line.content} index={cell.index} styleFor={styleFor} peer={cell.peer?.content} old={del || side==='left'}/>{line.noNewline ? ' ↵̸' : line.crlf ? <Text style={{color:t.dim}}> CRLF</Text> : ''}
      </Text>
    </Tap>
  </View>
})
type Side='left'|'right'
type Reader={move:(n:1|-1)=>void; visible:()=>Cell|undefined}
// The page object lives only in the authorised navigation stack. A hidden
// pane can return to its own line, including when two comments target the
// same file. No source text or selection survives in persistent storage.
type Position={
  version?:string;context?:number;top?:string;place?:ReadingPoint;point?:string;marked?:string;range?:boolean;warning?:boolean;asked?:Asked
  full?:Side;fullRow?:number
}
const positions=new WeakMap<FileDiff,Position>()
function positionFor(d:FileDiff) {
  let position=positions.get(d)
  if (!position) {position={};positions.set(d,position)}
  return position
}
function cellAtKey(data:Diff,key?:string):Cell|undefined {
  if (!key) return
  const [hunk,index]=key.split('.').map(Number)
  const line=data.hunks[hunk]?.lines[index]
  return line?{key,hunk,index,line}:undefined
}
function FullContent({p,path,rev,line,position,version,quote}:{p:Project;path:string;rev?:string|null;line?:number|null;position:Position;version:string;quote?:string}) {
  const r = useRead(p.id,{kind:'content',path,rev:rev || 'INDEX'},!!rev)
  const code = usePreferences(s => s.code)
  const t=useTheme()
  const lines=useMemo(()=>r.data?.text?.split('\n')??[],[r.data?.text])
  const styleFor=useMemo(()=>syntax(path,lines,parseCode),[path,lines])
  if (!rev) return <Empty title="Sin versión anterior" />
  if (!r.data) return <Wait query={r} />
  if (!r.data.exists) return <Empty title="El archivo no existe en esta versión" />
  if (r.data.text === undefined) return <Empty title="Archivo binario o demasiado grande" note="Revísalo en el Mac." />
  const exact=!!line && lines[line-1]?.replace(/\r$/,'')===quote
  const start=position.fullRow
  return <>
    {!!line && !exact && <Banner title="El contenido de esta línea ha cambiado. Vuelve al diff para revisarlo."/>}
    <SourceList rows={lines} key={version+'/'+code} start={start??(exact ? line-1:0)}
    visible={rows=>{position.fullRow=rows[0].index}} render={({item,index}) =>
    <View style={[row,{alignItems:'flex-start',paddingHorizontal:10,backgroundColor:exact && index+1===line?t.info+'28':undefined}]}>
      <Hint mono size={code-1} style={{width:44,textAlign:'right'}}>{index+1}</Hint>
      <Label mono size={code} selectable style={fill}><Code value={item} index={index} styleFor={styleFor}/></Label>
    </View>} />
  </>
}
export function DiffView({p,d}:{p:Project;d:FileDiff}) {
  return <ReaderView key={[diffKey(p,d.target),d.side,d.line,d.reviewId].join('/')} p={p} d={d}/>
}
function ReaderView({p,d}:{p:Project;d:FileDiff}) {
  const {target}=d
  const path=target.path
  const w=useWorkspace(p)
  const id=diffKey(p,target)
  const position=positionFor(d)
  const [full,mode]=useState<Side|undefined>(position.full)
  function setFull(value?:Side) {
    position.full=value;position.fullRow=undefined
    mode(value)
  }
  const reader=useRef<Reader|null>(null)
  const selection=useNavigation(s=>s.diffLines[id])
  const [initial]=useState(selection?.context??3)
  const context=d.context??initial
  const white=!!d.white
  const transition=useRef<{from:Diff;stamp:string;context:number;selection?:Selection;kept:Kept}|undefined>(undefined)
  const ok=permitted(p,'files')
  const history=target.kind==='commit' || target.kind==='stash'
  const detail=useRead(p.id,{kind:'details',sha:history?target.sha:''},history && ok)
  const r=useRead(p.id,{kind:'diff',target,context,ignoreWhitespace:white},ok)
  const {width}=usePanel()
  const pref=usePreferences()
  const parallel=pref.side && width>=Math.max(640,45*pref.code)
  const data=r.data
  const imageBlocked=!!d.fragment || !!selection
  const entries=useMemo(()=>liveEntries(d.entries,target,w.data?.status),[d.entries,target,w.data?.status])
  const i=entries?.findIndex(e=>e.path===path && e.kind===target.kind)??-1
  const parents=detail.data?.commit.parents
  const edges=sides(target,w.data?.head.sha??null,parents?.[0],data?.status==='untracked'?parents?.[2]:undefined)
  const point=()=>data && position.version===data.version && position.context===context ? cellAtKey(data,position.point) : undefined
  const checked=point()
  const heading=join(directory(path),projectLabel(p))
  function next(target:Target) {show({...d,target,line:undefined,side:undefined,context:undefined,fragment:undefined,entries},p.id,undefined,true)}
  function reflow(size:number) {
    if (!data || !w.data || white || size===context) return
    const marked=cellAtKey(data,position.marked)
    const top=reader.current?.visible()?.line
    transition.current={from:data,stamp:w.data.stamp,context,selection,
      kept:{from:data,top,line:marked?askedFor(marked.line):position.asked,hidden:!marked}}
    // The version of a note names the lines around it too. With others, its
    // own text says whether it is still here.
    const note=d.fragment
    const next={...d,context:size,fragment:note?.quote && noteStillHere(data,note)?{...note,version:undefined}:note}
    positions.set(next,{version:data.version,context,place:top ?? position.place,warning:position.warning})
    rememberReview(d,next)
  }
  const transfer=transition.current
  useLayoutEffect(()=>{
    if (!data || !transfer || !w.data) return
    transition.current=undefined
    const saved=transfer.selection
    if (!saved || (saved.context??3)!==transfer.context || saved!==useNavigation.getState().diffLines[id]) return
    const moved=resizeSelection(transfer.from,data,saved,w.data.stamp===transfer.stamp)
    if (moved) put('diffLines',id,{...moved,context})
  },[data,transfer,w.data,context,id])
  function toggleWhite() {
    // The line from the original link may since have been staged or shifted.
    // Reopen a quoted fragment only when its own version and text still match.
    const next={...d,white:!white,line:d.fragment?d.line:undefined}
    positionFor(next).place=position.place
    rememberReview(d,next)
  }
  function complete(side:Side) {
    const cell=point()??reader.current?.visible()
    if (cell) position.point=cell.key
    setFull(side)
  }
  async function authors() {
    if (!data) return
    const before={label:revision(edges.left),path:data.oldPath??path,rev:edges.left,value:'before'}
    const after={label:revision(edges.right),path,rev:edges.right,value:'after'}
    const versions=[before,after].filter(v=>v.rev && v.rev!=='INDEX' && (v===before ? !['added','untracked'].includes(data.status) : data.status!=='deleted'))
    if (edges.right==='INDEX' && data.status!=='deleted') versions.push({label:'Carpeta de trabajo',path,rev:'WORKTREE',value:'work'})
    if (!versions.length) {notify('No hay una versión con autoría disponible.');return}
    const choice=versions.length===1 && edges.right!=='INDEX' ? versions[0].value :
      await choose('Autoría por línea',versions.map(v=>({label:v.label,note:v.path,value:v.value})),
        edges.right==='INDEX'?'La autoría se consulta en un commit o en la carpeta de trabajo.':undefined)
    const version=versions.find(v=>v.value===choice)
    if (version) show({kind:'blame',path:version.path,rev:version.rev==='WORKTREE'?undefined:version.rev??undefined},p.id)
  }
  async function picker() {
    if (!entries) return
    const action = await choose('Cambiar archivo',entries.map((file,i)=>({label:file.path,note:file.kind === 'staged'?'Preparado':undefined,value:String(i)})),undefined,finder(entries,'Buscar archivo'))
    if (action !== null) next(entries[Number(action)])
  }
  async function actions() {
    const choice = await choose('Ver diferencias',[
      {label:'Código anterior completo',value:'left',icon:FileCode2,disabled:!edges.left || data?.isImage || history && !parents},
      {label:'Código nuevo completo',value:'right',icon:FileCode2,disabled:!!data?.isImage || data?.status==='deleted'},
      {label:'Volver al diff',value:'diff',disabled:!full},
      {label:'Ajustar líneas',value:'wrap',checked:pref.wrap,icon:WrapText},
      {label:'En paralelo cuando quepa',value:'split',checked:pref.side,icon:Columns2},
      {label:'Ignorar espacios',value:'white',checked:white,disabled:!!full || !!data?.isImage},
      {label:'Ampliar contexto',value:'more',icon:ChevronsUpDown,disabled:!!full || white || context >= 1000},
      {label:'Contexto de tres líneas',value:'reset',disabled:!!full || white || context === 3},
      {label:'Historial del archivo',value:'history',icon:History},
      {label:'Autoría por línea',value:'blame'},
      {label:'Copiar ruta',value:'path',icon:ClipboardCopy},
      {label:'Preguntar al agente',value:'agent',icon:Bot}
    ],path)
    switch (choice) {
      case 'left': case 'right': complete(choice); break
      case 'diff': setFull(undefined); break
      case 'split': await prefer({side:!pref.side}); break
      case 'wrap': await prefer({wrap:!pref.wrap}); break
      case 'white': toggleWhite(); break
      case 'more': reflow(Math.min(1000,context*3+1)); break
      case 'reset': reflow(3); break
      case 'history': show({kind:choice,path},p.id); break
      case 'blame': return authors()
      case 'path': await copy(path); break
      case 'agent': await askAgent(p,path); break
    }
  }
  const header = <Bar style={{paddingHorizontal:4,gap:0}}>
    <IconButton label="Volver" icon={ChevronLeft} onPress={pop} />
    <Tap style={[fill,{justifyContent:'center',minHeight:touch}]} onPress={entries && entries.length>1 ? picker : undefined}>
      <Label medium lines={1}>{baseName(path)}</Label>
      <Hint lines={1} size={12} ellipsizeMode="middle">{heading}</Hint>
    </Tap>
    {entries && entries.length>1 && <IconButton icon={ChevronDown} label="Cambiar archivo" onPress={picker} />}
    <IconButton label="Opciones de diff" icon={Ellipsis} onPress={actions} />
  </Bar>
  if (!ok) return <>{header}<Denied grant="files" /></>
  if (!data || !w.data) return <>{header}<Wait query={data ? w : r} /></>
  if (history && !parents) return <>{header}<Wait query={detail}/></>
  const blocks=!full && !data.isImage && data.hunks.length>1
  const footer = (!!entries && entries.length > 1 || blocks) && <Bar style={{gap:2}}>
      {blocks && <>
        <IconButton icon={ArrowUp} label="Bloque anterior" onPress={() => reader.current?.move(-1)} />
        <IconButton icon={ArrowDown} label="Bloque siguiente" onPress={() => reader.current?.move(1)} />
      </>}
      <View style={fill} />
      {entries && entries.length > 1 && <>
        <IconButton icon={ChevronLeft} label="Archivo anterior" disabled={i<=0} onPress={() => next(entries[i-1])} />
        <Hint>{i+1 + ' de ' + entries.length}</Hint>
        <IconButton icon={ChevronRight} label="Siguiente archivo" disabled={i<0 || i>=entries.length-1} onPress={() => next(entries[i+1])} />
      </>}
    </Bar>
  return <>
    {header}
    <Bar panel style={{gap:6}}>
      <Hint mono size={12} lines={2} style={fill}>{full ? revision(edges[full]) : revision(edges.left) + ' → ' + revision(edges.right)}</Hint>
      <Stats file={data} />
      {full ? <Button small variant="link" onPress={() => setFull(undefined)}>Diff</Button> :
        <Button small variant="link" disabled={data.status==='deleted'} onPress={() => show(data.isImage?{kind:'image',path}:{kind:'editor',path,location:editorLocation(data,target,point())},p.id)}>
          {data.isImage || history || target.kind==='compare'?'Abrir en proyecto':'Editar'}
        </Button>}
    </Bar>
    {(!!d.pull || d.privateReview) && <ReviewBar d={d} p={p}/>}
    {!!modeChange(data) && <Banner title={modeChange(data)}/>}
    {white && <Banner title="Se ocultan cambios de espacios. Desactiva el filtro para preparar líneas." onPress={toggleWhite} />}
    {data.isImage ? <>
      {imageBlocked && <Banner title="El archivo es una imagen. Se ha retirado la selección de texto anterior."
        action={<Button small onPress={()=>{
          put('diffLines',id,undefined)
          rememberReview(d,{...d,line:undefined,side:undefined,fragment:undefined})
        }}>Ver actual</Button>}/>}
      <ImageComparison key={data.version} p={p} path={path} old={data.oldPath} images={data.images} {...edges}>
        {!white && <FileActions p={p} w={w.data} data={data} context={context} target={target} blocked={imageBlocked}/>}
      </ImageComparison>
    </> :
      full ? <FullContent key={full} position={position} version={data.version} quote={checked?.line.content} p={p} path={full === 'left'?data.oldPath??path:path} rev={edges[full]} line={full==='left'?checked?.line.oldLine:checked?.line.newLine} /> :
        <DiffBody key={context+'/'+white+'/'+data.version} p={p} d={d} w={w.data} data={data} context={context} white={white} edges={edges}
          split={parallel} position={position} reader={reader} restore={transfer?.kept} footer={footer}/>}
    {(data.isImage || !!full) && footer}
  </>
}

function DiffBody({p,d,w,data,context,white,split,position,reader,restore,footer,edges}:{
  footer: ReactNode;edges:ReturnType<typeof sides>
  p:Project;d:FileDiff;w:Workspace;data:Diff;context:number;white:boolean;split:boolean;position:Position;reader:Ref<Reader>;restore?:Kept
}) {
  const {width,scale} = usePanel()
  const t = useTheme()
  const pref = usePreferences()
  const {service}=useDiffService(p,d)
  const id = diffKey(p,d.target)
  const {path} = d.target
  const side = d.target.kind
  const prepared = side === 'staged'
  const local = prepared || side === 'unstaged'
  const current = useRef(0)
  const [activeBlock,highlight]=useState(0)
  const selection=useNavigation(s=>s.diffLines[id])
  const {picked,lost}=selectionFor(white ? undefined:selection,data.version,context)
  function set(value:Selected|((old:Selected)=>Selected)) {
    const current=useNavigation.getState().diffLines[id]
    const before=selectionFor(current,data.version,context)
    const next=typeof value==='function'?value(before.picked):value
    put('diffLines',id,Object.values(next).some(Boolean)?{version:data.version,picked:next,context}:undefined)
  }
  const {rows,changes,headers} = useMemo(() => diffRows(data,split),[data,split])
  const styles=useMemo(()=>data.hunks.map(h=>syntax(path,h.lines,parseCode)),[path,data.hunks])
  const version=data.version
  const missing=d.fragment && !noteStillHere(data,d.fragment)
  const [initial]=useState(()=>{
    const fresh=!position.version
    const returning=!missing && position.version===version && position.context===context
    const link=!missing && d.line && fresh ? atLine(rows,d.line,d.side) : undefined
    const kept=!missing && restore ? keepPlace(restore,data,rows) : undefined
    const marked=kept?kept.marked:returning?cellAtKey(data,position.marked):link
    const place=position.place
    const top=returning?position.top:kept?.top || place && nearLine(place,rows) || link?.key
    const asked=kept?kept.asked:returning?position.asked:fresh && d.line && !link && !missing?{line:d.line,side:d.side}:undefined
    return {marked,top,range:returning && position.range?marked:undefined,asked,
      warning:position.warning || kept?.changed || !!position.marked && !returning && !d.fragment}
  })
  const [anchor,mark]=useState(initial.marked)
  const [rangeEnd,range]=useState(initial.range)
  const [warning,warn]=useState(initial.warning)
  const [asked,forget]=useState(initial.asked)
  const stale=lost || warning
  const multiple = !missing && !stale && !white && local && supportsPartialPatch(data,prepared?'unstage':'stage')
  const selected = changes.filter(c=>picked[c.key])
  const count = selected.length
  const span=selectionRange(selected)
  const long = useMemo(() => {
    let len = 0
    for (const r of rows) if (r.type === 'code') len = Math.max(len,r.left?.line.content.length||0,r.right?.line.content.length||0)
    return len
  },[rows])
  const full = pref.wrap || split ? width : Math.max(width,Math.min(15000,Math.ceil(long*pref.code*.68)+90))
  const longLine = long * pref.code * .68 > 14900
  const wrap = pref.wrap || split || longLine
  const actual = wrap ? width : full
  const lineHeight=Math.round(pref.code*1.52)
  const headerHeight=Math.max(touch+4,Math.ceil(scale*21+22))
  const reading=useRef<DiffRow[]>([])
  const requested=useRef(initial.top)
  const [jump,remount]=useState(0)
  const blockJump=useRef(false)
  const alive=useRef(false)
  const actions=useRef({open,select})
  const [handle]=useState(()=>({open:(c:Cell)=>actions.current.open(c),select:(c:Cell)=>actions.current.select(c)}))
  useLayoutEffect(()=>{actions.current={open,select}})
  useLayoutEffect(()=>{
    alive.current=true
    if (position.version!==version || position.context!==context) {
      position.version=version
      position.context=context
      position.point=initial.marked?.key
    }
    remember(initial.top)
    return ()=>{alive.current=false}
  },[])
  useLayoutEffect(()=>{
    position.marked=anchor?.key
    position.range=!!rangeEnd
    position.warning=warning
    position.asked=asked
  },[anchor,rangeEnd,warning,asked,position])
  function remember(key?:string) {
    position.top=key
    const cell=cellAtKey(data,key)
    if (cell) {
      const {oldLine,newLine}=cell.line
      position.place={oldLine,newLine}
    }
  }
  function target(key?:string) {
    requested.current=key
    remember(key)
  }
  function go(index:number,cellKey=rows[index]?.key) {
    if (index<0 || index>=rows.length) return
    target(cellKey)
    remount(n=>n+1)
  }
  function setWhere(cell:Cell) {
    target(cell.key)
    position.point=cell.key
  }
  function currentView() {
    if (alive.current) return true
    if (!position.warning) notify('El diff ha cambiado. Revisa las líneas actuales antes de continuar.')
    return false
  }
  useImperativeHandle(reader,()=>({
    visible:()=>{
      const row=reading.current.find(r=>r.type==='code')
      if (row?.type==='code') return row.right??row.left
    },
    move:direction=>{
      if (!headers.length) return
      const next=(current.current+direction+headers.length)%headers.length
      // At the end of a short list the previous header may remain visible.
      // Keep the requested hunk until the reader scrolls by hand.
      current.current=next
      highlight(next)
      blockJump.current=true
      go(headers[next])
    }
  }))
  function visible(lines:{item:DiffRow}[]) {
    const top=lines[0].item
    reading.current=lines.map(r=>r.item)
    if (!blockJump.current && current.current!==top.hunk) {
      current.current=top.hunk
      highlight(top.hunk)
    }
    const key=readingLine(reading.current,requested.current)
    const first=reading.current.find(r=>r.type==='code')
    remember(key?.startsWith('h') && first ? first.key:key)
  }
  function select(c:Cell) {
    if (rangeEnd) return open(c)
    setWhere(c)
    if (multiple && c.line.type !== 'context') {
      set(values => ({ ...values,[c.key]: !values[c.key] }))
      mark(undefined)
    } else mark(c)
    range(undefined)
  }
  async function applyLines(mode:'stage'|'unstage'|'discard') {
    if (!multiple || !currentView() || (side!=='staged' && side!=='unstaged')) return
    await git(p,w,{kind:'partial',path,version,source:side,mode,context,selection:lineSelection(changes,picked)},{quiet:true})
    notify(mode === 'stage' ? 'Líneas preparadas' : mode === 'discard' ? 'Líneas descartadas' : 'Líneas retiradas del índice')
    if (useNavigation.getState().diffLines[id]===selection) set({})
    mark(undefined)
  }
  async function annotate(c:Cell,other?:Cell) {
    const isLeft = c.line.newLine == null
    if (other && (other.hunk!==c.hunk || (other.line.newLine==null)!==isLeft)) {
      notify('Elige un rango del mismo lado y bloque.');return
    }
    const features=service?.review.features
    const methods=features?.suggestions
    const standard=context===3 && !white && !d.onlyNew
    const canNote=!d.pull || !!(service && standard && permitted(p,'publish'))
    const canRange=!d.pull || !!features?.multiLine
    const from = (isLeft ? c.line.oldLine : c.line.newLine) ?? 1
    const end = (isLeft ? other?.line.oldLine : other?.line.newLine) ?? from
    const start = Math.min(from,end)
    const stop = Math.max(from,end)
    const quote = data.hunks[c.hunk].lines.filter(line => {
      const n = isLeft ? line.oldLine : line.newLine
      return n != null && n >= start && n <= stop
    }).map(line => line.content)
    const place=isLeft?data.oldPath??path:path
    const where = place + ':' + start + (stop !== start ? '–' + stop : '')
    const local={target:d.target,context,white,version:data.version,stamp:w.stamp,
      revision:(isLeft?edges.left:edges.right)??undefined}
    const side=isLeft?'LEFT' as const:'RIGHT' as const
    const choice = await choose(where,[
      {label:d.pull ? 'Comentario pendiente' : 'Nota privada para la revisión',value:'comment',icon:MessageSquare,disabled:!canNote || (!canRange && start!==stop),
        note:canNote?undefined:!standard?'Usa la comparación completa con tres líneas de contexto y todos los espacios.':'Revisa el permiso de publicación y el último commit.'},
      ...(canNote && d.pull && methods && !isLeft ? [{label:'Proponer un cambio',value:'suggest'}] : []),
      {label:'Preguntar al agente',value:'ask',icon:Bot},
      {label:'Editar en la carpeta de trabajo',value:'edit',icon:FilePenLine,disabled:data.status==='deleted'},
      {label:'Copiar líneas',value:'copy',icon:ClipboardCopy},
      ...(!other && canRange ? [{label:'Elegir final del rango',value:'range'}] : [])
    ],quote.join('\n').slice(0,600))
    if (choice && !currentView()) return
    if (choice === 'edit') {show({kind:'editor',path,location:editorLocation(data,d.target,from<=end?c:other)},p.id);return}
    if (choice === 'copy') return copy(quote.join('\n'))
    if (choice === 'range') {mark(c);range(c);notify('Toca otra línea de este bloque para cerrar el rango.');return}
    if (choice === 'ask') return askAgent(p,where+'\n'+reference({side,quote,local,path,line:stop,body:''}))
    if (!choice || !canNote) return
    const key=d.reviewId ?? privateKey(p)
    if ((useNavigation.getState().notes[key]?.length ?? 0)>=MAX_DRAFTS || quote.length>2000) {
      notify('Reduce la selección o el número de notas pendientes.');return
    }
    const value = await ask(choice === 'suggest' ? 'Proponer un cambio' : 'Añadir nota',where,choice === 'suggest' ? quote.join('\n') : '',
      {multiline:true,mono:choice === 'suggest',allowEmpty:choice==='suggest',confirm:'Guardar borrador',note:d.pull?
        'Queda pendiente hasta que publiques la revisión.'+(choice==='suggest'?' Deja el campo vacío para proponer eliminar las líneas.':'') :
        'Visible solo en este dispositivo hasta que lo envíes.'})
    if (value==null || !value && choice!=='suggest') return
    const draft:Note = {
      id:randomUUID(),
      ...(service && d.target.kind==='compare'?{from:d.target.from,baseRef:service.ref.pr.baseRef,
        baseSha:service.review.baseSha || null,oldPath:d.target.oldPath}:{}),
      ...(!d.pull?{local}:{}),
      path,line:stop,side,startLine:start === stop ? undefined : start,quote,
      body:choice === 'suggest' && methods ? suggest(methods,quote,value) : value,
      commit:d.target.kind==='compare'?d.target.to:d.target.kind==='commit' || d.target.kind==='stash'?d.target.sha:w.head.sha??undefined
    }
    addNote(key,draft)
    mark(undefined);range(undefined)
    notify('Nota guardada · sin enviar')
  }
  function open(c:Cell) {
    setWhere(c)
    if (!currentView()) return
    if (rangeEnd) {
      if (rangeEnd.hunk !== c.hunk || (rangeEnd.line.newLine == null) !== (c.line.newLine == null)) {
        notify('Elige una línea del mismo lado y bloque.'); return
      }
      range(undefined)
      return annotate(rangeEnd,c)
    }
    mark(c)
  }
  function hunk(i:number) {
    const scope = changes.filter(c=>c.hunk===i)
    const check = !scope.every(c=>picked[c.key])
    const values = { ...picked }
    for (const c of scope) values[c.key] = check
    mark(undefined);range(undefined);set(values)
  }
  async function pickLines(i:number) {
    const scope=changes.filter(c=>c.hunk===i)
    const additions=scope.filter(c=>c.line.type==='add')
    const deletions=scope.filter(c=>c.line.type==='del')
    const side=deletions.length && additions.length ? await choose('Elegir líneas del bloque '+(i+1),[
      {label:'Líneas añadidas',value:'add',note:'Versión nueva · +'+additions.length},
      {label:'Líneas eliminadas',value:'del',note:'Versión anterior · −'+deletions.length}
    ],path) : additions.length ? 'add' : 'del'
    if (!side) return
    const group=side==='add'?additions:deletions
    if (!group.length) return
    const sample=selectionRange(group)??String(group[0].line.newLine??group[0].line.oldLine)
    const text=await ask(side==='add'?'Elegir líneas añadidas':'Elegir líneas eliminadas','Número o rango de líneas',sample,{
      mono:true,confirm:'Seleccionar',note:path+' · Bloque '+(i+1)+'\nEscribe una línea o un rango consecutivo, por ejemplo 36–38. Se sustituirá la selección actual.',
      validate:value=>rangeSelection(scope,i,side,value)?undefined:'Elige líneas consecutivas del mismo bloque y signo.'
    })
    if (!text || !currentView()) return
    const values=rangeSelection(scope,i,side,text)
    if (!values) { notify('Elige líneas consecutivas del mismo bloque y signo.');return }
    mark(undefined);range(undefined);set(values)
    go(rowWithCell(rows,Object.keys(values)[0]))
  }
  async function adjust() {
    const action=await choose('Ajustar selección',[
      {label:'Ampliar por arriba',value:'grow',disabled:!neighbor(changes,selected[0],true)},
      {label:'Reducir por arriba',value:'shrink'},
      {label:'Elegir otro rango en el bloque '+(selected[0].hunk+1),value:'new'}
    ],path)
    if (action && !currentView()) return
    if (action==='new') return pickLines(selected[0].hunk)
    if (action) set(extend(changes,picked,action==='grow'?1:-1,true))
  }
  const render = ({item}:{item:DiffRow}) => {
    if (item.type === 'header') return <Bar panel style={{width,height:wrap?undefined:headerHeight,paddingVertical:1,gap:5}}>
      <Hint lines={1} color={headers.length>1 && item.hunk===activeBlock?t.accent:t.dim} style={fill}>{join('Bloque ' + (item.hunk+1) + ' de ' + headers.length,data.hunks[item.hunk].header.replace(/^@@[^@]+@@/,'').trim())}</Hint>
      {multiple && <IconButton icon={ListChecks} label={'Elegir líneas del bloque '+(item.hunk+1)} onPress={()=>pickLines(item.hunk)}/>}
      {multiple && <Button small onPress={() => hunk(item.hunk)}>Elegir bloque</Button>}
    </Bar>
    function cell(c:Cell|undefined,side?:'left'|'right') {
      return <CodeCell cell={c} selected={!!c && !!picked[c.key]} marked={!!c && c.key === anchor?.key}
        wrap={wrap} size={pref.code} open={handle.open} select={handle.select} styleFor={styles[item.hunk]} side={side} />
    }
    return <View style={{flexDirection:'row'}}>
      {split ? <>{cell(item.left,'left')}<View style={{ width:1, backgroundColor:t.edge }} />{cell(item.right,'right')}</> :
        cell(item.left ?? item.right)}
    </View>
  }
  const viewKey=[wrap,split,pref.code,headerHeight,jump].join('/')
  const start=useMemo(()=>{
    const key=position.version===version && position.context===context?position.top:initial.top
    return key?Math.max(0,rowWithCell(rows,key)-(wrap?0:2)):0
  },[viewKey])
  const view=<SourceList rows={rows} start={start} width={actual} render={render} visible={visible}
    layout={wrap?undefined:i=>diffLayout(rows,i,lineHeight,headerHeight)}
    drag={()=>{requested.current=undefined;blockJump.current=false}} />
  const msg = data.binary ? 'Archivo binario' : data.tooLarge ? 'Diff demasiado grande' :
    'Sin diferencias de texto'
  return <>
    {missing ? <Banner title={'La nota pertenece a otra versión. '+(lost?'Se ha retirado la selección anterior.':'No se ha marcado ninguna línea.')}
      action={<Button small onPress={()=>{
        set({});warn(false);forget(undefined)
        rememberReview(d,{...d,line:undefined,side:undefined,fragment:undefined})
      }}>Ver actual</Button>}/> :
      asked && <Banner title="Esa línea no está en este diff. Prueba a ampliar el contexto."/>}
    {!missing && (lost || warning) && <Banner title="La selección ha cambiado en el Mac. Revisa el diff antes de continuar."
      action={<Button small onPress={()=>{set({});warn(false)}}>Revisado</Button>} />}
    {data.encodingLossy && <Banner title="La codificación impide mostrar el contenido exacto." />}
    {!rows.length ? <Empty title={msg} note={data.binary || data.tooLarge ? 'Abre el archivo en el Mac para revisar todo el contenido.' : undefined} /> :
      <ScrollView key={viewKey} horizontal scrollEnabled={actual>width} style={fill} contentContainerStyle={{height:'100%'}}>{view}</ScrollView>}
    <FoldActions extra={<View style={{padding:14,gap:12}}>
      <Label mono size={14}>{path}</Label>
      <Hint>Selecciona una línea en el diff para abrir el archivo o hacer una anotación.</Hint>
    </View>}>
    {!!anchor && <Dock style={{gap:3}}>
      <Hint style={fill}>{(rangeEnd ? 'Desde la línea ' : 'Línea ') + (anchor.line.newLine ?? anchor.line.oldLine)}</Hint>
      <IconButton icon={FilePenLine} label="Editar esta línea" disabled={data.status==='deleted'} onPress={() => show({kind:'editor',path,location:editorLocation(data,d.target,anchor)},p.id)} />
      <IconButton icon={MessageSquare} label="Comentar o preguntar" onPress={() => annotate(anchor)} />
      <IconButton icon={X} label="Cerrar línea" onPress={() => {mark(undefined);range(undefined)}} />
    </Dock>}
    {!!count && <Bar style={{gap:1}}>
      <Tap label="Ajustar selección" onPress={adjust} style={[fill,row,{gap:3,minHeight:touch}]}>
        <Label size={15} medium lines={1} style={{flexShrink:1}}>{span??(count+' líneas')}</Label>
        <ChevronDown size={16} color={t.dim}/>
      </Tap>
      <IconButton icon={Minus} label="Reducir selección" onPress={() => set(extend(changes,picked,-1))} />
      <IconButton icon={Plus} label="Ampliar selección" disabled={!neighbor(changes,selected[count-1])} onPress={() => set(extend(changes,picked,1))} />
      <IconButton icon={MessageSquare} label="Comentar el rango" disabled={!span} onPress={() => annotate(selected[0],selected.at(-1))} />
      <IconButton icon={X} label="Anular selección" onPress={() => set({})} />
    </Bar>}
    {local && !white && <FileActions p={p} w={w} target={d.target} data={data} context={context} selected={selected}
      blocked={stale || !!missing} partial={multiple?applyLines:undefined}/>}
    {footer}
    </FoldActions>
  </>
}
