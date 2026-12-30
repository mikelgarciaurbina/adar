import { z } from 'zod'
import { body, context, digest, index, localTarget, method, opaqueId, operationId, path, positive, ref, remote, sha, side, verdict } from './fields'
import type { Workspace } from './queries'
import type { Grant } from './index'

const bit = z.boolean()
const label = z.string().trim().min(1).max(200).regex(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u)
export const localGitName = label.refine(name => !/[<>]/.test(name))
const paths = path.array().min(1).max(5000)
const version = z.string().min(1).max(200)
const text = z.string().max(5_242_880).refine(t => !t.includes('\0'))
const session = { session: opaqueId, startedAt: positive }
const agentSession = { ...session, agentRun: z.uuid() }
export const MAX_AGENT_TEXT = 20_000
export const agentText = z.string().trim().min(1).max(MAX_AGENT_TEXT).regex(/^(?![/!-])[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u)
const reviewedFile = z.strictObject({ version:digest, source:localTarget, context }).optional()
const filename = path.refine(p => !p.includes('/'))
const imageName=filename.refine(p=>p.length<=200 && !/[\p{Cf}\p{Cc}]/u.test(p))
export const remoteAddress = z.string().max(2000).regex(/^(?:https:\/\/[a-zA-Z0-9.-]+(?::\d+)?\/|(?:ssh:\/\/git@[a-zA-Z0-9.-]+(?::\d+)?\/|git@[a-zA-Z0-9.-]+:))[\w./%+@~-]+$/)
const draft = z.strictObject({
  id: operationId, path, side, line: positive, startLine: positive.optional(), body, quote: body.array().max(2000).optional(),
  commit: sha.optional(), baseRef: ref.optional(), baseSha: sha.nullish(), from: sha.optional(), oldPath: path.optional()
})
const review = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('comment'), commit: sha, comment: draft }),
  z.strictObject({ kind: z.literal('conversation'), body }),
  z.strictObject({ kind: z.literal('reply'), threadId: label, commentId: positive, body }),
  z.strictObject({ kind: z.literal('resolve'), threadId: label, resolved: bit }),
  z.strictObject({ kind: z.literal('viewed'), path, viewed: bit }),
  z.strictObject({ kind: z.literal('submit'), commit: sha, event: verdict, body, comments: draft.array().max(200) })
])
const where = { provider:z.enum(['github','gitlab','bitbucket-cloud','bitbucket-server','azure']), remote, viewer: label, host: label, owner: label, repo: label }
const request = { ...where, number: positive, head: sha, headRef: ref, headFork: label.nullable(), base: ref, baseSha: sha.nullable() }
// Only names the merge commit. What is merged is always the reviewed commit.
const fullRef = ref.refine(name => /^refs\/(?:heads|remotes|tags)\/./.test(name))
const act = <K extends string, T extends z.ZodRawShape>(kind: K, fields: T) => z.strictObject({ kind: z.literal(kind), ...fields })

export const action = z.discriminatedUnion('kind', [
  act('desktopTab',{mode:z.enum(['close','open','window']),stamp:digest}),
  act('openTerminal', { launcher: opaqueId.optional(), cols: positive.max(500), rows: positive.max(300) }),
  act('closeTerminal', { ...session, agentRun:z.uuid().optional(), busy:bit, reminders:z.int().nonnegative() }),
  act('agentDecision',{...session,request:z.uuid(),reply:z.discriminatedUnion('kind',[
    z.strictObject({kind:z.literal('allow')}),
    z.strictObject({kind:z.literal('deny')}),
    z.strictObject({kind:z.literal('answer'),text:z.string().trim().min(1).max(4000).regex(/^[^\p{Cc}\p{Cf}]+$/u)})
  ])}),
  // A picture goes in by itself: what is said about it is typed after it.
  act('agentDraft', { ...agentSession, epoch: positive.max(0xffff_ffff), attachment: opaqueId.optional(), text: agentText.optional() }),
  act('newFile', { path, folder: bit }), act('save', { path, version: version.nullable(), text }),
  act('newDraft', {}), act('saveDraft', { id: opaqueId, version, text }), act('deleteDraft', { id: opaqueId, version }),
  act('attach', { ...agentSession, file: imageName, data: z.base64().max(5_600_000) }),
  act('removeAttachment', { ...agentSession, id: opaqueId }),
  act('stage', { paths, reviewed:reviewedFile }), act('unstage', { paths, reviewed:reviewedFile }),
  act('discard', { paths, reviewed:reviewedFile }),
  act('partial', { path, version: digest, source: localTarget, context,
    mode: z.enum(['stage','unstage','discard']),
    selection: z.strictObject({ hunkIndex: index, lineIndexes: index.array().max(100_000).optional() }).array().min(1).max(10000) }),
  act('ignore', { pattern: label }),
  act('commit', { message: body, amend: bit.optional(), signoff: bit.optional(), paths: paths.optional(), all: bit.optional() }),
  act('identity', { name: localGitName, email: z.email().max(254) }),
  act('init', { branch: ref }), act('clone', { url: remoteAddress, folder: filename, branch: ref.optional() }), act('open', { folder: filename }),
  act('branch', { name: ref, from: sha.optional(), checkout: bit }),
  act('checkout', { branch: ref, remote:remote.optional(), expected:sha.optional() }), act('detach', { sha }), act('rename', { branch: ref, name: ref }),
  act('deleteBranch', { branch: ref, sha, force: bit }), act('upstream', { branch: ref, upstream: ref.nullable() }),
  act('keep', { branch: label.refine(v=>ref.safeParse(v.replaceAll('*','x')).success), keep: bit }), act('advance', { branch: ref, to: sha }), act('move', { branch: ref, from: sha, to: sha }),
  act('merge', { from: sha, ref: fullRef.optional(), mode: z.enum(['normal','no-ff','ff-only','squash']), message: body.optional() }),
  act('rebase', { onto: sha, plan:digest }), act('reword', { sha, message: body }),
  act('interactive', { base: sha, plan:digest, flatten: bit, todo: z.strictObject({
    action: z.enum(['pick','reword','edit','squash','fixup','drop']), sha, message: body.optional()
  }).array().min(1).max(1000) }),
  act('cherryPick', { shas: sha.array().min(1).max(500), noCommit: bit, mainline: positive.max(64).optional() }),
  act('revert', { sha, mainline: positive.max(64).optional(), noCommit: bit }),
  act('reset', { sha, mode: z.enum(['soft','mixed','hard','keep']),
    reversal:z.strictObject({indexStamp:digest,unpublished:bit}).optional() }),
  act('resolve', { path, version: digest, resolution: z.enum(['ours','theirs','delete','content']), content: text.optional() }),
  act('resolved', { paths }), act('continue', { message: body.optional() }), act('abort', {}), act('skip', {}),
  act('tag', { name: ref, sha, message: body.optional() }), act('deleteTag', { name: ref }),
  act('pushTag', { remote, name: ref }), act('deleteRemoteTag', { remote, name: ref, expected: sha }),
  act('stash', { message: body.optional(), untracked: bit, keepIndex: bit, staged: bit, paths: paths.optional() }),
  act('applyStash', { index, sha, pop: bit, restoreIndex: bit }), act('dropStash', { index, sha }),
  act('fetch', { remote: remote.optional(), prune: bit }),
  act('pull', { mode: z.enum(['ff-only','merge','rebase']) }),
  act('push', { remote, branch: ref, target: ref, upstream: bit, lease: sha.optional() }),
  act('deleteRemoteBranch', { remote, branch: ref, expected: sha }),
  act('addRemote', { remote, url: remoteAddress }), act('setRemote', { remote, url: remoteAddress }),
  act('renameRemote', { remote, name: remote }), act('removeRemote', { remote }),
  act('submodules', { recursive: bit, path: path.optional() }),
  act('addWorktree', { location: opaqueId, folder: filename, branch: ref, from: sha.optional(), track: bit }),
  act('removeWorktree', { project: opaqueId, sha, review: digest,
    finish:z.strictObject({...where,branch:ref,number:positive,base:ref}).optional() }),
  act('lockWorktree', { project: opaqueId, locked: bit, review: digest }),
  act('pruneWorktrees', { entries: z.strictObject({ project: opaqueId, sha: sha.nullable(), review: digest }).array().min(1).max(500) }),
  act('pullBranch', { ...request, worktree: bit }), act('review', { ...request, action: review }),
  act('createPull', { ...where, head: ref, expected: sha, base: ref, baseSha: sha, title: label, body, draft: bit }),
  act('mergePull', { ...request, method })
])
export type Action = z.infer<typeof action>
export const actRequest = z.strictObject({ id: operationId, project: opaqueId, action, stamp: digest.optional() })
export type ActRequest = z.infer<typeof actRequest>

// Every new capability needs an explicit policy. "status" and a matching
// project are checked even when an action needs no other grants.
export const required = {
  desktopTab: ['git','terminal'], openTerminal: ['terminal'], closeTerminal: ['terminal','output'], agentDraft: ['agents','output','terminal'],
  agentDecision: ['agents','output','terminal'],
  newFile: ['files','edit'], save: ['files','edit'], newDraft: ['files','edit'], saveDraft: ['files','edit'],
  deleteDraft: ['files','edit'], attach: ['files','edit','agents','output'], removeAttachment: ['files','edit','agents','output'],
  stage: ['git'], unstage: ['git'], discard: ['git','files','edit'], partial: ['git','files'],
  ignore: ['git','files','edit'], commit: ['git'], identity: ['git'], init: ['git','edit'], clone: ['git','edit'], open: ['git'],
  branch: ['git'], checkout: ['git'], detach: ['git'], rename: ['git'], deleteBranch: ['git'], upstream: ['git'],
  keep: ['git'], advance: ['git'], move: ['git'], merge: ['git'], rebase: ['git'], reword: ['git'], interactive: ['git'],
  cherryPick: ['git'], revert: ['git'], reset: ['git'], resolve: ['git','edit','files'], resolved: ['git','edit','files'],
  continue: ['git'], abort: ['git','edit'], skip: ['git','edit'], tag: ['git'], deleteTag: ['git'], pushTag: ['publish'],
  deleteRemoteTag: ['publish'], stash: ['git'], applyStash: ['git'], dropStash: ['git','edit'], fetch: ['git'], pull: ['git'],
  push: ['publish'], deleteRemoteBranch: ['publish'], addRemote: ['git','publish'], setRemote: ['git','publish'],
  renameRemote: ['git','publish'], removeRemote: ['git','publish'], submodules: ['git','edit'],
  addWorktree: ['git','edit'], removeWorktree: ['git','edit'], lockWorktree: ['git'], pruneWorktrees: ['git'],
  pullBranch: ['git'], review: ['publish','files'], createPull: ['publish'], mergePull: ['publish','files']
} satisfies Record<Action['kind'], Grant[]>

export function needs(action: Action): Grant[] {
  if ((action.kind === 'stage' || action.kind === 'unstage') && action.reviewed) return ['git','files']
  if (action.kind === 'agentDraft' && action.attachment) return ['agents','output','terminal','files','edit']
  if (action.kind === 'desktopTab' && action.mode==='close') return ['git','terminal','output']
  if (action.kind === 'partial' && action.mode === 'discard') return ['git','edit','files']
  if (action.kind === 'applyStash' && action.pop) return ['git','edit']
  if (action.kind === 'reset' && action.mode === 'hard') return ['git','edit']
  if (action.kind === 'openTerminal' && action.launcher) return ['agents']
  return required[action.kind]
}

// Exactly one target scope per action. A newer working-tree edit is
// independent of an index-only commit and a ref-only push or fetch.
export function actionStamp(w:Workspace,a:Action):string {
  if (a.kind==='commit' && !a.amend && !a.all && !a.paths && w.state==='none') return w.stagedStamp
  if (a.kind==='stash'||a.kind==='applyStash'||a.kind==='dropStash') return w.stashStamp??w.stamp
  if (a.kind==='deleteBranch'||a.kind==='deleteRemoteBranch'||a.kind==='pushTag'||a.kind==='deleteRemoteTag') return w.remoteStamp
  if (a.kind==='push' || a.kind==='fetch' || a.kind==='createPull' || (a.kind==='pull' && a.mode!=='rebase')) return w.remoteStamp
  return w.stamp
}
