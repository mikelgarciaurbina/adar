import { useState } from 'react'
import { FlatList, View } from 'react-native'
import { CircleCheck, Cloud, Download, Ellipsis, Folder, Plus, Tag } from '../components/icons'
import { mobileRemoteName, overlapsRemote, remoteCaseClash } from '@adar/core/references'
import { remoteAddress, type Data, type Project, type Workspace } from '@adar/mobile-protocol'
import { Banner, Bar, Button, Empty, Find, Hint, IconButton, Row, Section, Title, inset, row } from '../components/ui'
import { ask, choose } from '../components/dialogs'
import { moduleFailures, unsettled } from '../connection/receipts'
import { StopButton } from './progress'
import { permitted, useLink, useOnline, useRead } from '../connection/session'
import { show } from '../stores/navigation'
import { useTheme } from '../theme'
import { Wait, askName, confirmGit, join, newTag, short, type Ref } from './git'
import { projectLabel } from './projects'
import { refMenu } from './refActions'
import { filterGraph } from './graph'

type Remote=Workspace['remotes'][number]
function remoteOptions(w:Workspace,previous?:string) {
  return {mono:true,validate:(text:string)=>{
    const value=text.trim()
    if (!mobileRemoteName(value)) return 'Use letters, digits, hyphens and dots, or slashes between names.'
    if (previous && remoteCaseClash(previous,value)) return 'To change only upper or lower case, check the references on the Mac.'
    if (w.remotes.some(r=>r.name!==previous && overlapsRemote(value,r.name))) return 'There is already a remote with this name or prefix.'
  }}
}
async function editRemote(p:Project,w:Workspace,r?:Remote) {
  const name = r?.name ?? await askName('Add remote','Name','',remoteOptions(w))
  if (!name) return
  const url = (await ask(r?'Edit the URL of '+name:'URL of the remote','https:// or git@…',r && !r.fetchUrl.startsWith('Local destination') ? r.fetchUrl : '',{
    mono:true,note:'Use HTTPS or SSH. Credentials and access are managed on the Mac.',confirm:'Review',
    validate:value=>remoteAddress.safeParse(value.trim()).success ? undefined : 'Use HTTPS or SSH without credentials, parameters or local links.'
  }))?.trim()
  if (!url || !remoteAddress.safeParse(url).success) return
  await confirmGit(p,w,r?{kind:'setRemote',remote:name,url}:{kind:'addRemote',remote:name,url},
    r?'Change URL':'Add remote',name+'\n'+url,!!r)
}
async function actions(p:Project,w:Workspace,r:Remote) {
  const write = permitted(p,'git','publish')
  const remote = r.name
  const opt = await choose(remote,[
    {label:'Fetch',value:'fetch',disabled:!permitted(p,'git')},
    {label:'Edit URL',value:'url',disabled:!write},
    {label:'Rename',value:'rename',disabled:!write},
    {label:'Remove from this project',value:'remove',danger:true,disabled:!write}
  ],r.fetchUrl+(r.sameDestination===false?'\nPush → '+r.pushUrl:''))
  switch(opt) {
    case 'fetch': return confirmGit(p,w,{kind:'fetch',remote,prune:false},'Fetch',remote+' · '+r.fetchUrl)
    case 'url': return editRemote(p,w,r)
    case 'remove': return confirmGit(p,w,{kind:'removeRemote',remote},'Remove remote',remote+' · '+r.fetchUrl+'\nIts tracking references on the Mac will be removed.',true)
    case 'rename': {
      const name = await askName('Rename remote','Name',remote,remoteOptions(w,remote))
      if (name && name!==remote) return confirmGit(p,w,{kind:'renameRemote',remote,name},'Rename',remote+' → '+name)
    }
  }
}
async function submodules(p:Project,w:Workspace,path?:string) {
  const modules=w.refs.submodules.filter(m=>path===undefined || path===m.path)
  if (!modules.length) return
  const targets=modules.map(m=>m.path+' · '+m.url+
    (m.status==='modified'?'\nIt will change from '+short(m.sha)+' to the recorded commit.':'')).join('\n')
  const mode=await choose('Initialize and update',[
    {label:path?'This submodule only':'These submodules only',value:'one'},
    {label:'Nested submodules too',value:'recursive'}
  ],targets)
  if (!mode) return
  const recursive=mode==='recursive'
  return confirmGit(p,w,{kind:'submodules',path,recursive},path?'Update submodule':'Update submodules',
    targets+'\n\nGit will download the repositories set up and use the commit recorded for each one.'+
    (recursive?'\nNested ones are included.':''))
}

export function Remotes({p,w,mode}:{p:Project;w:Workspace;mode:'tags'|'remotes'|'modules'}) {
  const [name,set] = useState('')
  const [search,filter] = useState('')
  const t = useTheme()
  const check = useRead(p.id,{kind:'remoteRefs',remote:name},!!name && permitted(p,'git'))
  const origin = w.remotes.find(r=>r.name===name)
  const data = origin ? check.data : undefined
  const tags = new Map(data?.tags.map(r=>[r.name,r]))
  const items = new Map(w.refs.tags.map(r=>[r.name,{local:r,remote:tags.get(r.name)}]))
  const showTags:{local?:Ref;remote?:Data['remoteRefs']['tags'][number]}[] = Array.from(items.values())
  for(const entry of tags.values()) if (!items.has(entry.name)) showTags.push({remote:entry})
  const filtered = showTags.filter(x=>(x.local?.name ?? x.remote?.name ?? '').toLowerCase().includes(search.toLowerCase()))
  const jobs=useLink(s=>s.jobs).filter(j=>j.project===p.id && j.kind==='submodules')
  const lastUpdate=jobs[0]
  const failed=moduleFailures(jobs)
  const pending=jobs.find(unsettled)
  const online=useOnline()
  const canUpdate=permitted(p,'git','edit') && online && !pending && w.state==='none'
  const canGit = permitted(p,'git')
  const canPublish = permitted(p,'publish')
  const moduleStates = {initialized:'Up to date',uninitialized:'Not initialized',modified:'Another commit',conflict:'Conflict'}
  async function checkTags() {
    const remote = await choose('Look up tags',w.remotes.map(r=>({value:r.name,label:r.name,note:r.fetchUrl})))
    if (remote===name) return check.refetch()
    if (remote) set(remote)
  }
  async function open(local?:Ref,remote?:Data['remoteRefs']['tags'][number]) {
    if (!origin || !data) return local && refMenu(p,w,local,filterGraph)
    const tag = local?.name ?? remote!.name
    const differs = local && remote && local.sha!==remote.sha
    const choice = await choose(tag,[
      ...(local?[{label:'Actions for the local tag',value:'local'}]:[]),
      ...(differs?[{label:'Compare commits',value:'compare',note:'The remote object must be available on the Mac.'}]:[]),
      ...(local && !remote?[{label:'Push to '+name,value:'publish',disabled:!canPublish}]:[]),
      ...(remote?[{label:'Delete only on '+name,value:'delete',danger:true,disabled:!canPublish || !data.sameDestination}]:[])
    ],[local?'On the Mac · '+short(local.sha):'Not on the Mac',remote?name+' · '+short(remote.sha):'Not on '+name,
      data.sameDestination?origin.pushUrl:'The fetch and push addresses are different.'].join('\n'))
    if (choice==='local' && local) return refMenu(p,w,local,filterGraph)
    if (choice==='compare' && local && remote) return show({kind:'compare',from:local.sha,to:remote.sha},p.id)
    if (choice==='publish' && local) return confirmGit(p,w,{kind:'pushTag',remote:name,name:tag},'Push tag',join(tag,short(local.sha))+'\n→ '+name+' · '+origin.pushUrl)
    if (choice==='delete' && remote) return confirmGit(p,w,{kind:'deleteRemoteTag',name:tag,remote:name,expected:remote.object},'Delete remote tag',
      tag+' · '+remote.object+'\n'+name+' · '+origin.pushUrl+'\nThe local tag is kept.',true)
  }
  const controls = <>
    <Section title="Remotes" end={<IconButton icon={Plus} label="Add remote" disabled={!canGit || !canPublish} onPress={()=>editRemote(p,w)} />} />
    {!w.remotes.length && <Hint style={inset}>No remotes set up.</Hint>}
    {w.remotes.map(r=><Row key={r.name} icon={Cloud} mono title={r.name} note={r.caseConflict?'Upper and lower case clash · Check the names on the Mac':r.fetchUrl} disabled={r.caseConflict} onPress={()=>actions(p,w,r)} />)}
    {!!w.refs.submodules.length && <>
      <Section title="Submodules" end={<IconButton icon={Download} label="Update submodules" onPress={()=>submodules(p,w)} disabled={!canUpdate} />} />
      {pending && <Banner title={pending.result?.status==='unknown'?'Unconfirmed. Check the result':
        pending.stopping?'It will stop after the current folder.':'Updating on the Mac…'}
        onPress={()=>show({kind:'activityResult',receipt:pending.id})}/>}
      {pending?.result?.status==='running' && !pending.module && w.refs.submodules.length>1 &&
        <StopButton small job={pending} p={p}/>}
      {!pending && lastUpdate?.result?.status==='failed' && <Banner title={lastUpdate.result.message} color={t.warn}/>}
      {[...failed].map(([path,note])=><Banner key={path} title={'Check '+path+'\n'+note} color={t.warn}
        onPress={canUpdate && w.refs.submodules.some(m=>m.path===path)?()=>submodules(p,w,path):undefined}/>)}
      {w.refs.submodules.map(m=><Row key={m.path} icon={m.status==='initialized'?CircleCheck:Folder} mono title={m.path}
        color={m.status==='conflict'||failed.has(m.path)?t.bad:m.status==='initialized'?t.good:t.mid}
        note={join(failed.has(m.path) && 'Check and retry',moduleStates[m.status],m.sha && short(m.sha),m.url)}
        onPress={()=>submodules(p,w,m.path)} disabled={!canUpdate} />)}
    </>}
  </>
  return <>
    <Title title="Tags and remotes" subtitle={projectLabel(p)} />
    <FlatList keyboardShouldPersistTaps="handled" data={filtered} keyExtractor={r=>r.local?.name ?? r.remote!.name}
      ListHeaderComponent={<>
        {mode!=='tags' && controls}
        <Section title={'Tags · '+filtered.length} end={<View style={row}>
          {!!w.remotes.length && <Button small variant="link" onPress={checkTags} disabled={!canGit} busy={check.isFetching}>{origin?.name ?? 'Look up remote'}</Button>}
          <IconButton icon={Plus} label="New tag" disabled={!w.head.sha || !canGit} onPress={()=>newTag(p,w,w.head.sha!)} />
        </View>} />
        {showTags.length>6 && <Bar><Find value={search} set={filter} placeholder="Find a tag" /></Bar>}
        {check.isError && <Banner title="Could not look up the remote" onPress={()=>check.refetch()} />}
      </>} ListFooterComponent={mode==='tags'?controls:undefined}
      ListEmptyComponent={<Hint style={inset}>No tags.</Hint>} renderItem={({item:{local,remote}})=>
        <Row mono icon={Tag} title={local?.name ?? remote!.name} onPress={()=>open(local,remote)}
          note={data ? !local?'Only on '+name:!remote?'Only on the Mac':(local.object ?? local.sha)===remote.object?'Same on '+name:
            local.sha===remote.sha?'Different annotation on '+name:'Points to another commit on '+name:join(short(local?.sha),local?.tagMessage)} />} />
  </>
}
