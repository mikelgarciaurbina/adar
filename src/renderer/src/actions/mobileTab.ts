import type { AdarEvent } from '@shared/types'
import type { TabState } from '@shared/mobileTab'
import { mobileTabReply } from '@renderer/api/client'
import { toast } from '@renderer/components/common/toast'
import { useApp } from '@renderer/store/appStore'
import { useEditor } from '@renderer/components/editor/editorStore'
import { useTerminals } from '@renderer/components/terminal/terminalStore'

type Request=Extract<AdarEvent,{type:'mobile-tab'}>

function stateOf(path:string):TabState {
  const app=useApp.getState()
  const terminals=useTerminals.getState()
  const docs=Object.values(useEditor.getState().docs).filter(d=>d.repo===path)
  const tab=app.tabs.find(t=>t.path===path)
  return {
    open:!!tab,
    busy:!app.ready || !terminals.ready || !!terminals.starting[path] || !!app.modal ||
      (!!tab && ['rebase','conflict','review','work-review'].includes(tab.center.kind)) ||
      Object.keys(app.busy).some(k=>k.endsWith(':'+path)) || docs.some(d=>d.saving || d.phase==='loading'),
    edits:docs.filter(d=>d.dirty).map(d=>d.draft?'Borrador':d.name),
    commitDraft:!!(tab?.draft.summary || tab?.draft.description || tab?.draft.amend)
  }
}

// Only the desktop can safely decide whether its editors and panes can
// close. A final round trip rechecks access and the exact running processes.
export async function mobileTab(request:Request) {
  const {id,path,sessions,expires,mode}=request
  const valid=()=>{
    if (Date.now()>=expires) return false
    const state=stateOf(path)
    if (state.busy || state.open!==(mode==='close')) return false
    if (mode==='open') return true
    if (state.edits.length || state.commitDraft) return false
    const live=Object.values(useTerminals.getState().infos).filter(t=>t.owner===path)
    return live.length===sessions.length && live.every(t=>sessions.includes(t.id))
  }
  const authorize=()=>mobileTabReply({id,type:'authorize'})
  if (mode==='inspect') {
    await mobileTabReply({id,type:'inspect',state:stateOf(path)})
    return
  }
  let done=false
  try {
    if (!valid()) return
    const store=useApp.getState()
    if (mode==='close') {
      await store.closeTab(path,{sessions,valid,authorize})
      done=!useApp.getState().tabs.some(t=>t.path===path)
    } else if (await authorize() && valid()) {
      // Read through the normal desktop path, including repository trust.
      const last=store.closed.find(t=>t.path===path)
      const opened=await store.openRepo(path,{at:last?.index,folder:request.plain,background:true})
      done=opened===path
      if (done && last) useApp.setState(s=>({closed:s.closed.filter(t=>t!==last)}))
    }
  } finally {
    await mobileTabReply({id,type:'result',done})
    if (done && request.device) toast.info(request.device+(mode==='open'?' opened ':' closed ')+path.split('/').pop())
  }
}
