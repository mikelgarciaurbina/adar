import type { Project, Workspace } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { choose, confirm } from '../components/dialogs'
import { notify, permitted, projectOf, read } from '../connection/session'
import { selectProject, show } from '../stores/navigation'
import { merge, moveBranch } from './commitActions'
import { allRefs, askName, confirmGit, copy, finder, git, join, locate, newBranch, openCommit, pickRef, short, stashChanges, type Ref } from './git'
import { shortProject } from './projectModel'
import { projectLabel } from './projects'

type Filter = (p:Project,r:Ref,only:boolean)=>void
export type Stash = Workspace['refs']['stashes'][number]
export function remoteName(r:Ref) { return r.remote ?? r.name.split('/')[0] }
export function branchName(r:Ref) { return r.type==='remote' ? r.name.slice(remoteName(r).length+1) : r.name }
export function refDescription(r:Ref) {
  return join(r.isHead && 'Current',r.annotated && r.tagMessage,r.upstreamGone?'Upstream deleted':r.upstream,
    !!r.ahead && '↑ '+r.ahead,!!r.behind && '↓ '+r.behind,
    !r.isHead && r.worktree && ('In use · '+worktreeTitle(r.worktree)),short(r.sha))
}
export function worktreeTitle(id:string) {
  const tree=projectOf(id)
  return tree?.available?shortProject(tree):'Another worktree, not shared'
}
export async function stashMenu(p:Project,w:Workspace,r:Stash) {
  const write = permitted(p,'git')
  const note = join(r.ref,short(r.sha),r.branch)+'\n'+r.message
  const opt = await choose('Stash',[
    {label:'View changes',value:'diff'},
    {label:'View source commit',value:'base'},
    {label:'Apply',value:'apply',disabled:!write},
    {label:'Apply and remove',value:'pop',disabled:!write || !permitted(p,'edit')},
    {label:'Delete',value:'drop',danger:true,disabled:!write || !permitted(p,'edit')}
  ],note)
  const {sha,index} = r
  switch (opt) {
    case 'diff': return openCommit(p,sha,false,index)
    case 'base': return locate(p,r.baseSha)
    case 'drop': return confirmGit(p,w,{kind:'dropStash',index,sha},'Delete stash',note+'\nThe changes saved here will be lost.',true)
    case 'apply': case 'pop': {
      const mode = await choose(opt==='pop'?'Apply and remove':'Apply stash',[
        {label:'Apply unstaged',value:'files'},{label:'Restore the index too',value:'index'}
      ],projectLabel(p)+'\n'+note+(opt==='pop'?'\nIt will be removed if everything is recovered. If a staged version is missing, the stash is kept.':''))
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
      const choice=await choose(branch+' already exists on the Mac',[
        {label:local.worktree?'Go to the worktree':local.isHead?'View the current branch':'Switch to the local branch',value:'local',
          note:join(local.name,short(local.sha),local.worktree&&worktreeTitle(local.worktree),local.upstream&&'Tracks '+local.upstream)},
        {label:'Create another branch from '+r.name,value:'new',note:short(r.sha)},
        ...(r.sha!==local.sha?[{label:'Compare both branches',value:'compare'}]:[])
      ],join(r.name,short(r.sha))+'\n'+(r.sha===local.sha?'Both point to the same commit.':'They point to different commits.'))
      if (choice==='new') return newBranch(p,w,r.sha)
      if (choice==='compare') return show({kind:'compare',from:local.sha,to:r.sha},p.id)
      if (choice==='local') return local.isHead?locate(p,local.sha):checkout(p,w,local)
      return
    }
  }
  if (r.worktree && !r.isHead) {
    const other = projectOf(r.worktree)
    if (!other?.available) { notify('Share that worktree in Settings → Mobile on the Mac.'); return }
    if (await confirm('It is already open in another worktree',projectLabel(other),'Go there')) selectProject(r.worktree,'graph')
    return
  }
  const title=remote?'Create and switch to '+branch:'Switch to '+r.name
  const note=projectLabel(p)+'\n'+short(w.head.sha)+' → '+join(r.name,short(r.sha))+
    (remote?'\nThe local branch '+branch+' will be created, tracking '+r.name+'.':'')
  if (w.status.staged.length || w.status.unstaged.length) {
    const opt = await choose(title,[
      {label:'Switch, keeping compatible changes',value:'checkout'},
      {label:'Review changes',value:'review'},
      {label:'Stash before switching',note:'Choose the branch again after stashing.',value:'stash'}
    ],note+'\nGit will stop if there are incompatible changes.')
    if (opt==='review') return selectProject(p.id,'changes')
    if (opt==='stash') return stashChanges(p,w)
    if (!opt) return
  } else if (!await confirm(title,note,'Switch')) return
  return git(p,w,{kind:'checkout',branch,remote,expected:r.sha})
}
async function remove(p:Project,w:Workspace,r:Ref) {
  if (r.type==='tag') return confirmGit(p,w,{kind:'deleteTag',name:r.name},'Delete local tag',
    join(r.name,short(r.sha))+'\nRemote copies are kept.',true)
  if (r.type==='remote') {
    const remote = remoteName(r)
    return confirmGit(p,w,{kind:'deleteRemoteBranch',remote,branch:branchName(r),expected:r.sha},'Delete remote branch',
      'Remote · '+remote+'\nBranch · '+branchName(r)+' · '+r.sha+'\n'+(w.remotes.find(m=>m.name===remote)?.pushUrl ?? remote)+'\nIt affects everyone else who uses the remote.',true)
  }
  const own = await read(p.id,{kind:'own',branch:r.name})
  const note = own ? 'This branch is the only one that keeps '+pluralize(own,'commit')+'. Check the graph before continuing.' :
    'No commit depends on this branch alone. Any remote copy is kept.'
  const ok = await confirm('Delete '+r.name,projectLabel(p)+'\n'+r.sha+'\n'+note,own?'Delete with its commits':'Delete local branch',true)
  if (ok) return git(p,w,{kind:'deleteBranch',branch:r.name,sha:r.sha,force:true})
}
async function remoteTag(p:Project,w:Workspace,r:Ref) {
  const name = r.name
  const remote = await choose('Remote copy of '+name,w.remotes.map(m=>({value:m.name,label:m.name,note:m.pushUrl})))
  if (!remote) return
  const where = join(name,short(r.sha))+'\n'+remote+' · '+w.remotes.find(m=>m.name===remote)!.pushUrl
  const opt = await choose('Tag '+name,[
    {label:'Push',value:'publish'},
    {label:'Delete only on '+remote,note:w.remotes.find(m=>m.name===remote)?.sameDestination?
      'Only if it is still the same Git object as the local copy.':'Check the push address on the Mac.',
      value:'delete',danger:true,disabled:!w.remotes.find(m=>m.name===remote)?.sameDestination}
  ],where)
  if (opt==='delete') return confirmGit(p,w,{kind:'deleteRemoteTag',name,remote,expected:r.object ?? r.sha},'Delete remote tag',where,true)
  if (opt==='publish') return confirmGit(p,w,{kind:'pushTag',name,remote},'Push tag',where)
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
    ...((local || remote) && !r.isHead ? [{label:r.worktree?'Go to the worktree':remote?'Fetch branch and switch':'Switch branch',value:'checkout',disabled:!editable && !r.worktree}] : []),
    {label:'View in the graph',value:'locate'},
    {label:'Open commit',value:'details'},
    {label:'Compare with…',value:'compare'},
    {label:'Copy name',value:'copy'},
    ...(r.fullName ? [{label:'Isolate in the graph',value:'isolate'},{label:'Hide from the graph',value:'hide'}] : []),
    {label:'Create branch from here',value:'branch',disabled:!gitAllowed},
    {label:'Create a worktree',value:'tree',disabled:!editable || !permitted(p,'edit')},
    ...(tag ? [{label:'Push or delete on a remote',value:'tag',disabled:!publish || !w.remotes.length}] : []),
    ...(w.head.sha && sha!==w.head.sha ? [
      {label:'Merge into '+(w.head.branch ?? 'HEAD'),value:'merge',disabled:!editable},
      {label:'Rebase onto '+name,value:'rebase',disabled:!editable}
    ] : []),
    ...(local ? [
      {label:'Rename',value:'rename',disabled:!editable || !!r.worktree && !r.isHead},
      {label:'Change upstream',value:'upstream',disabled:!gitAllowed},
      ...(tracked && tracked.sha!==r.sha ? [{label:'Fast-forward to '+tracked.name,value:'advance',disabled:!editable || !!r.worktree && !r.isHead}] : []),
      {label:keep?'Allow cleaning up':'Never clean up',value:'keep',disabled:!gitAllowed},
      ...(!r.isHead && !r.worktree ? [{label:'Move to another reference',value:'move',disabled:!editable}] : [])
    ] : []),
    ...(r.fullName && !r.isHead && !r.worktree ? [{label:tag?'Delete local tag':remote?'Delete remote branch':'Delete local branch',
      note:remote && !w.remotes.find(m=>m.name===remoteName(r))?.sameDestination?'Check the push address on the Mac.':undefined,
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
    case 'merge': return merge(p,w,sha,name,r.fullName || undefined)
    case 'rebase': return show({kind:'rebase',interactive:false,base:sha},p.id)
    case 'checkout': return checkout(p,w,r)
    case 'delete': return remove(p,w,r)
    case 'keep': return git(p,w,{kind:'keep',branch:name,keep:!keep})
    case 'advance': return confirmGit(p,w,{kind:'advance',branch:name,to:tracked!.sha},'Fast-forward',
      name+' → '+tracked!.name+'\n'+short(sha)+' → '+short(tracked!.sha))
    case 'rename': {
      const to = await askName('Rename '+name,'Branch name',name,{mono:true})
      if (to && to!==name) return git(p,w,{kind:'rename',branch:name,name:to})
      return
    }
    case 'upstream': {
      const value = await choose('Upstream of '+name,[
        ...w.refs.remotes.filter(r=>!r.isSymbolic).map(x=>({value:x.name,label:x.name,note:short(x.sha),checked:x.name===r.upstream})),
        {value:'',label:'No upstream'}
      ],undefined,finder(w.refs.remotes,'Find a remote branch'))
      if (value!==null) return git(p,w,{kind:'upstream',branch:name,upstream:value || null})
      return
    }
    case 'move': {
      const dest = await pickRef('Move '+name+' to…',allRefs(w).filter(x=>x.sha!==sha))
      if (!dest) return
      return moveBranch(p,w,r,dest)
    }
  }
}
