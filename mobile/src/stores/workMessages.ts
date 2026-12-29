import { agentText, MAX_AGENT_TEXT, type MobileTerminal, type Result } from '@adar/mobile-protocol'
import { includedNotes, type WorkMessage } from '../features/reviewModel'
import { addReference, agentKey, clearPrepared, clearSubmitted, composerKey, referenceAt, useBuffers } from './buffers'
import { put, useNavigation } from './navigation'

export function eligibleAgent(agents:MobileTerminal[],project:string,chosen:string) {
  return agents.find(t=>t.project===project && !!t.agent && !!t.agentRun && agentKey(t)===chosen)
}
export function launchedAgent(current:MobileTerminal|undefined,launch:Result,agent?:string|null) {
  return !!agent && !!current?.agentRun && current.agent===agent && current.id===launch.session &&
    current.startedAt===launch.startedAt && current.agentRun===launch.agentRun
}
// A raw newline or tab can submit a prompt or trigger completion on the
// other end. Confirm and validate exactly the single line the Mac will paste.
export function composerText(text:string,reference='') {
  const value=[reference,text.trim()].filter(Boolean).join(' ').replace(/\t/g,' ').replace(/(?:\r?\n)+/g,' · ').trim()
  const problem=value.length>MAX_AGENT_TEXT?'Acorta el mensaje a 20.000 caracteres, incluidas las referencias.':
    value && !agentText.safeParse(value).success?'Evita comandos al inicio y caracteres de control en el mensaje.':''
  return {value,problem}
}

// A comparison is still private when the user has only opened a composer.
// Link it to the agent process, not the title or the terminal's tab.
export function offerMessage(s:MobileTerminal,message:string,work?:WorkMessage) {
  const key=composerKey(s)
  const previous=useNavigation.getState().handoffs[key]
  addReference(s,message,work && previous?.scope===work.scope?previous.message:undefined)
  if (work) put('handoffs',key,work)
  put('filters',key,'open')
}
export function trackAgentDraft(s:MobileTerminal,id:string,text:string,reference:string,attachment:string) {
  const target=composerKey(s)
  const handoff=useNavigation.getState().handoffs[target]
  const included=handoff && referenceAt(reference,handoff.message)>=0
  put('agentDrafts',target,{id,key:agentKey(s),text,reference,attachment,work:included?handoff:undefined})
}

export function forgetEndedHandoffs(agents:MobileTerminal[]) {
  const s=useNavigation.getState()
  const live=new Set(agents.filter(t=>t.agent).map(composerKey))
  const gone=Object.keys(s.handoffs).filter(key=>!live.has(key))
  if (!gone.length) return
  const handoffs={...s.handoffs}
  for (const key of gone) delete handoffs[key]
  useNavigation.setState({handoffs})
}

// 'done' confirms only that the Mac put the message in the chosen PTY.
// The user still reviews it and presses Enter there. Never replay Enter
// and never claim the agent acted on the message.
export function finishAgentDraft(project:string,result:Result) {
  if (result.status==='running' || result.status==='unknown') return
  const s=useNavigation.getState()
  const key=Object.keys(s.agentDrafts).find(k=>k.startsWith('compose/'+project+'/') && s.agentDrafts[k].id===result.id)
  if (!key) return
  const agentDrafts={...s.agentDrafts}
  const {key:buffer,text,reference,attachment,work}=agentDrafts[key]
  delete agentDrafts[key]
  if (result.status!=='done') return useNavigation.setState({agentDrafts})
  clearPrepared(buffer,text,reference,attachment)
  const handoffs={...s.handoffs}
  if (handoffs[key]===work || !useBuffers.getState().messages[buffer+'/reference']) delete handoffs[key]
  if (!work) return useNavigation.setState({agentDrafts,handoffs})
  const {scope,notes,head,tip,draft}=work
  const current=s.notes[scope]??[]
  const included=includedNotes({notes,message:work.message})
  const confirmed=current.map(n=>!n.prepared && included.has(n)?{...n,prepared:true}:n)
  const sources={...s.sources}
  if (clearSubmitted({[scope+'/message']:draft})) delete sources[scope]
  // Do not move a newer explicit review backwards after a late receipt.
  const newer=s.work[scope] && s.work[scope]!==work.previous
  useNavigation.setState({
    agentDrafts,handoffs,sources,notes:{...s.notes,[scope]:confirmed},
    ...(!newer?{work:{...s.work,[scope]:{head,tip}},filters:{...s.filters,[scope+'/changes']:'new'}}:{})
  })
}
