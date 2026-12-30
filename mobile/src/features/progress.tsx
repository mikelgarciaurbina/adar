import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { CircleAlert, GitCommitHorizontal } from '../components/icons'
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
  const name=modules?'the next updates':clone?'the clone':'the commit'
  async function stop() {
    if (busy || job.stopping || !online || job.result?.status!=='running') return
    const note=modules?'Git will finish the current folder in '+projectLabel(p)+'. Folders already updated are kept. You can review the pending ones separately.':clone ? 'Git will try to stop the download in '+(target || projectLabel(p))+'. A partial folder may be left. Check it on the Mac before repeating.' :
      'Git will interrupt the operation and its hooks in '+projectLabel(p)+'. If it was already saved, you will see the commit in the result.'
    if (!await confirm('Stop '+name,note,'Stop',true)) return
    setBusy(true)
    try { await cancel(job) } finally { setBusy(false) }
  }
  return <Button small={small} variant="danger" busy={busy} disabled={!online || job.stopping || job.result?.status!=='running'}
    onPress={stop}>{job.stopping?'Stopping…':modules?'Stop after this folder':small?'Stop':'Stop '+name}</Button>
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
    <Title title="New commit" subtitle={projectLabel(p)} />
    {unknown ? <Empty icon={CircleAlert} title="Commit unconfirmed"
      note="Your draft is still here. Check on the Mac whether the commit was made before trying again.">
      <Button variant="main" onPress={()=>show({kind:'activityResult'})}>Check result</Button>
    </Empty> :
    <Scroll style={[center,{flexGrow:1,padding:24,gap:16}]}>
      <ActivityIndicator size="large" color={t.accent} />
      <Label strong size={21} style={{textAlign:'center'}}>{job.stopping?'Stopping the commit…':'Checking before committing'}</Label>
      <Label size={15} color={t.mid} style={{maxWidth:410,textAlign:'center'}}>{job.stopping?
        'You asked to stop it. Waiting for the Mac to confirm whether it was made.':
        'Git is preparing the commit on the Mac. The project’s hooks can take a while.'}</Label>
      <Card style={{alignSelf:'center',width:'100%',maxWidth:456}}>
        <View style={[row,{padding:14}]}>
          <GitCommitHorizontal color={t.mid} size={19}/>
          <Label size={14} lines={3} style={fill}>{title||p.name}</Label>
          <Hint mono>{elapsed} s</Hint>
        </View>
      </Card>
      <StopButton p={p} job={job}/>
      <Hint style={{maxWidth:394,textAlign:'center'}}>{job.stopping?'You will see the result here when it finishes.':'If you stop it in time, you keep the draft.'}</Hint>
    </Scroll>}
  </>
}
