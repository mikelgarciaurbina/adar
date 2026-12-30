import { useState } from 'react'
import { View } from 'react-native'
import { Check, CircleCheck, CircleDashed, CircleHelp, Square, X } from '../components/icons'
import { cleanupBase, cleanupPlan, defaultSelection, LONG_LIVED, type CleanupItem } from '@adar/core/cleanup'
import type { Project, Workspace } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { Banner, Button, Dock, Hint, Label, Row, Scroll, Section, Title, Toggle, fill, inset } from '../components/ui'
import { choose, confirm } from '../components/dialogs'
import { currentSession, notify, permitted, useLink, useOnline, useRead } from '../connection/session'
import { canRestore, clearCleanup, executeCleanup, pairedRemotes, retryRemoval, reviewCleanup, useCleanups,
  type CleanupBatch, type CleanupRow, type Removal } from '../connection/cleanup'
import { show } from '../stores/navigation'
import { useTheme } from '../theme'
import { finder, git, join, short, Wait } from './git'
import { projectLabel } from './projects'

const losing=(n:number)=>'Loses '+pluralize(n,'commit')
const lost=(r:Removal)=>r.loses?losing(r.loses):''
const liveSession=()=>currentSession(useLink.getState().data?.deviceId??'')
const describe=(r:Removal)=>join(r.label,short(r.sha),lost(r))

function Results({p,batch}:{p:Project;batch:CleanupBatch}) {
  const {rows,review,busy}=batch
  const t=useTheme()
  const online=useOnline()
  const done=rows.filter(r=>r.state==='deleted' || r.state==='restored')
  const failed=rows.filter(r=>r.state==='failed')
  const skipped=rows.filter(r=>r.state==='skipped')
  const writable=(r:CleanupRow)=>permitted(p,r.item.scope==='local'?'git':'publish')
  const remaining=skipped.filter(r=>!r.restoring && writable(r))
  const pending=rows.filter(r=>!done.includes(r) && !failed.includes(r) && !skipped.includes(r))
  const unresolved=pending.some(writable)
  const title=busy?'Cleaning up branches…':pending.length?'Some results still need checking':
    !failed.length&&!skipped.length?'Cleanup finished':done.length?'Cleanup partly finished':'Review the cleanup'
  async function leave() {
    const current=useCleanups.getState().byProject.get(p.id)
    if (!current || current.busy || current.id!==batch.id) return
    const undo=current.rows.filter(r=>canRestore(r))
    if ((undo.length || pending.length) && !await confirm('Back to the list',
      [undo.length && 'You will no longer be able to restore '+(undo.length===1?'this local branch':'these local branches')+'.',
        ...undo.map(r=>describe(r.item)),pending.length && 'Pending results stay in Operations while you keep access.'].filter(Boolean).join('\n'),
      'Close results')) return
    if (useCleanups.getState().byProject.get(p.id)?.id===batch.id) clearCleanup(p.id)
  }
  async function resume() {
    const live=liveSession()
    const targets=remaining.map(r=>describe(r.item))
    if (!await confirm('Continue the cleanup',[projectLabel(p),'Base · '+review.base,
      remaining.some(r=>r.item.scope==='remote') && review.remote+' · '+review.destination,...targets].filter(Boolean).join('\n'),
      'Delete pending',true)) return
    if (live() && useCleanups.getState().byProject.get(p.id)?.id===batch.id)
      await executeCleanup(p.id,{resume:remaining.map(r=>r.item.key)})
  }
  async function repeat(row:CleanupRow) {
    const {item}=row
    const live=liveSession()
    const restore=canRestore(row)
    const target=item.scope==='remote'?'\n'+review.remote+' · '+review.destination:''
    const note=projectLabel(p)+'\n'+(restore ? item.name+' · '+short(item.sha)+'\nThe local branch will be created again at this commit. The remote copy does not change. Tracking is set up separately.' :
      describe(item)+target+'\nThe base and the protections will be checked before deleting only this branch.')
    if (!await confirm(restore?'Restore local branch':'Retry this branch only',note,restore?'Restore':'Delete branch',!restore)) return
    if (!live() || useCleanups.getState().byProject.get(p.id)?.id!==batch.id) {
      notify('The connection or the result changed. Review the branch again.')
      return
    }
    await executeCleanup(p.id,restore?{restore:item.key}:{retry:item.key})
  }
  function entry(r:CleanupRow) {
    const {item,state}=r
    const restore=canRestore(r)
    const retry=retryRemoval(r)
    const ok=state==='deleted' || state==='restored'
    const remote=item.scope==='local' && rows.find(other=>other.item.scope==='remote' && other.item.name===item.name)
    const hint=state==='deleted' ? item.scope==='remote'?'Deleted on '+review.remote:'Deleted locally':
      state==='restored'?'Restored locally':state==='waiting'?'Waiting':state==='checking'?'Checking…':
      state==='running'?r.restoring?'Restoring…':'Deleting…':state==='unknown'?r.restoring?'Restore pending':'Deletion pending':
      state==='failed' && r.restoring?'Could not restore':''
    const copy=remote && (remote.state==='deleted'?'Also deleted on '+review.remote:
      (remote.state==='failed'||remote.state==='skipped') && 'Not deleted on '+review.remote)
    return <Row key={item.key} icon={ok?CircleCheck:state==='unknown'?CircleHelp:failed.includes(r)?X:CircleDashed}
      color={ok?t.good:state==='failed'?t.bad:t.mid} title={item.label} mono
      note={[join(hint,short(item.sha)),copy,r.note,r.reviewAgain && 'Work out the list again before continuing.',
        !writable(r) && !ok && 'Needs permission from the Mac to continue.'].filter(Boolean).join('\n')}
      end={restore || retry?<Button small disabled={busy || !online || !writable(r) || !!pending.length} onPress={()=>repeat(r)}
        label={(restore?'Restore local ':'Retry ')+item.label}>{restore?'Restore local':'Retry'}</Button>:
        state==='unknown'?<Button small disabled={!writable(r)} onPress={()=>show({kind:'activityResult',receipt:r.receipt})}>Check</Button>:undefined}/>
  }
  return <>
    <Title title={title} subtitle={projectLabel(p)}/>
    <Scroll>
      {!!pending.length && <><Section title={busy?'In progress':'Unconfirmed'}/>{pending.map(entry)}</>}
      {!!done.length && <><Section title="Done"/>{done.map(entry)}</>}
      {!!failed.length && <><Section title="Failed"/>{failed.map(entry)}</>}
      {!!skipped.length && <><Section title="Not attempted"/>{skipped.map(entry)}</>}
      {remaining.length>1 && <Button disabled={busy || !online || !!pending.length} onPress={resume}>Continue with {remaining.length} left</Button>}
      <Hint style={[inset,{paddingVertical:16}]}>“Restore local” creates the branch again at the same commit, without setting up tracking. It is available while you keep these results in this session.</Hint>
    </Scroll>
    <Dock><Button style={fill} disabled={busy || unresolved} onPress={leave}>Back to the list</Button></Dock>
  </>
}

export function Cleanup({p,w}:{p:Project;w:Workspace}) {
  const batch=useCleanups(s=>s.byProject.get(p.id))
  return batch?<Results p={p} batch={batch}/>:<Selection key={p.id} p={p} w={w}/>
}
function Selection({p,w}:{p:Project;w:Workspace}) {
  const pulls = useRead(p.id,{kind:'pulls'})
  const [picked,setBase] = useState('')
  const [location,setRemote] = useState<string>()
  const base = picked || cleanupBase(w.refs,pulls.data ?? null,w.refs.branches.find(b=>LONG_LIVED.includes(b.name)))
  const remote = location ?? pulls.data?.remote ?? w.remotes.find(r=>r.name==='origin')?.name ?? w.remotes[0]?.name
  const q = useRead(p.id,{kind:'cleanup',base,remote:remote || null},!!base)
  const online = useOnline()
  const plan = q.data && cleanupPlan(q.data,pulls.data ?? null,{mine:w.keptBranches,protected:q.data.protected ?? []})
  const [active,select] = useState<Set<string>>()
  const t = useTheme()
  const items = plan ? [...plan.inBase,...plan.gone,...plan.remote] : []
  const selected = active ?? (plan ? defaultSelection(plan) : new Set<string>())
  const local=(r:CleanupItem)=>!r.isHead && permitted(p,'git') && w.state==='none'
  const deleting=new Set(items.filter(r=>r.scope==='local' && local(r) && selected.has(r.key)).map(r=>r.name))
  const source=w.remotes.find(r=>r.name===remote)
  function blocked(r:CleanupItem) {
    if (w.state!=='none') return 'Finish the operation in progress in Changes.'
    if (r.isHead) return 'Switch to another branch before deleting it'
    if (r.scope==='local') return
    if (!source?.sameDestination) return 'Check the push address on the Mac.'
    const used=w.refs.branches.find(b=>b.upstream===r.label && !deleting.has(b.name))
    if (used) return 'Used by the local branch '+used.name
  }
  const allowed = (r:CleanupItem) => !blocked(r) && permitted(p,r.scope==='local'?'git':'publish')
  const chosen = items.filter(r=>allowed(r) && selected.has(r.key))
  const remotes = chosen.filter(r=>r.scope==='remote')
  const count = chosen.length
  const pair=pairedRemotes(items,new Set(chosen.map(r=>r.key)),w).filter(allowed)
  const review=q.data && reviewCleanup(w,q.data,pulls.data??null)
  async function apply() {
    if (!review?.tips || !count || useCleanups.getState().byProject.has(p.id)) return
    const live=liveSession()
    const loss=chosen.reduce((total,row)=>total+row.loses,0)
    const details=chosen.map(describe)
    if (!await confirm('Delete '+pluralize(count,'branch','branches'),[projectLabel(p),
      ...(loss?[losing(loss)+' that no other branch has.']:[]),
      'Base · '+base,[count>remotes.length && (count-remotes.length)+' local',remotes.length && remotes.length+' remote'].filter(Boolean).join(', '),
      ...(remotes.length?[remote+' · '+review.destination]:[]),'',...details].join('\n'),'Delete selection',true)) return
    if (!live()) { notify('The connection changed. Check the branches before deleting.');return }
    await executeCleanup(p.id,{review,selected:chosen})
  }
  async function filters() {
    const value = await choose('Cleanup options',[
      {label:'Change base branch',value:'base',note:base},
      {label:'Choose remote',value:'remote',note:remote || 'Local only'},
      {label:'Fetch and prune stale references',value:'fetch',disabled:!remote || !permitted(p,'git')}
    ])
    if (value==='base') {
      const next = await choose('Base branch',w.refs.branches.map(r=>({value:r.name,label:r.name,checked:r.name===base})),undefined,finder(w.refs.branches,'Find a branch'))
      if (next && next!==base) { setBase(next);select(undefined) }
    }
    if (value==='remote') {
      const next = await choose('Remote',[...w.remotes.map(r=>({value:r.name,label:r.name,note:r.pushUrl})),{value:'',label:'Local only'}])
      if (next!==null && next!==(remote??'')) { setRemote(next);select(undefined) }
    }
    if (value==='fetch' && remote && (await git(p,w,{kind:'fetch',remote,prune:true})).status==='done') select(undefined)
  }
  function section(title:string,list:CleanupItem[]) {
    if (!list.length) return null
    const total=list.filter(r=>chosen.includes(r)).length
    return <>
      <Section title={title} end={<Hint>{total+' selected'}</Hint>} />
      {list.map(r=>{
        const on=chosen.includes(r)
        const note=join(blocked(r),r.reason.kind==='pull' && ('Merged in '+r.reason.ref),
          r.reason.kind==='gone' && ('Gone: '+r.reason.upstream),r.environment && 'Looks like an environment. Not selected on its own.',
          lost(r),short(r.sha))
        return <Row key={r.key} icon={on?Check:Square} color={on?t.accent:t.mid} title={r.label} mono
          label={join(r.label,note)} checked={on} disabled={!allowed(r)} end={false} note={note}
          onPress={() => {
            const next=new Set(selected)
            if (on) {
              next.delete(r.key)
              if (r.scope==='local') {
                next.delete('remote:'+r.name)
                const upstream=w.refs.branches.find(b=>b.name===r.name)?.upstream
                if (upstream) for (const other of plan?.remote??[]) if (other.label===upstream) next.delete(other.key)
              }
            } else next.add(r.key)
            select(next)
          }} />
      })}
    </>
  }
  return <>
    <Title title="Clean up branches" subtitle={projectLabel(p)+' · Base '+base} end={<Button small onPress={filters}>Options</Button>} />
    {!plan ? <Wait query={q}/> : <Scroll>
      {pulls.isError && <Banner title="Could not check the pull requests. Retry" onPress={()=>pulls.refetch()}/>}
      {q.data?.protected===null && <Banner title="The service has not confirmed the protections. Review the branches before deleting." />}
      {!review?.tips && <Banner title="The base is not available. Choose another one in Options." />}
      {section('Already in '+base,plan.inBase.filter(r=>!r.environment))}
      {section('Their remote branch is gone',plan.gone.filter(r=>!r.environment))}
      {section('Environments',items.filter(r=>r.environment && r.scope==='local'))}
      {!!pair.length && <View style={[inset,{marginVertical:8}]}><View style={{backgroundColor:t.panel,borderRadius:12}}>
        <Toggle title={'Also delete on '+remote} value={pair.every(r=>selected.has(r.key))}
          note={pluralize(pair.length,'remote copy','remote copies')+' at the same commit'}
          change={checked=>{
            const next=new Set(selected)
            for (const r of pair) if (checked) next.add(r.key);else next.delete(r.key)
            select(next)
          }}/>
      </View></View>}
      {section('On '+remote,plan.remote)}
      {!items.length && <Hint style={[inset,{paddingVertical:16}]}>There are no branches to clean up.</Hint>}
      <Section title="Never cleaned up" />
      <Hint style={inset}>{[base,...plan.kept.everywhere,...plan.kept.protected,...plan.kept.mine,...plan.inWorktrees].join(', ')}</Hint>
    </Scroll>}
    <Dock><Button style={fill} variant="danger" onPress={apply} disabled={!online || !count || !review?.tips || pulls.isPending || pulls.isError}>
      {count ? 'Delete '+pluralize(count,'branch','branches')+(remotes.length?' · '+remotes.length+' on '+remote:''):'Choose branches to delete'}
    </Button></Dock>
  </>
}
