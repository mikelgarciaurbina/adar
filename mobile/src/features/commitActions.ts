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
    notify('Choose between 1 and 500 commits, without merges.')
    return
  }
  const parents=commits[0].parents
  const mainline=parents.length>1 ? await choose('Mainline parent of the merge',parents.map((sha,i)=>({
    value:String(i+1),label:'Parent '+(i+1)+' · '+short(sha)
  })),'The difference between this parent and the merge will be applied.') : undefined
  if (mainline===null) return
  // Selection order is the application order. A reverse shortcut handles a
  // selection made from newest to oldest without assuming timestamps.
  while (true) {
    const order = commits.map((c,i) => `${i+1}. ${short(c.sha)}  ${c.subject}`).join('\n')
    const opt = await choose('Cherry-pick onto '+(w.head.branch ?? 'HEAD'),[
      {label:'Create commits in this order',value:'commit'},
      {label:'Apply without committing',value:'changes'},
      ...(commits.length>1?[{label:'Reverse order',value:'reverse'},{label:'Move a commit to the start',value:'move'}]:[])
    ],projectLabel(p)+'\n\n'+order)
    if (!opt) return
    if (opt==='reverse') { commits.reverse(); continue }
    if (opt==='move') {
      const first = await choose('First commit',commits.map(c=>({value:c.sha,label:c.subject,note:short(c.sha)})))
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
  const title = 'Merge '+from+' into '+(w.head.branch ?? short(w.head.sha))
  const mode = await choose(title,mergeModes.map(m=>({...m})),projectLabel(p)+'\n'+short(sha)+' → '+short(w.head.sha))
  if (!mode) return
  const message = mode==='no-ff' ? await ask('Merge message','Use Git’s message','',{multiline:true,allowEmpty:true}) : ''
  if (message==null) return
  return confirmGit(p,w,{kind:'merge',...mergeSource(w,sha,ref),mode,message:message || undefined},'Merge',
    title+'\n'+short(sha)+' → '+short(w.head.sha)+'\n'+mergeModes.find(m=>m.value===mode)!.note)
}
export async function moveBranch(p:Project,w:Workspace,from:{name:string;sha:string},to:{name?:string;sha:string}) {
  const lost=await read(p.id,{kind:'own',branch:from.name,to:to.sha})
  return confirmGit(p,w,{kind:'move',branch:from.name,from:from.sha,to:to.sha},'Move '+from.name,moveNote(from,to,lost),true)
}
export async function resetTo(p:Project,w:Workspace,sha:string) {
  const choices = [
    {label:'Soft',note:'Keeps the index and the files. The changes stay staged.',value:'soft'},
    {label:'Mixed',note:'Resets the index. Keeps the files, unstaged.',value:'mixed'},
    {label:'Keep',note:w.status.staged.length?'Review the staged files before using Keep.':'Keeps compatible local changes. Stops if there is a conflict.',value:'keep',disabled:!!w.status.staged.length},
    {label:'Hard',note:'Replaces the index and the files. You lose the local changes it touches.',value:'hard',
      danger:true,disabled:!permitted(p,'edit')}
  ] satisfies {label:string;note:string;value:'soft'|'mixed'|'keep'|'hard';danger?:boolean;disabled?:boolean}[]
  const mode = await choose('Reset to '+short(sha),choices,projectLabel(p))
  if (!mode) return
  const effects = choices.find(o=>o.value===mode)!.note
  const files = mode==='hard' ? [...new Set([...w.status.staged,...w.status.unstaged,...w.status.conflicted].map(f=>f.path))] : []
  return confirmGit(p,w,{kind:'reset',sha,mode},'Reset '+mode,
    [short(w.head.sha)+' → '+sha,effects,...files].join('\n'),true)
}
export async function revert(p:Project,w:Workspace,c:Commit) {
  const mainline = c.parents.length>1 ? await choose('Choose the mainline parent',
    c.parents.map((sha,i)=>({label:'Parent '+(i+1)+' · '+short(sha),value:String(i+1)})),
    'Git will revert the changes of the merge relative to this parent.') : undefined
  if (mainline===null) return
  const opt = await choose('Revert '+short(c.sha),[
    {label:'Create a reverting commit',value:'commit'},{label:'Apply without committing',value:'changes'}
  ],projectLabel(p)+'\n'+c.subject+(mainline?'\nMainline parent '+mainline:''))
  if (!opt) return
  return git(p,w,{kind:'revert',sha:c.sha,mainline:mainline?Number(mainline):undefined,noCommit:opt==='changes'})
}
export async function commitMenu(p:Project,w:Workspace,c:Commit) {
  const sha = c.sha
  const readOnly = !permitted(p,'git')
  const busy = readOnly || w.state!=='none'
  const choice = await choose(short(sha),[
    {label:'Copy full SHA',value:'copy'},
    {label:'View in the graph',value:'locate'},
    {label:'Compare with…',value:'compare'},
    {label:'Create branch here',value:'branch',disabled:readOnly},
    {label:'Create tag',value:'tag',disabled:readOnly},
    {label:'Create a worktree',value:'tree',disabled:readOnly || !permitted(p,'edit')},
    {label:'Check out this commit',note:'Detached HEAD',value:'detach',disabled:busy},
    {label:'Merge into '+(w.head.branch ?? 'HEAD'),value:'merge',disabled:busy || sha===w.head.sha},
    {label:'Rebase onto this commit',value:'rebase',disabled:busy},
    {label:'Interactive rebase from here',value:'interactive',disabled:busy},
    {label:'Cherry-pick',value:'pick',disabled:busy},
    {label:'Revert',value:'revert',disabled:busy},
    {label:'Edit the message',value:'reword',disabled:busy},
    {label:'Move a branch here',value:'move',disabled:busy},
    {label:'Reset to this commit',value:'reset',danger:true,disabled:busy}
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
    case 'detach': return confirmGit(p,w,{kind:'detach',sha},'Check out this commit',sha+'\nCommits you make here will not belong to any branch.')
    case 'move': {
      const r = await pickRef('Branch to move',w.refs.branches.filter(b=>!b.worktree && !b.isHead && b.sha!==sha))
      if (r) return moveBranch(p,w,r,{sha})
    }
  }
}

export async function chooseCommit(p:Project,w:Workspace,label:string) {
  const source = await choose(label,[
    {label:'HEAD',value:'head',note:short(w.head.sha),disabled:!w.head.sha},
    {label:'Branch or tag',value:'ref'},
    {label:'Commit',value:'commit',note:'Search by message, author or SHA'}
  ])
  if (!source) return
  if (source==='head') return w.head.sha
  if (source==='ref') return (await pickRef(label,allRefs(w)))?.sha
  const text = await ask(label,'Message, author or SHA','',{allowEmpty:true,note:'Leave empty to see the latest commits.'})
  if (text==null) return
  const page = await read(p.id,{kind:'log',skip:0,limit:100,search:text.trim()?{mode:'all',text: text.trim()}:undefined})
  if (!page.commits.length) { notify('No matches.'); return }
  return choose(label,page.commits.map(c=>({label:c.subject,note:short(c.sha)+' · '+c.authorName,value:c.sha})),page.hasMore?'First 100 results':undefined,finder(page.commits,'Search these commits'))
}
