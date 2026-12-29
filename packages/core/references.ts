import type { PullRequest } from '../../src/shared/hosting'

/** Branches nobody means to clean up, wherever they are. */
export const LONG_LIVED: readonly string[] = ['main', 'master', 'develop', 'development', 'dev', 'trunk', 'staging', 'production', 'stable']

/** How the provider writes a pull request's number: !12 on GitLab and Azure DevOps, #12 elsewhere. */
export const pullRef = (pr: Pick<PullRequest, 'provider' | 'number'>) => `${pr.provider === 'gitlab' || pr.provider === 'azure' ? '!' : '#'}${pr.number}`

/** The local branch a pull request from a fork is checked out as: pr/<n> (GitLab: mr/<n>). */
export const forkBranch = (pr: Pick<PullRequest, 'provider' | 'number'>) => `${pr.provider === 'gitlab' ? 'mr' : 'pr'}/${pr.number}`

/** Split "team/qa/feature/x" with the longest matching configured remote. */
export function splitRemoteRef(ref: string, remotes: readonly string[]): { remote: string; branch: string } | null {
  let best: string | null = null
  for (const r of remotes) {
    if (r && ref.startsWith(`${r}/`) && ref.length > r.length + 1 && (!best || r.length > best.length)) best = r
  }
  return best ? { remote: best, branch: ref.slice(best.length + 1) } : null
}

/** A configured remote name, never a URL, local path argument or option. */
export function mobileRemoteName(name:string) {
  return name.length<=101 && /^[A-Za-z0-9_][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/.test(name) &&
    !name.includes('..') && !/\.lock(?:\/|$)|\.$/.test(name)
}

/** On a case-insensitive volume a shared ref directory also shares its
 * spelling. Keep this check conservative across the Mac's volumes. */
export function remoteCaseClash(a:string,b:string) {
  const x=a.split('/'), y=b.split('/')
  for (let i=0;i<Math.min(x.length,y.length);i++) {
    if (x[i]!==y[i]) return x[i].toLowerCase()===y[i].toLowerCase()
  }
  return false
}

export function overlapsRemote(name:string,remote:string) {
  return name===remote || name.startsWith(remote+'/') || remote.startsWith(name+'/') || remoteCaseClash(name,remote)
}

export function conflictingRemoteNames(remotes:readonly string[]) {
  // A single lookup per directory, even with many remotes.
  const spellings=new Map<string,string|null>()
  const parts=remotes.map(name=>{
    const segments=name.split('/')
    const folders:string[]=[]
    for (const segment of segments) {
      const prefix=folders.length?folders[folders.length-1]+'/'+segment:segment
      folders.push(prefix)
      const key=prefix.toLowerCase()
      const previous=spellings.get(key)
      if (previous!==prefix) spellings.set(key,previous===undefined?prefix:null)
    }
    return folders
  })
  return new Set(remotes.filter((_,i)=>parts[i].some(path=>spellings.get(path.toLowerCase())===null)))
}
