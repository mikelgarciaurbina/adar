import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { CircleAlert, GitCommitHorizontal } from 'lucide-react-native'
import type { Project } from '@adar/mobile-protocol'
import { Button, Card, Empty, Hint, Label, Scroll, Title, center, fill, row } from '../components/ui'
import { confirm } from '../components/dialogs'
import { cancel, useOnline, type Job } from '../connection/session'
import { show } from '../stores/navigation'
import { useTheme } from '../theme'
import { projectLabel } from './projectModel'

export function StopButton({p,job,small,target}:{p:Project;job:Job;small?:boolean;target?:string}) {
  const online=useOnline()
  const [busy,setBusy]=useState(false)
  const clone=job.kind==='clone'
  const modules=job.kind==='submodules'
  const name=modules?'las próximas actualizaciones':clone?'la clonación':job.kind==='merge'?'el merge':'el commit'
  async function stop() {
    if (busy || job.stopping || !online || job.result?.status!=='running') return
    const note=modules?'Git terminará la carpeta actual en '+projectLabel(p)+'. Las carpetas ya actualizadas se conservan. Podrás revisar las pendientes por separado.':clone ? 'Git intentará detener la descarga en '+(target || projectLabel(p))+'. Puede quedar una carpeta parcial. Compruébala en el Mac antes de repetir.' :
      'Git interrumpirá la operación y sus hooks en '+projectLabel(p)+'. Si ya se guardó, verás el commit en el resultado.'
    if (!await confirm('Detener '+name,note,'Detener',true)) return
    setBusy(true)
    try { await cancel(job) } finally { setBusy(false) }
  }
  return <Button small={small} variant="danger" busy={busy} disabled={!online || job.stopping || job.result?.status!=='running'}
    onPress={stop}>{job.stopping?'Deteniendo…':modules?'Parar tras esta carpeta':small?'Detener':'Detener '+name}</Button>
}

export function CommitProgress({p,job,title}:{p:Project;job:Job;title?:string}) {
  const t=useTheme()
  const [now,set]=useState(Date.now)
  const unknown=job.result?.status==='unknown'
  const elapsed=Math.max(0,Math.floor((now-job.at)/1000))
  useEffect(()=>{
    if (unknown) return
    const timer=setInterval(()=>set(Date.now()),1000)
    return ()=>clearInterval(timer)
  },[unknown])
  return <>
    <Title title="Nuevo commit" subtitle={projectLabel(p)} />
    {unknown ? <Empty icon={CircleAlert} title="Commit sin confirmar"
      note="Tu borrador sigue aquí. Comprueba en el Mac si el commit se guardó antes de volver a intentarlo.">
      <Button variant="main" onPress={()=>show({kind:'activityResult'})}>Comprobar resultado</Button>
    </Empty> :
    <Scroll style={[center,{flexGrow:1,padding:24,gap:16}]}>
      <ActivityIndicator size="large" color={t.accent} />
      <Label strong size={21} style={{textAlign:'center'}}>{job.stopping?'Deteniendo el commit…':'Comprobando antes de guardar'}</Label>
      <Label size={15} color={t.mid} style={{maxWidth:410,textAlign:'center'}}>{job.stopping?
        'Has pedido detenerlo. Esperamos a que el Mac confirme si llegó a guardarse.':
        'Git prepara el commit en el Mac. Los hooks del proyecto pueden tardar.'}</Label>
      <Card style={{alignSelf:'center',width:'100%',maxWidth:456}}>
        <View style={[row,{padding:14}]}>
          <GitCommitHorizontal color={t.mid} size={19}/>
          <Label size={14} lines={3} style={fill}>{title||p.name}</Label>
          <Hint mono>{elapsed} s</Hint>
        </View>
      </Card>
      <StopButton p={p} job={job}/>
      <Hint style={{maxWidth:394,textAlign:'center'}}>{job.stopping?'Verás el resultado aquí cuando termine.':'Si lo detienes a tiempo, conservarás el borrador.'}</Hint>
    </Scroll>}
  </>
}
