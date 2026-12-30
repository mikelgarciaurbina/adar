import { useEffect } from 'react'
import { View } from 'react-native'
import { accessHelp } from '../connection/permissions'
import { AlertTriangle, ArrowRight, Check, ChevronRight } from '../components/icons'
import type { Project, Workspace } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { Bar, Button, Hint, Label, fill, row } from '../components/ui'
import { ask, choose, confirm } from '../components/dialogs'
import { permitted, useOnline } from '../connection/session'
import { here, put, selectProject, show, useNavigation } from '../stores/navigation'
import { useScale, useTheme } from '../theme'
import { large, titleShare } from '../theme/geometry'
import { confirmGit, git, join, short, useWorkspace } from './git'
import { stepTitle,commitReview } from './commitModel'
import { projectLabel } from './projects'
import { rememberText,useBuffers } from '../stores/buffers'
import { observedFiles,stepId } from './conflictModel'

const labels = {
  none:'Conflicts', merge:'Merge', rebase:'Rebase', 'rebase-interactive':'Interactive rebase',
  'cherry-pick':'Cherry-pick', revert:'Revert', am:'Apply patches', bisect:'Bisect'
}
export function operationName(w:Workspace) {
  const name = labels[w.state]
  const what = w.operation?.what
  const to = w.operation?.onto ?? w.head.branch
  if (w.state==='rebase' || w.state==='rebase-interactive') return name+(what?' of '+what:'')+(to?' onto '+to:'')
  if (w.state==='none') return join(name,to)
  return name+(what?' of '+what:'')+(to?' into '+to:'')
}
export const blockedEdit=(w:Workspace)=>!!w.step?.edit && w.status.unstaged.some(f=>f.status!=='untracked')
export async function abort(p:Project,w:Workspace) {
  const page=here()
  const log=useNavigation.getState().conflicts[p.id]
  const local=log?.step===stepId(w)?log.local:[]
  const note = join(operationName(w),short(w.head.sha))+'\nGit will try to go back to the earlier state. Conflict resolutions will be lost, and new changes in the working tree could be lost.'+
    (local.length?'\n\nResolutions saved from this device\n'+local.join('\n'):'')
  const ok = await confirmGit(p,w,{kind:'abort'},'Abort '+labels[w.state].toLowerCase(),note,true)
  if (ok && here()===page) selectProject(p.id,'changes')
}
export async function operationMenu(p:Project,w:Workspace) {
  const page=here()
  const list = w.status.conflicted
  const ready = w.state!=='none' && w.state!=='bisect' && !list.length && permitted(p,'git') && !blockedEdit(w)
  const skip = !!w.step?.skippable
  const editing = !!w.step?.message && w.state!=='am' && w.state!=='merge'
  const mayDiscard=permitted(p,'git','edit')
  const step=stepTitle(w)
  const draftKey=p.id+'/step/'+stepId(w)
  const draft=useBuffers.getState().messages[draftKey]
  const opt = await choose(operationName(w),[
    ...list.map(c=>({value:'path:'+c.path,label:c.path,note:'Resolve conflict',disabled:!permitted(p,'files')})),
    {value:'changes',label:'Review all changes',note:pluralize(w.status.staged.length,'staged file')},
    ...(w.state!=='none' ? [
      ...(w.state==='bisect'?[]:[{value:'continue',label:'Continue '+labels[w.state].toLowerCase(),disabled:!ready,icon:ArrowRight}]),
      ...(editing ? [{value:'message',label:draft?'Use my message and continue':'Edit the message and continue',disabled:!ready}]:[]),
      ...(skip?[{value:'skip',label:'Skip this step',note:step,danger:true,disabled:!mayDiscard}]:[]),
      {value:'abort',label:'Abort '+labels[w.state].toLowerCase(),danger:true,disabled:!mayDiscard}
    ]:[])
  ],[projectLabel(p),step,blockedEdit(w) && 'Stage the pending changes in tracked files before continuing the rebase.',w.state!=='none' && !mayDiscard && accessHelp(['git','edit'],p)].filter(Boolean).join('\n'))
  if (!opt) return
  if (opt.startsWith('path:')) return show({kind:'conflict',path:opt.slice(5)},p.id,'changes',here().detail?.kind==='conflict')
  if (opt==='changes') return selectProject(p.id,'changes')
  if (opt==='abort') return abort(p,w)
  if (opt==='skip' && skip && mayDiscard) {
    const ok = await confirmGit(p,w,{kind:'skip'},'Skip this step',operationName(w)+'\n'+step+
      '\nGit will discard the current change and its resolutions and go to the next step.',true)
    if (ok && here()===page) selectProject(p.id,'changes')
  }
  if (opt==='message' && ready && editing) {
    const message = await ask('Message to continue','Commit message',draft || w.step!.message,{
      multiline:true,note:w.step!.edit ? step+'\nThe current commit will be amended with the message and the staged changes.' : step
    })
    if (!message?.trim()) return
    rememberText(draftKey,message)
    const ok=await confirmGit(p,w,{kind:'continue',message},'Save and continue',operationName(w)+'\n'+message+'\n'+w.status.staged.map(f=>f.path).join('\n'))
    if (ok && ok.status==='done') rememberText(draftKey,'')
    if (ok && here()===page) selectProject(p.id,'changes')
    return
  }
  if (opt==='continue' && ready) {
    if (w.state==='merge') return show({kind:'commitForm',draft:commitReview(p.id,w)},p.id,'changes')
    const warning=draft && draft!==w.step?.message?'The draft message will not be used. Go back and choose “Use my message and continue” to include it.':''
    const ok = await confirmGit(p,w,{kind:'continue'},'Continue',[operationName(w),step,warning,...w.status.staged.map(f=>f.path)].filter(Boolean).join('\n'))
    if (ok && ok.status==='done' && draft) rememberText(draftKey,'')
    if (ok && here()===page) selectProject(p.id,'changes')
  }
}

export function OperationBand({p,inFile=false}:{p:Project;inFile?:boolean}) {
  const q = useWorkspace(p)
  const t = useTheme()
  const online = useOnline()
  const scale = useScale()
  const w = q.data
  const canRead=permitted(p,'files')
  useEffect(()=>{
    if (w && canRead) put('conflicts',p.id,observedFiles(w,useNavigation.getState().conflicts[p.id]))
  },[p.id,w,canRead])
  if (!w || (w.state==='none' && !w.status.conflicted.length)) return null
  const count = w.status.conflicted.length
  const c = count || blockedEdit(w)?t.warn:t.good
  // Both names are what the notice is about: with very large text the button
  // goes below them instead of cutting them short.
  return <Bar style={{backgroundColor:c+'14',borderBottomColor:c+'30',gap:9,flexWrap:'wrap'}}>
    <View style={[row,fill,{gap:9,minWidth:titleShare(scale,40)}]}>
      {count || blockedEdit(w)?<AlertTriangle color={c} size={19}/>:<Check color={c} size={19}/>}
      <View style={fill}>
        <Label lines={scale>=large?5:2} medium size={14}>{operationName(w)}</Label>
        {!!w.step?.progress && <Hint lines={scale>=large?2:1} size={12}>{stepTitle(w)}</Hint>}
        <Hint lines={scale>=large?2:1} size={12}>{count ? pluralize(count,'conflicted file'):w.state==='bisect'?'In progress':blockedEdit(w)?'Some files are not staged yet':'No conflicts left'}</Hint>
      </View>
    </View>
    <Button small variant={inFile?'normal':'main'} disabled={!online} onPress={()=>operationMenu(p,w)}>{inFile?'Options':count?'Resolve':'Review'}</Button>
  </Bar>
}
