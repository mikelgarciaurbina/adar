import type { Project, Workspace } from '@adar/mobile-protocol'
import { ask, choose, confirm } from '../components/dialogs'
import { notify, permitted, projectOf, read } from '../connection/session'
import { selectProject, show } from '../stores/navigation'
import { merge } from './commitActions'
import { allRefs, confirmGit, copy, git, join, locate, newBranch, openCommit, pickRef, short, stashChanges, type Ref } from './git'
import { shortProject } from './projectModel'
import { projectLabel } from './projects'

type Filter = (p:Project,r:Ref,only:boolean)=>void
export type Stash = Workspace['refs']['stashes'][number]
export function remoteName(r:Ref) { return r.remote ?? r.name.split('/')[0] }
export function branchName(r:Ref) { return r.type==='remote' ? r.name.slice(remoteName(r).length+1) : r.name }
export function refDescription(r:Ref) {
  return join(r.isHead && 'Actual',r.annotated && r.tagMessage,r.upstreamGone?'Upstream eliminado':r.upstream,
    !!r.ahead && '↑ '+r.ahead,!!r.behind && '↓ '+r.behind,
    !r.isHead && r.worktree && ('En uso · '+worktreeTitle(r.worktree)),short(r.sha))
}
export function worktreeTitle(id:string) {
  const tree=projectOf(id)
  return tree?.available?shortProject(tree):'Otro worktree sin compartir'
}
export async function stashMenu(p:Project,w:Workspace,r:Stash) {
  const write = permitted(p,'git')
  const note = join(r.ref,short(r.sha),r.branch)+'\n'+r.message
  const opt = await choose('Stash',[
    {label:'Ver cambios',value:'diff'},
    {label:'Ver commit de origen',value:'base'},
    {label:'Aplicar',value:'apply',disabled:!write},
    {label:'Aplicar y retirar',value:'pop',disabled:!write || !permitted(p,'edit')},
    {label:'Eliminar',value:'drop',danger:true,disabled:!write || !permitted(p,'edit')}
  ],note)
  const {sha,index} = r
  switch (opt) {
    case 'diff': return openCommit(p,sha,false,index)
    case 'base': return locate(p,r.baseSha)
    case 'drop': return confirmGit(p,w,{kind:'dropStash',index,sha},'Eliminar stash',note+'\nSe perderán los cambios guardados aquí.',true)
    case 'apply': case 'pop': {
      const mode = await choose(opt==='pop'?'Aplicar y retirar':'Aplicar stash',[
        {label:'Aplicar sin preparar',value:'files'},{label:'Restaurar también el índice',value:'index'}
      ],projectLabel(p)+'\n'+note+(opt==='pop'?'\nSe retirará si todo se recupera. Si falta una versión preparada, conservaremos la entrada.':''))
      if (mode) return git(p,w,{kind:'applyStash',index,sha,pop:opt==='pop',restoreIndex:mode==='index'})
    }
  }
}

export async function checkout(p:Project,w:Workspace,r:Ref):Promise<unknown> {
  const remote=r.type==='remote'?remoteName(r):undefined
  const branch=branchName(r)
  if (remote) {
    const local=w.refs.branches.find(b=>b.name===branch)
    if (local) {
      const choice=await choose('Ya existe '+branch+' en el Mac',[
        {label:local.worktree?'Ir al worktree':local.isHead?'Ver la rama actual':'Cambiar a la rama local',value:'local',
          note:join(local.name,short(local.sha),local.worktree&&worktreeTitle(local.worktree),local.upstream&&'Sigue a '+local.upstream)},
        {label:'Crear otra rama desde '+r.name,value:'new',note:short(r.sha)},
        ...(r.sha!==local.sha?[{label:'Comparar las dos ramas',value:'compare'}]:[])
      ],join(r.name,short(r.sha))+'\n'+(r.sha===local.sha?'Las dos apuntan al mismo commit.':'Las dos apuntan a commits diferentes.'))
      if (choice==='new') return newBranch(p,w,r.sha)
      if (choice==='compare') return show({kind:'compare',from:local.sha,to:r.sha},p.id)
      if (choice==='local') return local.isHead?locate(p,local.sha):checkout(p,w,local)
      return
    }
  }
  if (r.worktree && !r.isHead) {
    const other = projectOf(r.worktree)
    if (!other?.available) { notify('Comparte ese worktree en Ajustes de Adar en el Mac.'); return }
    if (await confirm('Ya está abierta en otro worktree',projectLabel(other),'Ir allí')) selectProject(r.worktree,'graph')
    return
  }
  const title=remote?'Crear y cambiar a '+branch:'Cambiar a '+r.name
  const note=projectLabel(p)+'\n'+short(w.head.sha)+' → '+join(r.name,short(r.sha))+
    (remote?'\nSe creará la rama local '+branch+' con seguimiento de '+r.name+'.':'')
  if (w.status.staged.length || w.status.unstaged.length) {
    const opt = await choose(title,[
      {label:'Cambiar conservando cambios compatibles',value:'checkout'},
      {label:'Revisar cambios',value:'review'},
      {label:'Guardar en stash antes de cambiar',note:'Vuelve a elegir la rama después de guardar.',value:'stash'}
    ],note+'\nGit se detendrá si hay cambios incompatibles.')
    if (opt==='review') return selectProject(p.id,'changes')
    if (opt==='stash') return stashChanges(p,w)
    if (!opt) return
  } else if (!await confirm(title,note,'Cambiar')) return
  return git(p,w,{kind:'checkout',branch,remote,expected:r.sha})
}
async function remove(p:Project,w:Workspace,r:Ref) {
  if (r.type==='tag') return confirmGit(p,w,{kind:'deleteTag',name:r.name},'Eliminar tag local',
    join(r.name,short(r.sha))+'\nSe mantienen las copias remotas.',true)
  if (r.type==='remote') {
    const remote = remoteName(r)
    return confirmGit(p,w,{kind:'deleteRemoteBranch',remote,branch:branchName(r),expected:r.sha},'Borrar rama remota',
      'Remoto · '+remote+'\nRama · '+branchName(r)+' · '+r.sha+'\n'+(w.remotes.find(m=>m.name===remote)?.pushUrl ?? remote)+'\nAfecta a las demás personas que usan el remoto.',true)
  }
  const own = await read(p.id,{kind:'own',branch:r.name})
  const note = own ? 'Esta rama es la única que conserva '+(own===1?'1 commit':own+' commits')+'. Comprueba el grafo antes de continuar.' :
    'Ningún commit depende solo de esta rama. Se conservará cualquier copia remota.'
  const ok = await confirm('Borrar '+r.name,projectLabel(p)+'\n'+r.sha+'\n'+note,own?'Borrar con sus commits':'Borrar rama local',true)
  if (ok) return git(p,w,{kind:'deleteBranch',branch:r.name,sha:r.sha,force:true})
}
async function remoteTag(p:Project,w:Workspace,r:Ref) {
  const name = r.name
  const remote = await choose('Copia remota de '+name,w.remotes.map(m=>({value:m.name,label:m.name,note:m.pushUrl})))
  if (!remote) return
  const where = join(name,short(r.sha))+'\n'+remote+' · '+w.remotes.find(m=>m.name===remote)!.pushUrl
  const opt = await choose('Tag '+name,[
    {label:'Publicar',value:'publish'},
    {label:'Borrar solo en '+remote,note:w.remotes.find(m=>m.name===remote)?.sameDestination?
      'Solo si sigue en el mismo objeto Git que la copia local.':'Revisa el destino de escritura en el Mac.',
      value:'delete',danger:true,disabled:!w.remotes.find(m=>m.name===remote)?.sameDestination}
  ],where)
  if (opt==='delete') return confirmGit(p,w,{kind:'deleteRemoteTag',name,remote,expected:r.object ?? r.sha},'Borrar tag remoto',where,true)
  if (opt==='publish') return confirmGit(p,w,{kind:'pushTag',name,remote},'Publicar tag',where)
}
export async function refMenu(p:Project,w:Workspace,r:Ref,filter:Filter) {
  const { name,sha } = r
  const local = r.type==='branch' && !!r.fullName
  const remote = r.type==='remote'
  const tag = r.type==='tag'
  const gitAllowed = permitted(p,'git')
  const publish = permitted(p,'publish')
  const editable = gitAllowed && w.state==='none'
  const tracked = w.refs.remotes.find(a=>a.name===r.upstream)
  const keep = w.keptBranches.includes(name)
  const choice = await choose(name,[
    ...((local || remote) && !r.isHead ? [{label:r.worktree?'Ir al worktree':remote?'Traer rama y cambiar':'Cambiar de rama',value:'checkout',disabled:!editable && !r.worktree}] : []),
    {label:'Ver en el grafo',value:'locate'},
    {label:'Abrir commit',value:'details'},
    {label:'Comparar con…',value:'compare'},
    {label:'Copiar nombre',value:'copy'},
    ...(r.fullName ? [{label:'Aislar en el grafo',value:'isolate'},{label:'Ocultar del grafo',value:'hide'}] : []),
    {label:'Crear rama desde aquí',value:'branch',disabled:!gitAllowed},
    {label:'Crear un worktree',value:'tree',disabled:!editable || !permitted(p,'edit')},
    ...(tag ? [{label:'Publicar o eliminar en un remoto',value:'tag',disabled:!publish || !w.remotes.length}] : []),
    ...(w.head.sha && sha!==w.head.sha ? [
      {label:'Fusionar en '+(w.head.branch ?? 'HEAD'),value:'merge',disabled:!editable},
      {label:'Rebase sobre '+name,value:'rebase',disabled:!editable}
    ] : []),
    ...(local ? [
      {label:'Renombrar',value:'rename',disabled:!editable || !!r.worktree && !r.isHead},
      {label:'Cambiar upstream',value:'upstream',disabled:!gitAllowed},
      ...(tracked && tracked.sha!==r.sha ? [{label:'Avanzar a '+tracked.name,value:'advance',disabled:!editable || !!r.worktree && !r.isHead}] : []),
      {label:keep?'Permitir limpiar':'Nunca limpiar',value:'keep',disabled:!gitAllowed},
      ...(!r.isHead && !r.worktree ? [{label:'Mover a otra referencia',value:'move',disabled:!editable}] : [])
    ] : []),
    ...(r.fullName && !r.isHead && !r.worktree ? [{label:tag?'Eliminar tag local':remote?'Borrar rama remota':'Borrar rama local',
      note:remote && !w.remotes.find(m=>m.name===remoteName(r))?.sameDestination?'Revisa el destino de escritura en el Mac.':undefined,
      value:'delete',danger:true,disabled:remote?!publish||w.state!=='none'||!w.remotes.find(m=>m.name===remoteName(r))?.sameDestination:tag?!gitAllowed:!editable}] : [])
  ],refDescription(r))
  switch(choice) {
    case 'copy': return copy(name)
    case 'locate': return locate(p,sha)
    case 'details': return openCommit(p,sha)
    case 'hide': case 'isolate': return filter(p,r,choice==='isolate')
    case 'compare': return show({kind:'compare',from:sha,to:w.head.sha??sha},p.id)
    case 'branch': return newBranch(p,w,sha)
    case 'tree': return show({kind:'refs',section:'worktrees',from:sha,branch:local&&!r.isHead&&!r.worktree?name:undefined},p.id)
    case 'tag': return remoteTag(p,w,r)
    case 'merge': return merge(p,w,sha,name)
    case 'rebase': return show({kind:'rebase',interactive:false,base:sha},p.id)
    case 'checkout': return checkout(p,w,r)
    case 'delete': return remove(p,w,r)
    case 'keep': return git(p,w,{kind:'keep',branch:name,keep:!keep})
    case 'advance': return confirmGit(p,w,{kind:'advance',branch:name,to:tracked!.sha},'Avanzar sin merge',
      name+' → '+tracked!.name+'\n'+short(sha)+' → '+short(tracked!.sha))
    case 'rename': {
      const to = await ask('Renombrar '+name,'Nombre de la rama',name,{mono:true})
      if (to && to!==name) return git(p,w,{kind:'rename',branch:name,name:to})
      return
    }
    case 'upstream': {
      const value = await choose('Upstream de '+name,[
        ...w.refs.remotes.filter(r=>!r.isSymbolic).map(x=>({value:x.name,label:x.name,note:short(x.sha),checked:x.name===r.upstream})),
        {value:'',label:'Sin seguimiento'}
      ])
      if (value!==null) return git(p,w,{kind:'upstream',branch:name,upstream:value || null})
      return
    }
    case 'move': {
      const dest = await pickRef('Mover '+name+' a…',allRefs(w).filter(x=>x.sha!==sha))
      if (!dest) return
      const count=await read(p.id,{kind:'own',branch:name,to:dest.sha})
      const loss=count===1?'Se perderá 1 commit que solo conserva esta rama.':
        count?'Se perderán '+count+' commits que solo conserva esta rama.':'Ningún commit quedará sin rama.'
      return confirmGit(p,w,{kind:'move',branch:name,from:sha,to:dest.sha},'Mover '+name,
        name+' → '+dest.name+'\n'+short(sha)+' → '+short(dest.sha)+'\n'+loss,true)
    }
  }
}
