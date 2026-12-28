import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import { DEFAULT_SETTINGS } from '@shared/types'
import { Activity } from './Activity'
import { useActivity } from './activityStore'
import type { Turn } from './turn'

const REPO = '/p/web'
let terminal = 0

/** Each list as its rows: folders as "name count", files as "folder/|name". */
function card(files: string[], more: Partial<Turn> = {}, id = `t${terminal++}`): string[] {
  const touched = files.map((path, i) => ({ path, status: 'modified' as const, first: i, at: i, committed: null }))
  const turn = { repo: REPO, start: 0, state: 'finished', files: touched, moves: [], commits: [], push: null, away: null, ...more } as unknown as Turn
  Object.assign(useApp.getInitialState(), { settings: DEFAULT_SETTINGS, tabs: [{ path: REPO, name: 'web' } as unknown as RepoTab] })
  Object.assign(useActivity.getInitialState(), { turns: { [id]: turn } })
  useActivity.setState({ turns: { [id]: turn } })
  const html = renderToStaticMarkup(<Activity id={id} />)
  return html.split('data-row-index=').slice(1).map((row) => {
    const [, name] = /det-row-name[^>]*>([^<]*)/.exec(row)!
    const [, folder = ''] = /<bdi>([^<]*)/.exec(row) ?? []
    const [, count] = /det-row-count">(\d+)/.exec(row) ?? []
    return count ? `${name} ${count}` : folder ? `${folder}|${name}` : name
  })
}

it('lists a few files with the newest first, each with its folder after it', () => {
  expect(card(['src/a.ts', 'README.md', 'src/lib/b.ts'])).toEqual(['src/lib|b.ts', 'README.md', 'src|a.ts'])
})

it('lists many by folder, with the folders of more than ten folded', () => {
  const many = Array.from({ length: 12 }, (_, i) => `src/assets/car${i}.png`)
  expect(card([...many, 'src/a.ts', 'src/b.ts', 'src/drive/racer.ts', 'NOTES.md'])).toEqual(['src 15', 'assets 12', 'a.ts', 'b.ts', 'drive|racer.ts', 'NOTES.md'])
})

it('starts again with a few files once all of them were committed', () => {
  const names = (n: number) => Array.from({ length: n }, (_, i) => `src/f${i}.ts`)
  card(names(12), {}, 'again')
  expect(card(names(7), {}, 'again')).toContain('src 7')
  useActivity.setState({ turns: {} })
  expect(card(names(7), {}, 'again')[0]).toBe('src|f6.ts')
})

it('tells the files of another worktree from the ones here', () => {
  const away = { path: '/p/web-fix', name: 'web-fix', branch: 'fix', files: [{ path: 'src/a.ts', status: 'modified' as const, first: 9, at: 9, committed: null }] }
  expect(card(['src/a.ts'], { away })).toEqual(['../web-fix/src|a.ts', 'src|a.ts'])
  expect(card([], { away })).toEqual(['src|a.ts'])
})
