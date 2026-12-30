import type { Workspace } from '@adar/mobile-protocol'
import { selectable } from './changeModel'
import type { Change } from './git'

// Stashing a path includes its whole worktree file. Show it once even if
// it also has staged changes, and never one only the Mac can touch. The Mac resolves both sides of a rename.
export function stashChoices(status:Workspace['status']) {
  const staged:Change[]=status.staged.filter(selectable),unstaged:Change[]=status.unstaged.filter(selectable)
  const ready=new Map(staged.map(f=>[f.path,f]))
  const other=new Map(unstaged.map(f=>[f.path,f]))
  return [...new Set([...ready.keys(),...other.keys()])].sort((a,b)=>a.localeCompare(b)).map(path=>{
    const a=ready.get(path),b=other.get(path)
    const old=a?.oldPath??b?.oldPath
    const state=a&&b?'Parcialmente preparado':a?'Preparado':b?.status==='untracked'?'Nuevo':'Sin preparar'
    return {value:path,label:path,note:[state,old && 'Antes · '+old].filter(Boolean).join('\n')}
  })
}
export function stashTitle(stash:Workspace['refs']['stashes'][number]) {
  const prefix=stash.branch && 'On '+stash.branch+': '
  return prefix && stash.message.startsWith(prefix)?stash.message.slice(prefix.length):stash.message
}
