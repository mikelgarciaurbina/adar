import type { Grant, Project, Selection, Snapshot } from '@adar/mobile-protocol'

// Only rewrite the owner of a key, never a path, draft or message body.
export function projectKeys(moves: ReadonlyMap<string,string>) {
  const key = (value:string) => value.replace(/^((?:locate\.|graph\.|(?:compose|agent|reopened|turn|terminal)\/)?)([0-9a-f]{32})(?=$|[^0-9a-f])/,
    (_, prefix:string, id:string) => prefix + (moves.get(id) ?? id))
  function records<T>(values:Record<string,T>, move?:(item:T)=>T) {
    const next:Record<string,T> = {}
    for (const [name, item] of Object.entries(values)) {
      const dest = key(name)
      if (dest === name) next[name] = item
      else if (!Object.hasOwn(values,dest)) next[dest] = move ? move(item) : item
    }
    return next
  }
  return {key, records}
}

export type Scope = Pick<Project,'id'|'grants'|'available'>
export function accessOf(p:Scope) { return { id:p.id, available:p.available, grants:p.grants } }

/** Only remove access on an event. Newly granted data always comes from a
 * verified snapshot. This also handles the gap between HTTPS and WSS. */
export function narrow(projects: Scope[], access: Selection[]) {
  const grants = new Map(access.map(row => [row.project,row.grants]))
  return projects.flatMap(p => {
    const allowed = grants.get(p.id)
    if (!allowed?.includes('status')) return []
    return [{ ...p, grants: p.grants.filter(g => allowed.includes(g)) }]
  })
}

/** After a restart the Mac lists only the folders it has opened again. One
 * that is missing keeps its grant: hide it, with all that was not saved, and
 * let it come back when it is listed. Only `access`, the Mac's own list of
 * grants, or a folder that no longer exists as such (`retired`) drops it. */
export function settle(before: Scope[], listed: Scope[], access?: Selection[], retired:(id:string)=>boolean=()=>false) {
  const ids = new Set(listed.map(p => p.id))
  const hidden = before.filter(p => !ids.has(p.id) && !retired(p.id)).map(p => ({ ...accessOf(p), available: false }))
  return [...listed, ...(access ? narrow(hidden,access) : hidden)]
}

export function reductions(before: Scope[], after: Scope[]) {
  const current = new Map(after.map(p => [p.id,p]))
  const changed = new Set<string>()
  const removed = new Set<string>()
  const files = new Set<string>()
  const output = new Set<string>()
  const agents = new Set<string>()
  const away = new Set<string>()
  for (const p of before) {
    const next = current.get(p.id)
    const lost = (grant: Grant) => p.grants.includes(grant) && !next?.grants.includes(grant)
    if (!next || lost('status')) removed.add(p.id)
    if (removed.has(p.id) || lost('files')) files.add(p.id)
    if (removed.has(p.id) || lost('output')) output.add(p.id)
    if (output.has(p.id) || lost('agents')) agents.add(p.id)
    if (next && p.available && !next.available) away.add(p.id)
    if (!next || away.has(p.id) || p.grants.some(lost)) changed.add(p.id)
  }
  return { changed, removed, files, output, agents, away }
}
export type Reductions = ReturnType<typeof reductions>

// Keep the last reading across write-only changes. Never introduce a new
// grant, folder or session before the next authenticated snapshot. A lost
// read grant hides that project completely until the Mac supplies fresh data.
export function retainedSnapshot(data:Snapshot, allowed:Scope[], delta:Reductions):Snapshot {
  const next=new Map(allowed.map(p=>[p.id,p]))
  const visible=new Set(data.projects.filter(p=>!delta.changed.has(p.id) ||
    (next.get(p.id)?.available && !delta.files.has(p.id) && !delta.output.has(p.id))).map(p=>p.id))
  const projects=data.projects.filter(p=>visible.has(p.id)).map(p=>{
    const row=p.parent && !visible.has(p.parent) ? {...p,parent:undefined,location:undefined} : p
    if (!delta.changed.has(p.id)) return row
    const grants=p.grants.filter(g=>next.get(p.id)?.grants.includes(g))
    const launchers=grants.includes('agents') || grants.includes('terminal') ? p.launchers : []
    return {...row,grants,launchers}
  })
  const terminals=data.terminals.filter(t=>visible.has(t.project)).map(t=>delta.changed.has(t.project) ?
    {...t,pendingImages:undefined,request:undefined,controller:undefined} : t)
  return {...data,projects,terminals,unopened:undefined}
}

// A caller that just launched a terminal needs a snapshot *started after*
// that launch. Share one trailing read across all requests during a read.
export function refreshQueue(load:()=>Promise<void>) {
  let active: Promise<void> | undefined
  let next: Promise<void> | undefined
  function start(): Promise<void> {
    next=undefined
    active=load().finally(()=>{active=undefined})
    return active
  }
  return () => active ? (next ??= active.then(start)) : start()
}
