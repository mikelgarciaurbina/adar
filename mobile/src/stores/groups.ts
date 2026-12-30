// Mobile organization is private to the pairing. It cannot change which folders
// the Mac shares. Never store paths or the contents of the Mac's project list.
import { create } from 'zustand'
import { z } from 'zod'
import type { Project } from '@adar/mobile-protocol'
import { fieldByField, keep, recover } from '../connection/vault'
import { projectKeys } from '../connection/scope'
import { shortProject } from '../features/projectModel'

const group = z.object({ id: z.string(), name: z.string(), color: z.string(), icon: z.string(), local:z.boolean().optional() })
const settings = z.object({
  groups: group.array(), assigned: z.record(z.string(), z.string()), folded: z.string().array(),
  closed: z.string().array(), order: z.string().array(), aliases: z.record(z.string(), z.string())
})
type State = z.infer<typeof settings>
export type Group = z.infer<typeof group>
const initial = (): State => ({ groups: [], assigned: {}, folded: [], closed: [], order: [], aliases: {} })
export const useGroups = create<State & { device: string }>(() => ({ ...initial(), device: '' }))
let generation = 0
let revision = 0
let saved = initial()

export function clearGroups() {
  generation++
  saved = initial()
  useGroups.setState({ ...saved, device: '' })
}
export async function initializeGroups(device: string) {
  clearGroups()
  const serial = generation
  // How folders are arranged on this device must never keep the Mac out of
  // reach. What cannot be read of it goes back to the Mac's own groups.
  const values = await recover('groups.' + device, fieldByField(settings,initial()), initial(), initial())
  if (generation !== serial) return
  // Older clients could save a style for the empty ID. "Sin grupo" must
  // always use each project's own name, color and icon.
  saved = { ...values, groups: values.groups.filter(g => g.id) }
  useGroups.setState({ ...saved, device })
}

// Pass the ID visible when opening a dialog, and apply the change to the
// current state. The vault serializes writes. Roll back to the last durable
// value only when a failure still belongs to this pairing and latest edit.
export async function arrange(device: string, change: (current: State) => Partial<State>) {
  const state = useGroups.getState()
  if (!device || state.device !== device) return false
  const values = settings.parse({ ...state, ...change(state) })
  const serial = generation
  const next = ++revision
  useGroups.setState(values)
  try {
    await keep('groups.' + device, values)
    if (generation !== serial) return false
    saved = values
    return true
  } catch (error) {
    if (generation !== serial) return false
    if (next === revision) useGroups.setState(saved)
    throw error
  }
}

export function migrateGroups(moves: ReadonlyMap<string,string>) {
  const {device, assigned, aliases, closed} = useGroups.getState()
  if (![...Object.keys(assigned), ...Object.keys(aliases), ...closed].some(id => moves.has(id))) return
  const {key, records} = projectKeys(moves)
  void arrange(device, current => ({
    assigned:records(current.assigned), aliases:records(current.aliases), closed:[...new Set(current.closed.map(key))]
  })).catch(() => undefined)
}

export function groupList(state: State, projects: Project[], includeEmpty = false) {
  const groups = new Map(state.groups.filter(g => g.id).map(g => [g.id,g]))
  for (const p of projects) {
    if (!groups.has(p.groupId)) groups.set(p.groupId, { id: p.groupId, name: p.group || 'Sin grupo', color: p.color, icon: p.groupIcon ?? 'folder' })
  }
  if (includeEmpty && !groups.has('')) groups.set('', { id:'', name:'Sin grupo', color:'mist', icon:'folder' })
  const position = (id: string) => state.order.includes(id) ? state.order.indexOf(id) : state.order.length
  return [...groups.values()].sort((a,b) => position(a.id) - position(b.id))
}

export function displayProjects(state:State,projects:Project[]) {
  // A local assignment stores an ID. Unless the person explicitly changes
  // its appearance, a Mac group still follows its live name, icon and color.
  const current=new Map(groupList(state,projects).map(g=>[g.id,g]))
  const rows=projects.map(p=>displayProject(state,p,current))
  // Two unambiguous Mac projects can acquire the same visible name after a
  // local alias or regrouping. Keep the distinction on the display copy only.
  const byName=new Map<string, number[]>()
  rows.forEach((row,i)=>{
    const key=shortProject(row).normalize('NFC').toLocaleLowerCase()
    const matches=byName.get(key)
    if (matches) matches.push(i)
    else byName.set(key,[i])
  })
  for (const indices of byName.values()) {
    if (indices.length===1) continue
    const origins=indices.map(i=>projects[i].name===rows[i].name && projects[i].group
      ? 'Grupo '+projects[i].group : shortProject(projects[i]))
    const distinct=new Set(origins.map(s=>s.normalize('NFC').toLocaleLowerCase())).size===indices.length
    let length=6
    while (!distinct && length<32 && new Set(indices.map(i=>rows[i].id.slice(0,length))).size<indices.length) length++
    indices.forEach((i,j)=>{
      const row=rows[i]
      const hint=distinct ? origins[j]+' (Mac)' : row.id.slice(0,length)
      const path=!row.parent && row.location===row.id.slice(0,6) ? undefined : row.location
      row.location=[path,hint].filter(Boolean).join(' · ')
    })
  }
  return rows
}
export function displayProject(state: State, project: Project, current?:Map<string,Group>): Project {
  const id = project.groupSession ? project.groupId : state.assigned[project.id] ?? project.groupId
  const g = id ? current?.get(id) ?? state.groups.find(g => g.id === id) : undefined
  const name = state.aliases[project.id] || project.name
  const location=project.parent ? project.location : project.location?.replace(/^· /,'')
  return { ...project, name, location, groupId: id, group: g?.name ?? (!id ? '' : id===project.groupId ? project.group : 'Grupo del Mac'),
    groupIcon: g?.icon ?? (id && id===project.groupId ? project.groupIcon : undefined), color: g?.color ?? project.color }
}

export function orderGroups(visible: string[], previous: string[]) {
  return [...new Set([...visible,...previous])]
}
export function changeGroup(device:string, group:Group, visible:string[]) {
  if (!group.id) return Promise.resolve(false)
  return arrange(device, current => ({
    groups: [...current.groups.filter(g => g.id !== group.id), group],
    order: orderGroups([...visible,group.id],current.order)
  }))
}
export function assignGroup(device:string, group:Group, projects:string[], visible:string[]) {
  return arrange(device, current => {
    const assigned = { ...current.assigned }
    for (const id of projects) assigned[id] = group.id
    const add = group.id && group.local && !current.groups.some(g => g.id === group.id)
    return { assigned, groups: add ? [...current.groups,group] : current.groups,
      order: orderGroups([...visible,group.id],current.order) }
  })
}
export function followMac(device:string,project:string) {
  return arrange(device,current=>{
    const assigned={...current.assigned}
    delete assigned[project]
    return {assigned}
  })
}
export function resetGroup(device:string,id:string) {
  if (!id) return Promise.resolve(false)
  return arrange(device,current=>({
    groups:current.groups.filter(g=>g.id!==id),
    assigned:Object.fromEntries(Object.entries(current.assigned).filter(([,target])=>target!==id)),
    folded:current.folded.filter(group=>group!==id), order:current.order.filter(group=>group!==id)
  }))
}
export function closeLocal(device: string, project: string, closed = true) {
  return arrange(device, current => {
    const list = current.closed.filter(id => id !== project)
    return { closed: closed ? [project,...list] : list }
  })
}
