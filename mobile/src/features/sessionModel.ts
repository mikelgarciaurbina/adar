import type { Grant, MobileTerminal, Project } from '@adar/mobile-protocol'
import { accessHelp } from '../connection/permissions'
import type { Detail } from '../stores/navigation'

type Session = Pick<MobileTerminal,'id'|'startedAt'>
type Split = Extract<Detail, {kind:'session'}>

// An empty selection means the user picked a shell. A missing launcher
// must never silently turn a request to start an agent into a new shell.
export function launcherPlan(p: Project, picked: string | undefined, prompt: boolean) {
  const shell = picked === '' && !prompt
  const choice = picked ? p.launchers.find(l => l.id === picked) : undefined
  const name = shell ? 'Terminal' : choice?.name
  if (!name || (prompt && !choice?.agent)) {
    const reason = picked ? 'The chosen launcher is no longer available. Choose another one.' :
      p.grants.includes('agents') ? 'There are no agents available on this Mac.' : accessHelp(['agents'],p)
    return { choice: undefined, name: undefined, reason }
  }
  const required: Grant[] = shell ? ['terminal'] : prompt ? ['agents','terminal','output','files'] :
    choice?.agent ? ['agents'] : ['agents','terminal']
  const reason = !p.available || required.some(g => !p.grants.includes(g)) ? accessHelp(required,p) : undefined
  return { choice, name, reason }
}

// Terminal IDs can survive a relaunch. A restored conversation or a new
// shell at the same ID is still a new process and needs a new selection.
export function terminalTarget(id:string|undefined,startedAt:number|undefined,last:Session|undefined,first?:Session) {
  return id ? {id,startedAt} : last ?? first
}
export function splitSelection(first: Session, other?: Session):Split {
  return { kind:'session', session:first.id, startedAt:first.startedAt,
    ...(other && first.id!==other.id ? {other:other.id,otherAt:other.startedAt} : {}) }
}
export function replacePane(page:Split, pick:Session, second=false):Split {
  if (!page.other || page.otherAt===undefined) return splitSelection(pick)
  if (second) return pick.id===page.session ? page :
    splitSelection({id:page.session,startedAt:page.startedAt},pick)
  return pick.id===page.other ? page : splitSelection(pick,{id:page.other,startedAt:page.otherAt})
}
export function afterClosing(page:Split|Extract<Detail,{kind:'agent'}>,closed:Session):Session|'back'|undefined {
  if (page.session===closed.id && page.startedAt===closed.startedAt) {
    if (page.kind==='session' && page.other && page.otherAt!=null)
      return {id:page.other,startedAt:page.otherAt}
    return 'back'
  }
  if (page.kind==='session' && page.other===closed.id && page.otherAt===closed.startedAt)
    return {id:page.session,startedAt:page.startedAt}
}

// Preserve the last active agent while interacting with the turn itself.
// If only one side hosts an agent, the shell never replaces its activity.
export function sessionAgent(sessions:MobileTerminal[],first:{id:string;startedAt?:number},
  other?:string,otherAt?:number,second=false) {
  function agent(id?:string,at?:number) {
    return sessions.find(t=>t.id===id && t.startedAt===at && t.agent)
  }
  const left=agent(first.id,first.startedAt),right=agent(other,otherAt)
  return second ? right??left : left??right
}
