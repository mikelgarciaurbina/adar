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

// Keep the visible name first for voice commands. The group disambiguates
// repositories with the same name, even when the heading is off screen.
export function projectRowLabel(p: Project, note: string, pending: boolean, recent: boolean) {
  const identity = [p.name, p.group && 'Grupo ' + p.group, note]
  if (!p.available) return identity.filter(Boolean).join(', ')
  const status = [
    p.active && !recent && 'Activa en el Mac',
    pending && 'Un agente necesita respuesta',
    p.conflicts && (p.conflicts === 1 ? '1 conflicto' : p.conflicts + ' conflictos'),
    p.changes && (p.changes === 1 ? '1 cambio' : p.changes + ' cambios'),
    p.ahead && (p.ahead === 1 ? '1 commit por subir' : p.ahead + ' commits por subir'),
    p.behind && (p.behind === 1 ? '1 commit por traer' : p.behind + ' commits por traer')
  ]
  return [...identity, ...status].filter(Boolean).join(', ')
}

export function matchesProject(p:Project,original:Project|undefined,query:string) {
  const normal=(s:string)=>s.normalize('NFD').toLocaleLowerCase().replace(/\p{M}/gu,'')
  const terms=normal(query.trim()).split(/\s+/)
  const text=normal([p.name,p.group,p.location,original?.name,original?.group,p.branch,p.sha].filter(Boolean).join(' '))
  return terms.every(q=>text.includes(q))
}
