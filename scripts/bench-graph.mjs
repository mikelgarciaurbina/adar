// Run with node --import tsx scripts/bench-graph.mjs
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { computeGraph } = require('../src/renderer/src/components/graph/layout.ts')
const { sameListing } = require('../src/shared/files.ts')

function median(fn) {
  fn()
  const samples = Array.from({ length: 15 }, () => {
    const start = performance.now()
    fn()
    return performance.now() - start
  })
  return samples.sort((a, b) => a - b)[7].toFixed(2)
}

const commits = Array.from({ length: 2000 }, (_, i) => ({ sha: String(i), parents: [String(i + 500)] }))
const graph = () => computeGraph(commits)
console.log('Graph (2000 commits, 500 lanes), median ms', median(graph))
const edges = graph().rows.flatMap((row) => row.edges)
console.log('Segments', edges.length, 'distinct objects', new Set(edges).size)
const a = { files: Array.from({ length: 100000 }, (_, i) => 'packages/foo/src/components/feature' + i + '/index.ts'),
  folders: [], ignored: [], repositories: [], empty: [], truncated: false }
const b = structuredClone(a)
console.log('100k paths, JSON comparison, median ms', median(() => JSON.stringify(a) === JSON.stringify(b)))
if (sameListing) console.log('100k paths, direct comparison, median ms', median(() => sameListing(a, b)))
