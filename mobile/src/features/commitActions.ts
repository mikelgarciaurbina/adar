import type { Project, Workspace } from '@adar/mobile-protocol'
import { ask, choose, confirm } from '../components/dialogs'
import { notify, permitted, read } from '../connection/session'
import { show } from '../stores/navigation'
import { mergeModes, mergeSource, moveNote } from './commitModel'
import { allRefs, confirmGit, copy, finder, git, locate, newBranch, newTag, pickRef, short, type Commit } from './git'
import { projectLabel } from './projects'

export async function cherryPick(p:Project,w:Workspace,initial:Commit[]) {
  let commits = [...initial]
  if (!commits.length || commits.length>500 || (commits.length>1 && commits.some(c=>c.parents.length>1))) {
    notify('Elige entre 1 y 500 commits sin merges.')
    return
  }
  const parents=commits[0].parents
  const mainline=parents.length>1 ? await choose('Padre principal del merge',parents.map((sha,i)=>({
    value:String(i+1),label:'Padre '+(i+1)+' · '+short(sha)
  })),'Se aplicará la diferencia entre este padre y el merge.') : undefined
  if (mainline===null) return
  // Selection order is the application order. A reverse shortcut handles a
  // selection made from newest to oldest without assuming timestamps.
  while (true) {
    const order = commits.map((c,i) => `${i+1}. ${short(c.sha)}  ${c.subject}`).join('\n')
    const opt = await choose('Cherry-pick en '+(w.head.branch ?? 'HEAD'),[
      {label:'Crear commits en este orden',value:'commit'},
      {label:'Aplicar sin commit',value:'changes'},
      ...(commits.length>1?[{label:'Invertir orden',value:'reverse'},{label:'Mover un commit al principio',value:'move'}]:[])
    ],projectLabel(p)+'\n\n'+order)
    if (!opt) return
    if (opt==='reverse') { commits.reverse(); continue }
    if (opt==='move') {
      const first = await choose('Primer commit',commits.map(c=>({value:c.sha,label:c.subject,note:short(c.sha)})))
      const index = commits.findIndex(c=>c.sha===first)
      if (index>0) commits.unshift(...commits.splice(index,1))
      continue
    }
    return git(p,w,{kind:'cherryPick',shas:commits.map(c=>c.sha),noCommit:opt==='changes',mainline:mainline?Number(mainline):undefined})
  }
}
// `ref` is the full name of the branch or tag that was chosen. It only gives
// the commit of the merge its usual words: what is merged is the commit.
export async function merge(p:Project,w:Workspace,sha:string,from:string,ref?:string) {
  const title = 'Fusionar '+from+' en '+(w.head.branch ?? short(w.head.sha))
  const mode = await choose(title,mergeModes.map(m=>({...m})),projectLabel(p)+'\n'+short(sha)+' → '+short(w.head.sha))
  if (!mode) return
  const message = mode==='no-ff' ? await ask('Mensaje de merge','Usar el mensaje de Git','',{multiline:true,allowEmpty:true}) : ''
  if (message==null) return
  return confirmGit(p,w,{kind:'merge',...mergeSource(w,sha,ref),mode,message:message || undefined},'Fusionar',
    title+'\n'+short(sha)+' → '+short(w.head.sha)+'\n'+mergeModes.find(m=>m.value===mode)!.note)
}
export async function moveBranch(p:Project,w:Workspace,from:{name:string;sha:string},to:{name?:string;sha:string}) {
  const lost=await read(p.id,{kind:'own',branch:from.name,to:to.sha})
  return confirmGit(p,w,{kind:'move',branch:from.name,from:from.sha,to:to.sha},'Mover '+from.name,moveNote(from,to,lost),true)
}
export async function resetTo(p:Project,w:Workspace,sha:string) {
  const choices = [
    {label:'Soft',note:'Conserva el índice y los archivos. Los cambios quedan preparados.',value:'soft'},
    {label:'Mixed',note:'Reinicia el índice. Conserva los archivos sin preparar.',value:'mixed'},
    {label:'Keep',note:w.status.staged.length?'Revisa los archivos preparados antes de usar Keep.':'Conserva cambios locales compatibles. Se detiene si hay conflicto.',value:'keep',disabled:!!w.status.staged.length},
    {label:'Hard',note:'Reemplaza el índice y los archivos. Pierdes los cambios locales afectados.',value:'hard',
      danger:true,disabled:!permitted(p,'edit')}
  ] satisfies {label:string;note:string;value:'soft'|'mixed'|'keep'|'hard';danger?:boolean;disabled?:boolean}[]
  const mode = await choose('Reset a '+short(sha),choices,projectLabel(p))
  if (!mode) return
  const effects = choices.find(o=>o.value===mode)!.note
  const files = mode==='hard' ? [...new Set([...w.status.staged,...w.status.unstaged,...w.status.conflicted].map(f=>f.path))] : []
  return confirmGit(p,w,{kind:'reset',sha,mode},'Reset '+mode,
    [short(w.head.sha)+' → '+sha,effects,...files].join('\n'),true)
}
export async function revert(p:Project,w:Workspace,c:Commit) {
  const mainline = c.parents.length>1 ? await choose('Elige el padre principal',
    c.parents.map((sha,i)=>({label:'Padre '+(i+1)+' · '+short(sha),value:String(i+1)})),
    'Git invertirá los cambios del merge respecto a este padre.') : undefined
  if (mainline===null) return
  const opt = await choose('Revertir '+short(c.sha),[
    {label:'Crear un commit inverso',value:'commit'},{label:'Aplicar sin commit',value:'changes'}
  ],projectLabel(p)+'\n'+c.subject+(mainline?'\nPadre principal '+mainline:''))
  if (!opt) return
  return git(p,w,{kind:'revert',sha:c.sha,mainline:mainline?Number(mainline):undefined,noCommit:opt==='changes'})
}
export async function commitMenu(p:Project,w:Workspace,c:Commit) {
  const sha = c.sha
  const readOnly = !permitted(p,'git')
  const busy = readOnly || w.state!=='none'
  const choice = await choose(short(sha),[
    {label:'Copiar SHA completo',value:'copy'},
    {label:'Ver en el grafo',value:'locate'},
    {label:'Comparar con…',value:'compare'},
    {label:'Crear rama aquí',value:'branch',disabled:readOnly},
    {label:'Crear tag',value:'tag',disabled:readOnly},
    {label:'Crear un worktree',value:'tree',disabled:readOnly || !permitted(p,'edit')},
    {label:'Cambiar a este commit',note:'HEAD separado',value:'detach',disabled:busy},
    {label:'Fusionar en '+(w.head.branch ?? 'HEAD'),value:'merge',disabled:busy || sha===w.head.sha},
    {label:'Hacer rebase sobre este commit',value:'rebase',disabled:busy},
    {label:'Rebase interactivo desde aquí',value:'interactive',disabled:busy},
    {label:'Cherry-pick',value:'pick',disabled:busy},
    {label:'Revertir',value:'revert',disabled:busy},
    {label:'Editar el mensaje',value:'reword',disabled:busy},
    {label:'Mover una rama aquí',value:'move',disabled:busy},
    {label:'Reset a este commit',value:'reset',danger:true,disabled:busy}
  ],c.subject)
  switch(choice) {
    case 'copy': return copy(sha)
    case 'locate': return locate(p,sha)
    case 'compare': return show({kind:'compare',from:sha,to:w.head.sha??sha},p.id)
    case 'tree': return show({kind:'refs',section:'worktrees',from:sha},p.id)
    case 'branch': return newBranch(p,w,sha)
    case 'tag': return newTag(p,w,sha)
    case 'pick': return cherryPick(p,w,[c])
    case 'revert': return revert(p,w,c)
    case 'merge': return merge(p,w,sha,short(sha))
    case 'rebase': case 'interactive': return show({kind:'rebase',base:sha,interactive:choice==='interactive'},p.id)
    case 'reword': return show({kind:'reword',sha},p.id)
    case 'reset': return resetTo(p,w,sha)
    case 'detach': return confirmGit(p,w,{kind:'detach',sha},'Cambiar a este commit',sha+'\nLos commits que hagas aquí no pertenecerán a una rama.')
    case 'move': {
      const r = await pickRef('Rama que se moverá',w.refs.branches.filter(b=>!b.worktree && !b.isHead && b.sha!==sha))
      if (r) return moveBranch(p,w,r,{sha})
    }
  }
}

export async function chooseCommit(p:Project,w:Workspace,label:string) {
  const source = await choose(label,[
    {label:'HEAD',value:'head',note:short(w.head.sha),disabled:!w.head.sha},
    {label:'Rama o tag',value:'ref'},
    {label:'Commit',value:'commit',note:'Buscar por mensaje, autor o SHA'}
  ])
  if (!source) return
  if (source==='head') return w.head.sha
  if (source==='ref') return (await pickRef(label,allRefs(w)))?.sha
  const text = await ask(label,'Mensaje, autor o SHA','',{allowEmpty:true,note:'Deja vacío para ver los últimos commits.'})
  if (text==null) return
  const page = await read(p.id,{kind:'log',skip:0,limit:100,search:text.trim()?{mode:'all',text: text.trim()}:undefined})
  if (!page.commits.length) { notify('Sin coincidencias.'); return }
  return choose(label,page.commits.map(c=>({label:c.subject,note:short(c.sha)+' · '+c.authorName,value:c.sha})),page.hasMore?'Primeros 100 resultados':undefined,finder(page.commits,'Buscar en estos commits'))
}
