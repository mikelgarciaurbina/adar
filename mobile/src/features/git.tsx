import type { ReactNode } from 'react'
import { View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { ArrowRight, Check, ChevronRight, GitBranch, GitFork, Minus, Plus } from 'lucide-react-native'
import { actionStamp, type Action, type Data, type Project, type Target, type Workspace } from '@adar/mobile-protocol'
import { Busy, Button, Failure, Hint, IconButton, Label, Row, Tag, Tap, Title, age, fill, inset, row } from '../components/ui'
import { stashChoices } from './stashModel'
import { intentFor } from './historyModel'
import { ask, choose, chooseMany, confirm } from '../components/dialogs'
import { useTheme } from '../theme'
import { can, currentSession, notify, read, run, useLink, useOnline, useRead } from '../connection/session'
import { Problem } from '../connection/transport'
import { here, pop, put, selectProject, show, trackMove, useNavigation } from '../stores/navigation'
import { projectLabel } from './projects'

export type Change = Data['details']['files'][number]
export type Ref = Workspace['refs']['branches'][number]
export type Commit = Data['details']['commit']
export const short = (sha?: string | null) => sha?.slice(0,8) ?? 'Sin commits'
export const commitCount = (n:number,more=false) => n===1 && !more?'1 commit':n+(more?'+':'')+' commits'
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
  const color = ['added','untracked'].includes(file.status) ? t.good : file.status === 'deleted' ? t.bad :
    file.status === 'renamed' ? t.info : t.warn
  const label = { added:'A',modified:'M',deleted:'D',renamed:'R',copied:'C',untracked:'?',typechange:'T',conflicted:'!' }[file.status]
  return <View style={[row,!stacked && fill,{ gap:8 }]}>
    <Tag color={color} mono>{label}</Tag>
    <View style={fill}>
      <Label lines={1} size={15} ellipsizeMode="middle">{baseName(file.path)}</Label>
      {!!(file.oldPath || directory(file.path)) && <Hint lines={1} ellipsizeMode="middle" size={12}>
        {(file.oldPath ? file.oldPath + ' → ' : '') + directory(file.path)}
      </Hint>}
    </View>
  </View>
}
export function Stats({ file }: { file:{ additions?:number;deletions?:number;binary?:boolean } }) {
  const t = useTheme()
  if (file.binary) return <Hint>Binario</Hint>
  if (file.additions == null && file.deletions == null) return null
  return <View style={[row,{ gap:4 }]}>
    <Hint mono color={t.good}>{'+' + (file.additions ?? 0)}</Hint>
    <Hint mono color={t.bad}>{'−' + (file.deletions ?? 0)}</Hint>
  </View>
}
export function DiffRows({ p,files,target,pull,privateReview,extra,selected }: {
  p:Project; files:Change[]; selected?:string; target:(file:Change) => Target; pull?:number;privateReview?:boolean; extra?:(file:Change) => ReactNode
}) {
  const entries = files.map(target)
  return files.map((file,i) => <Row key={file.path} selected={selected===file.path} title={<FileName file={file} />} label={'Ver diff de ' + file.path}
    end={<View style={row}><Stats file={file} />{extra?.(file)}</View>}
    onPress={() => show({ kind:'diff',target:entries[i],entries,pull,privateReview },p.id,undefined,selected!==undefined)} />)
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
export async function pickRef(title:string,refs:Ref[],note?:string) {
  if (!refs.length) { notify('No hay referencias disponibles.'); return }
  const value = await choose(title,refs.map(r => ({
    label:r.name,value:r.fullName,note:join(r.type === 'tag' && 'Tag',r.isHead && 'HEAD',short(r.sha),r.upstream),icon:GitBranch
  })),note)
  return refs.find(r => r.fullName === value)
}
export async function newBranch(p:Project,w:Workspace,sha?:string) {
  const name = await ask('Crear rama','Nombre de la nueva rama','',{ mono:true })
  if (!name) return
  const choice = await choose(name,[
    { value:'checkout',label:'Crear y cambiar a la rama' },{ value:'branch',label:'Crear sin cambiar de rama' }
  ],projectLabel(p) + '\nDesde ' + short(sha ?? w.head.sha))
  if (choice) return git(p,w,{kind:'branch',name:name.trim(),from:sha,checkout:choice === 'checkout'})
}
export async function newTag(p:Project,w:Workspace,sha:string) {
  const name = await ask('Crear tag','Nombre del tag','',{mono:true})
  if (!name) return
  const message = await ask('Anotación','Déjalo vacío para crear un tag ligero','',{multiline:true,allowEmpty:true,note:name + ' · ' + sha})
  if (message !== null) await git(p,w,{kind:'tag', name:name.trim(),sha,message:message || undefined})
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
    choice==='staged'?(w.status.staged.length===1?'Solo lo preparado en 1 archivo.':'Solo lo preparado en '+w.status.staged.length+' archivos.'):
    choice==='keep'?'Se guardará todo y se conservará lo preparado en el Mac.':'Se guardarán todos los cambios, incluidos los archivos nuevos.'
  const message = await ask('Guardar en stash','Mensaje opcional','',{allowEmpty:true,confirm:'Guardar',note:where+'\n'+detail})
  if (message === null) return
  if (!live()) return notify('Cambió la conexión. Comprueba los archivos antes de guardarlos.')
  return git(p,w,{kind:'stash',paths:paths??undefined,untracked:choice !== 'staged',staged:choice === 'staged',keepIndex:choice === 'keep',message:message.trim() || undefined})
}
