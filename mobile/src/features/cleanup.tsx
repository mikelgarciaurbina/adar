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

const losing=(n:number)=>(n===1?'Se perderá ':'Se perderán ')+pluralize(n,'commit')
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
  const title=busy?'Limpiando ramas…':pending.length?'Quedan resultados por comprobar':
    !failed.length&&!skipped.length?'Limpieza terminada':done.length?'Limpieza terminada a medias':'Revisa la limpieza'
  async function leave() {
    const current=useCleanups.getState().byProject.get(p.id)
    if (!current || current.busy || current.id!==batch.id) return
    const undo=current.rows.filter(r=>canRestore(r))
    if ((undo.length || pending.length) && !await confirm('Volver a la lista',
      [undo.length && 'Se cerrará la opción de restaurar '+(undo.length===1?'esta rama local':'estas ramas locales')+'.',
        ...undo.map(r=>describe(r.item)),pending.length && 'Los resultados pendientes seguirán en Operaciones mientras conserves el acceso.'].filter(Boolean).join('\n'),
      'Cerrar resultados')) return
    if (useCleanups.getState().byProject.get(p.id)?.id===batch.id) clearCleanup(p.id)
  }
  async function resume() {
    const live=liveSession()
    const targets=remaining.map(r=>describe(r.item))
    if (!await confirm('Continuar la limpieza',[projectLabel(p),'Base · '+review.base,
      remaining.some(r=>r.item.scope==='remote') && review.remote+' · '+review.destination,...targets].filter(Boolean).join('\n'),
      'Borrar pendientes',true)) return
    if (live() && useCleanups.getState().byProject.get(p.id)?.id===batch.id)
      await executeCleanup(p.id,{resume:remaining.map(r=>r.item.key)})
  }
  async function repeat(row:CleanupRow) {
    const {item}=row
    const live=liveSession()
    const restore=canRestore(row)
    const target=item.scope==='remote'?'\n'+review.remote+' · '+review.destination:''
    const note=projectLabel(p)+'\n'+(restore ? item.name+' · '+short(item.sha)+'\nSe volverá a crear la rama local en este commit. La copia remota no cambia. El seguimiento se configura aparte.' :
      describe(item)+target+'\nSe comprobarán la base y las protecciones antes de borrar solo esta rama.')
    if (!await confirm(restore?'Restaurar rama local':'Reintentar solo esta rama',note,restore?'Restaurar':'Borrar rama',!restore)) return
    if (!live() || useCleanups.getState().byProject.get(p.id)?.id!==batch.id) {
      notify('Cambió la conexión o el resultado. Vuelve a revisar la rama.')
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
    const hint=state==='deleted' ? item.scope==='remote'?'Borrada en '+review.remote:'Borrada en local':
      state==='restored'?'Restaurada en local':state==='waiting'?'En espera':state==='checking'?'Revisando…':
      state==='running'?r.restoring?'Restaurando…':'Borrando…':state==='unknown'?r.restoring?'Restauración pendiente':'Borrado pendiente':
      state==='failed' && r.restoring?'No se pudo restaurar':''
    const copy=remote && (remote.state==='deleted'?'Borrada también en '+review.remote:
      (remote.state==='failed'||remote.state==='skipped') && 'No se borró en '+review.remote)
    return <Row key={item.key} icon={ok?CircleCheck:state==='unknown'?CircleHelp:failed.includes(r)?X:CircleDashed}
      color={ok?t.good:state==='failed'?t.bad:t.mid} title={item.label} mono
      note={[join(hint,short(item.sha)),copy,r.note,r.reviewAgain && 'Vuelve a calcular la lista antes de continuar.',
        !writable(r) && !ok && 'Requiere permiso del Mac para continuar.'].filter(Boolean).join('\n')}
      end={restore || retry?<Button small disabled={busy || !online || !writable(r) || !!pending.length} onPress={()=>repeat(r)}
        label={(restore?'Restaurar local ':'Reintentar ')+item.label}>{restore?'Restaurar local':'Reintentar'}</Button>:
        state==='unknown'?<Button small disabled={!writable(r)} onPress={()=>show({kind:'activityResult',receipt:r.receipt})}>Comprobar</Button>:undefined}/>
  }
  return <>
    <Title title={title} subtitle={projectLabel(p)}/>
    <Scroll>
      {!!pending.length && <><Section title={busy?'En curso':'Sin confirmar'}/>{pending.map(entry)}</>}
      {!!done.length && <><Section title="Completadas"/>{done.map(entry)}</>}
      {!!failed.length && <><Section title="No se pudo"/>{failed.map(entry)}</>}
      {!!skipped.length && <><Section title="Sin intentar"/>{skipped.map(entry)}</>}
      {remaining.length>1 && <Button disabled={busy || !online || !!pending.length} onPress={resume}>Continuar con {remaining.length} restantes</Button>}
      <Hint style={[inset,{paddingVertical:16}]}>«Restaurar local» crea de nuevo la rama en el mismo commit, sin configurar el seguimiento. Está disponible mientras conserves estos resultados en esta sesión.</Hint>
    </Scroll>
    <Dock><Button style={fill} disabled={busy || unresolved} onPress={leave}>Volver a la lista</Button></Dock>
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
    if (w.state!=='none') return 'Termina la operación en curso en Cambios.'
    if (r.isHead) return 'Cambia de rama antes de borrarla'
    if (r.scope==='local') return
    if (!source?.sameDestination) return 'Comprueba la dirección de escritura en el Mac.'
    const used=w.refs.branches.find(b=>b.upstream===r.label && !deleting.has(b.name))
    if (used) return 'La usa la rama local '+used.name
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
    if (!await confirm('Borrar '+pluralize(count,'rama'),[projectLabel(p),
      ...(loss?[losing(loss)+' sin otra rama.']:[]),
      'Base · '+base,[count>remotes.length && pluralize(count-remotes.length,'local','locales'),remotes.length && pluralize(remotes.length,'remota')].filter(Boolean).join(', '),
      ...(remotes.length?[remote+' · '+review.destination]:[]),'',...details].join('\n'),'Borrar selección',true)) return
    if (!live()) { notify('Cambió la conexión. Comprueba las ramas antes de borrar.');return }
    await executeCleanup(p.id,{review,selected:chosen})
  }
  async function filters() {
    const value = await choose('Calcular limpieza',[
      {label:'Cambiar rama base',value:'base',note:base},
      {label:'Elegir remoto',value:'remote',note:remote || 'Solo locales'},
      {label:'Fetch y limpiar referencias obsoletas',value:'fetch',disabled:!remote || !permitted(p,'git')}
    ])
    if (value==='base') {
      const next = await choose('Rama base',w.refs.branches.map(r=>({value:r.name,label:r.name,checked:r.name===base})),undefined,finder(w.refs.branches,'Buscar rama'))
      if (next && next!==base) { setBase(next);select(undefined) }
    }
    if (value==='remote') {
      const next = await choose('Remoto',[...w.remotes.map(r=>({value:r.name,label:r.name,note:r.pushUrl})),{value:'',label:'Solo locales'}])
      if (next!==null && next!==(remote??'')) { setRemote(next);select(undefined) }
    }
    if (value==='fetch' && remote && (await git(p,w,{kind:'fetch',remote,prune:true})).status==='done') select(undefined)
  }
  function section(title:string,list:CleanupItem[]) {
    if (!list.length) return null
    const total=list.filter(r=>chosen.includes(r)).length
    return <>
      <Section title={title} end={<Hint>{pluralize(total,'elegida')}</Hint>} />
      {list.map(r=>{
        const on=chosen.includes(r)
        const note=join(blocked(r),r.reason.kind==='pull' && ('Integrada con '+r.reason.ref),
          r.reason.kind==='gone' && ('Ya no existe '+r.reason.upstream),r.environment && 'Parece un entorno. No se elige solo.',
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
    <Title title="Limpiar ramas" subtitle={projectLabel(p)+' · Base '+base} end={<Button small onPress={filters}>Opciones</Button>} />
    {!plan ? <Wait query={q}/> : <Scroll>
      {pulls.isError && <Banner title="No se han podido comprobar las revisiones. Reintentar" onPress={()=>pulls.refetch()}/>}
      {q.data?.protected===null && <Banner title="El servicio no ha confirmado las protecciones. Revisa las ramas antes de borrar." />}
      {!review?.tips && <Banner title="La base no está disponible. Elige otra en Opciones." />}
      {section('Ya están en '+base,plan.inBase.filter(r=>!r.environment))}
      {section('Su rama remota ya no existe',plan.gone.filter(r=>!r.environment))}
      {section('Entornos',items.filter(r=>r.environment && r.scope==='local'))}
      {!!pair.length && <View style={[inset,{marginVertical:8}]}><View style={{backgroundColor:t.panel,borderRadius:12}}>
        <Toggle title={'Borrar también en '+remote} value={pair.every(r=>selected.has(r.key))}
          note={pluralize(pair.length,'copia remota','copias remotas')+' en el mismo commit'}
          change={checked=>{
            const next=new Set(selected)
            for (const r of pair) if (checked) next.add(r.key);else next.delete(r.key)
            select(next)
          }}/>
      </View></View>}
      {section('En '+remote,plan.remote)}
      {!items.length && <Hint style={[inset,{paddingVertical:16}]}>No hay ramas candidatas.</Hint>}
      <Section title="Nunca se limpian" />
      <Hint style={inset}>{[base,...plan.kept.everywhere,...plan.kept.protected,...plan.kept.mine,...plan.inWorktrees].join(', ')}</Hint>
    </Scroll>}
    <Dock><Button style={fill} variant="danger" onPress={apply} disabled={!online || !count || !review?.tips || pulls.isPending || pulls.isError}>
      {count ? 'Borrar '+pluralize(count,'rama')+(remotes.length?' · '+remotes.length+' en '+remote:''):'Elige ramas para borrar'}
    </Button></Dock>
  </>
}
