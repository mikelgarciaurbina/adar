import { useEffect, useMemo, useState } from 'react'
import { FlatList, View } from 'react-native'
import { ChevronDown, ChevronUp, GitCommitHorizontal, RotateCcw } from '../components/icons'
import type { Data, Project, Workspace } from '@adar/mobile-protocol'
import type { RebaseAction } from '@adar/core'
import { pluralize } from '@adar/core/plural'
import {
  REBASE_ACTIONS, buildTodo, computeGroups, fullMessage, groupMessage, initialEntries, moveEntry, resultCount,
  setAction, setGroupMessage, setMessage, validateRebase, type RebaseEntry
} from '@adar/core/rebase'
import { AccessNote, Banner, Button, Card, Dock, Empty, Hint, IconButton, Label, Row, Scroll, Section, Tap, TextBox, Title, fill, inset, row } from '../components/ui'
import { ask, choose, confirm } from '../components/dialogs'
import { permitted, useOnline, useRead } from '../connection/session'
import { here, pop, put, selectProject, show, useNavigation } from '../stores/navigation'
import { clearSubmitted, useText } from '../stores/buffers'
import { useTheme } from '../theme'
import { Wait, currentBranch, git, join, locate, openCommit, short, useWorkspace } from './git'
import { projectLabel } from './projects'
import { rewriteScope } from './commitModel'

const actions:Record<RebaseAction,string> = {
  pick:'Keep the commit',reword:'Change the message',edit:'Pause to edit',
  squash:'Meld into the previous one, combining messages',fixup:'Meld into the previous one, without this message',drop:'Drop the commit'
}
export function Rebase({p,base,interactive}:{p:Project;base:string;interactive:boolean}) {
  const w = useWorkspace(p)
  const q = useRead(p.id,{kind:'todo',base})
  if (!w.data || !q.data) return <Wait title="Rebase" query={!w.data?w:q} />
  return <Plan key={p.id+base+interactive} p={p} base={base} interactive={interactive} w={w.data} data={q.data} />
}
function Plan({p,w,base,data,interactive}:{p:Project;w:Workspace;base:string;data:Data['todo'];interactive:boolean}) {
  const t = useTheme()
  const key = p.id+'/plan/'+data.version
  const allowed=permitted(p,'git')
  const selected = useNavigation(s=>interactive && allowed?s.plans[key]:undefined)
  const entries = useMemo(()=>selected ?? initialEntries(data.commits),[selected,data])
  const groups = computeGroups(entries)
  const [stamp,reviewed] = useState(w.stamp+data.version)
  const [working,busy] = useState(false)
  const online=useOnline()
  const count = resultCount(entries)
  const issue = interactive && validateRebase(entries)[0]
  const message = issue && (issue.index==null?'Keep at least one commit.':
    issue.message.includes('message')?'The message cannot be empty.':'The oldest commit has no earlier one to meld into.')
  const baseName = w.refs.branches.find(b=>b.sha===base)?.name ?? w.refs.remotes.find(r=>r.sha===base)?.name ?? short(base)
  const upstream = currentBranch(w)?.upstream
  const flatten = data.merges>0 ? 'This flattens '+pluralize(data.merges,'merge')+'. Changes made while merging can be lost.' : ''
  const warn = upstream ? 'If commits pushed to '+upstream+' are rewritten, you will have to review a push with lease.' : ''
  const mismatch = data.head.sha!==w.head.sha || data.head.branch!==w.head.branch
  const stale = mismatch || w.stamp+data.version!==stamp
  const blocked = working || stale || !online || !!issue || w.state!=='none' || !allowed || (interactive && (entries.length>1000 || !entries.length))
  const update = (items:RebaseEntry[])=>{ if (allowed && !working && interactive) put('plans',key,items) }
  const title = interactive?'Interactive rebase':'Rebase'
  async function edit(i:number) {
    const current = entries[i]
    const action = await choose<RebaseAction>(current.commit.subject,REBASE_ACTIONS.map(({action})=>({
      value:action,label:action,note:actions[action],checked:current.action===action,danger:action==='drop'
    })),short(current.commit.sha))
    if (!action) return
    let next = setAction(entries,i,action)
    if (action==='reword') {
      const value = await ask('New message','Message',next[i].message ?? fullMessage(current.commit),{multiline:true})
      if (!value) return
      next=setMessage(next,i,value)
    }
    if (action==='squash') {
      const groups=computeGroups(next)
      const group=groups.groups[groups.groupOf[i]]
      if (group) {
        const value=await ask('Combined message','Message',groupMessage(next,group),{multiline:true})
        if (!value) return
        next=setGroupMessage(next,group,value)
      }
    }
    update(next)
  }
  async function apply() {
    if (blocked) return
    const todo=buildTodo(entries)
    const list=todo.map(r=>join(short(r.sha),interactive && r.action,(r.message || r.subject).split('\n')[0]))
    const note=[projectLabel(p),'Base · '+baseName+' · '+short(base),flatten,warn,
      'Order they are applied in, from oldest to newest',...list].filter(Boolean).join('\n')
    if (!await confirm(title,note,'Rebase',!!flatten || !!upstream || count<entries.length)) return
    busy(true)
    try {
      const result = await git(p,w,interactive?{kind:'interactive',base,plan:data.version,flatten:!!data.merges,
        todo:todo.map(({action,sha,message})=>({action,sha,message}))}:{kind:'rebase',onto:base,plan:data.version})
      if (interactive) put('plans',key,undefined)
      if (!result.conflicts?.length && result.status==='done') selectProject(p.id,'graph')
    } finally {busy(false)}
  }
  return <>
    <Title title={title} subtitle={projectLabel(p)} end={interactive &&
      <IconButton label="Reset the plan" icon={RotateCcw} onPress={()=>put('plans',key,undefined)} disabled={!selected || working} />} />
    {!allowed && <AccessNote grant="git"/>}
    {stale && <Banner title="The state on the Mac changed. Review the plan again."><Button small disabled={mismatch} onPress={()=>reviewed(w.stamp+data.version)}>Reviewed</Button></Banner>}
    <FlatList style={fill} data={[...entries].reverse()} keyExtractor={e=>e.commit.sha}
      ListHeaderComponent={<View style={[inset,{paddingVertical:14,gap:12}]}>
        <Label color={t.mid} size={15}>{pluralize(entries.length,'commit')+' onto '+baseName+' · '+short(base)+'. The first one is the newest.'}</Label>
        {!interactive && <Button disabled={!allowed} onPress={()=>show({kind:'rebase',base,interactive:true},p.id,undefined,true)}>Edit the plan</Button>}
        {!!flatten && <Banner title={flatten} />}
        {interactive && entries.length>1000 && <Banner title="Choose a shorter range for the interactive rebase (1,000 commits at most)." />}
      </View>}
      renderItem={({item:e,index})=>{
        const i=entries.length-1-index
        const target=groups.targetOf[i]
        return <View style={[inset,row,{gap:0,borderBottomWidth:1,borderColor:t.line,paddingVertical:8}]}>
          <View style={[fill,{gap:6}]}>
            <Tap onPress={()=>openCommit(p,e.commit.sha)}>
              <Label size={15} lines={2} style={{textDecorationLine:e.action==='drop'?'line-through':'none'}}>
                {e.action==='reword'?e.message?.split('\n')[0]:e.commit.subject}
              </Label>
            </Tap>
            <View style={row}>
              {interactive && <Button small label={'Action for '+short(e.commit.sha)+' · '+actions[e.action]} disabled={!allowed || working} icon={ChevronDown} variant={e.action==='drop'?'danger':'normal'} onPress={()=>edit(i)}>{e.action}</Button>}
              <Hint style={fill} mono size={12}>{join(short(e.commit.sha),target!=null && '↓ into '+short(entries[target].commit.sha))}</Hint>
            </View>
          </View>
          {interactive && <>
            <IconButton label={'Move up '+short(e.commit.sha)} icon={ChevronUp} disabled={!allowed || working || !index} onPress={()=>update(moveEntry(entries,i,i+1))} />
            <IconButton label={'Move down '+short(e.commit.sha)} icon={ChevronDown} disabled={!allowed || working || !i} onPress={()=>update(moveEntry(entries,i,i-1))} />
          </>}
        </View>
      }}
      ListFooterComponent={<Card style={{margin:16,padding:14,gap:9}}>
        <Label medium>{count?'Leaves '+pluralize(count,'commit'):entries.length?'No commits will be kept':'There are no commits of your own to reorder'}</Label>
        {!!message && <Label size={14} color={t.bad}>{message}</Label>}
        {!!warn && <Hint color={t.warn}>{warn}</Hint>}
        {groups.groups.filter(g=>g.squashMembers.length).map(g=><Hint key={g.head}>{groupMessage(entries,g)}</Hint>)}
      </Card>} />
    <Dock>
      <Button style={fill} onPress={pop}>Cancel</Button>
      <Button style={fill} variant="main" busy={working} disabled={blocked} onPress={apply}>Rebase</Button>
    </Dock>
  </>
}

export function Reword({p,sha}:{p:Project;sha:string}) {
  const w = useWorkspace(p)
  const [stamp,reviewed]=useState(w.data?.remoteStamp)
  const q = useRead(p.id,{kind:'reword',sha,history:w.data?.history},!!w.data)
  const current=w.data?.remoteStamp
  useEffect(()=>{ if (stamp===undefined && current) reviewed(current) },[stamp,current])
  if (!w.data || !q.data) return <Wait title="Edit message" query={!w.data?w:q} />
  const stale=w.isError || q.isError || (stamp!==undefined && stamp!==current) || q.data.branch!==w.data.head.branch
  return <Message p={p} w={w.data} data={q.data} sha={sha} stale={stale} refreshing={q.isFetching || w.isFetching}
    review={()=>w.isError?w.refetch():q.isError?q.refetch():reviewed(current)}/>
}
function Message({p,w,sha,data,stale,refreshing,review}:{p:Project;w:Workspace;sha:string;data:Data['reword'];stale:boolean;refreshing:boolean;review:()=>unknown}) {
  const key=p.id+'/reword/'+sha
  const [value,set] = useText(key)
  const text = value.startsWith('\n')?value.slice(1):data.message
  const [busy,work]=useState(false)
  const online=useOnline()
  const t=useTheme()
  const allowed=permitted(p,'git')
  const scope=rewriteScope(data)
  const summary=join(data.branch??'HEAD',short(sha),scope.changes)
  async function save(){
    if (!allowed || busy || !online || stale || refreshing) return
    const page=here()
    const note=[projectLabel(p),summary,scope.published,scope.kept,text].filter(Boolean).join('\n')
    if (!await confirm('Rewrite history',note,'Change message',true) || page!==here()) return
    work(true)
    try {
      const result=await git(p,w,{kind:'reword',sha,message:text.trim()})
      if (result.status==='done') clearSubmitted({[key]:value})
      if (result.sha && page===here()) locate(p,result.sha)
    } finally {work(false)}
  }
  return <>
    <Title title="Edit message" subtitle={projectLabel(p)} />
    {!allowed && <AccessNote grant="git"/>}
    {!data.editable?<Empty title="This commit cannot be edited" note={data.reason ?? 'Check the active branch on the Mac.'} />:<>
      <Scroll style={[inset,{paddingVertical:16,gap:12}]}>
        <Hint>{summary}</Hint>
        <TextBox editable={allowed && !busy} multiline accessibilityLabel="Full message" value={text} onChangeText={v=>set('\n'+v)} style={{minHeight:170}} />
        {stale && <Banner title="Review the branch and the commits affected again." action={<Button small onPress={review}>Reviewed</Button>}/>}
        {!!scope.published && <Banner title={scope.published} />}
        {!!scope.kept && <Hint>{scope.kept}</Hint>}
        <Label color={t.mid} size={14}>The content of each commit is kept.</Label>
      </Scroll>
      <Dock><Button style={fill} onPress={save} variant="main" busy={busy} disabled={stale || refreshing || !online || !allowed || !text.trim() ||
        text.trim()===data.message.trim() || w.state!=='none'}>Change message</Button></Dock>
    </>}
  </>
}
