import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { ArrowDownUp, ChevronRight, Copy, Ellipsis, GitFork, GitPullRequest } from '../components/icons'
import type { Data, Project, Workspace } from '@adar/mobile-protocol'
import { Button, Card, Dock, Dot, Hint, IconButton, Label, Row, Section, Tap, Title, age, fill, inset, row } from '../components/ui'
import { pluralize } from '@adar/core/plural'
import { LongList, type Piece } from '../components/sourceList'
import { usePanel } from '../components/panels'
import { hue, touch, useTheme } from '../theme'
import { night } from '../theme/palette'
import { permitted, useRead } from '../connection/session'
import { pop, show } from '../stores/navigation'
import { projectLabel } from './projects'
import { codeOf, keyForPull, linksForCommit, statusNames } from './reviewModel'
import { chooseCommit, commitMenu } from './commitActions'
import { refMenu, stashMenu } from './refActions'
import { RefPill, filterGraph } from './graph'
import { referenceDescription, tips } from './graphModel'
import { useHistory } from './history'
import { CommitRow, Stats, Wait, commitCount, copy, diffRows, newBranch, openCommit, short, useWorkspace } from './git'
import { LOCALE } from '../components/dates'

export function CommitDetail({p,sha,stash,embedded,selected}:{p:Project;sha:string;stash?:number;embedded?:boolean;selected?:string}) {
  const q = useRead(p.id,stash!=null ? {kind:'stash',sha,index:stash} : {kind:'details',sha})
  const w = useWorkspace(p)
  if (!w.data) return <Wait title={short(sha)} query={w} />
  if (!q.data) return <Wait title={short(sha)} query={q} />
  return <Details p={p} w={w.data} data={q.data} stash={stash} embedded={embedded} selected={selected} />
}
function Parent({p,sha,index}:{p:Project;sha:string;index:number}) {
  const q = useRead(p.id,{kind:'log',search:{mode:'sha',text:sha},skip:0,limit:1})
  const t = useTheme()
  const title=q.data?.commits[0]?.subject ?? short(sha)
  const relation=index===0?'First parent':index===1?'Second parent':'Parent '+(index+1)
  return <Row title={title} label={relation+' · '+title+' · '+short(sha)}
    end={<View style={row}><Hint mono>{short(sha)}</Hint><ChevronRight size={17} color={t.dim} /></View>}
    onPress={() => openCommit(p,sha)} />
}
function Details({p,w,data,stash,embedded,selected}:{p:Project;w:Workspace;data:Data['details'];stash?:number;embedded?:boolean;selected?:string}) {
  // Observe the inbox cache for this exact project, including worktrees,
  // without requesting another provider refresh on every graph selection.
  const repo = useRead(p.id,{kind:'pulls'},false).data
  const {commit:c,files} = data
  const sha=c.sha
  const t = useTheme()
  const { width,scale } = usePanel()
  const [detail,expand] = useState(false)
  const refs = useMemo(()=>tips(w).get(sha) ?? [],[w,sha])
  const s = stash!=null ? w.refs.stashes.find(s=>s.sha===sha) : undefined
  const canWrite = permitted(p,'git')
  const date = new Date(c.authorDate*1000)
  const rows = diffRows({p,files,selected,target:f=>stash!=null ? {kind:'stash',index:stash,sha,path:f.path} :
    {kind:'commit',sha,path:f.path,oldPath:f.oldPath}})
  return <>
    <Title title={s?.ref ?? short(sha)} subtitle={embedded ? undefined:projectLabel(p)} back={embedded?false:pop} end={
      <View style={[row,{gap:0}]}>
        <IconButton label="Copy full SHA" icon={Copy} onPress={() => copy(sha)} />
        <IconButton label="Commit actions" icon={Ellipsis} onPress={() => s ? stashMenu(p,w,s):commitMenu(p,w,c)} />
      </View>} />
    <LongList id={p.id+sha} rows={rows} header={<>
      <View style={[inset,{paddingTop:14,gap:12}]}>
        {!!refs.length && <View style={[row,{flexWrap:'wrap',gap:6}]}>
          {refs.map((r,i)=><Tap key={r.fullName || r.name+i} style={{maxWidth:'100%'}} hitSlop={10} label={referenceDescription([r])} onPress={() => refMenu(p,w,r,filterGraph)}>
            <RefPill r={r} solid={r.isHead ? hue(night,p.color) : undefined} />
          </Tap>)}
        </View>}
        <Label strong size={19} selectable>{c.subject}</Label>
        {!!c.body.trim() && <Label size={15} color={t.mid} selectable>{c.body.trim()}</Label>}
        <Tap style={[row,{minHeight:touch}]} expanded={detail} onPress={() => expand(!detail)}>
          <View style={{width:32,height:32,borderRadius:16,backgroundColor:t.good+'20',alignItems:'center',justifyContent:'center'}}>
            <Label color={t.good} size={12} medium>{c.authorName.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase()}</Label>
          </View>
          <Label size={14} lines={1} style={fill}>{c.authorName}</Label>
          <Hint>{age(c.authorDate)}</Hint>
        </Tap>
        {detail && <View style={{gap:6}}>
          <Hint selectable>{c.authorEmail+'\n'+date.toLocaleString(LOCALE)}</Hint>
          <Hint selectable>{'Committed by '+c.committerName+' · '+c.committerEmail+'\n'+new Date(c.committerDate*1000).toLocaleString(LOCALE)}</Hint>
          <Hint mono selectable>{sha}</Hint>
        </View>}
      </View>
      {repo && stash==null && linksForCommit(repo,sha).map(pr=>
        <Row key={pr.number} icon={GitPullRequest} title={codeOf(repo,pr.number)+' · '+pr.title}
          note={statusNames[pr.state]+' · '+pr.headRef+' → '+pr.baseRef} lines={2}
          label={'Open review '+codeOf(repo,pr.number)+' · '+pr.title}
          onPress={()=>show({kind:'review',number:pr.number,scope:keyForPull(p,repo,pr.number)},p.id)}/>)}
      {!!c.parents.length && <>
        <Section title={c.parents.length===1?'Parent':c.parents.length+' parents'} />
        {c.parents.map((parent,index)=><Parent key={parent} p={p} sha={parent} index={index} />)}
      </>}
      <Section title={pluralize(files.length,'file')} end={<Stats file={data} />} />
    </>}/>
    {s ? <Dock><Button style={fill} onPress={() => stashMenu(p,w,s)}>Stash actions</Button></Dock> : stash==null && <Dock style={{flexDirection:width/scale<340?'column':'row'}}>
      <Button style={{flexGrow:1,alignSelf:'stretch'}} onPress={() => show({kind:'compare',from:sha,to:w.head.sha??sha},p.id)}>Compare with…</Button>
      {canWrite && <Button style={{flexGrow:1,alignSelf:'stretch'}} onPress={() => newBranch(p,w,sha)}>Create branch here</Button>}
    </Dock>}
  </>
}

export function Compare({p,from,to}:{p:Project;from:string;to?:string}) {
  const q = useWorkspace(p)
  if (!q.data) return <Wait title="Compare" query={q} />
  return <Range p={p} w={q.data} from={from} initial={to ?? q.data.head.sha ?? from} />
}
function Range({p,w,from,initial}:{p:Project;w:Workspace;from:string;initial:string}) {
  const [to] = useState(initial)
  const refs = useMemo(()=>tips(w),[w])
  const files = useRead(p.id,{kind:'compare',from,to})
  const log = useHistory(p.id,{range:{from,to}},true,60)
  const list = log.data?.pages.flatMap(page=>page.commits)
  const update = (a:string,b:string) => show({kind:'compare',from:a,to:b},p.id,undefined,true)
  const select = async (side:'From'|'To') => {
    const sha = await chooseCommit(p,w,side)
    if (sha) update(side==='From'?sha:from,side==='To'?sha:to)
  }
  function name(sha:string) { return sha===w.head.sha?'HEAD':refs.get(sha)?.[0]?.name ?? short(sha) }
  const lines = files.data?.reduce((s,f)=>({additions:s.additions+(f.additions??0),deletions:s.deletions+(f.deletions??0)}),{additions:0,deletions:0})
  const rows:Piece[] = []
  if (list) rows.push({key:'commits',view:()=><Section title={commitCount(list.length,log.hasNextPage)} />},
    ...list.map(c=>({key:c.sha,view:()=><CommitRow p={p} commit={c} note={c.authorName} />})))
  if (list && log.hasNextPage) rows.push({key:'more',view:()=><Button variant="link" busy={log.isFetching} onPress={()=>log.fetchNextPage()}>View more</Button>})
  if (files.data) rows.push({key:'files',view:()=><>
    <Section title={pluralize(files.data.length,'file')} end={lines && <Stats file={lines} />} />
    {!files.data.length && <Hint style={inset}>Both versions have the same files.</Hint>}
  </>},...diffRows({p,files:files.data,target:f=>({kind:'compare',from,to,path:f.path,oldPath:f.oldPath})}))
  else rows.push({key:'wait',view:()=><Wait query={files} />})
  return <>
    <Title title="Compare" subtitle={projectLabel(p)} />
    <LongList id={from+'-'+to} rows={rows} header={<>
      <Card style={{margin:16}}>
        <Row title={name(from)} note={'From · '+short(from)} onPress={()=>select('From')} icon={GitFork} />
        <Row title={name(to)} note={'To · '+short(to)} onPress={()=>select('To')} icon={GitFork} />
      </Card>
      <View style={[row,inset]}>
        <Label style={fill} size={14}>{'What '+name(to)+' has and '+name(from)+' does not.'}</Label>
        <Button small icon={ArrowDownUp} onPress={()=>update(to,from)}>Swap</Button>
      </View>
      {!list && <Wait query={log} />}
    </>}/>
  </>
}
