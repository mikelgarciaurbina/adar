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
    if (!mobileRemoteName(value)) return 'Usa letras, números, guiones, puntos o barras entre nombres.'
    if (previous && remoteCaseClash(previous,value)) return 'Para cambiar solo las mayúsculas, revisa las referencias en el Mac.'
    if (w.remotes.some(r=>r.name!==previous && overlapsRemote(value,r.name))) return 'Ya hay un remoto con este nombre o prefijo.'
  }}
}
async function editRemote(p:Project,w:Workspace,r?:Remote) {
  const name = r?.name ?? await askName('Añadir remoto','Nombre','',remoteOptions(w))
  if (!name) return
  const url = (await ask(r?'Editar URL de '+name:'URL del remoto','https:// o git@…',r && !r.fetchUrl.startsWith('Destino local') ? r.fetchUrl : '',{
    mono:true,note:'Usa HTTPS o SSH. Las credenciales y los accesos se gestionan en el Mac.',confirm:'Revisar',
    validate:value=>remoteAddress.safeParse(value.trim()).success ? undefined : 'Usa HTTPS o SSH sin credenciales, parámetros ni enlaces locales.'
  }))?.trim()
  if (!url || !remoteAddress.safeParse(url).success) return
  await confirmGit(p,w,r?{kind:'setRemote',remote:name,url}:{kind:'addRemote',remote:name,url},
    r?'Cambiar URL':'Añadir remoto',name+'\n'+url,!!r)
}
async function actions(p:Project,w:Workspace,r:Remote) {
  const write = permitted(p,'git','publish')
  const remote = r.name
  const opt = await choose(remote,[
    {label:'Fetch',value:'fetch',disabled:!permitted(p,'git')},
    {label:'Editar URL',value:'url',disabled:!write},
    {label:'Renombrar',value:'rename',disabled:!write},
    {label:'Quitar de este proyecto',value:'remove',danger:true,disabled:!write}
  ],r.fetchUrl+(r.sameDestination===false?'\nPush → '+r.pushUrl:''))
  switch(opt) {
    case 'fetch': return confirmGit(p,w,{kind:'fetch',remote,prune:false},'Fetch',remote+' · '+r.fetchUrl)
    case 'url': return editRemote(p,w,r)
    case 'remove': return confirmGit(p,w,{kind:'removeRemote',remote},'Quitar remoto',remote+' · '+r.fetchUrl+'\nSe quitarán sus referencias de seguimiento en el Mac.',true)
    case 'rename': {
      const name = await askName('Renombrar remoto','Nombre',remote,remoteOptions(w,remote))
      if (name && name!==remote) return confirmGit(p,w,{kind:'renameRemote',remote,name},'Renombrar',remote+' → '+name)
    }
  }
}
async function submodules(p:Project,w:Workspace,path?:string) {
  const modules=w.refs.submodules.filter(m=>path===undefined || path===m.path)
  if (!modules.length) return
  const targets=modules.map(m=>m.path+' · '+m.url+
    (m.status==='modified'?'\nSe cambiará desde '+short(m.sha)+' al commit registrado.':'')).join('\n')
  const mode=await choose('Inicializar y actualizar',[
    {label:path?'Solo este submódulo':'Solo estos submódulos',value:'one'},
    {label:'También los submódulos anidados',value:'recursive'}
  ],targets)
  if (!mode) return
  const recursive=mode==='recursive'
  return confirmGit(p,w,{kind:'submodules',path,recursive},path?'Actualizar submódulo':'Actualizar submódulos',
    targets+'\n\nGit descargará los repositorios configurados y usará el commit registrado para cada uno.'+
    (recursive?'\nSe incluyen los anidados.':''))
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
  const moduleStates = {initialized:'Al día',uninitialized:'Sin inicializar',modified:'Otro commit',conflict:'Conflicto'}
  async function checkTags() {
    const remote = await choose('Consultar tags',w.remotes.map(r=>({value:r.name,label:r.name,note:r.fetchUrl})))
    if (remote===name) return check.refetch()
    if (remote) set(remote)
  }
  async function open(local?:Ref,remote?:Data['remoteRefs']['tags'][number]) {
    if (!origin || !data) return local && refMenu(p,w,local,filterGraph)
    const tag = local?.name ?? remote!.name
    const differs = local && remote && local.sha!==remote.sha
    const choice = await choose(tag,[
      ...(local?[{label:'Acciones del tag local',value:'local'}]:[]),
      ...(differs?[{label:'Comparar commits',value:'compare',note:'El objeto remoto debe estar disponible en el Mac.'}]:[]),
      ...(local && !remote?[{label:'Publicar en '+name,value:'publish',disabled:!canPublish}]:[]),
      ...(remote?[{label:'Borrar solo en '+name,value:'delete',danger:true,disabled:!canPublish || !data.sameDestination}]:[])
    ],[local?'En el Mac · '+short(local.sha):'No está en el Mac',remote?name+' · '+short(remote.sha):'No está en '+name,
      data.sameDestination?origin.pushUrl:'Las direcciones de lectura y escritura son distintas.'].join('\n'))
    if (choice==='local' && local) return refMenu(p,w,local,filterGraph)
    if (choice==='compare' && local && remote) return show({kind:'compare',from:local.sha,to:remote.sha},p.id)
    if (choice==='publish' && local) return confirmGit(p,w,{kind:'pushTag',remote:name,name:tag},'Publicar tag',join(tag,short(local.sha))+'\n→ '+name+' · '+origin.pushUrl)
    if (choice==='delete' && remote) return confirmGit(p,w,{kind:'deleteRemoteTag',name:tag,remote:name,expected:remote.object},'Eliminar tag remoto',
      tag+' · '+remote.object+'\n'+name+' · '+origin.pushUrl+'\nEl tag local se conservará.',true)
  }
  const controls = <>
    <Section title="Remotos" end={<IconButton icon={Plus} label="Añadir remoto" disabled={!canGit || !canPublish} onPress={()=>editRemote(p,w)} />} />
    {!w.remotes.length && <Hint style={inset}>Sin remotos configurados.</Hint>}
    {w.remotes.map(r=><Row key={r.name} icon={Cloud} mono title={r.name} note={r.caseConflict?'Conflicto de mayúsculas · Revisa los nombres en el Mac':r.fetchUrl} disabled={r.caseConflict} onPress={()=>actions(p,w,r)} />)}
    {!!w.refs.submodules.length && <>
      <Section title="Submódulos" end={<IconButton icon={Download} label="Actualizar submódulos" onPress={()=>submodules(p,w)} disabled={!canUpdate} />} />
      {pending && <Banner title={pending.result?.status==='unknown'?'Sin confirmar. Comprobar resultado':
        pending.stopping?'Se detendrá después de la carpeta actual.':'Actualizando en el Mac…'}
        onPress={()=>show({kind:'activityResult',receipt:pending.id})}/>}
      {pending?.result?.status==='running' && !pending.module && w.refs.submodules.length>1 &&
        <StopButton small job={pending} p={p}/>}
      {!pending && lastUpdate?.result?.status==='failed' && <Banner title={lastUpdate.result.message} color={t.warn}/>}
      {[...failed].map(([path,note])=><Banner key={path} title={'Revisar '+path+'\n'+note} color={t.warn}
        onPress={canUpdate && w.refs.submodules.some(m=>m.path===path)?()=>submodules(p,w,path):undefined}/>)}
      {w.refs.submodules.map(m=><Row key={m.path} icon={m.status==='initialized'?CircleCheck:Folder} mono title={m.path}
        color={m.status==='conflict'||failed.has(m.path)?t.bad:m.status==='initialized'?t.good:t.mid}
        note={join(failed.has(m.path) && 'Revisar y reintentar',moduleStates[m.status],m.sha && short(m.sha),m.url)}
        onPress={()=>submodules(p,w,m.path)} disabled={!canUpdate} />)}
    </>}
  </>
  return <>
    <Title title="Tags y remotos" subtitle={projectLabel(p)} />
    <FlatList keyboardShouldPersistTaps="handled" data={filtered} keyExtractor={r=>r.local?.name ?? r.remote!.name}
      ListHeaderComponent={<>
        {mode!=='tags' && controls}
        <Section title={'Tags · '+filtered.length} end={<View style={row}>
          {!!w.remotes.length && <Button small variant="link" onPress={checkTags} disabled={!canGit} busy={check.isFetching}>{origin?.name ?? 'Consultar remoto'}</Button>}
          <IconButton icon={Plus} label="Nuevo tag" disabled={!w.head.sha || !canGit} onPress={()=>newTag(p,w,w.head.sha!)} />
        </View>} />
        {showTags.length>6 && <Bar><Find value={search} set={filter} placeholder="Buscar tag" /></Bar>}
        {check.isError && <Banner title="No se pudo consultar el remoto" onPress={()=>check.refetch()} />}
      </>} ListFooterComponent={mode==='tags'?controls:undefined}
      ListEmptyComponent={<Hint style={inset}>Ningún tag.</Hint>} renderItem={({item:{local,remote}})=>
        <Row mono icon={Tag} title={local?.name ?? remote!.name} onPress={()=>open(local,remote)}
          note={data ? !local?'Solo en '+name:!remote?'Solo en el Mac':(local.object ?? local.sha)===remote.object?'Igual en '+name:
            local.sha===remote.sha?'Otra anotación en '+name:'Apunta a otro commit en '+name:join(short(local?.sha),local?.tagMessage)} />} />
  </>
}
