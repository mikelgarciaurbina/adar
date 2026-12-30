import { pluralize } from '@adar/core/plural'
import { action, remoteAddress, type Action, type Project } from '@adar/mobile-protocol'

export type Adding = 'open' | 'init' | 'clone'
type Create = Extract<Action,{kind:Adding}>

export function locationsFor(projects:Project[], kind:Adding) {
  return projects.filter(p=>p.plain && !p.groupSession && p.available && p.grants.includes('git') &&
    (kind==='open'||p.grants.includes('edit')))
}

export function projectAction(kind:Adding,name:string,url:string,initial:string) {
  const branch=initial.trim()
  const folder=name.trim()
  if (kind==='clone' && url.trim() && !remoteAddress.safeParse(url.trim()).success)
    return {error:'Usa HTTPS o SSH sin credenciales, parámetros ni enlaces locales.'}
  if (kind!=='init' && folder && !action.safeParse({kind:'open',folder}).success)
    return {error:'Escribe el nombre de una subcarpeta, sin barras ni rutas.'}
  if (kind!=='open' && branch && !action.safeParse({kind:'init',branch}).success)
    return {error:'Comprueba el nombre de la rama.'}
  if (kind==='init' ? !branch : !folder || kind==='clone' && !url.trim()) return {}
  const value:Create=kind==='init'?{kind,branch}:kind==='open'?{kind,folder}:
    {kind,url:url.trim(),folder,...(branch?{branch}:{})}
  return {value}
}

export function shortProject(p:Project) {
  const path=p.location?.endsWith('/'+p.name) ? p.location : [p.name,p.location].filter(Boolean).join(' · ')
  return [p.group,path].filter(Boolean).join(' / ')
}

export function branch(p: Project) {
  if (p.gitPending) return 'Estado de Git pendiente'
  return p.groupSession ? 'Sesiones de grupo' : p.plain ? 'Carpeta' : p.branch ?? p.sha?.slice(0,8) ?? 'Sin commits'
}
export const projectLabel = (p: Project) => [shortProject(p), branch(p)].filter(Boolean).join(' / ')

// A worktree says whose it is, or only that it is one when this device
// cannot see the main repository.
export const worktree = (p: Project) => p.worktreeOf === undefined ? '' : p.worktreeOf ? 'worktree de ' + p.worktreeOf : 'worktree'
export const projectNote = (p: Project) => [branch(p), worktree(p), p.location].filter(Boolean).join(' · ')

type Look = { id: string; name: string; color: string; icon: string; local?: boolean }
// The Mac does not send a group's folder. Two groups with the same name are
// told apart by the projects they hold.
export function groupNote(g: Look, groups: Look[], projects: Project[]) {
  if (!groups.some(other => other.id !== g.id && other.name === g.name)) return ''
  const names = projects.filter(p => p.groupId === g.id && !p.groupSession).map(p => p.name)
  return names.slice(0,2).join(', ') + (names.length > 2 ? ' y ' + (names.length - 2) + ' más' : '')
}
// Only what the user changed. An icon or a colour chosen on the Mac may be in
// none of the lists offered here, and has to stay as it is.
export function restyle({ id,name,color,icon,local }: Look, field: 'name' | 'icon' | 'color', value: string): Look {
  return { id,name,color,icon,local,[field]:value }
}

// Keep the visible name first for voice commands. The group disambiguates
// repositories with the same name, even when the heading is off screen.
export function projectRowLabel(p: Project, note: string, pending: boolean, recent: boolean) {
  const identity = [p.name, p.group && 'Grupo ' + p.group, note]
  if (!p.available) return identity.filter(Boolean).join(', ')
  const status = [
    p.active && !recent && 'Activa en el Mac',
    pending && 'Un agente necesita respuesta',
    p.conflicts && pluralize(p.conflicts,'conflicto'),
    p.changes && pluralize(p.changes,'cambio'),
    p.ahead && pluralize(p.ahead,'commit') + ' por subir',
    p.behind && pluralize(p.behind,'commit') + ' por traer'
  ]
  return [...identity, ...status].filter(Boolean).join(', ')
}

export function matchesProject(p:Project,original:Project|undefined,query:string) {
  const normal=(s:string)=>s.normalize('NFD').toLocaleLowerCase().replace(/\p{M}/gu,'')
  const terms=normal(query.trim()).split(/\s+/)
  const text=normal([p.name,p.group,p.location,original?.name,original?.group,p.branch,p.sha].filter(Boolean).join(' '))
  return terms.every(q=>text.includes(q))
}
