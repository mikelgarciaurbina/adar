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
const ignored=(n:number)=>pluralize(n,'ignored entry','ignored entries')
const changes=(n:number)=>pluralize(n,'uncommitted file')
const sessions=(n:number)=>pluralize(n,'open session')
const detached=(n:number)=>pluralize(n,'commit')+' in no other reference'
export async function makeTree(p:Project,w:Workspace,from?:string,branch?:string) {
  const available = locationsFor(useLink.getState().data?.projects ?? [],'clone')
  if (!available.length) {
    notify('From the Mac, share a folder without Git, with permission to edit and to use Git, to hold the worktree.')
    return
  }
  const location = await pickProject('Folder for the worktree',available,'A new subfolder will be created on the Mac.')
  if (!location) return
  let base = from
  let existing = branch
  if (!from) {
    const type = await choose('Open as worktree',[
      {label:'Create branch from a reference',value:'new'},
      {label:'Use a free local branch',value:'local'}
    ])
    if (!type) return
    if (type==='local') {
      existing = (await pickRef('Available branch',w.refs.branches.filter(b=>!b.isHead && !b.worktree)))?.name
      if (!existing) return
    } else {
      base = (await chooseCommit(p,w,'Starting point')) ?? undefined
      if (!base) return
    }
  }
  const name = existing || await askName('New branch','Branch name','',{mono:true,note:'From '+short(base)})
  if (!name) return
  const folder = await askName('Working tree','New folder',name.replaceAll('/','-'),{
    note:projectLabel(location),mono:true,confirm:'Review'
  })
  if (!folder) return
  return confirmGit(p,w,{kind:'addWorktree',location:location.id,folder,branch:name,from:existing?undefined:base,track:false},
    'Create worktree',join(name,!existing && short(base))+'\n'+projectLabel(location)+' / '+folder+'\nThe new folder is shared separately from the Mac.')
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
    return tree.isCurrent || tree.isMain || tree.missing || !tree.sha ? 'Choose an available linked worktree.'
      : !online ? 'Reconnect to Adar on the Mac.'
      : !editable || !permitted(other,'git','edit') ? 'You need Git and edit permissions in both folders.'
      : tree.nested ? 'There is another project inside. Check it on the Mac before removing this worktree.'
      : other?.operation && other.operation!=='none' ? 'Finish the Git operation in that worktree first.'
      : tree.locked ? 'Unlock this worktree before removing it.'
      : unsaved(tree) ? 'Save the pending edits on this device first.'
      : other?.open || active(tree) ? 'Close the sessions and the tab on the Mac.'
      : tree.changes===null ? 'Could not check the changes on the Mac.'
      : tree.changes ? 'Commit or stash the changes.' : ''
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
      !!tree.own && detached(tree.own),!!tree.changes && changes(tree.changes),tree.locked && 'Locked',
      !!tree.ignored && ignored(tree.ignored),other?.open && 'Tab open on the Mac')+
      (tree.changedFiles.length?'\n'+tree.changedFiles.join('\n')+(tree.changedFiles.length<(tree.changes ?? 0)?'\n…':''):'')
    const choice = finishNow?'finish':await choose(target,[
      {label:'Open worktree',value:'open',disabled:tree.missing},
      {label:'View commit',value:'details',disabled:!tree.sha},
      ...(!fixed ? [
        ...(other?.open?[{label:'Manage tab on the Mac…',value:'tab'}]:[]),
        {label:tree.locked?'Unlock':'Lock',value:'lock',disabled:!permitted(p,'git') || !permitted(other,'git')},
        ...(finish ? [{label:'Finish after the merge',note:'Remove the worktree and delete the local branch',value:'finish',disabled:!!blocked}] : []),
        {label:'Remove worktree',note:blocked || (tree.detached?'Delete the folder on the Mac.':'Keeps the local branch.'),
          value:'remove',danger:true,disabled:!!blocked}
      ] : [])
    ],note)
    if (!live()) return
    if (choice==='tab' && other) return desktopTab(other)
    if (choice==='open') return selectProject(tree.project)
    if (choice==='details' && tree.sha) return show({kind:'commit',sha:tree.sha},p.id,'graph')
    if (choice==='lock') {
      const action={kind:'lockWorktree' as const,project:tree.project,locked:!tree.locked,review:tree.lockReview}
      if (tree.locked) return confirmGit(p,w,action,'Unlock',tree.name+'\nGit will be able to forget this worktree if the disk it is on is disconnected.')
      return git(p,w,action)
    }
    if ((choice!=='remove' && choice!=='finish') || !tree.sha) return
    if (blocked) { notify(blocked); return }
    if (choice==='finish' && !finish) return
    if (tree.own && tree.detached) {
      const result = await choose('Some commits are in no other reference',[
        {label:'Create a branch to keep them',value:'save'},{label:'Review the removal',value:'continue',danger:true}
      ],note)
      if (!result) return
      if (result==='save') return newBranch(p,w,tree.sha)
    }
    if (tree.ignored && !await confirm('Files ignored by Git',target+'\nRemoving it will also delete '+ignored(tree.ignored)+
      ' (ignored by Git). There may be local configuration. On the Mac, copy anything you need to keep.'+
      (tree.ignoredFiles.length?'\n'+tree.ignoredFiles.join('\n')+(tree.ignoredFiles.length<tree.ignored?'\n…':''):''),'Continue',true)) return
    if (!live() || unsaved(tree)) return
    const completing=choice==='finish'?finish:undefined
    const title=completing?'Finish worktree':'Remove worktree'
    const review=completing && pr && pulls.data?'\n'+destination({p,repo:pulls.data,pr})+'\nMerged into '+pr.baseRef+
      '. The local branch '+completing.branch+' will also be deleted. The remote copy does not change.':''
    if (!await confirm(title,projectLabel(p)+'\n'+target+'\n'+note+'\nGit will delete the folder on the Mac.'+review,title,true)) return
    if (!live()) return
    if (unsaved(tree)) { notify('Save the pending edits on this device first.'); return }
    return git(p,w,{kind:'removeWorktree',project:tree.project,sha:tree.sha,review:tree.review,finish:completing})
  }
  const missing = q.data?.filter(t=>t.missing && !t.locked) ?? []
  const create = ()=>makeTree(p,w,from,branch)
  return <>
    <Title title="Worktrees" subtitle={projectLabel(p)} end={<IconButton icon={Plus} label="Create worktree" onPress={create} disabled={!editable} />} />
    {!q.data ? <Wait query={q}/> : <Scroll style={{width:'100%',maxWidth:760,alignSelf:'center'}}>
      {!!from && <View style={[inset,{paddingVertical:12}]}><Button variant="main" onPress={create} disabled={!editable}>{'Create from '+(branch ?? short(from))}</Button></View>}
      {q.data.map(tree=>{
        const info = merged(tree)
        const other=projectOf(tree.project)
        const location=other && [other.group,other.location].filter(Boolean).join(' / ')
        const mergedInto=info && pulls.data && codeOf(pulls.data,info.number)+' merged into '+info.baseRef
        return <View key={tree.project}>
          <Row title={tree.name} icon={tree.locked?LockKeyhole:tree.isCurrent?FolderGit2:Folder}
          color={tree.isCurrent?t.accent:t.text} onPress={()=>actions(tree)} end={<Ellipsis size={18} color={t.dim} />}
          note={join(tree.branch ?? 'Detached HEAD',short(tree.sha),location,tree.isMain && 'Main',tree.isCurrent && 'This folder',
            tree.missing && 'Not available',tree.locked && 'Locked',!!tree.ignored && ignored(tree.ignored),!!tree.changes && changes(tree.changes),!!active(tree) && sessions(active(tree)),
            !!tree.own && detached(tree.own),mergedInto)} divider />
          {mergedInto && w.state==='none' && !w.status.conflicted.length && !reason(tree) && <View style={[inset,{marginVertical:10}]}>
            <Card style={{padding:14,gap:12}}>
              <Label><Label strong>{tree.name+' has been merged. '}</Label>Finishing removes the folder on the Mac and deletes the local branch {tree.branch}.</Label>
              <Button onPress={()=>actions(tree,true)}>{'Finish '+tree.name}</Button>
            </Card>
          </View>}
        </View>
      })}
      {missing.some(t=>!t.prunable) && <Banner title="Check the disks and the folders that are not shared on the Mac. Git forgets all of them at once." color={t.warn}/>}
      {!!missing.length && <Button variant="link" disabled={!permitted(p,'git') || missing.some(t=>!t.prunable || !projectOf(t.project)?.grants.includes('git'))}
        onPress={()=>confirmGit(p,w,{kind:'pruneWorktrees',entries:missing.map(({project,sha,review})=>({project,sha,review}))},'Forget missing worktrees',
        missing.map(r=>join(r.name,short(r.sha),!!r.own && detached(r.own))).join('\n')+'\nThe records of folders that no longer exist will be removed.',true)}>Forget missing worktrees</Button>}
      <Hint style={[inset,{marginTop:16}]}>These are the folders shared with this device. Adjust access in Adar on the Mac.</Hint>
    </Scroll>}
  </>
}
