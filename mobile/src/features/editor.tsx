import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { projectLabel } from './projectModel'
import { Keyboard, View } from 'react-native'
import {
  ArrowDown, ArrowUp, Bot, CaseSensitive, ChevronRight, Copy, Ellipsis, Eye, FileClock, FileLock2, FilePenLine, FilePlus2,
  GitCommitHorizontal, Hash, KeyboardOff, ListTree, Redo2, Replace, Save, Search, Trash2, Undo2, WholeWord, WrapText, X
} from '../components/icons'
import { draftTitle, isGitInternal, isMarkdownPath } from '@adar/core'
import type { Project } from '@adar/mobile-protocol'
import { LocalView, type LocalPort } from '../components/localView'
import { ask, choose, confirm } from '../components/dialogs'
import { useShortcut } from '../stores/window'
import { usePanel } from '../components/panels'
import {
  Banner, Bar, Button, Denied, Empty, Hint, IconButton, Scroll, TextBox, Title, fill, perform, row
} from '../components/ui'
import { useKeyboard } from '../components/keyboard'
import { notify, permitted, useOnline, useRead } from '../connection/session'
import { Problem, message } from '../connection/transport'
import html from '../generated/editor'
import { bufferKey, closeBuffer, putAway, receiveFile, updateBuffer, useBuffers, type BufferState } from '../stores/buffers'
import { guardBack, guardDeparture, here, pop, show, useNavigation, type Detail } from '../stores/navigation'
import { prefer, usePreferences } from '../stores/preferences'
import { useTheme } from '../theme'
import { askAgent } from './diff'
import { relocate } from './diffLocation'
import { restoreFile, saveBuffer, saveCopy, useDocument } from './document'
import { accepts, asLF, endings, nextDocument, type EditorUpdate } from './editorModel'
import { sensitive } from './fileModel'
import { deleteDraft, makeFile } from './files'
import { Wait, baseName, copy, directory, join, short } from './git'
import { Markdown } from './markdown'
import { Versions } from './versions'

type Location = Extract<Detail,{kind:'editor'}>
type Props = {p:Project;d:Location}
const visits=new WeakMap<Location,{id:number;arrived:boolean}>()
function visit(d:Location) {
  let state=visits.get(d)
  if (!state) {state={id:nextDocument(),arrived:false};visits.set(d,state)}
  return state
}

// The same file can be further back, under a history or another document.
const elsewhereOpen=(project:string,d:Location)=>useNavigation.getState().pages.slice(0,-1).some(page=>page.project===project &&
  page.detail?.kind==='editor' && page.detail.path===d.path && page.detail.draft===d.draft)

export function FileAccess({p,path,draft,children}:{p:Project;path:string;draft?:string;children:ReactNode}) {
  const files=permitted(p,'files')
  const listing=useRead(p.id,{kind:'files'},files && !draft)
  const [disclosed,disclose]=useState(false)
  const opened=useBuffers(s=>!!s.all[bufferKey(p.id,path,draft)])
  if (!files) return <><Title title={baseName(path)} /><Denied grant="files" /></>
  if (draft) return children
  if (isGitInternal(path)) return <><Title title={baseName(path)} /><Empty title="Ruta interna de Git" note="Esta ruta solo está disponible en el Mac."/></>
  if (!opened && !listing.data && !listing.isError) return <Wait title={baseName(path)} query={listing} />
  const ignored=listing.data?.ignored.includes(path) || listing.data?.folders.some(f=>path.startsWith(f.replace(/\/+$/,'')+'/'))
  if (!opened && !disclosed && (ignored || sensitive(path) || !listing.data)) return <>
    <Title title={baseName(path)} subtitle={projectLabel(p)}/>
    <Empty icon={FileLock2} title={ignored?'Archivo ignorado por Git':'Puede contener datos sensibles'}
      note={path+'\nRevisa el entorno antes de mostrarlo. No compartas secretos con un agente.'}>
      <Button onPress={()=>disclose(true)}>Mostrar en este dispositivo</Button>
      <Button variant="quiet" onPress={pop}>Volver</Button>
    </Empty>
  </>
  return children
}
export function Editor({p,d}:Props) {
  const {file,result}=useDocument(p,d.path,d.draft)
  if (!file) return <Wait title={baseName(d.path)} query={result}/>
  return <Document key={file.key+'/'+visit(d).id} p={p} d={d} file={file} result={result} />
}
function Document({p,d,file,result}:Props & {file:BufferState;result:ReturnType<typeof useDocument>['result']}) {
  const {path,draft}=file
  const dirty=file.original!==file.text || !!file.merge
  const allowed=permitted(p,'edit')
  const mixed=useMemo(()=>endings(file.text)==='mixed',[file.revision])
  const editable=allowed && !mixed
  const title=draft ? draftTitle(file.text)||'Borrador sin título' : baseName(path)
  const subtitle=join(draft?'Borrador en Adar':directory(path),projectLabel(p))
  const md=!draft && isMarkdownPath(path)
  const [arrival]=useState(()=>!visit(d).arrived)
  const startMode=arrival && (d.line || d.location)?'source':arrival && d.anchor?'preview':file.mode ?? (md && !dirty?'preview':'source')
  const [mode,setMode]=useState<'source'|'preview'>(startMode)
  const preview=md && mode==='preview'
  useEffect(()=>{
    if (file.mode!==mode) updateBuffer(file.key,{mode})
    if (preview) visit(d).arrived=true
  },[mode,preview])
  const online=useOnline()
  const t=useTheme()
  const {scale,width}=usePanel()
  const small=width/scale<360
  const size=usePreferences(s=>s.code)
  const wrap=usePreferences(s=>s.wrap)
  const settings={dark:t.dark,size:size*scale,editable,wrap}
  const keyboard=useKeyboard()
  const [saving,saveBusy]=useState(false)
  const [comparing,compare]=useState(false)
  const [finding,openFind]=useState(false)
  useShortcut('find',preview ? undefined : search)
  const [needle,setNeedle]=useState('')
  const [replacement,substitute]=useState('')
  const [replacing,openReplace]=useState(false)
  const [caseSensitive,matchCase]=useState(false)
  const [wholeWord,matchWord]=useState(false)
  const [outline,list]=useState(0)
  const [ready,connect]=useState<LocalPort|null>(null)
  const selection=useRef('')
  const port=useRef<LocalPort|null>(null)
  const instance=useRef(0)
  const pending=useRef<{settle:(ok:boolean)=>void;revision:number;request:number;freeze:boolean}|null>(null)
  const requests=useRef(0)
  const replacementReview=useRef<{search:string;replace:string;caseSensitive:boolean;wholeWord:boolean}|null>(null)
  const accepted=useRef(0)
  const [delayed,defer]=useState(0)
  const initial=useRef({line:arrival?d.line:undefined,column:arrival?d.column:undefined})
  const target=useRef(arrival?d.location:undefined)
  const remote=result.data
  const changed=!!remote && dirty && (file.version!==remote.version || !!file.merge)
  const live=()=>useBuffers.getState().all[file.key]
  const problem=result.isError && online
  const gone=result.error instanceof Problem && result.error.code==='NOT_FOUND'
  const disabled=!editable || !online || saving || comparing || problem
  useEffect(()=>{ if (comparing && !changed) compare(false) },[comparing,changed])
  function send(type:string,options:Record<string,unknown>={}) { port.current?.send({type,...options,instance:instance.current}) }
  function init() {
    const b=live()
    if (!b) return
    instance.current=nextDocument()
    accepted.current=0
    if (target.current) {
      const line=relocate(b.text,target.current)
      initial.current={line,column:undefined}
      if (!line) notify('No se pudo identificar la misma línea en la carpeta de trabajo. Se ha abierto el archivo sin saltar.')
      else if (line!==target.current.line) notify('El fragmento está ahora en la línea '+line+'.')
      target.current=undefined
    }
    const {revision,path,text,cursor,scroll,ranges,top,left,gap,undo}=b
    send('init',{...settings,revision,path,text,cursor,scroll,ranges,top,left,gap,undo,...initial.current})
    initial.current={line:undefined,column:undefined}
  }
  useEffect(()=>{ if (ready) init() },[ready,file.revision])
  useEffect(()=>{ if (ready) send('prefs',settings) },[t.dark,scale,size,wrap,editable])
  useEffect(()=>{
    if (!remote || file.version===remote.version || dirty || saving || comparing) return
    if (preview || file.text===remote.text && remote.bom===file.bom) {
      receiveFile(p.id,path,draft,remote)
      return
    }
    if (!ready) return
    const handle=setTimeout(()=>send('reload',{revision:file.revision,target:remote.version,text:file.original}),delayed?350:0)
    return ()=>clearTimeout(handle)
  },[p.id,path,draft,ready,preview,file.revision,file.version,file.original,dirty,saving,remote,delayed,comparing])
  function readState(raw:unknown) {
    const b=live()
    if (!b || !raw || typeof raw!=='object') return
    const next=raw as EditorUpdate
    if (!accepts(next,b.revision,accepted.current)) return
    const {revision,serial,cursor,scroll,line,column,text,selection:sel,undo,ranges,top,gap,left}=next
    accepted.current=serial
    send('ack',{revision,serial})
    visit(d).arrived=true
    selection.current=sel
    updateBuffer(file.key,{cursor,scroll,line,column,ranges,top,gap,left,...(typeof text==='string'?{text,undo}:{})})
  }
  function receive(type:string,value:unknown,source?:number) {
    if (!instance.current || source!==instance.current) return
    if (type==='state') { readState(value);return }
    if (type==='save' && editable) perform(save)
    if (type==='found' && !value) notify('No se encontraron coincidencias.')
    if (type==='limit') notify('El archivo es demasiado grande. No se ha aplicado el último cambio.')
    if (type==='stale') notify('El texto cambió. Revisa las coincidencias de nuevo.')
    if (type==='defer') defer(n=>n+1)
    if (!value || typeof value!=='object') return
    const {serial,revision,target,request,frozen,busy}=value as {serial:number;revision:number;target?:string;request?:number;frozen?:boolean;busy?:boolean}
    if (type==='counted' && request===requests.current) {
      const {n,large}=value as {n:number;large:boolean}
      if (large) notify('Demasiados reemplazos. Acota la búsqueda.')
      else if (!n) notify('No se encontraron coincidencias.')
      else perform(()=>replaceAll(n,revision,serial,source))
    }
    if (type==='synced') {
      const current=pending.current
      if (current && request===current.request) current.settle(!busy && current.revision===revision && accepted.current===serial && (!current.freeze || !!frozen))
    }
    if (type==='reload') {
      const current=live()
      if (current && current.revision===revision && serial===accepted.current && remote && remote.version===target
        && current.original===current.text && !current.merge && !pending.current) {
        receiveFile(p.id,path,draft,remote)
      }
      if (live()?.revision===revision) send('unlock')
    }
  }
  async function flush(freeze=false) {
    if (!port.current) return live()
    if (pending.current) return
    const synced=await new Promise<boolean>(resolve=>{
      const timer=setTimeout(()=>{pending.current=null;resolve(false)},2600)
      const request=++requests.current
      pending.current={revision:file.revision,request,freeze,settle:ok=>{clearTimeout(timer);pending.current=null;resolve(ok)}}
      send('sync',{request,freeze})
    })
    if (!synced) {send('unlock');notify('El editor está ocupado. Espera un momento.');return}
    return live()
  }
  async function save() {
    if (changed) { await showComparison();return false }
    if (disabled || live()?.merge) return false
    const b=await flush()
    if (!b) return false
    if (b.text===b.original) return true
    saveBusy(true)
    try { return await saveBuffer(b) } finally { saveBusy(false) }
  }
  async function showComparison() {
    if (await flush(true)) {
      if (!live() || !changed) { send('unlock');return }
      compare(true);openFind(false)
    }
  }
  async function afterSync(action:(b:BufferState)=>unknown) {
    const b=await flush()
    if (b) await action(b)
  }
  async function normalize() {
    const b=await flush(true)
    if (!b) return
    try {
      if (!await confirm('Unificar saltos de línea',projectLabel(p)+'\n'+path+
        '\nEste archivo mezcla varios finales de línea. Al editar, se convertirán todos a LF. Puedes revisar el resultado antes de guardar.','Convertir a LF')) return
      const current=live()
      if (current && current.text===b.text && current.version===b.version)
        updateBuffer(b.key,{text:asLF(b.text),revision:b.revision+1,undo:undefined})
    } finally { send('unlock') }
  }
  async function leave(close=false) {
    if (comparing) {compare(false);return}
    if (finding && !close) {openFind(false);return}
    if (saving || pending.current) return
    const page=here()
    const b=await flush(true)
    try {
      if (page!==here()) return
      if (!b) {
        if (await confirm('El editor no responde','Si sales, se conservará en memoria la última edición recibida. Podrías perder las últimas teclas.','Salir',true)
          && page===here()) pop(true)
        return
      }
      await finish(b,page,close)
    } finally { if (!pending.current) send('unlock') }
  }
  async function finish(b:BufferState,page:ReturnType<typeof here>,close:boolean) {
    if (b.text!==b.original || b.merge) {
      send('blur')
      const choice=await choose('¿Guardar antes de salir?',[
        {label:changed?'Comparar con el Mac':'Guardar',value:'save',icon:Save,disabled:changed?false:disabled},
        ...(editable && online?[{label:'Guardar una copia',value:'copy'}]:[]),
        {label:'Salir y conservar en memoria',value:'retain',note:'Vuelve a abrirlo en Archivos. Se perderá si se cierra la app.'},
        {label:'Descartar',value:'discard',icon:Trash2,danger:true},
        {label:'Seguir editando',value:'stay',icon:FilePenLine}
      ],join(title,projectLabel(p))+(online?'':'\nTu texto solo está en memoria. Si sales de la app podrías perderlo.'))
      if (page!==here() || !choice || choice==='stay') return
      if (choice==='retain') {pop(true);return}
      if (choice==='copy') return saveCopy(p,b)
      if (choice==='save' && !await save()) return
      if (choice==='discard') closeBuffer(b.key)
    }
    if (page!==here()) return
    if (close) closeBuffer(b.key)
    else if (!elsewhereOpen(p.id,d)) putAway(b.key)
    pop(true)
  }
  useEffect(()=>guardBack(()=>{perform(()=>leave());return true}))
  useEffect(()=>{
    const page=here()
    if (page.detail!==d || preview || comparing) return
    return guardDeparture(page,proceed=>{
      if (pending.current) return
      perform(async()=>{
        const b=await flush(true)
        try {
          if (b || !live()) proceed()
        } finally { send('unlock') }
      })
    })
  })
  function toggle() {
    perform(async()=>{
      const b=await flush(true)
      if (!b) return
      setMode(preview?'source':'preview')
      openFind(false)
    })
  }
  function find(type='find',back=false) {
    if (!needle) return
    const options={search:needle,replace:replacement,caseSensitive,wholeWord}
    if (type==='count') {
      replacementReview.current=options
      send(type,{...options,request:++requests.current})
    } else send(type,{...options,back})
  }
  async function replaceAll(n:number,revision:number,serial:number,source:number) {
    const options=replacementReview.current
    replacementReview.current=null
    if (!options) return
    const {search,replace,caseSensitive,wholeWord}=options
    const note=join(title,projectLabel(p))+'\n«'+search+'» → '+(replace?'«'+replace+'»':'Eliminar coincidencias')+'\n'+
      join(caseSensitive?'Distinguir mayúsculas':'Ignorar mayúsculas',wholeWord && 'Palabras completas')
    if (await confirm('Reemplazar '+n+(n===1?' coincidencia':' coincidencias'),note,'Reemplazar todo',true)) {
      if (instance.current!==source) {notify('El documento cambió. Vuelve a buscar.');return}
      send('replaceAll',{...options,serial,revision})
    }
  }
  function search() {
    send('blur')
    if (selection.current) setNeedle(selection.current)
    openFind(!finding)
  }
  async function menu() {
    const b=await flush()
    if (!b) return
    send('blur')
    const pick=await choose(title,[
      ...(!preview?[
        {label:'Buscar'+(editable?' y reemplazar':''),value:'find',icon:Search},
        {label:'Ir a línea',value:'goto',icon:Hash,note:join('Línea '+b.line,'Columna '+b.column)},
        {label:'Seleccionar siguiente coincidencia',value:'next',icon:ChevronRight},
        {label:'Ajustar líneas',value:'wrap',icon:WrapText,checked:wrap}]:[]),
      ...(md?[{label:preview?'Ver código':'Vista previa',value:'preview',icon:Eye}]:[]),
      ...(!p.plain && !draft?[
        {label:'Historial de archivo',value:'history',icon:FileClock},
        {label:'Autoría por línea',value:'blame',icon:GitCommitHorizontal}]:[]),
      ...(!draft?[{label:'Preguntar al agente',value:'agent',icon:Bot},
        {label:'Copiar ruta',value:'path',icon:Copy}]:[]),
      ...(editable?[{label:draft?'Guardar como archivo':'Guardar una copia',value:'copy',icon:Copy,disabled:!online},
        {label:'Crear archivo o carpeta',value:'new',icon:FilePlus2,disabled:!online}]:[]),
      ...(draft && editable?[{label:'Eliminar borrador',value:'delete',danger:true,icon:Trash2,disabled:!online}]:[]),
      {label:'Cerrar documento',value:'close',icon:X}
    ],join(draft?'Borrador del Mac':path,projectLabel(p),short(b.version),b.text!==b.original && 'Sin guardar'))
    switch (pick) {
      case 'history': case 'blame': return show({kind:pick,path},p.id)
      case 'preview': return toggle()
      case 'close': return leave(true)
      case 'copy': return saveCopy(p,b)
      case 'path': return copy(path)
      case 'delete': if (draft) return deleteDraft(p,{id:draft,title,size:b.text.length});break
      case 'new': return makeFile(p,draft?'':directory(path).slice(0,-1))
      case 'wrap': return prefer({wrap:!wrap})
      case 'agent': return askAgent(p,path+':'+b.line+':'+b.column)
      case 'next': return send('next')
      case 'find': return search()
      case 'goto': {
        const pos=await ask('Ir a línea','Línea o línea:columna',String(b.line),{mono:true,confirm:'Ir'})
        if (!pos || !/^\d{1,9}(:\d{1,9})?$/.test(pos)) return
        const [line,column]=pos.split(':').map(Number)
        send('goto',{line,column})
      }
    }
  }
  if (comparing && changed && remote) return <Versions p={p} file={file} remote={remote} close={()=>{setMode(live()?.mode??mode);compare(false)}} />
  const info=!editable && (small || preview) ? join('Solo lectura',subtitle) : subtitle
  return <>
    <Title title={(dirty?'● ':'')+title} subtitle={info} end={<View style={[row,{gap:0}]}>
      {preview && <IconButton icon={ListTree} label="Índice del documento" onPress={()=>list(n=>n+1)} />}
      {preview?<IconButton icon={FilePenLine} label="Ver código" onPress={toggle}/>:
        editable?<Button testID="save" small variant={dirty?'main':'normal'} disabled={disabled || !dirty} busy={saving}
          onPress={save}>{changed?'Comparar':'Guardar'}</Button>:!small?<Hint>Solo lectura</Hint>:null}
      <IconButton icon={Ellipsis} label="Opciones del documento" onPress={menu} />
    </View>}/>
    {dirty && !changed && !problem && !keyboard && <Banner title={!online?'Sin conexión. El texto se perderá si se cierra la app.':'Sin guardar · solo en memoria'} color={online?t.dim:t.warn}>
      {!online && <Button small onPress={()=>afterSync(b=>copy(b.text))}>Copiar mi texto</Button>}
    </Banner>}
    {mixed && !preview && <Banner title="El archivo mezcla saltos de línea. Está en modo lectura para conservar el formato.">
      {allowed && <Button small onPress={normalize}>Convertir a LF y editar</Button>}
    </Banner>}
    {problem && <Banner title={gone?'Este archivo ya no existe en el Mac.':message(result.error)}
      onPress={()=>result.refetch()} action={editable && (gone && !draft ?
        <Button small onPress={()=>afterSync(b=>restoreFile(p,b))}>Volver a guardar</Button> :
        <Button small onPress={()=>afterSync(b=>saveCopy(p,b))}>Guardar copia</Button>)}/>}
    {changed && <Banner title="El archivo cambió en el Mac" onPress={showComparison} action={<Button small onPress={showComparison}>Comparar</Button>}/>}
    {!problem && !dirty && draft && <Banner color={t.info} icon={Save} title="Borrador guardado en Adar en el Mac">
      {editable && <Button small disabled={!online} onPress={()=>afterSync(b=>saveCopy(p,b))}>Guardar como</Button>}
    </Banner>}
    {preview?<Markdown p={p} path={path} text={file.text} reading={file.reading} anchor={arrival && !visit(d).arrived?d.anchor:undefined} outline={outline}/>:
    <>
      {finding && <>
        <Bar panel style={{gap:0,paddingHorizontal:3}}>
          <TextBox style={fill} autoFocus placeholder="Buscar" accessibilityLabel="Buscar texto" value={needle} onChangeText={setNeedle} onSubmitEditing={()=>find()} />
          <IconButton icon={ArrowUp} label="Anterior" onPress={()=>find('find',true)}/>
          <IconButton icon={ArrowDown} label="Siguiente" onPress={()=>find()}/>
          {editable && <IconButton icon={Replace} label="Reemplazar" selected={replacing} onPress={()=>openReplace(!replacing)}/>}
          <IconButton icon={X} label="Cerrar búsqueda" onPress={()=>openFind(false)}/>
        </Bar>
        <Bar panel style={{gap:2,paddingHorizontal:3}}>
          <IconButton icon={CaseSensitive} label="Distinguir mayúsculas" selected={caseSensitive} onPress={()=>matchCase(!caseSensitive)}/>
          <IconButton icon={WholeWord} label="Palabras completas" selected={wholeWord} onPress={()=>matchWord(!wholeWord)}/>
          <Hint size={12} style={fill}>{join(caseSensitive?'Distinguir mayúsculas':'Ignorar mayúsculas',wholeWord && 'Palabras completas')}</Hint>
        </Bar>
        {editable && replacing && <Bar panel style={{gap:4,paddingHorizontal:3}}>
          <TextBox style={fill} placeholder="Reemplazar por" value={replacement} onChangeText={substitute} accessibilityLabel="Reemplazar por"/>
          <Button small disabled={!needle} onPress={()=>find('replace')}>Una</Button>
          <Button small disabled={!needle} onPress={()=>find('count')}>Todas</Button>
        </Bar>}
      </>}
      <LocalView html={html} port={port} label={'Editor de '+title} loading="Abriendo el editor…" onReady={connect}
        onReset={()=>{instance.current=0;connect(null);pending.current?.settle(false)}}
        onMessage={receive}/>
      <Bar panel style={{paddingHorizontal:4,paddingVertical:1,gap:0}}>
        <View style={fill}>
          <Scroll horizontal style={[row,{gap:4}]}>
            {editable && <>
              <IconButton icon={Undo2} label="Deshacer" onPress={()=>send('undo')} />
              <IconButton icon={Redo2} label="Rehacer" onPress={()=>send('redo')} />
            </>}
            <IconButton icon={Search} label="Buscar y reemplazar" onPress={search} selected={finding}/>
            {editable && <>
              <Button small onPress={()=>send('tab')}>Tab</Button>
              {['{}','()','\'\'','=','[]','=>',';',':','/','_','-'].map(text=><Button small key={text} onPress={()=>send('insert',{text})}>{text}</Button>)}
            </>}
            <Button small variant="quiet" onPress={menu}>{'L'+file.line+' C'+file.column+' · '+short(file.version)}</Button>
          </Scroll>
        </View>
        {keyboard && <IconButton icon={KeyboardOff} label="Ocultar teclado" onPress={()=>{send('blur');Keyboard.dismiss()}}/>}
      </Bar>
    </>}
  </>
}
