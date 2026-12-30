// What the Mac does with an action, against real repositories. The service
// around it (pairing, HTTPS, streams) is in service.test.ts.
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { actionStamp, grants, type Action, type Query, type Result, type Workspace } from '@shared/mobile'
import { createBackend } from '../backend'
import { cleanupTempDirs, commitAll, fakePlatform, git, initTestRepo, isolateGitConfig, tempDir, waitFor, write } from '../git/read/__tests__/helpers'
import type { Paired } from './access'
import { Catalog } from './catalog'
import { Operations } from './operations'
import type { Streams } from './streams'
import type { DesktopTabs } from './tabs'

const ends:(()=>Promise<void>)[]=[]
beforeAll(()=>{ isolateGitConfig() })
afterEach(async()=>{ for (const end of ends.splice(0)) await end() })
afterAll(cleanupTempDirs)

async function rig(repo=initTestRepo(), base='uno\ndos\ntres\n') {
  if (base) { write(repo,'lib/main.ts',base); commitAll(repo,'Base') }
  const dataDir=tempDir()
  const backend=createBackend({platform:{...fakePlatform(dataDir),isElectron:true},emit:()=>{},system:{askpass:false,fixShellPath:false}})
  const catalog=new Catalog(backend)
  const ops=new Operations(catalog,{direct(){},refresh(){}} as unknown as Streams,{} as DesktopTabs,()=>true,()=>{},dataDir)
  ends.push(async()=>{ ops.stop(); await backend.dispose() })
  await backend.trustRepo(repo).catch(()=>{})
  const folder=catalog.admit(await backend.openRepo(repo))!
  const device={id:randomUUID(),name:'iPhone',access:[{project:folder.id,grants:[...grants]}]} as unknown as Paired
  const send=(route:'read'|'act'|'checked'|'result'|'cancel',body:object)=>ops.handle(device,route,{project:folder.id,...body},()=>{})
  const read=(query:Query)=>send('read',{query}) as Promise<any>
  const ws=()=>read({kind:'workspace'}) as Promise<Workspace>
  const start=async(action:Action,w?:Workspace)=>{
    const id=randomUUID()
    await send('act',{id,action,stamp:actionStamp(w??await ws(),action)})
    return id
  }
  const finish=async(id:string)=>{
    for (;;) {
      const r=await send('result',{id}) as Result
      if (r.status!=='running') return r
      await new Promise(done=>setTimeout(done,10))
    }
  }
  const act=async(action:Action,w?:Workspace)=>finish(await start(action,w))
  const receipts=()=>readdirSync(join(dataDir,'receipts')).map(f=>readFileSync(join(dataDir,'receipts',f),'utf8')).join('\n')
  return {repo,backend,folder,send,read,ws,start,finish,act,receipts}
}
type Rig=Awaited<ReturnType<typeof rig>>
const head=(repo:string)=>git(repo,['rev-parse','HEAD']).trim()
const subject=(repo:string)=>git(repo,['log','-1','--format=%s']).trim()
const inHead=(repo:string)=>git(repo,['ls-tree','-r','--name-only','HEAD']).trim().split('\n')
const change=(w:Workspace,path:string)=>[...w.status.staged,...w.status.unstaged].find(f=>f.path===path)
const hook=(repo:string,name:string,body:string)=>{
  mkdirSync(join(repo,'.git/hooks'),{recursive:true})
  writeFileSync(join(repo,'.git/hooks',name),'#!/bin/sh\n'+body+'\n')
  chmodSync(join(repo,'.git/hooks',name),0o755)
}
/** A repository with its branch published in a bare one. */
function published() {
  const repo=initTestRepo(), bare=tempDir()
  git(bare,['init','-q','--bare','-b','main'])
  // commit-tree in the remote needs its own identity, even on a clean runner.
  git(bare,['config','user.name','Test User'])
  git(bare,['config','user.email','test@example.com'])
  write(repo,'lib/main.ts','uno\ndos\ntres\n')
  commitAll(repo,'Base')
  git(repo,['remote','add','origin',bare])
  git(repo,['push','-q','-u','origin','main'])
  return {repo,bare}
}
describe('verifying a push nobody saw end',()=>{
  // Stop between writing down the push and sending it, as a crash does.
  async function lost(f:Rig,action:Extract<Action,{kind:'push'}>) {
    f.backend.push=async()=>{ throw new Error('lost') }
    const id=await f.start(action)
    expect(await f.finish(id)).toMatchObject({status:'unknown'})
    return ()=>f.send('checked',{id,outcome:'verifyPush'}) as Promise<Result>
  }
  async function rewound() {
    const {repo,bare}=published()
    write(repo,'dos.ts','2')
    const old=commitAll(repo,'Dos')
    git(repo,['push','-q'])
    git(repo,['reset','-q','--hard','HEAD^'])
    return {f:await rig(repo,''),bare,old}
  }

  it('does not take the old tip for a forced push which went back',async()=>{
    const {f,bare,old}=await rewound()
    const verify=await lost(f,{kind:'push',remote:'origin',branch:'main',target:'main',upstream:false,lease:old})
    expect(await verify()).toMatchObject({status:'failed',code:'PUSH_MISSING'})
    expect(git(bare,['rev-parse','main']).trim()).toBe(old)
  })
  it('confirms a forced push by its exact commit, and knows nothing of a third one',async()=>{
    const {f,bare,old}=await rewound()
    const sha=head(f.repo)
    const action={kind:'push',remote:'origin',branch:'main',target:'main',upstream:false,lease:old} as const
    const verify=await lost(f,action)
    git(bare,['update-ref','refs/heads/main',sha])
    expect(await verify()).toMatchObject({status:'done',sha})
    git(bare,['update-ref','refs/heads/main',old])
    const again=await lost(f,action)
    git(bare,['update-ref','refs/heads/main',git(bare,['commit-tree',old+'^{tree}','-p',old,'-m','Otro']).trim()])
    expect(await again()).toMatchObject({status:'unknown',code:'PUSH_MANUAL'})
  })
  it('confirms a normal push which others have followed',async()=>{
    const {repo,bare}=published()
    write(repo,'dos.ts','2')
    const sha=commitAll(repo,'Dos')
    const f=await rig(repo,'')
    const verify=await lost(f,{kind:'push',remote:'origin',branch:'main',target:'main',upstream:false})
    git(repo,['push','-q'])
    git(bare,['update-ref','refs/heads/main',git(bare,['commit-tree',sha+'^{tree}','-p',sha,'-m','Otro']).trim()])
    git(repo,['fetch','-q'])
    expect(await verify()).toMatchObject({status:'done'})
  })
})

describe('everything but what only the Mac can include',()=>{
  function nested(repo:string,name:string) {
    const other=initTestRepo(join(repo,name))
    write(other,'secreto','x')
    commitAll(other,'Otro')
  }

  it('marks a repository, a link and a name, and commits the rest',async()=>{
    const f=await rig()
    nested(f.repo,'otro')
    write(f.repo,'nuevo.ts','1\n')
    write(f.repo,' raro.ts','1\n')
    symlinkSync('/etc/hosts',join(f.repo,'enlace'))
    const w=await f.ws()
    expect(change(w,'otro/')?.macOnly).toBe('repository')
    expect(change(w,'enlace')?.macOnly).toBe('link')
    expect(change(w,' raro.ts')?.macOnly).toBe('name')
    expect(change(w,'nuevo.ts')?.macOnly).toBeUndefined()
    const r=await f.act({kind:'commit',message:'Todo',all:true} as never,w)
    expect(r).toMatchObject({status:'done'})
    expect(r.message).toMatch(/^Commit guardado en el Mac\. Quedaron fuera 3 elementos .+ «.+»\.$/)
    expect(inHead(f.repo)).toEqual(['lib/main.ts','nuevo.ts'])
    // File names never reach the receipt on disk.
    expect(f.receipts()).not.toMatch(/enlace|raro|otro/)
  })
  it('names one which was left out, or chosen by itself',async()=>{
    const f=await rig()
    symlinkSync('/etc/hosts',join(f.repo,'enlace'))
    expect(await f.act({kind:'stage',paths:['enlace']})).toMatchObject({status:'failed',code:'LINK',message:'«enlace» es un enlace o un archivo especial. Inclúyelo desde el Mac.'})
    expect(await f.act({kind:'commit',message:'Todo',all:true})).toMatchObject({status:'failed',code:'LINK'})
    write(f.repo,'nuevo.ts','1\n')
    expect((await f.act({kind:'commit',message:'Todo',all:true})).message)
      .toBe('Commit guardado en el Mac. Quedó fuera «enlace», que solo se puede incluir desde el Mac.')
    expect(git(f.repo,['status','--porcelain'])).toBe('?? enlace\n')
  })
  it('marks a submodule by what it is',async()=>{
    const source=initTestRepo()
    write(source,'a','1')
    commitAll(source,'Uno')
    const repo=initTestRepo()
    git(repo,['-c','protocol.file.allow=always','submodule','add','-q',source,'mod'])
    commitAll(repo,'Con submódulo')
    const f=await rig(repo)
    write(join(repo,'mod'),'b','2')
    git(join(repo,'mod'),['add','.'])
    git(join(repo,'mod'),['-c','user.name=x','-c','user.email=x@x','commit','-qm','Dos'])
    write(repo,'lib/main.ts','cambio\n')
    const w=await f.ws()
    expect(change(w,'mod')?.macOnly).toBe('submodule')
    expect(await f.act({kind:'commit',message:'Todo',all:true} as never,w)).toMatchObject({status:'done'})
    expect(git(repo,['status','--porcelain'])).toBe(' M mod\n')
  })
  it('commits a file changed only in its case once all is staged',async()=>{
    const f=await rig()
    git(f.repo,['mv','lib/main.ts','lib/Main.ts'])
    expect(await f.act({kind:'commit',message:'Todo',all:true})).toMatchObject({status:'done'})
    expect(inHead(f.repo)).toEqual(['lib/Main.ts'])
  })
  it('never brings back an ignored file taken out of the index',async()=>{
    const f=await rig()
    write(f.repo,'.env','CLAVE=1')
    commitAll(f.repo,'Por error')
    write(f.repo,'.env','CLAVE=2')
    write(f.repo,'.gitignore','.env\n')
    git(f.repo,['rm','-q','--cached','.env'])
    const before=head(f.repo)
    expect(await f.act({kind:'commit',message:'Todo',all:true})).toMatchObject({status:'failed',code:'STAGED_ONLY',message:expect.stringContaining('«.env»')})
    expect(head(f.repo)).toBe(before)
    git(f.repo,['add','.gitignore'])
    expect(await f.act({kind:'commit',message:'Todo',all:true})).toMatchObject({status:'done'})
    expect(inHead(f.repo)).toEqual(['.gitignore','lib/main.ts'])
    expect(readFileSync(join(f.repo,'.env'),'utf8')).toBe('CLAVE=2')
  })
})

describe('counting the lines of each change',()=>{
  it('counts staged, unstaged, renamed and new files apart',async()=>{
    const f=await rig()
    write(f.repo,'largo.ts',Array.from({length:20},(_,i)=>'línea '+i).join('\n')+'\n')
    commitAll(f.repo,'Largo')
    write(f.repo,'lib/main.ts','uno\nDOS\ntres\n')
    git(f.repo,['add','.'])
    write(f.repo,'lib/main.ts','uno\nDOS\ntres\ncuatro\n')
    git(f.repo,['mv','largo.ts','otro.ts'])
    write(f.repo,'nuevo','a\nb')
    write(f.repo,'foto',Buffer.from([1,0,2]))
    write(f.repo,'enorme','x\n'.repeat(700_000))
    symlinkSync('/etc/hosts',join(f.repo,'enlace'))
    const {staged,unstaged}=(await f.ws()).status
    expect(staged.find(c=>c.path==='lib/main.ts')).toMatchObject({additions:1,deletions:1})
    expect(staged.find(c=>c.path==='otro.ts')).toMatchObject({status:'renamed',additions:0,deletions:0})
    expect(unstaged.find(c=>c.path==='lib/main.ts')).toMatchObject({additions:1,deletions:0})
    expect(unstaged.find(c=>c.path==='nuevo')).toMatchObject({additions:2,deletions:0})
    expect(unstaged.find(c=>c.path==='foto')).toMatchObject({binary:true})
    expect(unstaged.find(c=>c.path==='enorme')).not.toHaveProperty('additions')
    expect(unstaged.find(c=>c.path==='enlace')).not.toHaveProperty('additions')
  })
  it('leaves the index file alone',async()=>{
    const f=await rig()
    write(f.repo,'lib/main.ts','uno\n')
    const before=lstatSync(join(f.repo,'.git/index')).mtimeMs
    await f.ws()
    expect(lstatSync(join(f.repo,'.git/index')).mtimeMs).toBe(before)
  })
})

describe('a commit of the phone',()=>{
  it('is known without a reflog, and by an orphan branch',async()=>{
    const f=await rig()
    git(f.repo,['config','core.logAllRefUpdates','false'])
    rmSync(join(f.repo,'.git/logs'),{recursive:true})
    write(f.repo,'dos.ts','2')
    expect(await f.act({kind:'commit',message:'Dos\n\n\nCuerpo  ',all:true})).toMatchObject({status:'done',sha:head(f.repo)})
    git(f.repo,['config','core.logAllRefUpdates','true'])
    git(f.repo,['checkout','-q','--orphan','nueva'])
    expect(await f.act({kind:'commit',message:'Primero'})).toMatchObject({status:'done',sha:head(f.repo)})
    expect(git(f.repo,['rev-list','--count','HEAD']).trim()).toBe('1')
  })
  it('is known after the reflog expired, also when it amends',async()=>{
    const f=await rig()
    write(f.repo,'dos.ts','2')
    git(f.repo,['add','.'])
    git(f.repo,['reflog','expire','--expire=now','--all'])
    expect(await f.act({kind:'commit',message:'Dos'})).toMatchObject({status:'done'})
    git(f.repo,['reflog','expire','--expire=now','--all'])
    expect(await f.act({kind:'commit',message:'Dos bis',amend:true})).toMatchObject({status:'done',sha:head(f.repo)})
  })
  it('stays unknown without a reflog when a hook made another one',async()=>{
    const f=await rig()
    git(f.repo,['config','core.logAllRefUpdates','false'])
    rmSync(join(f.repo,'.git/logs'),{recursive:true})
    hook(f.repo,'post-commit','[ -e .git/once ] || { touch .git/once; git commit -q --allow-empty -m Otro; }')
    write(f.repo,'dos.ts','2')
    expect(await f.act({kind:'commit',message:'Dos',all:true})).toMatchObject({status:'unknown',code:'CHECK_COMMIT'})
  })
  it('says which file got in while it was being saved',async()=>{
    const f=await rig()
    write(f.repo,'dos.ts','2')
    write(f.repo,'secreto.env','x')
    git(f.repo,['add','dos.ts'])
    hook(f.repo,'pre-commit','git add secreto.env')
    const r=await f.act({kind:'commit',message:'Dos'})
    expect(r).toMatchObject({status:'done',message:'Commit guardado en el Mac. Incluye también «secreto.env», que se preparó mientras se guardaba.'})
    expect(f.receipts()).not.toContain('secreto')
  })
})

describe('a message in another encoding',()=>{
  it('leaves the project readable and is not offered to send back',async()=>{
    const f=await rig()
    git(f.repo,['checkout','-q','-b','tema'])
    write(f.repo,'lib/main.ts','tema\n')
    commitAll(f.repo,'Tema')
    git(f.repo,['checkout','-q','main'])
    write(f.repo,'lib/main.ts','main\n')
    commitAll(f.repo,'Main')
    try { git(f.repo,['merge','-q','tema']) } catch { /* conflict */ }
    writeFileSync(join(f.repo,'.git/MERGE_MSG'),Buffer.from('Fusi\xf3n\n','latin1'))
    const w=await f.ws()
    expect(w.state).toBe('merge')
    expect(w.step?.message).toBeUndefined()
    rmSync(join(f.repo,'.git/MERGE_MSG'))
    symlinkSync('/etc/hosts',join(f.repo,'.git/MERGE_MSG'))
    await expect(f.ws()).rejects.toMatchObject({code:'FORBIDDEN'})
  })
})

describe('merging from the phone',()=>{
  async function topic() {
    const f=await rig()
    git(f.repo,['checkout','-q','-b','tema'])
    write(f.repo,'tema.ts','1')
    const sha=commitAll(f.repo,'Tema')
    git(f.repo,['checkout','-q','-b','dev','main'])
    write(f.repo,'dev.ts','1')
    commitAll(f.repo,'Dev')
    return {f,sha}
  }

  it('is named by the branch chosen, which must still be there',async()=>{
    const {f,sha}=await topic()
    const w=await f.ws()
    expect(w.mergeRef).toBe(true)
    expect(await f.act({kind:'merge',from:sha,ref:'refs/heads/dev',mode:'normal'},w)).toMatchObject({status:'failed',code:'STALE'})
    expect(await f.act({kind:'merge',from:sha,ref:'refs/heads/tema',mode:'normal'},w)).toMatchObject({status:'done'})
    expect(subject(f.repo)).toBe("Merge branch 'tema' into dev")
    git(f.repo,['reset','-q','--hard','HEAD^'])
    git(f.repo,['tag','v1',sha])
    expect(await f.act({kind:'merge',from:sha,ref:'refs/tags/v1',mode:'no-ff'})).toMatchObject({status:'done'})
    expect(subject(f.repo)).toBe("Merge tag 'v1' into dev")
    git(f.repo,['reset','-q','--hard','HEAD^'])
    expect(await f.act({kind:'merge',from:sha,ref:'refs/heads/tema',mode:'normal',message:'La mía'})).toMatchObject({status:'done'})
    expect(subject(f.repo)).toBe('La mía')
  })
  it('stops the commit which ends one, not the merge itself',async()=>{
    const {f,sha}=await topic()
    hook(f.repo,'pre-merge-commit','touch .git/running; sleep 1')
    const id=await f.start({kind:'merge',from:sha,mode:'normal'})
    expect(await waitFor(()=>existsSync(join(f.repo,'.git/running')))).toBe(true)
    expect(await f.send('cancel',{id})).not.toHaveProperty('code')
    expect(await f.finish(id)).toMatchObject({status:'done'})
    git(f.repo,['reset','-q','--hard','HEAD^'])
    git(f.repo,['merge','-q','--no-commit',sha])
    rmSync(join(f.repo,'.git/running'))
    hook(f.repo,'pre-commit','touch .git/running; exec sleep 30')
    const commit=await f.start({kind:'commit',message:'Fusión'})
    expect(await waitFor(()=>existsSync(join(f.repo,'.git/running')))).toBe(true)
    expect(await f.send('cancel',{id:commit})).toMatchObject({code:'CANCEL_REQUESTED'})
    expect(await f.finish(commit)).toMatchObject({status:'failed',code:'CANCELLED'})
    expect((await f.ws()).state).toBe('merge')
  })
})

describe('picking what is already there',()=>{
  it('says that nothing was created',async()=>{
    const f=await rig()
    write(f.repo,'dos.ts','2')
    const two=commitAll(f.repo,'Dos')
    git(f.repo,['checkout','-q','-b','tema'])
    write(f.repo,'tres.ts','3')
    const three=commitAll(f.repo,'Tres')
    git(f.repo,['checkout','-q','main'])
    const before=head(f.repo)
    expect(await f.act({kind:'cherryPick',shas:[two],noCommit:false})).toMatchObject({status:'done',message:'Ese cambio ya estaba en la rama. No se creó ningún commit.'})
    expect(await f.act({kind:'cherryPick',shas:[two],noCommit:true})).toMatchObject({status:'done',message:expect.stringContaining('No había nada que aplicar')})
    expect(head(f.repo)).toBe(before)
    expect(await f.act({kind:'cherryPick',shas:[two,three],noCommit:false})).toMatchObject({status:'done',message:'1 commit aplicado. El otro ya estaba en la rama.'})
    git(f.repo,['checkout','-q','--detach',before])
    expect((await f.act({kind:'cherryPick',shas:[three],noCommit:false})).message).toBe('Listo en el Mac.')
  })
})

describe('pull',()=>{
  // Another copy publishes while this one still has the earlier references.
  async function behind(edit:(other:string)=>void) {
    const {repo,bare}=published()
    const other=join(tempDir(),'otra')
    git(tempDir(),['clone','-q',bare,other])
    git(other,['config','user.name','Otra'])
    git(other,['config','user.email','otra@example.com'])
    edit(other)
    git(other,['push','-q','origin','main'])
    git(repo,['fetch','-q'])
    return {f:await rig(repo,''),other}
  }

  it('goes on when only another branch moved, not when its own did',async()=>{
    const {f,other}=await behind(dir=>{ write(dir,'dos.ts','2'); commitAll(dir,'Dos') })
    const w=await f.ws()
    git(other,['push','-q','origin','main:refs/heads/aparte'])
    expect(await f.act({kind:'pull',mode:'ff-only'},w)).toMatchObject({status:'done'})
    expect(subject(f.repo)).toBe('Dos')
    write(other,'tres.ts','3')
    commitAll(other,'Tres')
    git(other,['push','-q','origin','main'])
    expect(await f.act({kind:'pull',mode:'ff-only'})).toMatchObject({status:'failed',code:'STALE'})
    expect(subject(f.repo)).toBe('Dos')
  })
  it('names the merge by the remote branch',async()=>{
    const {f}=await behind(dir=>{ write(dir,'dos.ts','2'); commitAll(dir,'Dos') })
    write(f.repo,'local.ts','1')
    commitAll(f.repo,'Local')
    expect(await f.act({kind:'pull',mode:'merge'})).toMatchObject({status:'done'})
    expect(subject(f.repo)).toBe("Merge remote-tracking branch 'origin/main'")
  })
  it('accepts another case of a name, a file for a folder and a folder for a file',async()=>{
    const {f,other}=await behind(dir=>{
      write(dir,'carpeta/a','1'); write(dir,'archivo','1'); commitAll(dir,'Antes')
    })
    expect(await f.act({kind:'pull',mode:'ff-only'})).toMatchObject({status:'done'})
    const before=head(f.repo)
    git(other,['mv','lib/main.ts','lib/Main.ts'])
    git(other,['rm','-rq','carpeta','archivo'])
    write(other,'carpeta','2')
    write(other,'archivo/b','2')
    const next=commitAll(other,'Después')
    git(other,['push','-q','origin','main'])
    git(f.repo,['fetch','-q'])
    expect(await f.act({kind:'pull',mode:'ff-only'})).toMatchObject({status:'done'})
    expect(readdirSync(join(f.repo,'lib'))).toEqual(['Main.ts'])
    expect(await f.act({kind:'reset',sha:before,mode:'keep'})).toMatchObject({status:'done'})
    expect(await f.act({kind:'reset',sha:next,mode:'hard'})).toMatchObject({status:'done'})
    expect(readdirSync(join(f.repo,'lib'))).toEqual(['Main.ts'])
    expect(git(f.repo,['status','--porcelain'])).toBe('')
  })
  it('still refuses to replace what nobody tracks',async()=>{
    const {f}=await behind(dir=>{ rmSync(join(dir,'lib'),{recursive:true}); write(dir,'lib','1'); commitAll(dir,'Un archivo') })
    write(f.repo,'.git/info/exclude','local.env\n')
    write(f.repo,'lib/local.env','CLAVE')
    expect(await f.act({kind:'pull',mode:'ff-only'})).toMatchObject({status:'failed',code:'DIRTY_WORKTREE'})
    const sha=(await f.ws()).refs.remotes.find(r=>r.name==='origin/main')!.sha
    expect(await f.act({kind:'reset',sha,mode:'hard'})).toMatchObject({status:'failed',code:'DIRTY_WORKTREE'})
    expect(readFileSync(join(f.repo,'lib/local.env'),'utf8')).toBe('CLAVE')
  })
  it('knows two files by their case where the disk does',async ctx=>{
    const {f}=await behind(dir=>{ write(dir,'Notas','remoto'); commitAll(dir,'Notas') })
    write(f.repo,'notas','propio')
    if (existsSync(join(f.repo,'Notas'))) return ctx.skip()
    git(f.repo,['add','notas'])
    git(f.repo,['commit','-qm','notas'])
    write(f.repo,'Notas','sin seguimiento')
    expect(await f.act({kind:'pull',mode:'merge'})).toMatchObject({status:'failed',code:'DIRTY_WORKTREE'})
    expect(readFileSync(join(f.repo,'Notas'),'utf8')).toBe('sin seguimiento')
  })
  it('merges past an ignored file this side stopped tracking',async()=>{
    const {repo}=published()
    write(repo,'.env','VIEJA')
    commitAll(repo,'Con .env')
    git(repo,['checkout','-q','-b','tema'])
    write(repo,'tema.ts','1')
    const sha=commitAll(repo,'Tema')
    git(repo,['checkout','-q','main'])
    git(repo,['rm','-q','--cached','.env'])
    write(repo,'.gitignore','.env\n')
    commitAll(repo,'Sin .env')
    write(repo,'.env','NUEVA')
    const f=await rig(repo,'')
    expect(await f.act({kind:'merge',from:sha,mode:'normal'})).toMatchObject({status:'done'})
    expect(readFileSync(join(repo,'.env'),'utf8')).toBe('NUEVA')
    // The other side changed it: the merge would write it.
    git(repo,['checkout','-q','-b','otra','HEAD^2'])
    write(repo,'.env','OTRA')
    git(repo,['add','-f','.env'])
    git(repo,['commit','-qm','Cambia .env'])
    const other=head(repo)
    git(repo,['checkout','-q','main'])
    write(repo,'.env','NUEVA')
    expect(await f.act({kind:'merge',from:other,mode:'normal'})).toMatchObject({status:'failed',code:'DIRTY_WORKTREE'})
    expect(readFileSync(join(repo,'.env'),'utf8')).toBe('NUEVA')
  })
})
