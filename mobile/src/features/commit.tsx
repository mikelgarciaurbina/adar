import { useEffect, useLayoutEffect, useState } from 'react'
import { View } from 'react-native'
import { ArrowDown, ArrowUp, CircleCheck, CloudDownload, GitBranch, GitFork, Info, PenLine } from '../components/icons'
import { actionStamp, required, type Action, type Project, type Workspace } from '@adar/mobile-protocol'
import { AccessNote, Banner, Button, Card, Dock, Empty, Hint, Label, Line, Options, Row, Scroll, Section, TextBox, Title, Toggle, fill, inset, row } from '../components/ui'
import { pluralize } from '@adar/core/plural'
import { LongList, type Piece } from '../components/sourceList'
import { choose, confirm, useReviewConfirm } from '../components/dialogs'
import { permitted, useLink, useOnline, useRead } from '../connection/session'
import { rejectedLease, syncJob, unsettled } from '../connection/receipts'
import { useBuffers, useText } from '../stores/buffers'
import { here, pop, rememberReview, selectProject, show, submitCommit, type Detail } from '../stores/navigation'
import { useTheme } from '../theme'
import { commitReview, commitState, rewriteScope, syncReview, syncState, fetchLabel, pullNames, pushReady, type CommitReview, type SyncReview } from './commitModel'
import { commitFiles, selectable } from './changeModel'
import { OutsideRow, askName, currentBranch, diffRows, git, join, locate, short, useWorkspace, Wait } from './git'
import { CommitProgress } from './progress'
import { PushOutcome, Range, confirmPush, useRange } from './publication'
import { provider } from './reviewModel'
import { projectLabel } from './projects'

type Form = Extract<Detail,{kind:'commitForm'}>
export function CommitForm({ p, form }: { p:Project; form:Form }) {
  const q = useWorkspace(p)
  if (!q.data || (!form.draft && q.isFetching)) return <Wait title="Nuevo commit" query={q} />
  return <Compose p={p} w={q.data} form={form} />
}
function Compose({p,w,form}:{p:Project;w:Workspace;form:Form}) {
  const amend = !!form.amend
  const merge = w.state === 'merge'
  const draft:CommitReview=form.draft??{...commitReview(p.id,w,amend),all:form.all}
  const {key,signoff=false,all:include=false}=draft
  const mayCommit=permitted(p,...required.commit)
  function save(changes:Partial<CommitReview>) {
    rememberReview(form,{...form,draft:{...draft,...changes}})
  }
  useLayoutEffect(()=>{ if (!form.draft) save({}) },[form])
  const text = useRead(p.id,{ kind:'reword',sha:draft.sha??'',history:w.history },mayCommit && amend && !!draft.sha && w.head.sha===draft.sha)
  const scope=amend && text.data ? rewriteScope({...text.data,rewritten:1}) : undefined
  const initial=amend ? text.data?.message : merge?w.step?.message:undefined
  const [title,setTitle] = useText(key + '/title')
  const [body,setBody] = useText(key + '/body')
  const [busy, setBusy] = useState(false)
  const online = useOnline()
  const t = useTheme()
  const paths = form.paths
  const { staged,unstaged,conflicted } = w.status
  const partial = staged.some(f => selectable(f) && unstaged.some(other => other.path === f.path))
  const all = !amend && w.state === 'none' && !paths && include
  const {moved,stale}=commitState(draft,p.id,w,amend,all || !!paths)
  const blocked = (w.state!=='none' && !merge) || (amend && (merge || !draft.sha)) || (partial && (all || !!paths)) || (!!paths && w.state !== 'none') || !!conflicted.length
  const {prepared,added,others,count} = commitFiles(w,all,paths)
  const identity = !!(w.identity.name && w.identity.email)
  const submitting=useLink(s=>s.jobs.find(j=>j.kind==='commit' && j.project===p.id &&
    (!j.result || j.result.status==='running' || j.result.status==='unknown')))
  const permittedCommit = !submitting && mayCommit && online && !stale && !!title.trim() && (count > 0 || amend || merge) && identity && !blocked &&
    (!amend || !!scope && !text.isError && !text.isFetching && text.data?.branch===w.head.branch)
  const request:Action={kind:'commit', message:title.trim() + (body.trim() ? '\n\n' + body.trim() : ''), amend, signoff, all,paths}
  const confirmCommit=useReviewConfirm(form,actionStamp(w,request),permittedCommit && !busy)
  useEffect(() => {
    if (!initial || !mayCommit || moved) return
    const saved = useBuffers.getState().messages
    if (saved[key + '/title'] !== undefined || saved[key + '/body'] !== undefined) return
    const [subject,...description] = initial.split('\n')
    setTitle(subject)
    setBody(description.join('\n').trim())
  },[initial,key,mayCommit,moved])
  async function commit(push:boolean) {
    if (!permittedCommit || busy) return
    const action = merge?'Continuar el merge':amend ? 'Modificar el último commit' : all ? 'Preparar todo y hacer commit' : 'Commit'
    if ((merge || amend || all || paths || push) && !await confirmCommit(action, projectLabel(p) + '\n' + title +
      '\n' + pluralize(count,'archivo') + (scope ? '\n'+short(w.head.sha)+' · '+scope.note : '') +
      (push ? '\nDespués podrás verificar el destino del push.' : ''),action,amend,merge?<View style={inset}>
        {prepared.map(f=><Label key={f.path} mono size={14}>{f.path}</Label>)}
        <Hint style={{paddingVertical:8}}>Se incluirá todo lo preparado y se completará el merge en el Mac.</Hint>
      </View>:undefined)) return
    if (here().project!==p.id || here().detail!==form) return
    setBusy(true)
    let sent:string|undefined
    try {
      await git(p,w,request,{
        quiet:true,started:id=>{
          sent=id
          submitCommit(p.id,form,{id,key,title,body,push,before:w.head.sha,branch:w.head.branch})
        }
      })
    } catch (e) {
      // The submitted form and its receipt render the error inline.
      if (!sent || here().project!==p.id || here().detail?.kind!=='commitForm') throw e
    } finally { setBusy(false) }
  }
  if (submitting && mayCommit) return <CommitProgress p={p} job={submitting} title={submitting.id===form.submitted?title:undefined}/>
  // Each group opens its own diffs, one after another.
  const out=(side:boolean)=>others.filter(o=>o.prepared===side && selectable(o.file)).map(o=>o.file)
  const rows:Piece[]=[
    ...diffRows({p,files:prepared,target:f=>({kind:'staged',path:f.path})},'staged'),
    ...diffRows({p,files:added,target:f=>({kind:'unstaged',path:f.path})},'unstaged'),
    ...(others.length?[{key:'out',view:()=><Section title={'Se queda fuera · ' + others.length} />}]:[]),
    ...diffRows({p,files:out(true),target:f=>({kind:'staged',path:f.path})},'out/staged'),
    ...diffRows({p,files:out(false),target:f=>({kind:'unstaged',path:f.path})},'out/unstaged'),
    ...others.filter(o=>!selectable(o.file)).map(o=>({key:'mac/'+o.prepared+'/'+o.file.path,view:()=><OutsideRow {...o} />}))
  ]
  return <>
    <Title title={amend ? 'Modificar commit' : merge ? 'Completar merge' : 'Nuevo commit'} subtitle={projectLabel(p)} />
    {!mayCommit && <AccessNote grant="git"/>}
    {form.failure && <Banner title={form.failure.cancelled?'Commit cancelado en el Mac. Tu borrador sigue aquí.':form.failure.message}
      color={form.failure.cancelled?t.mid:t.bad} action={<Button small onPress={()=>rememberReview(form,{...form,failure:undefined})}>Cerrar</Button>}/> }
    {!submitting && stale && <Banner title={moved ? 'La rama o la operación ha cambiado. Tu borrador sigue con la versión anterior.' :
      'El proyecto cambió en el Mac. Revisa de nuevo los archivos y el destino.'}
      action={<Button small onPress={() => moved ? pop() : save(commitReview(p.id,w,amend))}>{moved?'Volver':'Revisado'}</Button>} />}
    {amend && !moved && text.isError && <Banner title="No se pudo leer el mensaje original." onPress={()=>text.refetch()}/>}
    <LongList id={key} top={14} rows={rows} header={<>
      <View style={[inset,{gap:11}]}>
        <TextBox editable={mayCommit && !moved} accessibilityLabel="Resumen del commit" placeholder="Resumen del commit" value={title} onChangeText={setTitle} />
        <TextBox editable={mayCommit && !moved} accessibilityLabel="Descripción" multiline placeholder="Descripción, si hace falta" value={body} onChangeText={setBody} style={{minHeight:78,maxHeight:210}} />
        {!amend && !merge && !paths && unstaged.some(selectable) &&
          <Options value={all?'all':'staged'} values={[['staged','Solo preparados'],['all','Incluir todo']]} onChange={v => save({all:v==='all'})} />}
        {amend && <Hint color={t.warn}>Se sustituirá {short(draft.sha)}. Sus cambios se conservarán junto a lo que añadas aquí.</Hint>}
        {!!scope?.published && <Banner title={scope.published}/>}
        {!!scope?.kept && <Hint>{scope.kept}</Hint>}
        {blocked && <Card><Row icon={Info} color={t.warn} title="Revisa Cambios antes de continuar" note="Resuelve conflictos o preparación parcial. Un merge debe incluir todo el índice."
          onPress={() => selectProject(p.id,'changes')} /></Card>}
      </View>
      <Section title={'Entra en el commit · ' + count} />
      {!count && <Hint style={inset}>{amend ? 'Solo se cambiará el mensaje.' : 'No hay archivos seleccionados.'}</Hint>}
    </>} footer={<>
      {!!partial && <Hint style={inset}>Las líneas que no estén preparadas quedarán fuera del commit del índice.</Hint>}
      <Line />
      <Row icon={PenLine} title={identity ? w.identity.name : 'Falta la identidad local de Git'} note={w.identity.email || 'Configúrala antes de guardar'}
        onPress={() => show({kind:'repoSettings'},p.id)} />
      {mayCommit && !moved && <Toggle title="Firmar con Signed-off-by" note="Añade tu nombre y tu correo al final del mensaje" value={signoff} change={v => save({signoff:v})} />}
      <Row title="Se guarda en el Mac" note={w.head.branch ?? 'HEAD separado'} icon={GitBranch} />
      <Row title="Al hacer push" note={w.status.upstream ?? 'Elegir destino'} icon={ArrowUp} />
    </>}/>
    <Dock style={{flexWrap:'wrap'}}>
      {permitted(p,'publish') && !!w.head.branch && <Button style={fill} onPress={() => commit(true)} disabled={!permittedCommit || busy}>Commit y push</Button>}
      <Button style={fill} variant="main" busy={busy} disabled={!permittedCommit} onPress={() => commit(false)}>{amend?'Modificar':merge?'Continuar el merge':all?'Commit de todo':'Commit'}</Button>
    </Dock>
  </>
}

export function Committed({ p,sha,subject }: {p:Project;sha:string;subject:string}) {
  const jobs = useLink(s => s.jobs)
  const commit = jobs.find(j => j.project === p.id && j.kind === 'commit' && j.result?.sha === sha)
  const push = commit && jobs.find(j => j.project === p.id && j.kind === 'push' && j.at >= commit.at &&
    (j.result?.sha??j.push?.sha)===sha)
  const unknown = push?.result?.status === 'unknown'
  const inFlight=push && (!push.result || push.result.status==='running')
  const published = push?.result?.status === 'done' && push.result.sha === sha
  const repo=useRead(p.id,{kind:'pulls'},!!published)
  const target=repo.data?.remote===push?.push?.remote?repo.data:null
  return <>
    <Title title="Resultado del commit" subtitle={projectLabel(p)} />
    <Empty icon={CircleCheck} title={published ? 'Commit publicado' : inFlight?'Guardado en el Mac · Push en curso': unknown ? 'Guardado en el Mac · Push sin confirmar' : 'Guardado en el Mac'}
      note={short(sha) + ' · ' + subject}>
      <Button icon={GitFork} onPress={() => locate(p,sha)}>Ver en el grafo</Button>
      {published && target && <Button variant="main" onPress={()=>show({kind:'sync',mode:'push',submitted:push!.id},p.id)}>Ver publicación</Button>}
      {!published && !!p.branch && permitted(p,'publish') && <Button variant="main" onPress={() => show({kind:'sync',mode:'push',source:sha,submitted:unknown||inFlight?push?.id:undefined},p.id)}>
        {unknown ? 'Comprobar resultado' : inFlight?'Ver progreso':'Revisar push'}
      </Button>}
    </Empty>
  </>
}

type SyncDetail = Extract<Detail,{kind:'sync'}>
export function Synchronize({p,detail}:{p:Project;detail:SyncDetail}) {
  const q = useWorkspace(p)
  if (!q.data || (!detail.draft && q.isFetching)) return <Wait title="Sincronizar" query={q} />
  return <SyncForm p={p} w={q.data} detail={detail} />
}
function SyncForm({p,w,detail}:{p:Project;w:Workspace;detail:SyncDetail}) {
  const t = useTheme()
  const ref = currentBranch(w)
  const upstream = w.status.upstream
  const state=syncState(w,detail.draft??syncReview(w,detail.mode))
  const {draft,stale,destination,remoteRef,force,selected,ambiguous,different,directions,same}=state
  const {mode,remote,target,track,pull,branch,prune}=draft
  function save(changes:Partial<SyncReview>) {
    rememberReview(detail,{...detail,draft:{...draft,...changes}})
  }
  useLayoutEffect(()=>{ if (detail.draft!==draft && !detail.submitted) save({}) },[detail,draft])
  const [busy,work] = useState(false)
  const online = useOnline()
  const jobs = useLink(s => s.jobs)
  const previous = syncJob(jobs,p.id,mode,remote,target)
  const pending = previous && unsettled(previous)
  const submitted=mode==='push' && (detail.submitted ? jobs.find(j=>j.id===detail.submitted && j.project===p.id && j.kind==='push') :
    pending && previous)
  const missing=required[mode].find(g=>!permitted(p,g))
  const who = useRead(p.id,{kind:'pulls'},mode === 'push' && !!selected && !different && !missing)
  const repo=!different && who.data?.remote===remote?who.data:null
  const differentBase = target !== branch && (target===repo?.defaultBranch || /^(?:main|master|develop|trunk|release|production|prod)$/i.test(target))
  const showRanges=mode!=='fetch' && !!ref && !!selected && !ambiguous && !submitted
  const incoming=useRange(p.id,ref?.sha,remoteRef?.sha,showRanges)
  const outgoing=useRange(p.id,remoteRef?.sha,ref?.sha,showRanges)
  const affects=!!incoming.count
  const checkRemote=mode==='push' && rejectedLease(jobs,p.id,remote,target,ref?.sha,remoteRef?.sha)
  const {mayForce,ready,trackOnly}=pushReady(state,checkRemote,affects,!!ref?.rewritten,incoming.more)
  const compared=!!outgoing.commits && !outgoing.page.isError && (!remoteRef || !!incoming.commits && !incoming.page.isError)
  const changed = detail.source && detail.source !== w.head.sha && mode === 'push'
  const allowed = !missing && !stale && !ambiguous && (mode === 'fetch' ? !!w.remotes.length : !!ref && w.state === 'none' && (mode === 'push' ?
    !!target && !!selected && !changed && compared && ready : !!selected && !!remoteRef && !ref.rewritten && compared && !(pull==='ff-only' && affects && !!outgoing.count)))
  const label = mode === 'push' ? (force ? 'Push forzado con lease' : same && trackOnly?'Asignar seguimiento': 'Push') : mode === 'fetch' ? 'Fetch' : 'Pull'
  const account=repo?.viewer ? 'Revisiones en '+provider(repo)+' · '+repo.viewer : 'Credenciales de Git del Mac'
  const note=join(directions?undefined:selected?.pushUrl,account)
  const request:Action=mode === 'push' ? {
    kind:'push', remote,branch,target,upstream:trackOnly,lease:force ? draft.lease : undefined
  } : mode === 'pull' ? {kind:'pull',mode:pull} : {kind:'fetch',remote:remote || undefined,prune}
  const confirmSync=useReviewConfirm(detail,actionStamp(w,request),allowed && online && !pending && !busy && !submitted)
  if (submitted && !missing) return <PushOutcome p={p} job={submitted} repo={submitted.push?.remote===remote?repo:null} review={()=>
    rememberReview(detail,{...detail,submitted:undefined,draft:{...draft,lease:undefined}})}/>
  async function submit() {
    if (busy || !allowed || !online || pending) return
    const description = mode === 'pull' ? destination + ' · ' + short(remoteRef?.sha) + ' → ' + branch + '\n' + pullNames[pull] + '\nSi hay commits nuevos, podrás revisarlos antes de continuar. ' +
        (pull === 'rebase' ? 'Se reescribirán los commits locales.' : 'Puede cambiar la carpeta de trabajo.') :
        (remote || 'Todos los remotos') + (prune ? '\nSe eliminarán las referencias de seguimiento obsoletas.' : '')
    const accepted=mode==='push' ? await confirmPush(confirmSync,{p,branch,sha:ref!.sha,remoteSha:remoteRef?.sha,remote,target,
      directions,account:note,warn:differentBase,force,incoming,outgoing,track:trackOnly}) :
      await confirmSync(label+' en '+p.name,projectLabel(p)+'\n'+description,label,mode==='pull' && pull==='rebase')
    if (!accepted || here().project!==p.id || here().detail!==detail) return
    let sent:string|undefined
    work(true)
    try {
      const result = await git(p,w,request,mode==='push'?{
        quiet:true,started:id=>{
          sent=id
          rememberReview(detail,{...detail,submitted:id})
        }
      }:undefined)
      if (mode==='pull' && !result.conflicts?.length && here().project === p.id && here().detail===detail) pop()
    } catch(e) {
      const current=here().detail
      if (!sent || current?.kind!=='sync' || current.submitted!==sent) throw e
    } finally { work(false) }
  }
  async function chooseRemote() {
    const name = await choose('Remoto', [
      ...(mode === 'fetch' ? [{value:'',label:'Todos los remotos'}] : []),
      ...w.remotes.map(r => ({ value:r.name,label:r.name,note:mode === 'push'?r.pushUrl:r.fetchUrl,checked:r.name === remote }))
    ])
    if (name !== null) save({remote:name,lease:undefined})
  }
  return <>
    <Title title="Sincronizar" subtitle={projectLabel(p)} />
    <Scroll style={{paddingTop:12}}>
      <View style={inset}><Options value={mode} values={[['fetch','Fetch'],['pull','Pull'],['push','Push']]} onChange={mode => save({mode,lease:undefined,...(mode==='push' && !remote ? syncReview(w,mode) : {})})} /></View>
      {missing && <AccessNote grant={missing}/>}
      {detail.source && mode==='push' && <Row icon={CircleCheck} title="Guardado en el Mac" note={short(detail.source)}
        onPress={()=>locate(p,detail.source!)} />}
      {stale && !changed && <Banner title="Han cambiado las ramas o los remotos del Mac. Vuelve a revisar el origen, el destino y los commits."
        action={<Button small onPress={()=>save({stamp:w.remoteStamp,lease:undefined})}>Revisado</Button>}/>}
      {pending && <Banner title={previous.result?.status === 'unknown' ? 'Sin confirmar' : 'En curso en el Mac'} onPress={() => show({kind:'activityResult'})}><Hint>Ver resultado</Hint></Banner>}
      {previous?.result?.status === 'failed' && !['PUSH_NOT_SENT','PUSH_MISSING'].includes(previous.result.code??'') &&
        !(previous.result.code==='HEAD_MOVED' && previous.push?.lease) && <Banner title={previous.result.message} />}
      {!w.remotes.length ? <Row title="Añadir un remoto" note="Este proyecto aún no tiene remotos." onPress={() => show({kind:'refs',section:'remotes'},p.id)} /> :
        <>
          {mode !== 'fetch' && <Row icon={GitBranch} title={branch || 'HEAD separado'} note={short(ref?.sha)} />}
          {mode !== 'pull' && <Row icon={CloudDownload} title={remote || (mode==='push'?'Elegir un remoto':'Todos los remotos')} note={mode === 'push' && remote?note:selected?.fetchUrl} onPress={chooseRemote} />}
          {ambiguous && <Banner title={state.caseConflict?'Dos remotos se distinguen solo por mayúsculas. Revisa sus nombres en el Mac.':
            'El seguimiento o el destino coincide con otra rama o remoto. Compruébalo en el Mac antes de sincronizar.'}/>}
          {mode === 'fetch' && <Hint style={inset}>{fetchLabel(w,selected)}</Hint>}
          {mode === 'fetch' && <Toggle title="Limpiar referencias obsoletas" note="Quita de aquí las ramas que ya no están en el remoto"
            value={prune} change={v => save({prune:v})} />}
          {mode === 'pull' && <>
            <Row icon={ArrowDown} title={upstream || 'Sin seguimiento'} note={!remoteRef ? 'Configura la rama remota o haz fetch' : 'Integrar en ' + branch} onPress={() => show({kind:'refs'},p.id)} />
            {ref?.rewritten && <Banner title="El historial local se ha reescrito. Revisa las diferencias antes de publicar." />}
            {affects && !!outgoing.count && !ref?.rewritten && <Banner title="Las ramas han divergido. Revisa las dos listas y elige merge o rebase."/>}
            <View style={inset}><Options value={pull} values={[['ff-only','Avance directo'],['merge','Merge'],['rebase','Rebase']]} onChange={pull=>save({pull})} />
              <Hint style={{paddingTop:8}}>{pullNames[pull]}</Hint></View>
          </>}
          {mode === 'push' && <>
            {!!changed && <Banner title="La rama ya no apunta al commit que guardaste. Revisa la diferencia antes de publicar.">
              {!!w.head.sha && <Button small onPress={()=>show({kind:'compare',from:detail.source!,to:w.head.sha!},p.id)}>Comparar</Button>}
            </Banner>}
            {!!changed && !!w.head.sha && !!w.head.branch && <Button variant="link" onPress={async()=>{
              if (!await confirm('Revisar el nuevo destino','Pasarás de '+short(detail.source)+' a '+w.head.branch+' · '+short(w.head.sha)+
                '. Se incluirán los commits de esta rama. Después podrás elegir qué publicar.','Revisar rama')) return
              rememberReview(detail,{...detail,source:w.head.sha!,draft:syncReview(w,'push')})
            }}>Revisar push de {w.head.branch}</Button>}
            {directions && <Banner title="Git publica en otra dirección" details={<>
              <Hint>{directions.read}</Hint>
              <Hint>{directions.write}</Hint>
              <Hint>{directions.notice}</Hint>
            </>}/>}
            <Row icon={ArrowUp} title={destination || target || 'Elegir rama'} disabled={!remote} note={!remote ? 'Elige el remoto primero' : ambiguous ? 'Comprueba el destino' : remoteRef ? short(remoteRef.sha) : 'Rama nueva o sin datos recientes'} onPress={async () => {
              const name = await askName('Destino del push','Nombre de la rama en ' + remote,target,{mono:true})
              if (name) save({target:name,lease:undefined})
            }} />
            {differentBase && <Banner title="El nombre de la rama de destino es distinto y parece una rama principal." />}
            {!!destination && !ambiguous && upstream !== destination && <Toggle title="Asignar como upstream" note={upstream ? 'Sustituirá ' + upstream : 'Se usará para los próximos pull y push'}
              value={track} change={v => save({track:v})} />}
            {same && !trackOnly && <Banner title="El destino y la rama local apuntan al mismo commit." color={t.good} icon={CircleCheck}/>}
            {checkRemote?<Banner title="La rama remota cambió. Haz Fetch y compara de nuevo antes de publicar."
              action={permitted(p,'git')?<Button small onPress={()=>save({mode:'fetch',lease:undefined})}>Revisar Fetch</Button>:undefined}/>:
              !different && !ambiguous && affects && !mayForce && <Banner title="Hay commits del remoto que tu rama no ha contenido. Compara los cambios y revisa Pull."/>}
            {mayForce && remoteRef && !stale && !missing && <Toggle title="Push forzado con lease" note="Revisa los commits que dejarán de estar en la rama remota"
              value={force} change={v => save({lease:v?remoteRef.sha:undefined})} />}
          </>}
          {showRanges && !!ref && <>
            {!!remoteRef && remoteRef.sha !== ref.sha && <Button variant="link" onPress={() => show({kind:'compare',from:remoteRef.sha,to:ref.sha},p.id)}>Comparar versiones</Button>}
            {force && incoming.more && <Banner title="Antes de forzar el push, carga y revisa todos los commits remotos afectados."/>}
            {!!remoteRef && <Range key={ref.sha+'..'+remoteRef.sha} p={p} list={incoming} title={different?'En la referencia local':mode === 'push' && force ? 'Commits remotos afectados' : 'En remoto'} />}
            <Range key={(remoteRef?.sha??'')+'..'+ref.sha} p={p} list={outgoing} title="En el Mac"/>
            <Hint style={inset}>{fetchLabel(w,selected)}. Usa Fetch para actualizar las referencias.</Hint>
          </>}
        </>}
    </Scroll>
    <Dock><Button style={fill} disabled={!allowed || !online || !!pending} busy={busy} variant={mode === 'push' && force ? 'danger' : 'main'} onPress={submit}>{label}</Button></Dock>
  </>
}
