import { useQueries } from '@tanstack/react-query'
import { useEffect, type ReactElement, type ReactNode } from 'react'
import { View } from 'react-native'
import { CheckCheck, Circle, Ellipsis, FileDiff, MessageSquare, RefreshCw, Trash2 } from '../components/icons'
import type { Data, Project, Target } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { LongList, type Piece } from '../components/sourceList'
import { ask, choose, confirm } from '../components/dialogs'
import { Banner, Bar, Button, Hint, IconButton, Label, Row, Scroll, Section, Tag, Tap, fill, inset, row, useLarge } from '../components/ui'
import { notify, permitted, readOptions, run, useLink, useOnline, useRead } from '../connection/session'
import { here, pop, put, show, type Detail, useNavigation } from '../stores/navigation'
import { touch, useTheme } from '../theme'
import { fileMarks, lineCounts } from './changeModel'
import { FileName, Stats, Wait, join, short } from './git'
import { asTarget, destination, keyForPull, matches, noteTitle, privateKey, requestFor,
  staleNote, viewedState, noteTarget, otherVersion, reference, type Note, type Review, type ReviewTarget, type Viewed } from './reviewModel'

export type Service={ref:ReviewTarget; review:Review}
export const noNotes: Note[]=[]
const noMarks:Record<string,Viewed>={}
export function useNotes(scope:string) {
  return useNavigation(s=>s.notes[scope] ?? noNotes)
}
export function updateNote(scope:string,original:Note,next?:Note) {
  const notes=useNavigation.getState().notes[scope] ?? []
  put('notes',scope,notes.flatMap(note=>note!==original?[note]:next?[next]:[]))
}
export function Notes({scope,head,locked,files,service,onlyNew,stamp}:{scope:string;head:string;locked?:boolean;files?:Target[];service?:Service;onlyNew?:boolean;stamp?:string}) {
  const notes=useNotes(scope)
  const t=useTheme()
  const stale=(note:Note)=>service?staleNote(note,service.ref.pr,service.review):otherVersion(note,head,stamp)
  async function edit(note:Note) {
    const file=noteTarget(note)??(!stale(note)?files?.find(f=>f.path===note.path):undefined)
    const choice=await choose(noteTitle(note),[
      ...(file?[{label:'Ver en el diff',value:'view',icon:FileDiff}]:[]),
      ...(!service && note.prepared?[{label:'Incluir en el próximo mensaje',value:'include'}]:[]),
      {label:'Editar borrador',value:'edit',disabled:locked},
      {label:'Eliminar',value:'delete',danger:true,icon:Trash2,disabled:locked}
    ],[note.body,reference(note)].filter(Boolean).join('\n\n'))
    if (choice==='view' && file) {
      const entries=file.kind==='compare' && files?.some(f=>f.kind==='compare' && f.from===file.from && f.to===file.to && f.path===file.path) ? files:undefined
      show({kind:'diff',target:file,entries,reviewId:scope,pull:service?.ref.pr.number,privateReview:!service && file.kind==='compare',
        line:note.line,side:note.side,onlyNew,base:note.baseRef,baseSha:note.baseSha,context:note.local?.context??3,white:note.local?.white,
        fragment:{line:note.line,startLine:note.startLine,side:note.side,quote:note.quote,
          version:file.kind==='unstaged' || file.kind==='staged'?note.local?.version:undefined}})
    }
    if (choice==='include') updateNote(scope,note,{...note,prepared:false})
    if (choice==='edit') {
      const body=await ask('Editar borrador',noteTitle(note),note.body,{multiline:true,confirm:'Guardar'})
      if (body) updateNote(scope,note,service?{...note,body}:{...note,body,prepared:false})
    }
    if (choice==='delete' && await confirm('Eliminar nota',noteTitle(note)+'\n'+note.body,'Eliminar',true)) updateNote(scope,note)
  }
  if (!notes.length) return null
  return <>
    <Section title={service?pluralize(notes.length,'nota pendiente','notas pendientes'):pluralize(notes.length,'nota privada','notas privadas')}/>
    {notes.map(n=><Row key={n.id} title={n.body} icon={MessageSquare} lines={5} onPress={()=>edit(n)}
      note={join(noteTitle(n),n.prepared && 'Preparada en la terminal',stale(n) && 'Otra versión · '+short(n.local?.version??n.commit??head))}
      color={stale(n)?t.warn:undefined} end={<Ellipsis size={18} color={t.dim}/>}/>)}
  </>
}

export async function publishMark(service:Service,path:string,viewed:boolean) {
  const {ref,review}=service
  const page=here()
  if (!await confirm(viewed?'Marcar como visto':'Quitar la marca de visto',destination(ref)+'\n'+path+
      '\nSe actualiza la marca de tu cuenta en el proveedor.',viewed?'Marcar visto':'Quitar marca')) return
  if (page!==here()) return false
  const result=await run(ref.p.id,{kind:'review',...requestFor(ref,review),action:{kind:'viewed',path,viewed}})
  notify(result.message)
  return true
}
export function useViewed(p:Project,scope:string,head:string,service?:Service) {
  const marks=useNavigation(s=>s.reviewed[scope] ?? noMarks)
  const remote=!!service && service.review.features.viewed==='service' && permitted(p,'publish') && !!service.ref.repo.viewer
  const base=service?.ref.pr.baseRef
  const version={head,base,remote}
  const providerMarks=remote?service.review.viewed:undefined
  useEffect(()=>{
    if (!providerMarks || !head) return
    // Keep the first known version of provider marks during this session.
    // Later responses can still report "viewed" for a changed file.
    const saved=useNavigation.getState().reviewed[scope]??noMarks
    const added=Object.entries(providerMarks).filter(([path,state])=>state==='viewed' && !Object.hasOwn(saved,path))
    if (added.length) put('reviewed',scope,{...saved,...Object.fromEntries(added.map(([path])=>[path,version]))})
  },[providerMarks,scope,head,base])
  const online=useOnline()
  useLink(s=>s.epoch)
  const earlier=Array.from(new Set(Object.values(marks).filter(m=>m.remote===remote)
    .map(m=>m.head))).filter(h=>h && h!==head).slice(-4)
  const comparisons=useQueries({queries:earlier.map(from=>readOptions(p.id,{kind:'compare',from,to:head},!!head && online))})
  const changed=earlier.map((_,i)=>comparisons[i].data ? new Set((comparisons[i].data as Data['compare']).flatMap(f=>[f.oldPath,f.path])):undefined)
  function state(path:string) {
    const mark=Object.hasOwn(marks,path)?marks[path]:undefined
    const diff=mark && changed[earlier.indexOf(mark.head)]
    return viewedState(mark,version,providerMarks?.[path],diff?.has(path))
  }
  async function toggle(path:string) {
    const viewed=state(path)!=='viewed'
    const epoch=useLink.getState().epoch
    if (remote && !await publishMark(service,path,viewed)) return
    if (epoch!==useLink.getState().epoch) return
    const before=useNavigation.getState().reviewed[scope] ?? {}
    const next=viewed?{...before,[path]:version}:{...before}
    if (!viewed) delete next[path]
    put('reviewed',scope,next)
  }
  return {state,toggle,remote}
}

export function ReviewFiles({p,scope,from,head,service,selected,empty,onlyNew,id,header,children}:{
  p:Project;scope:string;from:string;head:string;service?:Service;selected?:string;empty?:string;onlyNew?:boolean
  id:string;header:ReactElement;children?:ReactNode
}) {
  const q=useRead(p.id,{kind:'compare',from,to:head})
  const work=useRead(p.id,{kind:'workspace'},!service)
  const t=useTheme()
  const large=useLarge()
  const notes=useNotes(scope)
  const marks=useViewed(p,scope,head,service)
  if (!q.data) return <Scroll>{header}<Wait query={q}/></Scroll>
  const files=q.data
  const targets=files.map(f=>asTarget(from,head,f))
  const viewed=files.filter(f=>marks.state(f.path)==='viewed').length
  function go(target:Target,replace=false) {
    show({kind:'diff',target,entries:targets,pull:service?.ref.pr.number,privateReview:!service,reviewId:scope,onlyNew,base:service?.ref.pr.baseRef,baseSha:service?.review.baseSha || null},p.id,undefined,replace)
  }
  const rows=files.map((file,i):Piece=>({key:file.path,view:()=>{
    const state=marks.state(file.path)
    const seen=state==='viewed'
    const count=notes.filter(n=>n.path===file.path).length
    return <View style={[row,{minHeight:54,paddingHorizontal:6,gap:4,backgroundColor:selected===file.path?t.selected:undefined}]}>
      <IconButton label={(seen?'Quitar visto de ':'Marcar visto ')+file.path} icon={seen?CheckCheck:state==='changed'?RefreshCw:Circle}
        color={seen?t.good:state==='changed'?t.warn:t.dim} onPress={()=>marks.toggle(file.path)} size={18}/>
      <Tap style={[row,fill,{minHeight:touch,paddingVertical:6},large && {flexWrap:'wrap',rowGap:2}]} onPress={()=>go(targets[i],!!selected)}
        label={join('Ver diff de '+file.path,fileMarks[file.status][1],seen && 'Visto',state==='changed' && 'Cambió después de verlo',
          !!count && pluralize(count,'nota'),lineCounts(file))}>
        <View style={[fill,{gap:3},large && {minWidth:'100%'}]}>
          <View style={row}><FileName file={file}/></View>
          {state==='changed' && <Hint color={t.warn}>Cambió después de verlo</Hint>}
        </View>
        {count>0 && <Tag>{count+' ✎'}</Tag>}
        <Stats file={file}/>
      </Tap>
    </View>
  }}))
  return <LongList id={id} rows={rows} header={<>
    {header}
    <Section title={files.length?viewed+' de '+pluralize(files.length,'visto'):'Archivos'}
      end={files.length?<Button small variant="link" onPress={()=>go(targets.find(f=>marks.state(f.path)!=='viewed') ?? targets[0],!!selected)}>Revisar</Button>:undefined}/>
    {service && !marks.remote && !!files.length && <Hint style={[inset,{marginBottom:8}]}>Marcas de visto solo en este dispositivo.</Hint>}
    {onlyNew && !!service && <Banner title="Para comentar elige el cambio completo de la solicitud." color={t.info}/>}
    {!files.length && <Hint style={inset}>{empty ?? 'No hay diferencias en esta comparación.'}</Hint>}
  </>} footer={<>
    <Notes scope={scope} head={head} files={targets} service={service} onlyNew={onlyNew} stamp={work.data?.stamp}/>
    {q.isError?<Banner title="No se pudo actualizar la comparación." action={<Button small onPress={()=>q.refetch()}>Reintentar</Button>}/>:children}
  </>}/>
}

// In an open diff, keep the mark and drafts attached to the exact version
// under review, even if a newer commit is now available from the provider.
export function useDiffService(p:Project,d:Extract<Detail,{kind:'diff'}>) {
  const scope=d.reviewId ?? privateKey(p)
  const head=d.target.kind==='compare'?d.target.to:''
  const files=useRead(p.id,{kind:'pulls'},!!d.pull)
  const query=useRead(p.id,{kind:'review',number:d.pull ?? 0},!!d.pull && permitted(p,'files'))
  const repo=files.data
  const pr=repo?.pulls.find(item=>item.number===d.pull)
  const ref=pr && repo ? {p,repo,pr}:undefined
  const review=query.data
  const valid=!!(ref && review && matches(ref,review) && keyForPull(p,ref.repo,ref.pr.number)===scope && head===review.headSha &&
    d.base===ref.pr.baseRef && d.baseSha===(review.baseSha || null))
  return {service:ref && review && valid?{ref,review}:undefined,pending:query.isPending || files.isPending,scope,head}
}

export function ReviewBar({p,d}:{p:Project;d:Extract<Detail,{kind:'diff'}>}) {
  const t=useTheme()
  const path=d.target.path
  const {service,pending,scope,head}=useDiffService(p,d)
  const marks=useViewed(p,scope,head,service)
  const notes=useNotes(scope)
  const seen=marks.state(path)==='viewed'
  const count=notes.filter(n=>!n.prepared).length
  const changed=marks.state(path)==='changed'
  if (d.pull && !service) return <Banner title={pending?'Comprobando versión…':'Actualiza la revisión antes de comentar.'} onPress={pop}/>
  return <Bar panel>
    <View style={fill}>
      <Label medium color={t.info} size={13}>{d.pull?'Revisión · '+d.pull:'Solo tú · en privado'}</Label>
      <Hint lines={1}>{changed?'Cambió después de verlo':pluralize(count,'nota pendiente','notas pendientes')}</Hint>
    </View>
    <Button small onPress={()=>marks.toggle(path)} icon={seen?CheckCheck:Circle} variant={seen?'link':'normal'}>Visto</Button>
    <Button small onPress={pop} variant="main">Volver</Button>
  </Bar>
}
