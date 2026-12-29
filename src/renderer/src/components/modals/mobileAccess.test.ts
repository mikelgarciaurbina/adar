import { describe, expect, it } from 'vitest'
import { grants, groupGrants, type LocalProject, type Selection } from '@shared/mobile'
import { addedRisks, aggregate, levels, projectGroups, setLevel, share } from './mobileAccess'

const api: LocalProject = { id: 'api', name: 'API', group: 'Shop', groupId: 'one', path: '/shop/api', plain: false }
const web = { ...api, id: 'web', name: 'Web', path: '/shop/web' }
const shell = { ...api, id: 'shell', name: 'Group terminals', groupSession: true }
const other = { ...api, id: 'other', groupId: 'two', path: '/second/api' }
const loose = { ...api, id: 'loose', path: '/loose', groupId: undefined, group: '' }
const projects = [api, web, shell, other, loose]
const all = share([], projects, true)

describe('mobile access shortcuts', () => {
  it('selects only the projects on screen with status and history, once per id', () => {
    expect(aggregate([], [])).toBe('unavailable')
    expect(aggregate(projects, [])).toBe(false)
    expect(aggregate(projects, [], 'read')).toBe('unavailable')
    expect(share(all, projects, true)).toEqual(projects.map(p => ({ project: p.id, grants: ['status'] })))
    expect(aggregate(projects, all)).toBe(true)
    for (const level of levels) expect(aggregate(projects, all, level)).toBe(false)
    expect(share(all, projects, false)).toEqual([])
  })

  it('keeps same-named groups separate and includes group terminals and ungrouped projects', () => {
    const groups = projectGroups(projects)
    expect(groups.map(g => g.name)).toEqual(['Shop', 'Shop', 'Ungrouped'])
    expect(groups.map(g => g.members)).toEqual([[api, web, shell], [other], [loose]])
    const one = share([], groups[0].members, true)
    expect(aggregate(projects, one)).toBe('mixed')
    expect(aggregate(groups[1].members, one)).toBe(false)
    expect(share(all, groups[0].members, false)).toEqual(all.slice(3))
  })

  it('applies each shortcut only where supported, keeping group shells independent of their folder', () => {
    const full = levels.reduce((scope, level) => setLevel(scope, projects, level, true), all)
    for (const level of levels) expect(aggregate(projects, full, level)).toBe(true)
    expect(aggregate([shell], full, 'edit')).toBe('unavailable')
    expect(full[0].grants).toEqual(grants)
    expect(full[2].grants).toEqual(groupGrants)
    const restricted = setLevel(full, [api, shell], 'run', false)
    expect(restricted[0].grants).toEqual(['status', 'files', 'output', 'edit'])
    expect(restricted[1].grants).toEqual(grants)
    expect(restricted[2].grants).toEqual(['status', 'output'])
    expect(aggregate(projects, restricted, 'run')).toBe('mixed')
    expect(setLevel(full, projects, 'read', false)).toEqual(all)
    expect(setLevel(full, projects, 'edit', false)[0].grants).toEqual(grants.filter(g => g !== 'edit'))
  })

  it('adds just the required reads to editing and running and indicates partial reading', () => {
    const edits = setLevel(all, projects, 'edit', true)
    expect(edits[0].grants).toEqual(['status', 'files', 'edit'])
    expect(edits[2].grants).toEqual(['status'])
    expect(aggregate(projects, edits, 'read')).toBe('mixed')
    const run = setLevel(all, projects, 'run', true)
    expect(run[0].grants).toEqual(['status', 'output', 'git', 'publish', 'agents', 'terminal'])
    expect(run[2].grants).toEqual(groupGrants)
    expect(aggregate([shell], run, 'read')).toBe(true)
    expect(aggregate([api], run, 'read')).toBe('mixed')
  })

  it('keeps fine-grained choices and excludes newly opened or unavailable folders from bulk changes', () => {
    const partial: Selection[] = [
      { project: 'api', grants: ['status', 'files', 'publish'] },
      { project: 'closed', grants: ['status', 'agents'] }
    ]
    expect(aggregate(projects, partial, 'read')).toBe('mixed')
    expect(aggregate(projects, partial, 'run')).toBe('mixed')
    const next = setLevel(partial, projects, 'edit', true)
    expect(next).toEqual([{ project: 'api', grants: ['status', 'files', 'edit', 'publish'] }, partial[1]])
    expect(share(partial, projects, true).slice(0, 2)).toEqual(partial)
    expect(share(next, projects, false)).toEqual([partial[1]])
  })

  it('asks once for all new risks, including when a previously silent terminal gains output', () => {
    const run = setLevel(all, projects, 'run', true)
    expect(addedRisks(all, run)).toEqual(new Set(['git', 'publish', 'agents', 'terminal']))
    expect(addedRisks(all, setLevel(all, [shell], 'run', true))).toEqual(new Set(['agents', 'terminal']))
    expect(addedRisks(run, run).size).toBe(0)
    expect(addedRisks(run, all).size).toBe(0)
    expect(addedRisks(all, setLevel(all, projects, 'edit', true)).size).toBe(0)
    const silent: Selection[] = [{ project: api.id, grants: ['status', 'terminal'] }]
    expect(addedRisks(silent, setLevel(silent, projects, 'read', true))).toEqual(new Set(['terminal']))
    const custom: Selection[] = [{ project: api.id, grants: ['status', 'edit', 'git', 'publish', 'agents', 'terminal'] }]
    expect(aggregate([api], custom, 'edit')).toBe('mixed')
    expect(aggregate([api], custom, 'run')).toBe('mixed')
  })
})
