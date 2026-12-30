import { agentText, MAX_AGENT_TEXT, type MobileTerminal, type Result } from '@adar/mobile-protocol'
import { includedNotes, type WorkMessage } from '../features/reviewModel'
import { addReference, agentKey, clearSubmitted, composerKey, referenceAt, useBuffers } from './buffers'
import { put, useNavigation } from './navigation'

export function eligibleAgent(agents:MobileTerminal[],project:string,chosen:string) {
  return agents.find(t=>t.project===project && !!t.agent && !!t.agentRun && agentKey(t)===chosen)
}
export function launchedAgent(current:MobileTerminal|undefined,launch:Result,agent?:string|null) {
  return !!agent && !!current?.agentRun && current.agent===agent && current.id===launch.session &&
    current.startedAt===launch.startedAt && current.agentRun===launch.agentRun
}
// A raw newline or tab can submit a prompt or trigger completion on the
// other end. Show and validate exactly the single line the Mac will paste.
export function promptText(reference:string) {
  const value=reference.trim().replace(/\t/g,' ').replace(/(?:\r?\n)+/g,' · ')
  const problem=value.length>MAX_AGENT_TEXT?'Shorten the message to 20,000 characters, references included.':
    value && !agentText.safeParse(value).success?'Avoid commands at the start and control characters in the message.':''
  return {value,problem}
}

// A comparison is still private until its notes are in the agent's prompt.
// Link it to the agent process, not the title or the terminal's tab.
export function offerMessage(s:MobileTerminal,message:string,work?:WorkMessage,later=false) {
  const key=composerKey(s)
  const previous=useNavigation.getState().handoffs[key]
  addReference(s,message,work && previous?.scope===work.scope?previous.message:undefined)
  if (work) put('handoffs',key,work)
  put('filters',key,later ? '' : 'add')
}
// The notes stay in the review they came from.
export function forgetReference(s:MobileTerminal) {
  clearSubmitted({[agentKey(s)+'/reference']:useBuffers.getState().messages[agentKey(s)+'/reference'] ?? ''})
  const target=composerKey(s), n=useNavigation.getState()
  const handoffs={...n.handoffs}, agentDrafts={...n.agentDrafts}
  delete handoffs[target]
  delete agentDrafts[target]
  useNavigation.setState({handoffs,agentDrafts})
}
export function trackAgentDraft(s:MobileTerminal,id:string,reference:string) {
  const target=composerKey(s)
  const handoff=useNavigation.getState().handoffs[target]
  const included=handoff && referenceAt(reference,handoff.message)>=0
  put('agentDrafts',target,{id,key:agentKey(s),reference,work:included?handoff:undefined})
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
// The user still reads it there and sends it. Never replay Send and never
// claim the agent acted on the message.
export function finishAgentDraft(project:string,result:Result) {
  if (result.status==='running' || result.status==='unknown') return
  const s=useNavigation.getState()
  const key=Object.keys(s.agentDrafts).find(k=>k.startsWith('compose/'+project+'/') && s.agentDrafts[k].id===result.id)
  if (!key) return
  const agentDrafts={...s.agentDrafts}
  const {key:buffer,reference,work}=agentDrafts[key]
  delete agentDrafts[key]
  if (result.status!=='done') return useNavigation.setState({agentDrafts})
  clearSubmitted({[buffer+'/reference']:reference})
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
