// A paused operation belongs to the worktree on the Mac. Its message and the
// commit one could skip are often different from HEAD. No client chooses a
// file in the git directory, or even a revision to look up here.
import { isUtf8 } from 'node:buffer'
import { constants, promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { Workspace } from '@shared/mobile'
import type { Backend } from '../backend'
import { forbidden, hash, stale } from './access'
import type { Folder } from './catalog'

const objectId = (value:string) => /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(value) ? value : undefined
const numberOf = (value:string) => /^[1-9]\d{0,7}$/.test(value) ? Number(value) : undefined

export async function pendingStep(b:Backend,f:Folder,state:Workspace['state'],head:Workspace['head'],includeMessage:boolean):Promise<Workspace['step']> {
  if (state==='none' || state==='bisect') return
  const root=await fs.realpath(f.gitDir)
  const versions:Record<string,string>={}
  // Small regular files only. Include creation identity so aborting and
  // starting an identical merge cannot revive a previous draft.
  // A message can be in any encoding: show what can be read of it.
  async function marker(name:string,written=false) {
    const path=join(root,name)
    const stat=await fs.lstat(path,{bigint:true}).catch(e=>{
      if (e.code!=='ENOENT') throw forbidden()
    })
    if (!stat) return ''
    if (!stat.isFile() || stat.nlink!==1n || stat.size>262144n || await fs.realpath(path)!==path) throw forbidden()
    const file=await fs.open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
    try {
      const current=await file.stat({bigint:true})
      if (stat.ino!==current.ino || stat.dev!==current.dev || stat.ctimeNs!==current.ctimeNs) throw stale()
      const buf=Buffer.alloc(Number(stat.size)+1)
      const {bytesRead}=await file.read(buf,0,buf.length,0)
      if (bytesRead!==Number(stat.size)) throw stale()
      const text=buf.subarray(0,bytesRead)
      if (!written && (!isUtf8(text) || text.includes(0))) throw forbidden()
      versions[name]=[stat.ino,stat.birthtimeNs,hash(text)].join('.')
      return text.toString('utf8').replace(/\r\n/g,'\n').trimEnd()
    } finally { await file.close() }
  }
  let sha:string|undefined, progress:number|undefined, total:number|undefined
  let message='',edit=false,skippable=false
  if (state==='merge' || state==='cherry-pick' || state==='revert') {
    const name=state==='merge'?'MERGE_HEAD':state==='cherry-pick'?'CHERRY_PICK_HEAD':'REVERT_HEAD'
    sha=objectId((await marker(name)).split('\n')[0])
    message=await marker('MERGE_MSG',true)
    skippable=!!sha && state!=='merge'
  } else {
    const [amend,stopped,rebaseHead,original,step,end,next,last]=await Promise.all([
      marker('rebase-merge/amend'),marker('rebase-merge/stopped-sha'),marker('REBASE_HEAD'),marker('rebase-apply/original-commit'),
      marker('rebase-merge/msgnum'),marker('rebase-merge/end'),marker('rebase-apply/next'),marker('rebase-apply/last')
    ])
    edit='rebase-merge/amend' in versions
    progress=numberOf(step || next)
    total=numberOf(end || last)
    sha=edit ? head.sha ?? undefined : objectId(stopped || original || rebaseHead)
    if (edit) {
      // An externally amended HEAD is safe to continue but must not be
      // offered for another amend unless it is the one Git stopped at.
      if (objectId(amend)===head.sha) message=await b.getHeadMessage(f.path)
    } else {
      message=await marker('rebase-merge/message',true) || await marker('rebase-apply/final-commit',true)
      skippable=state==='am' ? !!progress && !!message : !!sha && (!!stopped || !!original)
    }
  }
  // Remove Git's generated conflict footer, never actual message lines
  // such as "#123" or Markdown headings in the original commit.
  message=message.replace(/(?:^|\n)# Conflicts:(?:\n#\t[^\n]+)+$/,'').trimEnd()
  const commit=sha ? (await b.getLog(f.path,{maxCount:1,revisions:[sha]})).commits[0] : undefined
  if (sha && commit?.sha!==sha) throw stale()
  const subject=(commit?.subject || message.split('\n')[0]).slice(0,500)
  const version=hash(JSON.stringify([f.id,state,head,sha,Object.entries(versions).sort(),message]))
  // A retry can rewrite the message without advancing the step. Keep
  // local resolutions and drafts, but still revalidate the whole version.
  const markers=Object.entries(versions).filter(([name])=>!/(?:^|\/)(?:message|final-commit|MERGE_MSG)$/.test(name)).sort()
  const instance=hash(JSON.stringify([f.id,state,head,sha,markers]))
  // Sending back a message with lost characters would write them that way.
  const whole=!/[\ufffd\0]/.test(message)
  return {version,instance,sha,edit,skippable,progress,total,subject,
    message:includeMessage && message && whole && message.length<=65000 ? message : undefined}
}
