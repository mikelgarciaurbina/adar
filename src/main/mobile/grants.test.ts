// Grants are saved by folder id. Up to Adar 0.43 the id carried the number
// macOS gives a disk, another one after every restart, and the grants were lost.
import { randomBytes, randomUUID } from 'node:crypto'
import { chmodSync, cpSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { groupOwner } from '@shared/terminal'
import type { AppSettings, RepoInfo } from '@shared/types'
import type { Backend } from '../backend'
import { cleanupTempDirs, commitAll, git, initTestRepo, isolateGitConfig, tempDir, write } from '../git/read/__tests__/helpers'
import { allows, hash, Pairing } from './access'
import { Catalog } from './catalog'
import { Operations } from './operations'
import type { DesktopTabs } from './tabs'
import type { Streams } from './streams'

// Model inode reuse even on systems whose allocator picks a fresh inode.
const recreated = vi.hoisted(() => new Set<string>())
vi.mock('node:fs', async load => {
  const fs = await load<typeof import('node:fs')>()
  return { ...fs, lstatSync(path: string, options?: { bigint?: false }) {
    const stat = fs.lstatSync(path, options)
    if (recreated.has(path)) stat.birthtimeMs += 1000
    return stat
  } }
})

isolateGitConfig()
afterAll(cleanupTempDirs)

const node = hash('mac'), peer = hash('mobile')
/** The id as Adar 0.43 made it, with the disk `by` numbers away from today's. */
function earlier(path: string, by = 0, { gitDir = join(path, '.git'), gitBy = by, group = '' } = {}) {
  const s = lstatSync(path)
  const parts: (string | number)[] = [path, s.dev + by, s.ino, s.birthtimeMs]
  if (group) parts.push(groupOwner(group))
  else if (gitDir) {
    const marker = lstatSync(join(path, '.git'))
    if (marker.isFile()) parts.push(hash(readFileSync(join(path, '.git'))))
    const g = lstatSync(gitDir)
    parts.push(gitDir, marker.dev + by, marker.ino, g.dev + gitBy, g.ino)
  }
  return hash(JSON.stringify(parts)).slice(0, 32)
}
type Access = { project: string; grants: string[] }[]
function saved(...devices: Access[]) {
  const file = join(tempDir(), 'mobile', 'devices.json')
  mkdirSync(dirname(file))
  const tokens = devices.map(() => randomBytes(32).toString('hex'))
  writeFileSync(file, JSON.stringify({
    enabled: true, claudeRequests: false, consent: 'https://100.70.42.1:43871', node, awake: false, acOnly: true,
    devices: devices.map((access, i) => ({ id: randomUUID(), proof: hash(tokens[i]), peer, kind: 'ios', name: 'Phone ' + i, access, lastSeen: Date.now() }))
  }))
  const invalidated = vi.fn()
  const pairing = new Pairing(file, invalidated)
  expect(pairing.config.devices).toHaveLength(devices.length)
  const removed = vi.fn()
  return { file, pairing, invalidated, removed, catalog: new Catalog({ terminals: null } as unknown as Backend, removed, pairing),
    devices: pairing.config.devices, access: () => JSON.parse(readFileSync(file, 'utf8')).devices.map((d: { access: Access }) => d.access) as Access[] }
}
function repository(path?: string) {
  const repo = initTestRepo(path)
  write(repo, 'a.txt', 'a\n')
  commitAll(repo, 'One')
  return repo
}
const info = (path: string, gitDir = join(path, '.git')) => ({ path, gitDir, plain: !gitDir, isBare: false }) as RepoInfo

describe('grants after the Mac restarts', () => {
  it.each([0, 3, -5])('stay with the same folder when its disk had a number %i away', by => {
    const repo = repository()
    const f = saved([{ project: earlier(repo, by), grants: ['status', 'files'] }], [{ project: 'other', grants: ['status'] }],
      [{ project: 'other', grants: ['status'] }, { project: earlier(repo, by), grants: ['status'] }])
    const live = f.devices.slice()
    const folder = f.catalog.admit(info(repo))!
    expect(folder.id).toMatch(/^[0-9a-f]{40}$/)
    expect(f.access()).toEqual([[{ project: folder.id, grants: ['status', 'files'] }], [{ project: 'other', grants: ['status'] }],
      [{ project: 'other', grants: ['status'] }, { project: folder.id, grants: ['status'] }]])
    // A phone that is connected goes on: nothing was given or taken away.
    expect(live.map(d => f.pairing.current(d))).toEqual([true, true, true])
    expect(allows(live[0], folder.id, 'files')).toBe(true)
    expect(allows(live[2], folder.id, 'files')).toBe(false)
    expect(f.invalidated).not.toHaveBeenCalled()
    expect(f.removed).not.toHaveBeenCalled()
    expect(f.pairing.earlier().size).toBe(0)
    // And from now on, whatever number the disk gets.
    const again = new Pairing(f.file, vi.fn())
    expect(new Catalog({ terminals: null } as unknown as Backend, vi.fn(), again).admit(info(repo))!.id).toBe(folder.id)
    expect(allows(again.config.devices[0], folder.id, 'files')).toBe(true)
  })

  it('recovers receipts under the verified new id without extending grants or accepting old ids', async () => {
    const repo = repository(), from = earlier(repo, 2)
    const f = saved([{ project: from, grants: ['status', 'files', 'edit'] }], [{ project: 'other', grants: ['status'] }])
    const dir = dirname(f.file), device = f.devices[0].id, id = randomUUID()
    mkdirSync(join(dir, 'receipts'))
    writeFileSync(join(dir, 'receipts', device + '.' + id + '.json'), JSON.stringify({
      device, project: from, fingerprint: hash('save'), required: ['files', 'edit'], created: Date.now(),
      value: { id, status: 'done', message: 'Saved' }
    }))
    const project = f.catalog.admit(info(repo))!.id
    const pairing = new Pairing(f.file, vi.fn())
    const [phone, other] = pairing.config.devices
    expect(phone.migrations).toEqual([{ from, to: project }])
    expect(other.migrations).toBeUndefined()
    expect(pairing.inspect(new Set()).devices[0]).not.toHaveProperty('migrations')
    const ops = new Operations(f.catalog, {} as Streams, {} as DesktopTabs, () => true, vi.fn(), dir)
    try {
      for (const route of ['result', 'checked', 'cancel'] as const) {
        const input = route === 'checked' ? { id, project, outcome: 'none' } : { id, project }
        expect(await ops.handle(phone, route, input, vi.fn())).toMatchObject({ status: 'done' })
        await expect(ops.handle(phone, route, { ...input, project: from }, vi.fn())).rejects.toMatchObject({ code: 'FORBIDDEN' })
      }
      pairing.change(device, [{ project, grants: ['status'] }])
      const reduced = pairing.config.devices.find(d => d.id === device)!
      await expect(ops.handle(reduced, 'result', { id, project }, vi.fn())).rejects.toMatchObject({ code: 'FORBIDDEN' })
      pairing.change(device, [])
      expect(pairing.config.devices.find(d => d.id === device)!.migrations).toEqual([])
    } finally { ops.dispose() }
  })

  it('cover linked worktrees, plain folders and groups', () => {
    const repo = repository()
    const tree = join(tempDir(), 'tree')
    git(repo, ['worktree', 'add', '-q', tree, '-b', 'side'])
    const gitDir = git(tree, ['rev-parse', '--absolute-git-dir']).trim()
    const plain = tempDir()
    const f = saved([
      { project: earlier(tree, 2, { gitDir }), grants: ['status'] }, { project: earlier(plain, 2, { gitDir: '' }), grants: ['status', 'files'] },
      { project: earlier(plain, 2, { group: 'g1' }), grants: ['status', 'terminal'] }
    ])
    const ids = [f.catalog.admit(info(tree, gitDir))!.id, f.catalog.admit(info(plain, ''))!.id]
    f.catalog.groups({ tabGroups: [{ id: 'g1', name: 'Group', color: 'fern', repos: [], folder: plain }] } as unknown as AppSettings)
    ids.push(f.catalog.byPath(groupOwner('g1'))!.id)
    expect(new Set(ids).size).toBe(3)
    expect(f.access()[0]).toEqual([{ project: ids[0], grants: ['status'] }, { project: ids[1], grants: ['status', 'files'] },
      { project: ids[2], grants: ['status', 'terminal'] }])
    expect(f.removed).not.toHaveBeenCalled()
  })

  it('never pass to a folder that took the place of the shared one', () => {
    const repo = repository()
    const before = earlier(repo, 1), today = earlier(repo)
    const f = saved([{ project: before, grants: ['status', 'files'] }, { project: today, grants: ['status', 'files'] }])
    renameSync(repo, repo + '-old')
    cpSync(repo + '-old', repo, { recursive: true, preserveTimestamps: true })
    const copy = f.catalog.admit(info(repo))!
    expect(allows(f.devices[0], copy.id)).toBe(false)
    expect(f.access()[0].map(a => a.project)).toEqual([before, today])
    // Nor with another repository in the same folder.
    rmSync(join(repo, '.git'), { recursive: true })
    renameSync(repo + '-old', repo + '-gone')
    git(repo, ['init', '-q'])
    const other = f.catalog.admit(info(repo))!
    expect(other.id).not.toBe(copy.id)
    expect(allows(f.devices[0], other.id)).toBe(false)
    expect(f.removed).toHaveBeenCalledWith([copy.id])
  })

  it.each(['marker', 'gitDir'])('refuses a recreated worktree %s even with the same inode', part => {
    const repo = repository(), tree = join(tempDir(), 'tree')
    git(repo, ['worktree', 'add', '-q', tree, '-b', 'side'])
    const gitDir = git(tree, ['rev-parse', '--absolute-git-dir']).trim()
    const f = saved([{ project: earlier(tree, 0, { gitDir }), grants: ['status', 'files'] }])
    const original = f.catalog.admit(info(tree, gitDir))!
    expect(allows(f.devices[0], original.id, 'files')).toBe(true)
    recreated.add(part === 'marker' ? join(tree, '.git') : gitDir)
    try {
      expect(() => f.catalog.verify(original)).toThrow()
      const current = f.catalog.admit(info(tree, gitDir))!
      expect(current.id).not.toBe(original.id)
      expect(allows(f.devices[0], current.id)).toBe(false)
    } finally { recreated.clear() }
  })

  it('shared several times keep the choice of this start, or only what all of them allowed', () => {
    const repo = repository()
    const all = [{ project: earlier(repo, 4), grants: ['status', 'files', 'edit'] }, { project: earlier(repo, 2), grants: ['status', 'files', 'output'] }]
    const f = saved([...all, { project: earlier(repo), grants: ['status', 'output'] }], all)
    const { id } = f.catalog.admit(info(repo))!
    expect(f.access()).toEqual([[{ project: id, grants: ['status', 'output'] }], [{ project: id, grants: ['status', 'files'] }]])
  })

  it('never replace a grant given under the new id', () => {
    const repo = repository()
    const { id } = saved([]).catalog.admit(info(repo))!
    const f = saved([{ project: earlier(repo, 1), grants: ['status', 'files', 'edit'] }, { project: id, grants: ['status'] }])
    f.catalog.admit(info(repo))
    expect(f.access()).toEqual([[{ project: id, grants: ['status'] }]])
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('stay as they were when they cannot be saved, and move the next time', () => {
    const repo = repository()
    const old = earlier(repo, 1)
    const f = saved([{ project: old, grants: ['status'] }])
    chmodSync(dirname(f.file), 0o500)
    const { id } = f.catalog.admit(info(repo))!
    chmodSync(dirname(f.file), 0o700)
    expect(allows(f.devices[0], id)).toBe(false)
    expect(allows(f.devices[0], old)).toBe(true)
    f.catalog.admit(info(repo))
    expect(allows(f.devices[0], id)).toBe(true)
    expect(f.access()).toEqual([[{ project: id, grants: ['status'] }]])
  })
})
