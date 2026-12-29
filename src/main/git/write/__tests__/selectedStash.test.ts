import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { GitContext } from '../../context'
import { selectedStash, type StashSelection } from '../selectedStash'
import { createStashOps } from '../stash'
import { cleanupTmp, commitFile, exists, git, head, initRepo, isolateGitConfig, read, status, testContext, write } from './helpers'

beforeAll(isolateGitConfig)
afterAll(cleanupTmp)

function fixture() {
  const dir=initRepo()
  const sha=commitFile(dir,'one','base\n','Base')
  write(dir,'one','prepared\n')
  git(dir,['add','one'])
  write(dir,'one','late\n')
  const base=testContext()
  const save=(opts?:Partial<StashSelection>,ctx:GitContext=base)=>
    selectedStash(ctx,dir,{head:sha,branch:'main',paths:['one'],untracked:[],keepIndex:false,verify:async()=>{},...opts})
  return {dir,base,save}
}
describe('selected stash files',()=>{
  it('lets Git restore both versions with the native index option',async()=>{
    const {dir,save}=fixture()
    const {sha,cleaned}=await save()
    expect(cleaned).toBe(true)
    expect(status(dir)).toBe('')
    expect(head(dir,'refs/stash')).toBe(sha)
    git(dir,['stash','apply','--index',sha])
    expect(git(dir,['show',':one'])).toBe('prepared\n')
    expect(read(dir,'one')).toBe('late\n')
  })

  it('leaves the selected index on disk with keepIndex, including new files',async()=>{
    const {dir,save}=fixture()
    write(dir,'add','v1')
    git(dir,['add','add'])
    write(dir,'add','v2')
    write(dir,'extra','only')
    const index=git(dir,['write-tree'])
    const {sha,cleaned}=await save({paths:['one','extra','add'],untracked:['extra'],keepIndex:true})
    expect(cleaned).toBe(true)
    expect(read(dir,'one')).toBe('prepared\n')
    expect(read(dir,'add')).toBe('v1')
    expect(exists(dir,'extra')).toBe(false)
    expect(git(dir,['write-tree'])).toBe(index)
    expect(git(dir,['show',sha+':one'])).toBe('late\n')
    expect(git(dir,['show',sha+':add'])).toBe('v2')
    expect(git(dir,['show',sha+'^3:extra'])).toBe('only')
  })

  it('keeps all files and staging if a different client takes index.lock after the store',async()=>{
    const {dir,save}=fixture()
    const {cleaned,sha}=await save({verify:async stored=>{if (stored) write(dir,'.git/index.lock','busy')}})
    expect(cleaned).toBe(false)
    expect(read(dir,'one')).toBe('late\n')
    expect(read(dir,'.git/index.lock')).toBe('busy')
    expect(git(dir,['show',':one'])).toBe('prepared\n')
    expect(head(dir,'refs/stash')).toBe(sha)
  })

  it('rejects a late edit at checkout and restores the index via the inverse guarded transition',async()=>{
    const {dir,save,base}=fixture()
    let edit=false
    const {cleaned,sha}=await save({}, {...base,git:async(repo,args,opts)=>{
      if (args.includes('read-tree') && args.includes('-u') && !args.includes('--dry-run')) {
        edit=true
        write(dir,'one','external\n')
      }
      return base.git(repo,args,opts)
    }})
    expect(edit).toBe(true)
    expect(cleaned).toBe(false)
    expect(read(dir,'one')).toBe('external\n')
    expect(git(dir,['show',':one'])).toBe('prepared\n')
    expect(git(dir,['show',sha+':one'])).toBe('late\n')
  })

  it('carries forward unrelated new staging and a newer stash at the cleanup boundary',async()=>{
    const {dir,save,base}=fixture()
    let other=''
    const {cleaned,sha}=await save({}, {...base,git:async(repo,args,opts)=>{
      const result=await base.git(repo,args,opts)
      if (args.includes('stash') && args.includes('store')) {
        write(dir,'other','new')
        git(dir,['add','other'])
        other=git(dir,['stash','create','Shell']).trim()
        git(dir,['stash','store','-m','Shell',other])
      }
      return result
    }})
    expect(cleaned).toBe(true)
    expect(head(dir,'stash@{0}')).toBe(other)
    expect(head(dir,'stash@{1}')).toBe(sha)
    expect(git(dir,['show',':other'])).toBe('new')
    expect(read(dir,'one')).toBe('base\n')
    expect(status(dir)).toBe('A  other')
  })

  it('refuses intent-to-add, ambiguous case pairs and directory selections before storing anything',async()=>{
    const {dir,save}=fixture()
    write(dir,'nested/a','new')
    git(dir,['add','-N','nested/a'])
    const before=status(dir)
    for (const paths of [['nested/a'],['nested'],['one','ONE']]) {
      await expect(save({paths})).rejects.toThrow()
      expect(status(dir)).toBe(before)
      expect(git(dir,['stash','list'])).toBe('')
    }
  })

  it('uses a stash identity without changing configuration when user.useConfigOnly is set',async()=>{
    const {dir,save}=fixture()
    git(dir,['config','user.useConfigOnly','true'])
    git(dir,['config','user.name',''])
    git(dir,['config','user.email',''])
    const {cleaned}=await save()
    expect(cleaned).toBe(true)
    expect(git(dir,['config','--local','user.name']).trim()).toBe('')
    expect(git(dir,['config','--local','user.email']).trim()).toBe('')
  })

  it('recovers the entry Git actually removed when a shell shifted positions just before drop',async()=>{
    const {dir,save,base}=fixture()
    const {sha}=await save()
    let other=''
    const ops=createStashOps({...base,git:async(repo,args,opts)=>{
      if (args[0]==='stash' && args[1]==='drop') {
        write(dir,'one','agent\n')
        git(dir,['stash','push','-m','Before drop'])
        other=head(dir,'refs/stash')
      }
      return base.git(repo,args,opts)
    }})
    await expect(ops.stashDrop(dir,0,sha)).rejects.toThrow(/list changed/)
    expect(head(dir,'stash@{0}')).toBe(other)
    expect(head(dir,'stash@{1}')).toBe(sha)
  })
})
