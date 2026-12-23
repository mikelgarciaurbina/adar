import { beforeEach, expect, it, vi } from 'vitest'
import { AdarError } from '@shared/errors'

const git = vi.hoisted(() => ({ is: null as null | 'repo' | 'untrusted', calls: [] as string[] }))
vi.mock('@renderer/api/client', () => ({
  api: new Proxy(
    {},
    {
      get: (_t, prop: string) => async (p: string) => {
        git.calls.push(prop)
        if (prop === 'openRepo') {
          if (!git.is) throw new AdarError({ code: 'NOT_A_REPO', message: 'none' })
          if (git.is === 'untrusted') throw new AdarError({ code: 'UNTRUSTED_REPO', message: 'runs commands' })
          return { path: p, name: 'notes', gitDir: `${p}/.git`, head: { sha: null, branch: 'main' }, state: 'none', remotes: [] }
        }
        if (prop === 'openFolder') return { path: p, name: 'notes', gitDir: '', head: { sha: null, branch: null }, state: 'none', remotes: [], plain: true }
        if (prop === 'getRepoInfo') return { path: p, name: 'notes', gitDir: `${p}/.git`, head: { sha: null, branch: 'main' }, state: 'none', remotes: [] }
        if (prop === 'getLog') return { commits: [], hasMore: false }
        if (prop === 'pathKind') return git.is ? 'folder' : 'missing'
        return undefined
      }
    }
  ),
  isElectron: true,
  setZoom: () => undefined,
  onAdarEvent: () => () => undefined
}))

const { useApp } = await import('./appStore')
const tab = () => useApp.getState().tabs[0]

beforeEach(async () => {
  git.is = null
  git.calls.length = 0
  useApp.setState({ tabs: [], activePath: null })
})

it('opens a folder with no repository only when asked for one', async () => {
  await expect(useApp.getState().openRepo('/notes')).rejects.toMatchObject({ code: 'NOT_A_REPO' })
  await useApp.getState().openRepo('/notes', { folder: true })
  expect(tab()).toMatchObject({ path: '/notes', center: { kind: 'files' }, info: { plain: true } })
})

it('asks git nothing of such a folder, and never shows it the graph', async () => {
  await useApp.getState().openRepo('/notes', { folder: true })
  git.calls.length = 0
  await useApp.getState().refresh('/notes')
  expect(git.calls).toEqual(['pathKind'])
  useApp.getState().setCenter('/notes', { kind: 'graph' })
  expect(tab().center.kind).toBe('files')
})

it('turns its tab into a repository’s once there is one, on the same file', async () => {
  await useApp.getState().openRepo('/notes', { folder: true })
  useApp.getState().setCenter('/notes', { kind: 'files', path: 'a.md' })
  git.is = 'repo'
  await useApp.getState().refresh('/notes')
  expect(tab().info?.plain).toBeUndefined()
  expect(tab().center).toEqual({ kind: 'files', path: 'a.md' })
  expect(git.calls).toContain('getStatus')
  expect(useApp.getState().tabs).toHaveLength(1)
})

it('leaves a repository that is not trusted for the user to decide, asking git once', async () => {
  await useApp.getState().openRepo('/untrusted', { folder: true })
  git.is = 'untrusted'
  git.calls.length = 0
  await useApp.getState().refresh('/untrusted')
  await useApp.getState().refresh('/untrusted')
  expect(tab().info?.plain).toBe(true)
  expect(git.calls.filter((c) => c === 'openRepo')).toHaveLength(1)
})
