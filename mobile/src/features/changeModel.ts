import { pluralize } from '@adar/core/plural'
import type { Target, Workspace } from '@adar/mobile-protocol'
import type { Change } from './git'

// The letter in a list, and what a screen reader says for it.
export const fileMarks:Record<Change['status'],readonly [letter:string,name:string]>={
  added:['A','Nuevo'],untracked:['A','Nuevo'],modified:['M','Modificado'],deleted:['D','Eliminado'],renamed:['R','Renombrado'],
  copied:['C','Copiado'],typechange:['T','Cambió de tipo'],conflicted:['!','En conflicto']
}
export function lineCounts({additions,deletions,binary}:Pick<Change,'additions'|'deletions'|'binary'>) {
  if (binary) return 'binario'
  return [additions && pluralize(additions,'línea añadida','líneas añadidas'),
    deletions && pluralize(deletions,'línea quitada','líneas quitadas')].filter(Boolean).join(', ')
}
// Git lists these, but the Mac takes no order about them from a phone.
export const macReasons:Record<NonNullable<Change['macOnly']>,string>={
  repository:'Es otro repositorio',submodule:'Es un submódulo',link:'Es un enlace',name:'El móvil no puede usar su nombre o su sitio'
}
export const selectable=(file:Pick<Change,'path'|'macOnly'>)=>!file.macOnly

export type Entry = { file:Change; target:Target; partial:boolean }
export function localFiles({status}:Pick<Workspace,'status'>,split:boolean) {
  const staged:Change[]=status.staged,unstaged:Change[]=status.unstaged
  const prepared = new Set(staged.map(f => f.path))
  const dirty = new Set(unstaged.map(f => f.path))
  const rest: Entry[] = unstaged.filter(selectable)
    .map(file => ({ file, target:{kind:'unstaged',path:file.path},partial:prepared.has(file.path) }))
  const ready: Entry[] = staged.filter(file => selectable(file) && (split || !dirty.has(file.path)))
    .map(file => ({file,target:{kind:'staged',path:file.path},partial:dirty.has(file.path)}))
  const outside=new Map([...unstaged,...staged].filter(f=>f.macOnly).map(f=>[f.path,{file:f,prepared:prepared.has(f.path)}]))
  return { rest,ready,outside:[...outside.values()],count:new Set([...rest,...ready].map(e=>e.file.path)).size }
}

// What a commit takes, and what stays out. «Todo» leaves out what only the
// Mac can add. A commit of the index has whatever is in it already.
export function commitFiles({status}:Pick<Workspace,'status'>,all:boolean,paths?:string[]) {
  const staged:Change[]=status.staged,unstaged:Change[]=status.unstaged
  const inside=(file:Change,prepared:boolean)=>paths ? paths.includes(file.path) : all ? selectable(file) : prepared
  const prepared=staged.filter(f=>inside(f,true)),added=unstaged.filter(f=>inside(f,false))
  const others=[...staged.filter(f=>!inside(f,true)).map(file=>({file,prepared:true})),
    ...unstaged.filter(f=>!inside(f,false)).map(file=>({file,prepared:false}))]
  return {prepared,added,others,count:prepared.length+added.length}
}
