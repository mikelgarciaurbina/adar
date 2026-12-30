import type { Project, Target, Workspace } from '@adar/mobile-protocol'
import { pluralize } from '@adar/core/plural'
import { AccessNote, Button, Dock, fill } from '../components/ui'
import { permitted, useOnline } from '../connection/session'
import { here, pop } from '../stores/navigation'
import { git } from './git'
import { reviewDiscard } from './discard'
import type { Cell, Diff } from './diffModel'

type Mode = 'stage'|'unstage'|'discard'

// Images and mode-only changes have no hunks. They still have one exact
// reviewed version. A missing range must never turn into a whole-file edit.
export function FileActions({p,w,target,data,context,blocked,selected=[],partial}:{
  p:Project;w:Workspace;target:Target;data:Diff;context:number;blocked?:boolean
  selected?:Cell[];partial?:(mode:Mode)=>Promise<void>
}) {
  const online=useOnline()
  const {kind:side,path}=target
  if (side!=='staged' && side!=='unstaged' || path!==data.path ||
      !w.status[side].some(f=>f.path===path) || w.status.conflicted.some(f=>f.path===path)) return null
  if (!permitted(p,'git')) return <AccessNote grant="git"/>
  const prepared=side==='staged'
  const count=selected.length
  const writable=online && !blocked && permitted(p,'files') && (!count || !!partial)
  const mayDiscard=writable && !prepared && permitted(p,'edit') && w.state==='none' && !w.status.conflicted.length
  async function apply(mode:Mode) {
    if (!writable || (side!=='unstaged' && side!=='staged')) return
    const page=here()
    if (mode==='discard' && (!mayDiscard || !await reviewDiscard(p,data,selected))) return
    if (count) return partial?.(mode)
    await git(p,w,{kind:mode,paths:[path],reviewed:{source:side,context,version:data.version}})
    if (here()===page) pop()
  }
  return <Dock>
    {!prepared && <Button variant="danger" disabled={!mayDiscard} onPress={()=>apply('discard')}>Descartar</Button>}
    <Button style={fill} variant="main" disabled={!writable} onPress={()=>apply(prepared?'unstage':'stage')}>
      {count ? (prepared?'Quitar ':'Preparar ')+pluralize(count,'línea')+(prepared?' de preparados':'') :
        prepared?'Quitar de preparados':'Preparar archivo'}
    </Button>
  </Dock>
}
