import { View } from 'react-native'
import { Ellipsis, Folder, FolderGit2, LockKeyhole, Plus } from '../components/icons'
import { finishedWorktreePull } from '@adar/core/cleanup'
import type { Data, Project, Workspace } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { Banner, Button, Card, Hint, IconButton, Label, Row, Scroll, Title, inset } from '../components/ui'
import { choose, confirm } from '../components/dialogs'
import { currentSession, notify, permitted, projectOf, useLink, useOnline, useRead } from '../connection/session'
import { selectProject, show } from '../stores/navigation'
import { useTheme } from '../theme'
import { chooseCommit } from './commitActions'
import { Wait, askName, confirmGit, git, join, newBranch, pickRef, short } from './git'
import { desktopTab, pickProject, projectLabel } from './projects'
import { locationsFor, shortProject } from './projectModel'
import { codeOf, destination, where } from './reviewModel'
import { useBuffers } from '../stores/buffers'

type Tree = Data['worktrees'][number]
const ignored=(n:number)=>pluralize(n,'entrada ignorada','entradas ignoradas')
const changes=(n:number)=>pluralize(n,'archivo')+' sin commit'
const sessions=(n:number)=>pluralize(n,'sesión abierta','sesiones abiertas')
const detached=(n:number)=>pluralize(n,'commit')+' sin otra referencia'
export async function makeTree(p:Project,w:Workspace,from?:string,branch?:string) {
  const available = locationsFor(useLink.getState().data?.projects ?? [],'clone')
  if (!available.length) {
    notify('Comparte desde el Mac una carpeta sin Git con permisos de edición y Git para alojar el worktree.')
    return
  }
  const location = await pickProject('Carpeta para el worktree',available,'Se creará una subcarpeta nueva en el Mac.')
  if (!location) return
  let base = from
  let existing = branch
  if (!from) {
    const type = await choose('Abrir como worktree',[
      {label:'Crear rama desde una referencia',value:'new'},
      {label:'Usar una rama local libre',value:'local'}
    ])
    if (!type) return
    if (type==='local') {
      existing = (await pickRef('Rama disponible',w.refs.branches.filter(b=>!b.isHead && !b.worktree)))?.name
      if (!existing) return
    } else {
      base = (await chooseCommit(p,w,'Punto de partida')) ?? undefined
      if (!base) return
    }
  }
  const name = existing || await askName('Nueva rama','Nombre de la rama','',{mono:true,note:'Desde '+short(base)})
  if (!name) return
  const folder = await askName('Carpeta de trabajo','Nueva carpeta',name.replaceAll('/','-'),{
    note:projectLabel(location),mono:true,confirm:'Revisar'
  })
  if (!folder) return
  return confirmGit(p,w,{kind:'addWorktree',location:location.id,folder,branch:name,from:existing?undefined:base,track:false},
    'Crear worktree',join(name,!existing && short(base))+'\n'+projectLabel(location)+' / '+folder+'\nLa nueva carpeta se comparte por separado desde el Mac.')
}

export function Trees({p,w,from,branch}:{p:Project;w:Workspace;from?:string;branch?:string}) {
  const q = useRead(p.id,{kind:'worktrees'})
  const terminals = useLink(s=>s.data?.terminals)
  const pulls = useRead(p.id,{kind:'pulls'})
  const t = useTheme()
  const online=useOnline()
  const editable = online && permitted(p,'git','edit')
  const active = (tree:Tree)=>terminals?.filter(s=>s.project===tree.project).length ?? 0
  function merged(tree:Tree) {
    const local = w.refs.branches.find(b=>b.name===tree.branch && b.sha===tree.sha && b.worktree===tree.project && !b.isHead)
    return local && finishedWorktreePull(pulls.data ?? null,local,w.keptBranches)
  }
  const unsaved=(tree:Tree)=>Object.values(useBuffers.getState().all).some(b=>b.project===tree.project && (b.text!==b.original || b.merge || b.submitted))
  function reason(tree:Tree) {
    const other = projectOf(tree.project)
    return tree.isCurrent || tree.isMain || tree.missing || !tree.sha ? 'Elige un worktree vinculado disponible.'
      : !online ? 'Vuelve a conectar con Adar en el Mac.'
      : !editable || !permitted(other,'git','edit') ? 'Necesitas permisos de Git y edición en las dos carpetas.'
      : tree.nested ? 'Hay otro proyecto dentro. Revísalo en el Mac antes de retirar este worktree.'
      : other?.operation && other.operation!=='none' ? 'Termina primero la operación de Git en ese worktree.'
      : tree.locked ? 'Desbloquea este worktree antes de retirarlo.'
      : unsaved(tree) ? 'Guarda primero las ediciones pendientes en el móvil.'
      : other?.open || active(tree) ? 'Cierra las sesiones y la pestaña en el Mac.'
      : tree.changes===null ? 'No se pudieron comprobar los cambios en el Mac.'
      : tree.changes ? 'Guarda los cambios en un commit o stash.' : ''
  }
  async function actions(tree:Tree,finishNow=false) {
    const live=currentSession(useLink.getState().data?.deviceId ?? '')
    const other=projectOf(tree.project)
    const fixed = tree.isCurrent || tree.isMain || tree.missing
    const blocked=reason(tree)
    const pr = merged(tree)
    const target=other?shortProject(other):tree.name
    const finish=pr && pulls.data && tree.branch && w.state==='none' && !w.status.conflicted.length
      ? {...where(pulls.data),number:pr.number,base:pr.baseRef,branch:tree.branch} : undefined
    const note = join(tree.branch,short(tree.sha),!!active(tree) && sessions(active(tree)),
      !!tree.own && detached(tree.own),!!tree.changes && changes(tree.changes),tree.locked && 'Bloqueado',
      !!tree.ignored && ignored(tree.ignored),other?.open && 'Pestaña abierta en el Mac')+
      (tree.changedFiles.length?'\n'+tree.changedFiles.join('\n')+(tree.changedFiles.length<(tree.changes ?? 0)?'\n…':''):'')
    const choice = finishNow?'finish':await choose(target,[
      {label:'Abrir worktree',value:'open',disabled:tree.missing},
      {label:'Ver commit',value:'details',disabled:!tree.sha},
      ...(!fixed ? [
        ...(other?.open?[{label:'Gestionar pestaña en el Mac…',value:'tab'}]:[]),
        {label:tree.locked?'Desbloquear':'Bloquear',value:'lock',disabled:!permitted(p,'git') || !permitted(other,'git')},
        ...(finish ? [{label:'Finalizar tras el merge',note:'Retirar el worktree y borrar la rama local',value:'finish',disabled:!!blocked}] : []),
        {label:'Retirar worktree',note:blocked || (tree.detached?'Eliminar la carpeta en el Mac.':'Conserva la rama local.'),
          value:'remove',danger:true,disabled:!!blocked}
      ] : [])
    ],note)
    if (!live()) return
    if (choice==='tab' && other) return desktopTab(other)
    if (choice==='open') return selectProject(tree.project)
    if (choice==='details' && tree.sha) return show({kind:'commit',sha:tree.sha},p.id,'graph')
    if (choice==='lock') {
      const action={kind:'lockWorktree' as const,project:tree.project,locked:!tree.locked,review:tree.lockReview}
      if (tree.locked) return confirmGit(p,w,action,'Desbloquear',tree.name+'\nGit podrá limpiar este registro si se desconecta el disco donde está el worktree.')
      return git(p,w,action)
    }
    if ((choice!=='remove' && choice!=='finish') || !tree.sha) return
    if (blocked) { notify(blocked); return }
    if (choice==='finish' && !finish) return
    if (tree.own && tree.detached) {
      const result = await choose('Hay commits sin otra referencia',[
        {label:'Crear una rama para conservarlos',value:'save'},{label:'Revisar la retirada',value:'continue',danger:true}
      ],note)
      if (!result) return
      if (result==='save') return newBranch(p,w,tree.sha)
    }
    if (tree.ignored && !await confirm('Archivos ignorados por Git',target+'\nLa retirada también eliminará '+ignored(tree.ignored)+
      ' por Git. Puede haber configuración local. Copia en el Mac lo que necesites conservar.'+
      (tree.ignoredFiles.length?'\n'+tree.ignoredFiles.join('\n')+(tree.ignoredFiles.length<tree.ignored?'\n…':''):''),'Continuar',true)) return
    if (!live() || unsaved(tree)) return
    const completing=choice==='finish'?finish:undefined
    const title=completing?'Finalizar worktree':'Retirar worktree'
    const review=completing && pr && pulls.data?'\n'+destination({p,repo:pulls.data,pr})+'\nIntegrada en '+pr.baseRef+
      '. También se borrará la rama local '+completing.branch+'. La copia remota no cambia.':''
    if (!await confirm(title,projectLabel(p)+'\n'+target+'\n'+note+'\nGit eliminará la carpeta en el Mac.'+review,title,true)) return
    if (!live()) return
    if (unsaved(tree)) { notify('Guarda primero las ediciones pendientes en el móvil.'); return }
    return git(p,w,{kind:'removeWorktree',project:tree.project,sha:tree.sha,review:tree.review,finish:completing})
  }
  const missing = q.data?.filter(t=>t.missing && !t.locked) ?? []
  const create = ()=>makeTree(p,w,from,branch)
  return <>
    <Title title="Worktrees" subtitle={projectLabel(p)} end={<IconButton icon={Plus} label="Crear worktree" onPress={create} disabled={!editable} />} />
    {!q.data ? <Wait query={q}/> : <Scroll style={{width:'100%',maxWidth:760,alignSelf:'center'}}>
      {!!from && <View style={[inset,{paddingVertical:12}]}><Button variant="main" onPress={create} disabled={!editable}>{'Crear desde '+(branch ?? short(from))}</Button></View>}
      {q.data.map(tree=>{
        const info = merged(tree)
        const other=projectOf(tree.project)
        const location=other && [other.group,other.location].filter(Boolean).join(' / ')
        const mergedInto=info && pulls.data && codeOf(pulls.data,info.number)+' integrada en '+info.baseRef
        return <View key={tree.project}>
          <Row title={tree.name} icon={tree.locked?LockKeyhole:tree.isCurrent?FolderGit2:Folder}
          color={tree.isCurrent?t.accent:t.text} onPress={()=>actions(tree)} end={<Ellipsis size={18} color={t.dim} />}
          note={join(tree.branch ?? 'HEAD separado',short(tree.sha),location,tree.isMain && 'Principal',tree.isCurrent && 'Esta carpeta',
            tree.missing && 'No disponible',tree.locked && 'Bloqueado',!!tree.ignored && ignored(tree.ignored),!!tree.changes && changes(tree.changes),!!active(tree) && sessions(active(tree)),
            !!tree.own && detached(tree.own),mergedInto)} divider />
          {mergedInto && w.state==='none' && !w.status.conflicted.length && !reason(tree) && <View style={[inset,{marginVertical:10}]}>
            <Card style={{padding:14,gap:12}}>
              <Label><Label strong>{tree.name+' ya se ha integrado. '}</Label>Al finalizar se retirará la carpeta en el Mac y se borrará la rama local {tree.branch}.</Label>
              <Button onPress={()=>actions(tree,true)}>{'Finalizar '+tree.name}</Button>
            </Card>
          </View>}
        </View>
      })}
      {missing.some(t=>!t.prunable) && <Banner title="Comprueba los discos y las carpetas sin compartir en el Mac. Git limpia todos los registros a la vez." color={t.warn}/>}
      {!!missing.length && <Button variant="link" disabled={!permitted(p,'git') || missing.some(t=>!t.prunable || !projectOf(t.project)?.grants.includes('git'))}
        onPress={()=>confirmGit(p,w,{kind:'pruneWorktrees',entries:missing.map(({project,sha,review})=>({project,sha,review}))},'Limpiar registros',
        missing.map(r=>join(r.name,short(r.sha),!!r.own && detached(r.own))).join('\n')+'\nSe quitarán los registros de carpetas que ya no existen.',true)}>Limpiar registros huérfanos</Button>}
      <Hint style={[inset,{marginTop:16}]}>Aparecen las carpetas compartidas con este dispositivo. Ajusta el acceso en Adar en el Mac.</Hint>
    </Scroll>}
  </>
}
