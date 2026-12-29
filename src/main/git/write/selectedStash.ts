// Mobile selects whole files. With pathspecs, native stash push can include
// unrelated staging in both saved trees. Some versions also save a rename
// and fail to clean its old path. Build a standard stash from isolated trees.
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { GitContext } from '../context'
import { gitPath, type GitRunOptions } from '../runner'
import { currentBranch, invalid, LITERAL_ENV, lsFiles, PATHSPEC_STDIN, pathspecInput, repoPaths } from './util'

export interface StashSelection {
  head: string
  branch: string | null
  paths: string[]
  untracked: string[]
  message?: string
  keepIndex: boolean
  /** The service holds the repository lock and rechecks the reviewed
   * files, folder and grant both before storage and before cleanup. */
  verify(stored:boolean): Promise<void>
}

const object = (stdout:string) => {
  const sha=stdout.trim()
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(sha)) throw invalid('Expected a Git object')
  return sha
}
const files=(out:string)=>out.split('\0').filter(Boolean)
const same=(a:string[],b:Set<string>)=>a.length===b.size && a.every(p=>b.has(p))

export function selectedStash(ctx:GitContext,repo:string,selection:StashSelection) {
  return ctx.exclusive(repo,async()=>{
    const head=object(selection.head)
    const paths=repoPaths(repo,selection.paths)
    const chosen=new Set(paths)
    const untracked=new Set(repoPaths(repo,selection.untracked))
    if (!paths.length || [...untracked].some(p=>!chosen.has(p))) throw invalid('Invalid selection')
    if (new Set(paths.map(p=>p.normalize('NFC').toLowerCase())).size!==paths.length)
      throw invalid('Ambiguous paths on a case-insensitive volume')
    const tracked=paths.filter(p=>!untracked.has(p))
    const temp=await fs.mkdtemp(path.join(await ctx.ensureTmpDir(),'stash-index-'))
    try {
      const run=async(args:string[],options?:GitRunOptions)=>
        (await ctx.git(repo,args,{timeoutMs:0,...options})).stdout
      const scratch=(name:string,args:string[],input?:string,literal=false)=>
        run(['-c','core.hooksPath='+gitPath(repo,temp),'-c','core.splitIndex=false','-c','core.fsmonitor=false',
          '-c','core.sparseCheckout=false','-c','submodule.recurse=false',...args],{
          env:{GIT_INDEX_FILE:gitPath(repo,path.join(temp,name)),...literal?LITERAL_ENV:{}},input
        })
      const tree=async(name:string)=>object(await scratch(name,['write-tree']))
      const setPaths=(name:string,from:string,list:string[])=>scratch(name,
        ['reset','--quiet',from,...PATHSPEC_STDIN],pathspecInput(list),true)
      // No pathspec, including a literal directory prefix, may silently
      // pull descendants into a tree or remove unrelated entries.
      const checkDiff=async(from:string,to:string,allowed:Set<string>)=>{
        const out=await run(['diff-tree','--no-commit-id','--no-renames','--no-ext-diff','-r','--raw','-z',from,to])
        const changes=files(out)
        const found=new Set<string>()
        for (let i=0;i<changes.length;i+=2) {
          const key=changes[i+1]
          if (!allowed.has(key) || !/^:(?:000000|100644|100755) (?:000000|100644|100755) /.test(changes[i]))
            throw invalid('Selected files changed or contain unsupported entries')
          found.add(key)
        }
        return found
      }
      const currentIndex=async()=>object(await run(['write-tree']))
      const index=await currentIndex()
      // Check just the reviewed files after storage. A fetch or an agent
      // writing to another file must not interrupt this cleanup.
      const signature=async()=>{
        const values:string[]=[]
        for (const name of paths) {
          const stat=await fs.lstat(path.join(repo,name),{bigint:true}).catch(e=>{
            if (e.code!=='ENOENT') throw e
          })
          if (stat && (!stat.isFile() || stat.nlink!==1n)) throw invalid('Not a regular file')
          values.push(stat?[stat.ino,stat.ctimeNs,stat.mtimeNs,stat.size,stat.mode].join('.'):'missing')
        }
        return values.join(',')
      }
      const before=await signature()
      const sameHead=async()=>await currentBranch(ctx,repo)===selection.branch &&
        object(await run(['rev-parse','--verify','HEAD']))===head && await ctx.operationState(repo)==='none'
      const current=async(stored:boolean)=>{
        const changed=files(await run(['diff-index','--cached','--no-renames','--name-only','-z',index,'--']))
        if (changed.some(p=>chosen.has(p)) || !await sameHead()) throw invalid('Changed before stashing')
        await selection.verify(stored)
        if (await signature()!==before) throw invalid('Selected files changed')
      }
      const others=await lsFiles(ctx,repo,['--others','--exclude-standard'],paths)
      if (!same(others,untracked)) throw invalid('New paths changed')
      const base=object(await run(['rev-parse',head+'^{tree}']))
      await scratch('work',['read-tree',head])
      if (tracked.length) await setPaths('work',index,tracked)
      const staged=await tree('work')
      const trackedSet=new Set(tracked)
      const indexChanges=await checkDiff(base,staged,trackedSet)
      // update-index reads exact filenames, including a deletion or a name
      // beginning with a dash. It never descends into a directory.
      const add=(list:string[])=>scratch('work',['update-index','--add','--remove','-z','--stdin'],pathspecInput(list)+'\0')
      if (tracked.length) await add(tracked)
      const work=await tree('work')
      const workChanges=await checkDiff(staged,work,trackedSet)
      const added=files(await run(['diff-tree','--no-commit-id','--no-renames','--diff-filter=A','--name-only','-r','-z',staged,work]))
      if (added.length) throw invalid('Stage or unstage intent-to-add paths before stashing them')
      if (tracked.some(p=>!indexChanges.has(p)&&!workChanges.has(p))) throw invalid('No change at the reviewed path')
      if (untracked.size) await add([...untracked])
      const all=await tree('work')
      if (!same([...await checkDiff(work,all,untracked)],untracked)) throw invalid('Could not save all new files')

      const branch=selection.branch??'(no branch)'
      const note=selection.message?.trim()
      const title=note?'On '+branch+': '+note:'WIP on '+branch+': '+head.slice(0,8)
      // Like git stash, a private snapshot also works before the user has
      // configured a commit identity. Do not write any Git configuration.
      const identity:string[]=[]
      for (const key of ['GIT_AUTHOR_IDENT','GIT_COMMITTER_IDENT']) {
        if (!(await run(['var',key],{allowFailure:true})).trim()) {
          identity.push('-c','user.name=git stash','-c','user.email=git@stash')
          break
        }
      }
      const commit=async(tree:string,parents:string[],message:string)=>object(await run([
        ...identity,'-c','commit.gpgSign=false','commit-tree',tree,...parents.flatMap(p=>['-p',p])
      ],{input:message+'\n'}))
      const parents=[head,await commit(staged,[head],'index on '+branch)]
      if (untracked.size) {
        await scratch('new',['read-tree','--empty'])
        await setPaths('new',all,[...untracked])
        const extra=await tree('new')
        if (!same(files(await run(['ls-tree','-r','-z','--name-only',extra])),untracked)) throw invalid('New files changed')
        parents.push(await commit(extra,[],'untracked files on '+branch))
      }
      const sha=await commit(work,parents,title)
      const target=selection.keepIndex?staged:base
      const checkout=['read-tree','-m','-u','--no-sparse-checkout','--no-recurse-submodules',all,target]
      const reset=['read-tree','-m','-i','--no-recurse-submodules',staged,base]
      const resetNeeded=!selection.keepIndex && staged!==base
      // Two-tree merges reject intervening changes. Unselected paths are
      // identical in both input trees, so Git carries their state forward.
      await scratch('work',[...checkout,'--dry-run'])
      if (resetNeeded) await run([...reset,'--dry-run'])
      await current(false)
      await run([...identity,'stash','store','-m',title,sha])
      // A failure after the store must not encourage a duplicate stash.
      // Keep the durable entry, never force a reset through a race.
      try {
        const entries=await run(['rev-list','--walk-reflogs','refs/stash','--'])
        if (!entries.split('\n').includes(sha)) throw invalid('Stash changed')
        await current(true)
        await scratch('work',[...checkout,'--dry-run'])
        if (resetNeeded) await run(reset)
        try {
          await scratch('work',checkout)
        } catch (error) {
          // Use the reverse guarded transition only on the same HEAD.
          // A newer staged edit takes precedence over this rollback.
          if (resetNeeded && await sameHead()) await run(['read-tree','-m','-i','--no-recurse-submodules',base,staged]).catch(()=>undefined)
          throw error
        }
        if (!await sameHead()) throw invalid('HEAD changed during cleanup')
        return {sha,cleaned:true}
      } catch {
        return {sha,cleaned:false}
      }
    } finally { await fs.rm(temp,{recursive:true,force:true}).catch(()=>undefined) }
  })
}
