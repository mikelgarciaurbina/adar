import { describe, expect, it } from 'vitest'
import { recentEntries, remembered } from './idle'

const entry = (id: string) => ({ id })

describe('recentEntries', () => {
  const all = ['cmd:push', 'cmd:fetch', 'tab:/web', 'tab:/api', 'branch:refs/heads/x', 'cmd:stash', 'cmd:pull'].map(entry)

  it('lists what was run last and still exists, then fills with the other tabs', () => {
    const recent = ['branch:refs/heads/x', 'branch:refs/heads/deleted', 'tab:/web']
    expect(recentEntries(all, recent, [all[2], all[3]]).map((e) => e.id)).toEqual(['branch:refs/heads/x', 'tab:/web', 'tab:/api'])
  })

  it('keeps five at most, and reads the command ids older versions saved', () => {
    expect(recentEntries(all, ['push'], []).map((e) => e.id)).toEqual(['cmd:push'])
    expect(recentEntries(all, all.map((e) => e.id), [])).toHaveLength(5)
  })
})

describe('remembered', () => {
  it('puts the last one first, once', () => {
    expect(remembered(['push', 'tab:/web', 'cmd:fetch'], 'cmd:push')).toEqual(['cmd:push', 'tab:/web', 'cmd:fetch'])
  })
})
