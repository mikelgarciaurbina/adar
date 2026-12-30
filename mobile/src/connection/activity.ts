import { agentTask } from '@adar/core/agentTask'
import type { MobileTerminal } from '@adar/mobile-protocol'

function title(t: MobileTerminal, folder: string) {
  if (!t.agent && !t.busy && t.process) return t.process
  const task = t.title && t.agent && agentTask({title:t.title,agent:t.agent,folders:[folder],own:[t.name,t.process]})
  return task || (t.name === 'Terminal' ? t.process || t.name : t.name)
}

// Two launchers can have the same title, project and start time. Number
// collisions in launch order, never in the changing order of the inbox.
// The prefix stays visible on narrow screens. Actions use the session ID.
// `folder` is the name of its project, which some agents add to their title.
export function namedSession(t: MobileTerminal, sessions: readonly MobileTerminal[], folder = '') {
  const name = title(t, folder)
  let duplicate = false, number = 1
  for (const other of sessions) {
    if (other.id === t.id || other.project !== t.project || title(other, folder) !== name) continue
    duplicate = true
    if (other.startedAt < t.startedAt || (other.startedAt === t.startedAt && other.id < t.id)) number++
  }
  return duplicate ? number + ' · ' + name : name
}

export function recentAgent(t:MobileTerminal, visit?:number) {
  return !!t.agent && (t.state==='needs-you' || !!visit && !!t.known && t.since>visit)
}

// The Mac owns both timestamps. The phone's clock might be different.
// Unknown activity never counts as a completed turn.
export type Alerts={needs:boolean;finished:boolean;reviews:boolean}
export const allAlerts:Alerts={needs:true,finished:true,reviews:true}
export function onReturn(rows:MobileTerminal[], visit:number|undefined, muted:string[], shown?:string,alerts:Alerts=allAlerts) {
  if (!visit) return
  let pending=0, finished=0
  for (const t of rows) {
    if (t.id===shown || muted.includes(t.project) || !recentAgent(t,visit)) continue
    if (t.state==='needs-you' && alerts.needs) pending++
    if (t.state==='finished' && alerts.finished) finished++
  }
  if (!pending && !finished) return
  const details=['Desde tu última visita',
    pending===1?'1 respuesta pendiente':pending?pending+' respuestas pendientes':undefined,
    finished===1?'1 turno terminado':finished?finished+' turnos terminados':undefined]
  return details.filter(Boolean).join(' · ')
}

// A provider can report an older or invalid timestamp. The Mac, not an
// independently skewed phone clock, defines the window of this visit.
export function timely(iso:string,visit:number|undefined,at:number) {
  const event=Date.parse(iso)
  return visit!==undefined && event>visit && event<=at
}
