// A stand-in for GitHub's API, for the pictures of a pull request's review: four pull requests and the review of #42.
//   node guides-github.cjs <port> <folder of the scene>      (guides.sh runs it; guides.py makes origin.git and demo.json)
const http = require('node:http')
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const [PORT, D] = [Number(process.argv[2]), process.argv[3]]
const { reviewed, at } = JSON.parse(fs.readFileSync(`${D}/demo.json`, 'utf8'))
const log = (line) => fs.appendFileSync(`${D}/github.log`, line + '\n')
const git = (...a) => execFileSync('git', ['-C', `${D}/origin.git`, ...a]).toString().trim()
const sha = (ref) => git('rev-parse', ref)
const WEB = 'https://github.com/acme/booking-web', NAMES = { ane: 'Ane Goñi', jon: 'Jon Ruiz', marta: 'Marta Gil' }
const commitsOf = (head) => git('log', '--reverse', '--format=%H %cI %P|%s', `main..${head}`).split('\n').filter(Boolean).map((l) => {
  const [meta, subject] = l.split('|'), [oid, date, ...parents] = meta.split(' ')
  return { commit: { oid, committedDate: date, messageHeadline: subject, parents: { totalCount: parents.length } } }
})
const by = (login) => ({ author: { login } }), asked = (login) => ({ nodes: [{ requestedReviewer: { __typename: 'User', login } }] })

function node(n, title, head, author, extra = {}) {
  const recent = commitsOf(head)
  return {
    number: n, title, url: `${WEB}/pull/${n}`, state: 'OPEN', isDraft: false, createdAt: at.opened, updatedAt: recent.at(-1).commit.committedDate,
    author: { login: author, name: NAMES[author] }, headRefName: head, headRefOid: sha(head), isCrossRepository: false,
    headRepository: { nameWithOwner: 'acme/booking-web' }, baseRefName: 'main', viewerDidAuthor: author === 'marta', body: `${title}.`, additions: 17, deletions: 0,
    reviewDecision: 'REVIEW_REQUIRED', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
    commits: { totalCount: recent.length, nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS', contexts: { nodes: [{ __typename: 'CheckRun', name: 'test (ubuntu)', status: 'COMPLETED', conclusion: 'SUCCESS', detailsUrl: `${WEB}/actions/1` }] } } } }] },
    reviewRequests: { nodes: [] }, latestReviews: { nodes: [] }, viewerLatestReview: null, recent: { totalCount: recent.length, nodes: recent }, talk: { nodes: [] }, said: { nodes: [] }, ...extra
  }
}
const approved = { ...by('jon'), state: 'APPROVED' }, wants = { ...by('marta'), state: 'COMMENTED' }
const pulls = () => ({
  viewer: { login: 'marta' },
  repository: {
    url: WEB, viewerPermission: 'WRITE', squashMergeAllowed: true, mergeCommitAllowed: true, rebaseMergeAllowed: false, deleteBranchOnMerge: true, defaultBranchRef: { name: 'main' },
    open: { nodes: [
      node(42, 'A dashboard for each tab group', 'ane/dashboard', 'ane', {
        reviewRequests: asked('marta'), latestReviews: { nodes: [approved] }, viewerLatestReview: { state: 'COMMENTED', submittedAt: at.review, commit: { oid: reviewed } },
        talk: { nodes: [{ ...by('ane'), createdAt: at.reply }] }, said: { nodes: [{ ...approved, submittedAt: at.approved }, { ...wants, submittedAt: at.review }] }
      }),
      node(44, 'Hold a room while paying', 'jon/hold', 'jon', { talk: { nodes: [{ ...by('marta'), createdAt: at.asked }, { ...by('jon'), createdAt: at.jon }] } }),
      node(45, 'Remember the last card', 'marta/card', 'marta', { reviewDecision: 'APPROVED', latestReviews: { nodes: [{ ...by('ane'), state: 'APPROVED' }] } }),
      node(39, 'Round prices per currency', 'marta/round', 'marta', { reviewRequests: asked('ane') })
    ] },
    done: { nodes: [] }
  }
})
const review = () => ({
  viewer: { login: 'marta' },
  repository: { pullRequest: {
    id: 'PR_42', number: 42, title: 'A dashboard for each tab group', body: 'Each tab group gets a view of its own.', headRefOid: sha('ane/dashboard'), baseRefOid: sha('main'), ...by('ane'),
    files: { nodes: [{ path: 'src/app.ts', viewerViewedState: 'VIEWED' }, { path: 'src/workspaces/Dashboard.tsx', viewerViewedState: 'DISMISSED' }, { path: 'src/workspaces/pullAll.ts', viewerViewedState: 'VIEWED' }] },
    reviewThreads: { nodes: [{
      id: 'PRRT_1', path: 'src/workspaces/Dashboard.tsx', line: 8, startLine: null, originalLine: 8, diffSide: 'RIGHT', isResolved: false, isOutdated: false, viewerCanResolve: true, viewerCanUnresolve: false, viewerCanReply: true,
      comments: { nodes: [
        { databaseId: 501, ...by('marta'), body: "Each row asks git again here. Can it reuse the tab's status?", createdAt: at.review, viewerDidAuthor: true, state: 'SUBMITTED' },
        // the commit as the picture of the conversation names it
        { databaseId: 502, ...by('ane'), body: 'Done in dcf2f7b: `useTabStatus` reads what the tab already has.', createdAt: at.reply, viewerDidAuthor: false, state: 'SUBMITTED' }
      ] }
    }] },
    reviews: { nodes: [
      { id: 'R1', ...approved, body: '', submittedAt: at.approved, commit: { oid: reviewed }, comments: { totalCount: 0 } },
      { id: 'R2', ...wants, body: '', submittedAt: at.review, commit: { oid: reviewed }, comments: { totalCount: 1 } }
    ] },
    reviewRequests: asked('marta'), comments: { nodes: [] },
    timelineItems: { nodes: commitsOf('ane/dashboard').map((c) => ({ __typename: 'PullRequestCommit', commit: { ...c.commit, author: { name: NAMES.ane, user: { login: 'ane' } } } })) }
  } }
})
http.createServer((req, res) => {
  let body = ''
  req.on('data', (d) => (body += d))
  req.on('end', () => {
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)) }
    const op = req.url === '/graphql' ? (JSON.parse(body).query.match(/(?:query|mutation) (\w+)/) ?? [])[1] : null
    log(`${req.method} ${req.url} ${op ?? ''}`)
    if (req.url === '/user') return send(200, { login: 'marta' })
    if (op === 'AdarPulls') return send(200, { data: pulls() })
    if (op === 'AdarReview') return send(200, { data: review() })
    if (op === 'AdarPending') return send(200, { data: { repository: { pullRequest: { id: 'PR_42', reviews: { nodes: [] } } } } })
    if (op) return send(200, { data: { repository: {} } })
    if (req.url.startsWith('/repos/acme/booking-web/branches')) return send(200, [])
    if (req.url === '/repos/acme/booking-web/pulls/42') return send(200, { number: 42, html_url: `${WEB}/pull/42`, state: 'open', user: { login: 'ane' }, head: { ref: 'ane/dashboard', sha: sha('ane/dashboard'), repo: { full_name: 'acme/booking-web' } }, base: { ref: 'main', repo: { full_name: 'acme/booking-web' } } })
    send(404, { message: 'Not Found' })
  })
}).listen(PORT, '127.0.0.1')
