import { useMemo, useState } from 'react'
import { projectLabel } from './projectModel'
import { FlatList, View } from 'react-native'
import { ChevronDown, ChevronRight, Ellipsis, File, FileLock2, FilePenLine, FileText, Folder, FolderGit2, FolderOpen, Image, NotebookPen, Plus, Trash2 } from '../components/icons'
import type { Data, Project } from '@adar/mobile-protocol'
import { checkNewPath, draftTitle, isGitInternal, isMarkdownPath, isPicturePath } from '@adar/core'
import { Banner, Bar, Button, Denied, Dot, Empty, Find, Hint, IconButton, Label, Row, Scroll, Section, Tag, Tap, fill, inset, row } from '../components/ui'
import { ask, choose, confirm } from '../components/dialogs'
import { notify, permitted, read, run, useOnline, useRead } from '../connection/session'
import { bufferKey, closeBuffer, useBuffers } from '../stores/buffers'
import { here, pop, put, selectProject, show, useFilter, useNavigation } from '../stores/navigation'
import { useTheme, touch } from '../theme'
import { Beside, Wait, baseName, copy, directory, join, useWorkspace } from './git'
import { fileMarks } from './changeModel'
import { buildTree, compareNodes, sensitive, visibleTree, type Node } from './fileModel'

const where = (p:Project) => p.id+'/folder'
export function documentPage(p:Project,path:string,options:{line?:number;column?:number;draft?:string;replace?:boolean;anchor?:string}={}) {
  if (isGitInternal(path) || (!options.draft && checkNewPath(path))) { notify('Elige una ruta válida dentro de esta carpeta.');return }
  const {line,column,draft,replace,anchor} = options
  const page=here()
  const swap = replace ?? (page.project===p.id && page.section==='files' && (page.detail?.kind==='editor' || page.detail?.kind==='image'))
  show(!draft && isPicturePath(path)?{kind:'image',path}:{kind:'editor',path,line,column,draft,anchor},p.id,'files',swap)
}
export async function makeFile(p:Project,dir='') {
  const page=here()
  const type = await choose('Crear en '+p.name,[
    {label:'Archivo',value:'file',icon:File},{label:'Carpeta',value:'folder',icon:Folder},
    {label:'Borrador en Adar',value:'draft',icon:NotebookPen,note:'Se guarda en el Mac, fuera del repositorio.'}
  ],projectLabel(p)+'\n'+(dir || 'Raíz del proyecto'))
  if (!type) return
  if (type==='draft') {
    const result = await run(p.id,{kind:'newDraft'})
    if (page===here() && result.session) documentPage(p,'Borrador',{draft:result.session})
    else notify('Borrador creado en el Mac.')
    return
  }
  const folder=type==='folder'
  const value = await ask(folder?'Crear carpeta':'Crear archivo',folder?'Nombre de carpeta':'Nombre del archivo',dir?dir+'/':'',{
    mono:true,note:projectLabel(p)+'\nUsa / para crear también las carpetas intermedias.',confirm:'Crear'
  })
  if (!value) return
  const path=value.trim().replace(/\/+$/,'')
  if (checkNewPath(path)) { notify('Usa un nombre válido dentro del proyecto, sin rutas internas de Git.');return }
  await run(p.id,{kind:'newFile',path,folder})
  if (page!==here()) { notify(folder?'Carpeta creada en el Mac.':'Archivo creado en el Mac.');return }
  if (!folder) documentPage(p,path)
  else { put('filters',where(p),path); selectProject(p.id,'files') }
}
export async function deleteDraft(p:Project,draft:Data['drafts'][number]) {
  const draftFile=useBuffers.getState().all[bufferKey(p.id,'',draft.id)]
  const current=await read(p.id,{kind:'draft',id:draft.id})
  if (draftFile && current.version!==draftFile.version) { notify('El borrador cambió en el Mac. Vuelve a abrirlo antes de borrarlo.');return }
  const title=draftTitle(current.text) || 'Borrador sin título'
  if (!await confirm('Eliminar borrador',projectLabel(p)+'\n'+title+'\nTambién se perderán las ediciones pendientes.','Eliminar',true)) return
  const latest=useBuffers.getState().all[bufferKey(p.id,'',draft.id)]
  if (latest?.text!==draftFile?.text || latest?.version!==draftFile?.version || latest?.merge!==draftFile?.merge) {
    notify('El borrador cambió mientras decidías. Revísalo antes de eliminarlo.');return
  }
  await run(p.id,{kind:'deleteDraft',id:draft.id,version:current.version})
  if (draftFile) closeBuffer(draftFile.key)
  const page=here()
  if (page.project===p.id && page.detail?.kind==='editor' && page.detail.draft===draft.id) pop(true)
}
export function Files({p,selected}:{p:Project;selected?:string}) {
  if (!permitted(p,'files')) return <Denied grant="files" />
  return <Explorer p={p} selected={selected}/>
}
function Explorer({p,selected}:{p:Project;selected?:string}) {
  const t=useTheme()
  const online=useOnline()
  const listing=useRead(p.id,{kind:'files'})
  const drafts=useRead(p.id,{kind:'drafts'})
  const w=useWorkspace(p)
  const [query,search]=useFilter(p.id+'/files')
  const [dir,change]=useFilter(where(p))
  const [open,expand]=useFilter(p.id+'/expanded')
  const buffers=useBuffers(s=>s.all)
  const tabs=Object.values(buffers).filter(b=>b.project===p.id)
  const allowed=permitted(p,'edit')
  const expanded=useMemo(()=>new Set(open.split('\n').filter(Boolean)),[open])
  const tree=useMemo(()=>listing.data?buildTree(listing.data,w.data?.status):null,[listing.data,w.data?.status])
  const parent=tree?.byPath.get(dir)
  const lazy=!!dir && !!tree && (!parent || parent.lazy)
  const fragment=useRead(p.id,{kind:'folder',path:dir},lazy)
  const needle=query.trim().toLowerCase()
  const results=useMemo<Node[]>(()=>{
    if (!tree) return []
    if (!lazy) return visibleTree(tree,dir,expanded,needle)
    return (fragment.data ?? []).filter(e=>e.name.toLowerCase().includes(needle) && !isGitInternal(e.name))
      .map(e=>({...e,path:dir+'/'+e.name,level:0,lazy:true,ignored:!!parent?.ignored})).sort(compareNodes)
  },[tree,lazy,dir,expanded,needle,fragment.data,parent])
  const matches=drafts.data?.filter(d=>d.title.toLowerCase().includes(needle)) ?? []
  function go(path:string) { change(path);search('') }
  function toggle(path:string) {
    const set=new Set(expanded)
    if(set.has(path))set.delete(path);else set.add(path)
    expand([...set].join('\n'))
  }
  async function press(n:Node) {
    if (n.kind==='folder') return n.lazy || needle?go(n.path):toggle(n.path)
    if (n.kind==='repository') { notify('Abre este repositorio en Adar y compártelo por separado.');return }
    if (n.kind!=='file') {notify('Adar no sigue enlaces ni abre archivos especiales desde el móvil.');return}
    if (n.status==='deleted') return show({kind:'history',path:n.path},p.id)
    documentPage(p,n.path)
  }
  async function actions(n:Node) {
    const path=n.path
    const opt=await choose(n.name,[
      ...(n.kind==='folder'?[{label:'Entrar en la carpeta',value:'enter'},{label:'Crear aquí',value:'new',disabled:!allowed}]:[]),
      ...(n.kind==='file'?[{label:'Abrir',value:'open'},...(p.plain?[]:[{label:'Historial',value:'history'},{label:'Autoría por línea',value:'blame'}])]:[]),
      {label:'Copiar ruta relativa',value:'copy'}
    ],path)
    if (opt==='enter') return go(path)
    if (opt==='new') return makeFile(p,path)
    if (opt==='open') return press(n)
    if (opt==='copy') return copy(path)
    if (opt==='history'||opt==='blame') return show({kind:opt,path},p.id)
  }
  function entry(n:Node) {
    const folder=n.kind==='folder'
    const secret=sensitive(n.path) || n.ignored
    const Glyph=folder?n.open?FolderOpen:Folder:n.kind==='repository'?FolderGit2:secret?FileLock2:isPicturePath(n.path)?Image:isMarkdownPath(n.path)?FileText:File
    const state=n.status
    const ink=state==='deleted'||state==='conflicted'?t.bad:state==='added'||state==='untracked'?t.good:state?t.warn:t.text
    const mark=state && fileMarks[state as keyof typeof fileMarks]
    const dirty=buffers[bufferKey(p.id,n.path)]
    const unsaved=!!dirty && (dirty.original!==dirty.text || !!dirty.merge)
    return <View style={[row,{minHeight:touch,paddingLeft:12+Math.min(n.level,7)*18,gap:2,backgroundColor:n.path===selected?t.selected:undefined}]}>
      <Tap onPress={()=>press(n)} longPressLabel="Más opciones" onLongPress={()=>actions(n)} style={[row,fill,{minHeight:touch,gap:8,paddingVertical:6}]}
        expanded={folder && !n.lazy && !needle?!!n.open:undefined}
        label={join(n.name,folder && 'Carpeta',n.kind==='repository' && 'Repositorio',n.ignored?'Ignorado':secret && 'Sensible',
          mark && (folder?'Con cambios':mark[1]),unsaved && 'Sin guardar',!!needle && directory(n.path))}>
        <View style={{width:16}}>
          {folder && (n.open?<ChevronDown size={16} color={t.dim}/>:<ChevronRight size={16} color={t.dim}/>)}
        </View>
        <Glyph size={18} strokeWidth={1.6} color={folder?t.dim:t.mid} />
        <View style={fill}>
          <Label size={15} lines={1} color={folder?t.text:ink} ellipsizeMode="middle">{n.name}</Label>
          {!!needle && !!directory(n.path) && <Hint size={12} lines={1}>{directory(n.path)}</Hint>}
        </View>
        {secret && <Hint size={12}>{n.ignored?'Ignorado':'Sensible'}</Hint>}
        {unsaved && <Dot color={t.warn}/>}
        {state && (folder?<Dot color={ink}/>:<Tag mono color={ink}>{mark?.[0] ?? state.slice(0,1).toUpperCase()}</Tag>)}
      </Tap>
      <IconButton icon={Ellipsis} size={16} label={'Opciones de '+n.name} onPress={()=>actions(n)} />
    </View>
  }
  const position=p.id+'/filepos/'+dir+'/'+needle
  const initialOffset=useMemo(()=>({x:0,y:useNavigation.getState().positions[position] ?? 0}),[position])
  const crumbs=dir.split('/')
  const opened=!!tabs.length && <><Section title="Abiertos" />
    {tabs.map(b=><Row key={b.key} title={b.draft?draftTitle(b.text)||'Borrador':baseName(b.path)} icon={FilePenLine}
      note={join((b.original!==b.text || !!b.merge) && 'Sin guardar',!b.draft && directory(b.path))} selected={(b.draft??b.path)===selected}
      onPress={()=>documentPage(p,b.path,{draft:b.draft})}/>)}
  </>
  return <>
    <Bar style={{paddingRight:3}}>
      <Find value={query} set={search} placeholder="Buscar un archivo" />
      <IconButton icon={Plus} label="Crear en esta carpeta" onPress={()=>makeFile(p,dir)} disabled={!online || !allowed} />
    </Bar>
    {!!dir && <Bar><Scroll horizontal style={row}>
      <Button small variant="link" onPress={()=>go('')}>{p.name}</Button>
      {crumbs.map((c,i)=><Button key={i} variant="quiet" small onPress={()=>go(crumbs.slice(0,i+1).join('/'))}>{'› '+c}</Button>)}
    </Scroll></Bar>}
    {listing.data?.truncated && <Banner title="Listado parcial. Entra en una carpeta para seguir explorando." />}
    {(!tree || lazy && !fragment.data) && !!tabs.length && <Scroll>{opened}</Scroll>}
    {!tree?<Wait query={listing}/>:lazy && !fragment.data?<Wait query={fragment}/>:<FlatList key={position} style={fill} data={results}
      contentOffset={initialOffset}
      onScroll={e=>{useNavigation.getState().positions[position]=e.nativeEvent.contentOffset.y}} scrollEventThrottle={100}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" keyExtractor={n=>n.path} renderItem={({item})=>entry(item)}
      ListHeaderComponent={<>
        {!dir && !needle && opened}
        {!dir && !!matches.length && <><Section title="Borradores" />
          {matches.map(d=><Beside key={d.id} button={allowed && <IconButton icon={Trash2} label={'Eliminar borrador · '+(d.title||'Sin título')} disabled={!online} onPress={()=>deleteDraft(p,d)}/>}>
            <Row title={d.title||'Sin título'} icon={NotebookPen} selected={d.id===selected} end={false}
              onPress={()=>documentPage(p,'Borrador',{draft:d.id})}/></Beside>)}
        </>}
        {drafts.isError && <Banner title="No se pudieron leer los borradores" onPress={()=>drafts.refetch()} />}
        <Section title={needle?'Resultados · '+results.length:'Archivos'} end={!!expanded.size && !needle &&
          <Button small variant="link" onPress={()=>expand('')}>Plegar</Button>} />
      </>} ListEmptyComponent={<Hint style={inset}>{needle?'Sin coincidencias':'Esta carpeta está vacía.'}</Hint>} />}
  </>
}
