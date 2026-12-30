// Separate request schemas and result allowlists. On output, z.object strips
// unlisted backend properties (including absolute paths), also on nested rows.
import { z } from 'zod'
import { context, digest, index, method, opaqueId, path, positive, ref, remote, sha, side, target, verdict } from './fields'

const s = z.string()
const maybe = s.nullable()
const n = z.number()
const b = z.boolean()
const strings = s.array()
const changes = z.object({
  path: s, oldPath: s.optional(),
  status: z.enum(['added','modified','deleted','renamed','copied','untracked','typechange','conflicted']),
  additions: n.optional(), deletions: n.optional(), binary: b.optional(),
  // Why the phone leaves this one to the Mac. "All" on the Mac skips it too.
  macOnly: z.enum(['repository','submodule','link','name']).optional()
}).array()
const kind = z.enum(['both-modified','both-added','both-deleted','added-by-us','added-by-them','deleted-by-us','deleted-by-them'])
const commit = z.object({
  sha: s, shortSha: s, parents: strings, authorName: s, authorEmail: s, authorDate: n,
  committerName: s, committerEmail: s, committerDate: n, subject: s, body: s
})
const details = z.object({ commit, files: changes, additions: n, deletions: n })
const head = z.object({ sha: maybe, branch: maybe, detached: b, unborn: b })
const branch = z.object({
  name: s, fullName: s, type: z.enum(['branch','remote','tag']), sha: s, date: n.optional(), isHead: b.optional(),
  upstream: s.optional(), upstreamGone: b.optional(), worktree: s.optional(), ahead: n.optional(),
  behind: n.optional(), rewritten: b.optional(), remote: s.optional(), isSymbolic: b.optional(),
  target: s.optional(), annotated: b.optional(), object: s.optional(), tagMessage: s.optional()
})
const refs = z.object({
  head, branches: branch.array(), remotes: branch.array(), tags: branch.array(),
  stashes: z.object({ index: n, ref: s, sha: s, baseSha: s, message: s, branch: s.optional(), date: n }).array(),
  submodules: z.object({ path: s, url: s, source:digest.optional(), sha: maybe, status: z.enum(['initialized','uninitialized','modified','conflict']) }).array(),
  worktreeHeads: z.object({ path: s, name: s, sha: s, missing: b }).array().optional()
})
const status = z.object({
  staged: changes, unstaged: changes, conflicted: z.object({ path: s, kind }).array(),
  branch: maybe, upstream: maybe, ahead: n, behind: n
})
const workspace = z.object({
  stamp: digest, stagedStamp:digest, remoteStamp:digest, stashStamp:digest.optional(), history: digest, head, refs, status, keptBranches: strings,
  // Unlike stagedStamp, indexStamp stays the same across a soft reset.
  // filesStamp is the index and the working tree, without a single reference.
  indexStamp:digest, filesStamp:digest.optional(), published:b.nullable(),
  mergeRef:b.optional(),
  state: z.enum(['none','merge','rebase','rebase-interactive','cherry-pick','revert','bisect','am']),
  operation: z.object({ what: maybe, onto: maybe }).optional(),
  step: z.object({version:digest,instance:digest.optional(),sha:sha.optional(),edit:b,skippable:b,progress:n.optional(),
    total:n.optional(),subject:s,message:s.optional()}).optional(),
  ambiguousUpstream: b.optional(), lastFetchAll: positive.optional(),
  remotes: z.object({ name: s, fetchUrl: s, pushUrl: s, endpoint:digest.optional(), sameDestination:b.optional(), caseConflict:b.optional(), lastFetch: positive.optional() }).array(),
  identity: z.object({ name: s, email: s, scope: z.enum(['local','global','system','none']) })
})
const diff = z.object({
  version: digest, images: z.object({ left: digest, right: digest }).optional(), path: s, oldPath: s.optional(), status: changes.element.shape.status, binary: b, isImage: b,
  hunks: z.object({
    header: s, oldStart: n, oldLines: n, newStart: n, newLines: n,
    lines: z.object({ type: z.enum(['context','add','del']), content: s, oldLine: n.nullable(), newLine: n.nullable(),
      noNewline: b.optional(), crlf: b.optional() }).array()
  }).array(),
  oldMode: s.optional(), newMode: s.optional(), tooLarge: b.optional(), encodingLossy: b.optional(), additions: n, deletions: n
})
const cleanupBranch = z.object({ name: s, sha: s, merged: b, unique: n, subject: s, date: n })
const range = z.object({
  base: s, head: s, since: maybe, sinceState: z.enum(['none','ancestor','same-changes','rewritten','missing']),
  sinceCommits: n, onlyMerges: b
})
const textFile = z.object({ text: s, size: n, version: s, bom: b })
const pullState = z.enum(['approved','changes-requested','commented','dismissed'])
const hosting = z.enum(['github','gitlab','bitbucket-cloud','bitbucket-server','azure'])
const comment = z.object({ id: n, author: s, body: s, createdAt: s, viewerDidAuthor: b })
const pull = z.object({
  marks: z.object({ seen:z.object({head:s,at:s}).optional(), followed:b, unfollowed:b, followParticipated:b }).optional(),
  provider: hosting, number: n, title: s, body: s, url: s, state: z.enum(['open','draft','merged','closed']), author: s,
  authorName: maybe, headRef: s, headSha: s, headFork: maybe, baseRef: s, createdAt: s, updatedAt: s, closedAt: maybe,
  additions: n, deletions: n, commitCount: n, checks: z.enum(['passed','failed','running','none']),
  checkRuns: z.object({ name: s, state: z.enum(['passed','failed','running','skipped']), url: maybe }).array(),
  review: z.enum(['approved','changes-requested','review-required','none']), approvedBy: strings,
  changesRequestedBy: strings, reviewRequests: strings, reviewRequested: b, mergeable: z.enum(['clean','conflicts','unknown']),
  mergeBlocked: b, viewerIsAuthor: b, openTasks: n,
  activity: z.object({
    viewerReview: z.object({ commit: maybe, at: s, verdict: pullState }).nullable(), viewerCommentAt: maybe,
    commits: z.object({ sha: s, at: s, baseMerge: b }).array(), moreCommits: b,
    others: z.object({ who: s, at: s, kind: z.enum(['comment','review']), verdict: pullState.optional() }).array()
  }).nullish()
})
const reviews = z.object({
  number: n, nodeId: s, viewer: s, title: s, body: s, author: s, headSha: s, baseSha: s,
  features: z.object({ viewed: z.enum(['service','adar']), multiLine: b, suggestions: z.enum(['github','gitlab']).nullable(), events: verdict.array() }),
  viewed: z.record(s, z.enum(['viewed','unviewed','changed'])),
  threads: z.object({
    id: s, path: s, side, line: n.nullable(), startLine: n.nullable(), originalLine: n.nullable(), resolved: b,
    outdated: b, canResolve: b, canReply: b, comments: comment.array(), writtenOn: maybe.optional()
  }).array(),
  reviews: z.object({ id: s, author: s, verdict: pullState, body: s, submittedAt: s, commit: maybe, comments: n }).array(),
  comments: comment.array(), reviewers: z.object({ login: s, verdict: z.enum([...pullState.options, 'requested']) }).array(),
  pendingOnService: z.object({ id: s, comments: n }).nullable(),
  timeline: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('commits'), at: s, author: s, commits: z.object({ sha: s, subject: s }).array() }),
    z.object({ kind: z.literal('force-push'), at: s, actor: s, before: maybe, after: maybe }),
    z.object({ kind: z.literal('review-requested'), at: s, actor: s, reviewer: s }),
    z.object({ kind: z.enum(['ready','merged','closed','reopened']), at: s, actor: s })
  ]).array()
})

export const responses = {
  tab:z.object({
    window:b,open:b,stamp:digest,busy:b,edited:n,names:strings,commitDraft:b,
    sessions:z.object({id:opaqueId,name:s,process:s,reminders:n,busy:b,startedAt:n}).array()
  }),
  workspace,
  remoteRefs: z.object({ sameDestination: b, tags: z.object({ name: s, object: sha, sha }).array(),
    branches: z.object({ name: s, sha }).array() }),
  log: z.object({ commits: commit.array(), hasMore: b }),
  details, stash: details, compare: changes,
  history: commit.array(),
  blame: z.object({ lineNo: n, content: s, sha: s, authorName: s, authorEmail: s, authorDate: n, summary: s, origLineNo: n }).array(),
  diff, content: z.object({ path: s, rev: s, exists: b, binary: b, text: s.optional(), base64: s.optional(), size: n }),
  conflicts: z.object({ path: s, kind, base: maybe, ours: maybe, theirs: maybe, merged: maybe, version: digest,
    oursLabel: s, theirsLabel: s, binary: b, markerSize:positive.optional(), nonUtf8: b.optional(), symlink: b.optional() }),
  reword: z.object({ editable: b, reason: maybe, isHead: b, message: s, rewritten: n, branch: maybe, upstream: maybe,
    localBranches: strings, remoteBranches: strings, tags: strings }),
  todo: z.object({ commits: commit.array(), merges: n, version:digest, head }),
  message: s,
  own: n,
  cleanup: z.object({
    base: s, baseRefs: strings, remoteName: maybe, remote: cleanupBranch.array(), protected: strings.nullable(),
    local: cleanupBranch.extend({ upstream: maybe, upstreamGone: b, isHead: b, worktree: maybe.optional() }).array()
  }),
  worktrees: z.object({ project: opaqueId, name: s, branch: maybe, sha: maybe, isMain: b, isCurrent: b, detached: b,
    locked: b, missing: b, changes: n.nullable(), changedFiles: strings, ignored: n, ignoredFiles: strings, nested:b, prunable:b,
    own: n.nullable(), review: digest, lockReview:digest }).array(),
  recent: z.object({ entries: z.object({ sha, at: n, author:s, subject:s,
    kind:z.enum(['commit','amend','cherry-pick','revert','merge','pull']) }).array().max(20), limited:b }),
  reflog: z.object({ sha: s, date: n, kind: s, detail: s, subject: s, author: s, lost: b }).array(),
  lost: z.object({
    groups: z.object({ kind: s, branch: maybe, date: n, move: s, to: maybe, daysLeft: n.nullable(), canMoveBack: b, canRestore: b,
      commits: z.object({ sha: s, parents: strings, subject: s, author: s, email: s, date: n }).array() }).array(),
    expireDays: n.nullable()
  }),
  dangling: z.object({ sha: s, subject: s, author: s, date: n, stash: b }).array(),
  files: z.object({ files: strings, ignored: strings, folders: strings, repositories: strings, empty: strings, unread: strings.optional(), truncated: b }),
  folder: z.object({ name: s, kind: z.enum(['file','folder','link','other']) }).array(),
  changedText: textFile.nullable(), text: textFile, draft: textFile, image: z.object({ url: s, size: n, version: s }),
  drafts: z.object({ id: opaqueId, title: s, size: n }).array(),
  work: range.extend({ branch: maybe, baseRef: maybe, tip: s, uncommitted: n, uncommittedLeftOut: n }),
  pulls: z.object({
    provider: hosting, host: s, owner: s, name: s, remote: s, webUrl: s, viewer: s, defaultBranch: s,
    mergeMethods: method.array(), deleteBranchOnMerge: b, canMerge: b, reportsConflicts: b, mergeChecks: b, pulls: pull.array()
  }).nullable(),
  pullCommits: z.object({ sha: s, subject: s, author: s }).array(),
  checks: z.object({ blocked: b, reasons: strings, conflicts: b.nullable() }).nullable(),
  review: reviews,
  range
}
export type Data = { [K in keyof typeof responses]: z.infer<typeof responses[K]> }
export type Workspace = Data['workspace']
export type Pulls = NonNullable<Data['pulls']>

const ask = <K extends keyof Data, T extends z.ZodRawShape>(kind: K, fields: T) => z.strictObject({ kind: z.literal(kind), ...fields })
export const query = z.discriminatedUnion('kind', [
  ask('tab',{}), ask('workspace', {}), ask('remoteRefs', { remote }), ask('log', {
    history: digest.optional(), skip: index.max(5_000_000), limit: positive.max(500), range: z.strictObject({ from: sha, to: sha }).optional(), revisions: sha.array().max(128).optional(),
    path: path.optional(), search: z.strictObject({ mode: z.enum(['all','message','author','sha','content','path']), text: s.trim().min(1).max(512) }).optional()
  }),
  ask('details', { sha }), ask('stash', { index, sha }), ask('compare', { from: sha, to: sha }),
  ask('history', { path }), ask('blame', { path, rev: sha.optional() }),
  ask('diff', { target, context, ignoreWhitespace: b.optional() }),
  ask('content', { path, expected: digest.optional(), rev: z.union([sha, z.enum(['INDEX','WORKTREE'])]) }),
  ask('conflicts', { path }), ask('reword', { sha, history:digest.optional() }), ask('todo', { base: sha }), ask('message', { sha }),
  ask('own', { branch: ref, to:sha.optional() }), ask('cleanup', { base: ref, remote: remote.nullable() }),
  ask('recent', { since: index }),
  ask('worktrees', {}), ask('reflog', { ref: ref.nullable() }), ask('lost', {}), ask('dangling', {}),
  ask('files', {}), ask('folder', { path }), ask('text', { path }), ask('image', { path }),
  ask('changedText', { path, id: opaqueId.optional(), version: s.min(1).max(200) }),
  ask('drafts', {}), ask('draft', { id: opaqueId }),
  ask('work', { since: z.strictObject({ head: sha, tip: sha }).optional() }),
  ask('pulls', {}), ask('pullCommits', { number: positive }), ask('checks', { number: positive }),
  ask('review', { number: positive }), ask('range', { number: positive, head: sha, baseRef: ref, baseSha: sha.nullish(), since: sha.nullish() })
])
export type Query = z.infer<typeof query>
export const readRequest = z.strictObject({ project: opaqueId, query })
