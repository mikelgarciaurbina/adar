import { useEffect, useMemo, useRef, useState } from 'react'
import { shortProject } from './projectModel'
import { View } from 'react-native'
import { accessHelp } from '../connection/permissions'
import {
  ArrowRight, Bell, BellOff, Check, CheckCircle, Circle, CircleX, Clock, Ellipsis, ExternalLink, GitBranch, GitFork,
  GitMerge, GitPullRequest, RefreshCw, ShieldAlert
} from '../components/icons'
import { isFollowing } from '@adar/core/following'
import type { Data, Project } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { choose, confirm } from '../components/dialogs'
import {
  Banner, Button, Card, Denied, Dock, Empty, Hint, IconButton, Label, Options, Row, Scroll, Section, Tag, Title, fill, inset, row
} from '../components/ui'
import { invalidate, notify, permitted, run, useOnline, useRead } from '../connection/session'
import { here, markReview, put, selectReviewSection, show, useFilter, useNavigation, type Detail } from '../stores/navigation'
import { useTheme } from '../theme'
import { CommitRow, Stats, Wait, getWorkspace, join, short } from './git'
import { Markdown } from './markdown'
import { NoProvider } from './newPull'
import { checkout } from './refActions'
import { ReviewFiles, useNotes, type Service } from './reviewFiles'
import {
  account, activityOf, checkNames, codeOf, isOpen, keyForPull, matches, mergeReasons, noun, provider, rangeLabel, requestFor, source,
  inspected, inspectionBase, reviewedPair, states, statusNames, retargeted, type ReviewTarget
} from './reviewModel'
import { MergeReview, SubmitReview } from './reviewPublish'
import { Discussion, Threads, when } from './reviewThreads'
import { makeTree } from './worktrees'

type Page=Extract<Detail,{kind:'review'|'submitReview'|'mergeReview'}>
type SectionId='overview'|'threads'|'files'|'commits'
type Info={target:ReviewTarget;service?:Service;range?:Data['range'];checks?:Data['checks'];select:(section:SectionId)=>void}

export function PullDetail({p,d,selected}:{p:Project;d:Page;selected?:string}) {
  const request=useRead(p.id,{kind:'pulls'})
  const repo=request.data
  const pr=repo?.pulls.find(item=>item.number===d.number)
  if (repo===undefined) return <Wait title="Revisión" query={request}/>
  if (!repo) return <NoProvider p={p}/>
  const scope=keyForPull(p,repo,d.number)
  if (!pr || (d.scope && d.scope!==scope)) return <>
    <Title title="Revisión" subtitle={shortProject(p)}/>
    <Empty title={request.isFetching?'Actualizando…':'La solicitud ya no está en esta cuenta o proyecto.'}
      note="Comprueba el destino y el acceso en Adar en el Mac.">
      <Button busy={request.isFetching} onPress={()=>request.refetch()}>Actualizar</Button>
      <Button variant="link" onPress={()=>show({kind:'activityResult'},p.id)}>Ver resultados</Button>
    </Empty>
  </>
  return <Pull key={scope} target={{p,repo,pr}} scope={scope} d={d} selected={selected}/>
}
async function prepareBranch(service:Service,tree:boolean) {
  const {ref,review}=service
  const {p,repo,pr}=ref
  const page=here()
  const branch=pr.headFork?(repo.provider==='gitlab'?'mr/':'pr/')+pr.number:pr.headRef
  if (!await confirm(tree?'Preparar worktree':'Preparar rama local',join(shortProject(p),codeOf(repo,pr.number),source(pr),short(review.headSha))+
    (tree?'\nSe descargará el commit. A continuación podrás elegir la rama y la carpeta.':
      '\nSe preparará '+branch+' en este commit sin mover ramas existentes. La carpeta no cambiará en este paso.'),tree?'Traer commit':'Preparar rama')) return
  if (page!==here()) return
  const result=await run(p.id,{kind:'pullBranch',...requestFor(ref,review),worktree:tree})
  if (result.code==='NO_UPSTREAM') notify(result.message)
  if (page!==here()) return
  const w=await getWorkspace(p)
  if (page!==here()) return
  const local=w.refs.branches.find(b=>b.name===result.branch && b.sha===review.headSha)
  if (tree && result.sha===review.headSha) return makeTree(p,w,result.sha,local && !local.worktree && !local.isHead?local.name:undefined)
  if (!local) {notify('La rama cambió. Comprueba el grafo.');return}
  if (local.isHead) {notify('Ya estás en esta rama.');return}
  return checkout(p,w,local)
}
function Pull({target,scope,d,selected}:{target:ReviewTarget;scope:string;d:Page;selected?:string}) {
  const {p,repo,pr}=target
  const t=useTheme()
  const online=useOnline()
  const mayRead=permitted(p,'files')
  const mayPublish=mayRead && permitted(p,'publish') && !!repo.viewer && isOpen(pr)
  const n=pr.number
  const id=codeOf(repo,n)
  const [slot]=useFilter(scope+'/section','overview')
  const [mode,filter]=useFilter(scope+'/delta','all')
  const [follow,toggle]=[useNavigation(s=>s.following[scope]),(value:boolean)=>put('following',scope,value)] as const
  const seen=useNavigation(s=>s.seen[scope])
  const activity=activityOf(pr,seen,follow)
  const inspection=useNavigation(s=>s.inspections[scope])
  const following=isFollowing(pr,activity.marks)
  const section=selected?'files':d.kind==='review' && d.section ? d.section : slot
  const checks=useRead(p.id,{kind:'checks',number:n},repo.mergeChecks && isOpen(pr))
  const detail=useRead(p.id,{kind:'review',number:n},mayRead)
  const review=detail.data
  const valid=!!review && matches(target,review)
  const service=valid?{ref:target,review}:undefined
  const head=review?.headSha ?? pr.headSha
  const revision={number:n,scope,head,base:pr.baseRef,baseSha:review?.baseSha || null,comparison:review && reviewedPair(pr,review)}
  // Keep the delta on screen when the current version is marked. Refresh
  // its starting point when a different comparison or repository arrives.
  const since=useMemo(()=>valid?inspectionBase(inspection,pr,review):null,[scope,valid,revision.comparison])
  const range=useRead(p.id,{kind:'range',number:n,head,baseRef:pr.baseRef,baseSha:review?.baseSha || null,since},
    mayRead && valid && (section==='files' || section==='threads' || !!review?.threads.length))
  const commits=useRead(p.id,{kind:'pullCommits',number:n},section==='commits')
  const notes=useNotes(scope)
  const latest=useRef(pr.headSha)
  const newHead=latest.current!==pr.headSha || (!!inspection && valid && inspection.head!==head)
  const changedBase=retargeted(inspection,pr,review)
  const attempt=useNavigation(s=>s.attempts[scope])
  const openCount=review?.threads.filter(item=>!item.resolved).length
  const reasons=mergeReasons(target,checks.data)
  const [checking,refreshing]=useState(false)
  const blocked=!!reasons.length
  useEffect(()=>{
    if (newHead) invalidate(p.id)
  },[pr.headSha])
  function mark(comparison=false) {
    latest.current=pr.headSha
    markReview(scope,{head,base:pr.baseRef,baseSha:review?.baseSha || null,at:new Date().toISOString(),
      comparison:valid && comparison ? revision.comparison : undefined})
  }
  async function refresh() {
    refreshing(true)
    try { invalidate(p.id); if (mayRead) await detail.refetch() } finally {refreshing(false)}
  }
  function select(next:SectionId) {
    if (selected || section!==next) selectReviewSection(p.id,scope,n,next)
  }
  function inspectChanges() {
    filter(!changedBase && since && since!==head?'new':'all')
    select('files')
  }
  async function menu() {
    const page=here()
    const choice=await choose(pr.title,[
      {label:'Actualizar',value:'refresh',icon:RefreshCw,disabled:!online},
      {label:'Abrir en '+provider(repo),value:'external',icon:ExternalLink},
      {label:'Marcar como leída',value:'read',icon:Check},
      ...(!pr.viewerIsAuthor?[{label:following?'Dejar de seguir aquí':'Seguir en la bandeja',value:'follow',icon:following?BellOff:Bell}]:[]),
      {label:'Preparar y abrir rama local',value:'branch',icon:GitBranch,disabled:!online || !service || !permitted(p,'git') || !isOpen(pr)},
      {label:'Abrir como worktree',value:'tree',icon:GitFork,disabled:!online || !service || !permitted(p,'git','edit') || !isOpen(pr)},
      {label:'Nueva '+noun(repo),value:'new',icon:GitPullRequest},
      {label:'Métodos y políticas de merge',value:'merge',icon:GitMerge,disabled:!service},
      ...(pr.state==='merged'?[{label:'Finalizar worktree',value:'cleanup',icon:GitFork}]:[])
    ],join(id,account(repo),short(head)))
    if (here()!==page) return
    if (choice==='refresh') return refresh()
    if (choice==='external') return show({kind:'web',url:pr.url},p.id)
    if (choice==='read') return mark()
    if (choice==='follow') return toggle(!following)
    if (choice==='new') return show({kind:'newPull'},p.id)
    if (choice==='cleanup') return show({kind:'refs',section:'worktrees'},p.id)
    if (choice==='merge') return show({kind:'mergeReview',...revision},p.id)
    if (service && (choice==='tree'||choice==='branch')) return prepareBranch(service,choice==='tree')
  }
  const header=<Title title={pr.title} subtitle={join(shortProject(p),provider(repo),id)} end={<View style={[row,{gap:0}]}>
    <IconButton icon={ExternalLink} label={'Abrir en '+provider(repo)} onPress={()=>show({kind:'web',url:pr.url},p.id)}/>
    <IconButton icon={Ellipsis} label="Opciones de revisión" onPress={menu}/>
  </View>}/>
  if (d.kind!=='review') {
    if (!mayRead) return <>{header}<Denied grant="files"/></>
    if (!review) return <Wait title={pr.title} query={detail}/>
    if (!service || (!(d.kind==='submitReview' && attempt) && (d.head!==head || d.base!==revision.base || d.baseSha!==revision.baseSha ||
        d.comparison!==revision.comparison))) return <>{header}<Empty title="Llegaron cambios a la solicitud" note="Revisa la versión nueva antes de continuar.">
      <View style={{gap:6,maxWidth:440}}>
        <Hint>Versión anterior · destino {d.base}</Hint>
        <Label selectable mono size={13}>{d.head}</Label>
        {d.baseSha!==revision.baseSha && !!d.baseSha && <Hint mono>{'Base · '+d.baseSha}</Hint>}
        <Hint>Versión actual · destino {pr.baseRef}</Hint>
        <Label selectable mono size={13}>{valid?head:pr.headSha}</Label>
        {d.baseSha!==revision.baseSha && !!revision.baseSha && <Hint mono>{'Base · '+revision.baseSha}</Hint>}
      </View>
      <Button onPress={()=>{
        filter(since && !changedBase?'new':'all')
        invalidate(p.id)
        show({kind:'review',number:n,scope,section:'files'},p.id,undefined,true)
      }}>Volver al diff</Button>
    </Empty></>
    if (d.kind==='mergeReview') return <MergeReview service={service} checks={checks.data}/>
    return <SubmitReview service={service}/>
  }
  const hasNew=(activity.updated || newHead || changedBase) && section!=='files'
  const onlyNew=!changedBase && mode==='new' && range.data?.sinceState==='ancestor' && range.data.since && range.data.since!==range.data.head
  return <>
    {header}
    <View style={{padding:7}}>
      <Options value={section} values={[['overview','Resumen'],['threads','Hilos',openCount],
        ['files','Archivos'],['commits','Commits',pr.commitCount]]}
        onChange={value=>select(value as SectionId)}/>
    </View>
    {changedBase ? <Banner title="Cambió la base. Revisa la comparación completa." onPress={inspectChanges}/> :
      newHead && <Banner title="Llegó otro commit. Revisa las diferencias." onPress={inspectChanges}/>}
    {mayRead && (detail.isError || (!!review && !valid)) && <Banner title={detail.isError?'Revisa la sesión del proveedor en el Mac.':'Cambió la cuenta o el último commit.'}>
      <Button small busy={checking} onPress={refresh}>Actualizar</Button></Banner>}
    {section==='files' && mayRead && service && range.data?<ReviewFiles key={mode} id={scope+'/files'+(onlyNew?'/new':'')} p={p} scope={scope} service={service}
      onlyNew={!!onlyNew} from={onlyNew?range.data.since!:range.data.base} head={range.data.head} selected={selected} header={<>
        <View style={[inset,{gap:10,paddingTop:6}]}>
          {!changedBase && range.data.since && range.data.sinceState==='ancestor' && range.data.since!==head &&
            <Options value={mode} values={[['all','Todo'],['new','Solo lo nuevo']]} onChange={filter}/>}
          <Hint mono>{short(onlyNew?range.data.since:range.data.base)+' → '+short(range.data.head)}</Hint>
        </View>
        {!changedBase && !!rangeLabel(range.data) && <Banner title={rangeLabel(range.data)} color={t.info}/>}
      </>}>
      <View style={[inset,{marginTop:16}]}><Button icon={Check} onPress={()=>mark(true)}
        disabled={inspected(inspection,pr,service.review) || detail.isError || range.isError || range.data.head!==head}>
        {inspected(inspection,pr,service.review)?'Versión revisada · '+short(head):'Marcar versión como revisada'}
      </Button></View>
    </ReviewFiles>:<Scroll key={section} id={scope+'/'+section}>
      {section==='overview'?<Overview target={target} service={service} range={range.data} checks={checks.data} select={select}/>:
        section==='commits'?(!commits.data?<Wait query={commits}/>:<>
          {commits.data.map(c=><CommitRow key={c.sha} p={p} commit={c} note={c.author}/>)}
          {!commits.data.length && <Empty title="No se han encontrado commits"/>}
        </>):!mayRead?<Denied grant="files"/>:!review?<Wait query={detail}/>:!service?<Empty title="Actualiza la revisión"/>:
          section==='threads'?<Threads service={service} range={range.data}/>:<Wait query={range}/>}
    </Scroll>}
    {isOpen(pr)?<Dock>
      <Button style={fill} onPress={()=>show({kind:'mergeReview',...revision},p.id)}
        disabled={!service} variant={blocked?'normal':'quiet'} icon={blocked?ShieldAlert:GitMerge}>{blocked?'Merge bloqueado':'Fusionar'}</Button>
      {hasNew && !attempt?<Button style={fill} variant="main" onPress={inspectChanges}>Ver lo nuevo</Button>:
        <Button style={fill} variant="main" disabled={!service || (!mayPublish && !attempt)}
          onPress={()=>show({kind:'submitReview',...revision},p.id)}>
          {attempt?'Ver resultado':notes.length?'Revisar · '+notes.length:'Revisar'}
        </Button>}
    </Dock>:pr.state==='merged'?<Dock><Button style={fill} onPress={()=>show({kind:'refs',section:'worktrees'},p.id)}>Revisar y limpiar worktrees</Button></Dock>:null}
  </>
}
function Overview({target,service,range,checks,select}:Info) {
  const {p,repo,pr}=target
  const t=useTheme()
  const reasons=mergeReasons(target,checks)
  const threads=service?.review.threads.filter(t=>!t.resolved) ?? []
  return <>
    <View style={[inset,{gap:13,paddingTop:12,paddingBottom:8}]}>
      <View style={[row,{flexWrap:'wrap'}]}>
        <Tag color={t.accent} mono>{source(pr)}</Tag><ArrowRight size={17} color={t.dim}/><Tag mono color={t.good}>{pr.baseRef}</Tag>
        {pr.state!=='open' && <Tag>{statusNames[pr.state]}</Tag>}
      </View>
      <View style={row}>
        <Hint style={fill}>{join(pr.authorName||pr.author,when(pr.createdAt),short(pr.headSha))}</Hint>
        <Stats file={pr}/>
      </View>
      {isOpen(pr) && !!reasons.length && <Card style={{padding:13,gap:6}}>
        <View style={row}><CircleX color={t.bad} size={19}/><Label medium>Merge bloqueado</Label></View>
        {reasons.map(text=><Hint key={text} color={t.mid}>{'• '+text}</Hint>)}
      </Card>}
      {!permitted(p,'files')?<Banner title={accessHelp(['files'],p)}/>:
        (service?.review.body || pr.body)?<Markdown p={p} embedded text={service?.review.body || pr.body}/>:<Hint>Sin descripción</Hint>}
      {!permitted(p,'publish') && <Hint>{accessHelp(['publish'],p)}</Hint>}
    </View>
    {!!pr.checkRuns.length && <Section title="Comprobaciones"/>}
    {pr.checkRuns.map((check,i)=><Row key={i} title={check.name} lines={2}
      icon={check.state==='passed'?CheckCircle:check.state==='failed'?CircleX:check.state==='running'?Clock:Circle}
      color={check.state==='passed'?t.good:check.state==='failed'?t.bad:check.state==='running'?t.warn:t.dim}
      end={<Hint>{checkNames[check.state]}</Hint>}
      onPress={check.url?()=>show({kind:'web',url:check.url!},p.id):undefined}/>)}
    {service && !!threads.length && <>
      <Section title={pluralize(threads.length,'hilo abierto','hilos abiertos')}
        end={<Button small variant="link" onPress={()=>select('threads')}>Ver todos</Button>}/>
      <View style={inset}><Discussion service={service} thread={threads[0]} range={range}/></View>
    </>}
    {service?.review.reviewers.map((r,i)=><Row key={i} title={r.login} note={states[r.verdict]}/>)}
    <Hint style={[inset,{paddingVertical:16}]}>{join(shortProject(p),provider(repo),codeOf(repo,pr.number),account(repo))}</Hint>
  </>
}
