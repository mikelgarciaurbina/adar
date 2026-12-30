import type { Action } from '@shared/mobile'
import { sameCommit } from '@shared/hosting'
import { parseReviewAction } from '@shared/review'
import { forbidden, invalid, RemoteError, stale } from './access'
import type { Outcome, WriteContext } from './git'

type Publication = Extract<Action, { kind: 'pullBranch' | 'createPull' | 'mergePull' | 'review' }>

export function publishReview(c: WriteContext, a: Publication): Promise<Outcome> {
  return c.catalog.backend.withProvider(c.folder.path, () => publish(c,a))
}

async function publish(c: WriteContext, a: Publication): Promise<Outcome> {
  const b = c.catalog.backend
  const p = c.folder.path
  const destination = async () => {
    c.check()
    const repo = await b.getPullRequests(p)
    if (!repo || repo.provider !== a.provider || repo.remote !== a.remote || repo.host !== a.host ||
        !repo.viewer || repo.viewer !== a.viewer || repo.name !== a.repo || repo.owner !== a.owner) throw stale()
    c.check()
    return repo
  }
  const repo = await destination()
  if (a.kind === 'createPull') {
    const checkBranches = async (target:typeof repo) => {
      if (target.pulls.some(pr => !pr.headFork && pr.headRef===a.head && pr.baseRef===a.base &&
          (pr.state==='open' || pr.state==='draft'))) throw new RemoteError('DUPLICATE', 'There is already a pull request between these branches.',409)
      const refs = await b.getRefs(p)
      const tracked = (name:string,sha:string) => refs.remotes.some(r=>r.name===repo.remote+'/'+name && !r.isSymbolic && r.sha===sha)
      if (refs.head.branch!==a.head || refs.head.sha!==a.expected || !tracked(a.head,a.expected)) {
        throw new RemoteError('PUSH_FIRST', 'Push this branch and check its destination before publishing.')
      }
      if (a.base===a.head || a.baseSha===a.expected || !tracked(a.base,a.baseSha)) throw stale()
      c.check()
    }
    await checkBranches(repo)
    // Both tracking tips may lag the service. A change to either tip
    // changes the comparison, even if the source commit is still current.
    const remote = (await b.advertisedRefs(p, repo.remote)).split('\n')
    if (!remote.includes(a.expected+'\trefs/heads/'+a.head) || !remote.includes(a.baseSha+'\trefs/heads/'+a.base))
      throw new RemoteError('STALE','The source or the base changed on the remote. Fetch and review the comparison.',409)
    await checkBranches(await destination())
    c.sending()
    const result = await b.createPullRequest(p, { head: a.head, base: a.base, title: a.title, body: a.body, draft: a.draft })
    if (a.draft && result.state!=='draft') return {number:result.number,code:'NOT_DRAFT',
      message:'The service created the pull request without marking it as a draft. Check its state before continuing.'}
    if (result.headRef!==a.head || result.baseRef!==a.base || (result.headSha && !sameCommit(result.headSha,a.expected)))
      return {number:result.number,code:'CHANGED',message:'Pull request created. The branches changed. Review the published version.'}
    return { number: result.number, message: 'Pull request created.' }
  }
  const pull = repo.pulls.find(pr => pr.number === a.number)
  const matches = (pr:NonNullable<typeof pull>)=>sameCommit(pr.headSha,a.head) && pr.headRef===a.headRef &&
    pr.headFork===a.headFork && pr.baseRef===a.base
  if (!pull || !matches(pull) || (pull.state !== 'open' && pull.state !== 'draft')) throw stale()
  const currentReview = async () => {
    const current = await b.getPullReview(p, a.number)
    if (current.viewer !== a.viewer || current.headSha !== a.head || (current.baseSha || null)!==a.baseSha) throw stale()
    return current
  }
  // Some providers offer no conditional merge or verdict. Narrow the gap
  // between the last check and the write even after a slow diff or policy read.
  const confirmDestination = async () => {
    const live=await destination()
    const target=live.pulls.find(pr=>pr.number===a.number)
    if (!target || target.state!==pull.state || !matches(target)) throw stale()
    if (a.kind==='mergePull' && (!live.canMerge || target.mergeBlocked || target.mergeable==='conflicts' ||
        !live.mergeMethods.includes(a.method))) throw stale()
    const review=await currentReview()
    c.check()
    return {review,target}
  }
  if (a.kind==='pullBranch') {
    // The desktop checkout helper may fast-forward a checked-out fork.
    // Mobile is still at the preview step. Fetch objects only, then use
    // the exact reviewed SHA. Never move an existing branch or worktree.
    const branch=a.headFork ? (a.provider==='gitlab'?'mr/':'pr/')+a.number : a.headRef
    const range=await b.preparePullReview(p,a.number,{head:a.head,baseRef:a.base,baseSha:a.baseSha})
    if (range.head!==a.head) throw stale()
    await confirmDestination()
    return b.inRepository(p,async()=>{
      const refs=await b.getRefs(p)
      const existing=refs.branches.find(r=>r.name===branch)
      c.check()
      if (a.worktree) return {sha:a.head,branch:existing?.sha===a.head ? branch:undefined,message:'Version available on the Mac.'}
      if (existing && existing.sha!==a.head)
        throw new RemoteError('LOCAL_BRANCH','The local branch has another version. Open it as a worktree with a new branch.',409)
      if (!existing) {
        await b.createBranch(p,branch,a.head)
        if (!a.headFork) {
          // A reviewed object may already be available without a matching
          // tracking ref. Keep the SHA as the starting point in both cases.
          const upstream=a.remote+'/'+branch
          const remote=refs.remotes.find(r=>r.name===upstream)
          const ambiguous=!remote && [...refs.branches,...refs.tags].some(r=>r.name===upstream)
          c.check()
          const tracked=!ambiguous && !remote?.isSymbolic && await b.setUpstream(p,branch,remote?.fullName??upstream).then(()=>true,()=>false)
          if (!tracked) return {branch,sha:a.head,code:'NO_UPSTREAM',message:'Branch prepared without tracking. Check the upstream in Branches.'}
        }
      }
      return {branch,sha:a.head,message:'Branch prepared.'}
    })
  }
  if (a.kind === 'mergePull') {
    const checks = repo.mergeChecks ? await b.getPullRequestMergeChecks(p, a.number) : null
    if (!repo.canMerge || pull.state === 'draft' || !repo.mergeMethods.includes(a.method) || pull.mergeBlocked ||
        pull.mergeable === 'conflicts' || checks?.blocked || checks?.conflicts || (repo.mergeChecks && !checks)) {
      throw new RemoteError('BLOCKED', 'Check the conflicts, the policies and the checks on the service.', 409)
    }
    await confirmDestination()
    c.sending()
    await b.mergePullRequest(p, a.number, { headSha: a.head, method: a.method })
    const after = await b.getPullRequests(p).catch(() => null)
    const merged = after?.pulls.find(item => item.number===a.number)
    if (!merged || !sameCommit(merged.headSha,a.head) || merged.baseRef!==a.base || merged.state!=='merged') {
      throw new RemoteError('PENDING_MERGE','The service received the request. Check the state before continuing.',409)
    }
    return { number: a.number, message: 'Merge confirmed.' }
  }
  // parseReviewAction deliberately removes local draft metadata. Check
  // its source revision before reducing it to the provider's wire fields.
  const drafts = a.action.kind==='submit' ? a.action.comments : a.action.kind==='comment' ? [a.action.comment] : []
  if (drafts.some(comment => comment.commit !== a.head || comment.baseRef!==a.base || (comment.baseSha??null)!==a.baseSha || !comment.from)) throw stale()
  if (new Set(drafts.map(d=>d.id)).size!==drafts.length) throw invalid()
  const action = parseReviewAction(a.action)
  if (!action) throw invalid()
  if ('commit' in action && action.commit !== a.head) throw stale()
  const checkAction = (current:Awaited<ReturnType<typeof currentReview>>,author:boolean) => {
    if ('threadId' in action) {
      const thread = current.threads.find(t => t.id === action.threadId)
      if (!thread) throw stale()
      if (action.kind === 'resolve' && (!thread.canResolve || thread.resolved === action.resolved)) throw stale()
      if (action.kind === 'reply' && (!thread.canReply || !thread.comments.some(r => r.id === action.commentId))) throw forbidden()
    }
    if (action.kind === 'submit') {
      if (author && action.event !== 'comment') throw forbidden()
      if (!current.features.events.includes(action.event) || current.pendingOnService) {
        throw new RemoteError('PENDING_REVIEW', 'Check the pending review on the service before publishing.')
      }
    }
    if (!current.features.multiLine && drafts.some(comment => comment.startLine && comment.startLine !== comment.line)) throw invalid()
    if (action.kind === 'viewed' && current.features.viewed !== 'service') throw invalid()
  }
  checkAction(await currentReview(),pull.viewerIsAuthor)
  if (drafts.length) {
    c.check()
    const {base}=await b.preparePullReview(p,a.number,{head:a.head,baseRef:a.base,baseSha:a.baseSha})
    if (drafts.some(d=>d.from!==base)) throw stale()
    const files=await b.getCompareFiles(p,base,a.head)
    // An enlarged context or a comparison with an older revision can show
    // lines the service won't accept. Validate each file once before sending.
    const paths=new Set(drafts.map(d=>d.path))
    for (const path of paths) {
      c.check()
      const file=files.find(f=>f.path===path)
      if (!file) throw stale()
      const diff=await b.getDiff(p,{kind:'compare',from:base,to:a.head,path,oldPath:file.oldPath},{context:3,ignoreWhitespace:false})
      for (const d of drafts.filter(d=>d.path===path)) {
        if (d.oldPath!==file.oldPath) throw stale()
        const first=d.startLine ?? d.line
        if (!diff.hunks.some(h=>{
          const lines=h.lines.filter(l=>{
            const n=d.side==='LEFT'?l.oldLine:l.newLine
            return n!=null && n>=first && n<=d.line
          })
          return lines.length>0 && lines.length===d.line-first+1 &&
            (!d.quote || (d.quote.length===lines.length && lines.every((l,i)=>l.content===d.quote![i])))
        })) throw stale()
      }
    }
  }
  const {review,target}=await confirmDestination()
  checkAction(review,target.viewerIsAuthor)
  c.sending()
  await b.pullReviewAction(p, a.number, action)
  return { number: a.number, message: 'Change confirmed on the service.' }
}
