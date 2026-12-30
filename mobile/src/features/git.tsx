import { Fragment, type ReactNode } from 'react'
import { View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { ArrowRight, Check, ChevronRight, GitBranch, GitFork, Tag as TagIcon } from '../components/icons'
import { actionStamp, type Action, type Data, type Project, type Target, type Workspace } from '@adar/mobile-protocol'
import { Busy, Button, Failure, Hint, IconButton, Label, Row, Tag, Tap, Title, age, fill, inset, row, useLarge } from '../components/ui'
import type { Piece } from '../components/sourceList'
import { pluralize } from '@adar/core/plural'
import { fileMarks, lineCounts, macReasons } from './changeModel'
import { typedName } from './commitModel'
import { stashChoices } from './stashModel'
import { intentFor } from './historyModel'
import { ask, choose, chooseMany, confirm } from '../components/dialogs'
import { useTheme } from '../theme'
import { can, currentSession, notify, read, run, useLink, useOnline, useRead } from '../connection/session'
import { Problem } from '../connection/transport'
import { here, pop, put, selectProject, show, trackMove, useNavigation } from '../stores/navigation'
import { projectLabel } from './projects'

export type Change = Data['details']['files'][number] & { macOnly?:'repository'|'submodule'|'link'|'name' }
export type Ref = Workspace['refs']['branches'][number]
export type Commit = Data['details']['commit']
export const short = (sha?: string | null) => sha?.slice(0,8) ?? 'Sin commits'
export const commitCount = (n:number,more=false) => more?n+'+ commits':pluralize(n,'commit')
export const join = (...strings:(string | null | undefined | false)[]) => strings.filter(Boolean).join(' · ')
export const baseName = (path:string) => path.substring(path.lastIndexOf('/') + 1)
export const directory = (path:string) => path.substring(0,path.lastIndexOf('/') + 1)
export const allRefs = (w:Workspace) => [...w.refs.branches,...w.refs.remotes.filter(r => !r.isSymbolic),...w.refs.tags]
export const currentBranch = (w:Workspace) => w.refs.branches.find(r => r.name === w.head.branch)
export const useWorkspace = (p:Project) => useRead(p.id,{ kind: 'workspace' },!p.plain)
export const getWorkspace = (p:Project) => read(p.id,{ kind:'workspace' })
export function Wait({ query, title, back, label }: {
  query: { isError:boolean; error:unknown; refetch: () => unknown }
  title?:string; back?: () => unknown; label?:string
}) {
  const online = useOnline()
  return <>
    {title && <Title title={title} back={back ?? pop} />}
    {query.isError ? <Failure error={query.error} retry={online ? query.refetch : undefined} /> :
      online ? <Busy label={label} /> : <Busy label="Esperando a que vuelva la conexión…" />}
  </>
}
export async function copy(text:string) { await Clipboard.setStringAsync(text); notify('Copiado') }
export function openCommit(p:Project, sha:string, replace=false, stash?:number) {
  show({ kind:'commit',sha,stash },p.id,'graph',replace)
}
export function locate(p:Project, sha:string) {
  selectProject(p.id,'graph')
  put('graph',p.id,{sha})
  put('filters','locate.' + p.id,sha)
}
export function FileName({ file,stacked }: { file:Change; stacked?:boolean }) {
  const t = useTheme()
  const large = useLarge()
  const color = ['added','untracked'].includes(file.status) ? t.good : file.status === 'deleted' ? t.bad :
    file.status === 'renamed' ? t.info : t.warn
  return <View style={[row,!stacked && fill,{ gap:8 },large && !stacked && { minWidth:'100%' }]}>
    <Tag color={color} mono>{fileMarks[file.status][0]}</Tag>
    <View style={fill}>
      <Label lines={large ? 2 : 1} size={15} ellipsizeMode="middle">{baseName(file.path)}</Label>
      {!!(file.oldPath || directory(file.path)) && <Hint lines={1} ellipsizeMode="middle" size={12}>
        {(file.oldPath ? file.oldPath + ' → ' : '') + directory(file.path)}
      </Hint>}
    </View>
  </View>
}
export function Stats({ file }: { file:{ additions?:number;deletions?:number;binary?:boolean } }) {
  const t = useTheme()
  if (file.binary) return <Hint>Binario</Hint>
  // A side with nothing says nothing.
  if (!file.additions && !file.deletions) return null
  return <View style={[row,{ gap:4 }]}>
    {!!file.additions && <Hint mono color={t.good}>{'+' + file.additions}</Hint>}
    {!!file.deletions && <Hint mono color={t.bad}>{'−' + file.deletions}</Hint>}
  </View>
}
type FileRows = {
  p:Project; files:Change[]; selected?:string; target:(file:Change) => Target; note?:(file:Change) => string|undefined
}
function DiffRow({ p,file,target,entries,selected,note }: {
  p:Project;file:Change;target:Target;entries:Target[];selected?:string;note?:string
}) {
  return <Row selected={selected===file.path} title={<FileName file={file} />} note={note}
    label={join('Ver diff de ' + file.path,fileMarks[file.status][1],lineCounts(file),note)} end={<Stats file={file} />}
    onPress={() => show({ kind:'diff',target,entries },p.id,undefined,selected!==undefined)} />
}
// The same rows for a LongList, which only draws those near the screen.
export function diffRows({ p,files,target,selected,note }:FileRows,name=''):Piece[] {
  const entries = files.map(target)
  return files.map((file,i) => ({ key:name+'/'+file.path,
    view:() => <DiffRow p={p} file={file} target={entries[i]} entries={entries} selected={selected} note={note?.(file)} /> }))
}
export function DiffRows(props:FileRows) {
  return diffRows(props).map(r => <Fragment key={r.key}>{r.view()}</Fragment>)
}
// A file Git shows here which only the Mac can add, with the reason.
export function OutsideRow({ file,prepared }: { file:Change;prepared?:boolean }) {
  const reason = file.macOnly && macReasons[file.macOnly]
  return <Row title={<FileName file={file} />} note={join('Solo desde el Mac',reason,prepared && 'ya preparado')} />
}
export function CommitRow({ p,commit,note,choose }: {
  p:Project;commit:Pick<Commit,'sha'|'subject'>;note?:string;choose?:()=>unknown
}) {
  return <Row icon={GitFork} title={commit.subject} lines={2} note={join(short(commit.sha),note)}
    onPress={choose ?? (() => openCommit(p,commit.sha))} />
}
export async function git(p:Project,w:Workspace,action:Action,options?:{ quiet?:boolean; started?:(id:string)=>void }) {
  const page=here()
  const intent=intentFor(w,action)
  const outcome = await run(p.id,action,actionStamp(w,action),id=>{
    if (intent!==undefined) trackMove(p.id,id,intent)
    options?.started?.(id)
  },w.head.sha??undefined)
  if (action.kind==='deleteBranch' && outcome.status==='done') put('deletedBranch',p.id,{branch:action.branch,sha:action.sha})
  if (action.kind==='removeWorktree' && action.finish && outcome.status==='done' && outcome.code!=='PARTIAL')
    put('deletedBranch',p.id,{branch:action.finish.branch,sha:action.sha})
  if (action.kind==='branch' && outcome.status==='done' && useNavigation.getState().deletedBranch[p.id]?.branch===action.name)
    put('deletedBranch',p.id,undefined)
  if (outcome.status==='paused' || outcome.conflicts?.length) {
    // A long-running operation must never take another project's screen.
    // Its persistent band already lists the conflicts on the current one.
    if (page===here()) {
      selectProject(p.id,'changes')
      if (outcome.status==='paused') notify(outcome.message)
    } else notify(join(projectLabel(p),outcome.message),{project:p.id})
  } else if (!options?.quiet) notify(outcome.message)
  return outcome
}
export async function confirmGit(p:Project,w:Workspace,action:Action,label:string,note:string,danger = false) {
  can(p,action)
  if (!await confirm(label,projectLabel(p) + '\n' + note,label,danger)) return
  return git(p,w,action)
}
// A screen reader reaches one button inside another as a single one. A row
// that opens something has its own button beside it.
export function Beside({button,children}:{button?:ReactNode;children:ReactNode}) {
  return <View style={[row,{gap:0,paddingRight:button?16:0}]}><View style={fill}>{children}</View>{button}</View>
}
export async function askName(...question:Parameters<typeof ask>) { return typedName(await ask(...question)) }
// A long list of names has a field to find one, a short one just shows them.
export const finder = (list:{length:number},words:string) => list.length>10 ? words : undefined
export async function pickRef(title:string,refs:Ref[],note?:string) {
  if (!refs.length) { notify('No hay referencias disponibles.'); return }
  const value = await choose(title,refs.map(r => ({
    label:r.name,value:r.fullName,note:join(r.type === 'tag' && 'Tag',r.isHead && 'HEAD',short(r.sha),r.upstream),icon:r.type === 'tag' ? TagIcon : GitBranch
  })),note,finder(refs,'Buscar rama o tag'))
  return refs.find(r => r.fullName === value)
}
export async function newBranch(p:Project,w:Workspace,sha?:string) {
  const name = await askName('Crear rama','Nombre de la nueva rama','',{ mono:true })
  if (!name) return
  const choice = await choose(name,[
    { value:'checkout',label:'Crear y cambiar a la rama' },{ value:'branch',label:'Crear sin cambiar de rama' }
  ],projectLabel(p) + '\nDesde ' + short(sha ?? w.head.sha))
  if (choice) return git(p,w,{kind:'branch',name,from:sha,checkout:choice === 'checkout'})
}
export async function newTag(p:Project,w:Workspace,sha:string) {
  const name = await askName('Crear tag','Nombre del tag','',{mono:true})
  if (!name) return
  const message = await ask('Anotación','Déjalo vacío para crear un tag ligero','',{multiline:true,allowEmpty:true,note:name + ' · ' + sha})
  if (message !== null) await git(p,w,{kind:'tag', name,sha,message:message || undefined})
}
export async function stashChanges(p:Project,w:Workspace,initial?:string[]) {
  if (!w.head.sha) return notify('Crea el primer commit antes de guardar en stash.')
  if (w.state!=='none' || w.status.conflicted.length) return notify('Termina la operación en curso en Cambios.')
  if (!w.status.staged.length && !w.status.unstaged.length) return notify('No hay cambios para guardar.')
  const live=currentSession(useLink.getState().data?.deviceId??'')
  const where=projectLabel(p)
  const choice = initial?'selected':await choose('Guardar en stash',[
    { label:'Todos los cambios', value:'all', note:'Incluye archivos nuevos' },
    { label:'Elegir archivos', value:'selected',note:'Cambios completos de cada archivo elegido' },
    { label:'Conservar preparados', value:'keep',note:'Guarda todo y deja lo preparado en el Mac',disabled:!w.status.staged.length },
    { label:'Solo lo preparado',value:'staged',disabled:!w.status.staged.length }
  ],where)
  if (!choice) return
  const paths=choice==='selected'?initial??await chooseMany('Elegir archivos',stashChoices(w.status),where):undefined
  if (choice==='selected' && !paths?.length) return
  if (paths && paths.length>5000) return notify('Elige como máximo 5.000 archivos a la vez.')
  const detail=paths ? [paths.length===1?'Se guarda el archivo completo.':'Se guardan '+paths.length+' archivos completos.',
    ...paths.slice(0,8),...(paths.length>8?['Y '+(paths.length-8)+' más.']:[])].join('\n') :
    choice==='staged'?'Solo lo preparado en '+pluralize(w.status.staged.length,'archivo')+'.':
    choice==='keep'?'Se guardará todo y se conservará lo preparado en el Mac.':'Se guardarán todos los cambios, incluidos los archivos nuevos.'
  const message = await ask('Guardar en stash','Mensaje opcional','',{allowEmpty:true,confirm:'Guardar',note:where+'\n'+detail})
  if (message === null) return
  if (!live()) return notify('Cambió la conexión. Comprueba los archivos antes de guardarlos.')
  return git(p,w,{kind:'stash',paths:paths??undefined,untracked:choice !== 'staged',staged:choice === 'staged',keepIndex:choice === 'keep',message:message.trim() || undefined})
}
