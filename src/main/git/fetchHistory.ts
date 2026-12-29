import { createHash } from 'node:crypto'
import type { RemoteInfo } from '@shared/types'

// Session-only evidence of a successful fetch in Adar. Keep credentials
// out of the map and avoid attributing a fetch to a renamed/replaced URL.
// --all records the command as a whole. Git may skip individual remotes.
export class FetchHistory {
  private readonly times = new Map<string, number>()

  private key(repo: string, remotes: RemoteInfo[], remote?: string) {
    const selected = remote ? remotes.filter(r => r.name === remote) : remotes
    if (!selected.length) return
    const sources = selected.map(r => [r.name, r.fetchUrl]).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)
    return createHash('sha256').update(JSON.stringify([repo, remote, sources])).digest('hex')
  }

  record(repo: string, remotes: RemoteInfo[], remote?: string) {
    const key = this.key(repo, remotes, remote)
    if (!key) return
    this.times.delete(key)
    this.times.set(key, Date.now())
    if (this.times.size > 2000) this.times.delete(this.times.keys().next().value!)
  }

  last(repo: string, remotes: RemoteInfo[], remote?: string) {
    const key = this.key(repo, remotes, remote)
    return key ? this.times.get(key) : undefined
  }
}
