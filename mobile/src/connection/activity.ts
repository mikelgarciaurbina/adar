import type { MobileTerminal } from '@adar/mobile-protocol'

function title(t: MobileTerminal) {
  if (!t.agent && !t.busy && t.process) return t.process
  return t.title && t.agent && t.title !== t.process ? t.title : t.name === 'Terminal' ? t.process || t.name : t.name
}

// Two launchers can have the same title, project and start time. Number
// collisions in launch order, never in the changing order of the inbox.
// The prefix stays visible on narrow screens. Actions use the session ID.
export function namedSession(t: MobileTerminal, sessions: readonly MobileTerminal[]) {
  const name = title(t)
  let duplicate = false, number = 1
  for (const other of sessions) {
    if (other.id === t.id || other.project !== t.project || title(other) !== name) continue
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
