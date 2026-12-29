import { grants, groupGrants, type Grant, type LocalProject, type Selection } from '@shared/mobile'

export const levels = ['read', 'edit', 'run'] as const
export type Level = typeof levels[number]
const rights: Record<Level, Grant[]> = {
  read: ['files', 'output'],
  edit: ['edit'],
  run: ['git', 'publish', 'agents', 'terminal']
}

const prerequisites: Partial<Record<Level, Grant>> = { edit: 'files', run: 'output' }

export function available(project: LocalProject): readonly Grant[] {
  return project.groupSession ? groupGrants : grants
}

export function projectGroups(projects: LocalProject[]) {
  const groups = new Map<string, LocalProject[]>()
  for (const p of projects) {
    const key = p.groupId ? 'id:' + p.groupId : 'name:' + p.group
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(p)
  }
  return [...groups].map(([key, members]) => ({
    key, name: members[0].group || 'Ungrouped', members
  }))
}

// Membership and permissions are independent. Adding a folder starts it at the
// required minimum, even when other members have more generous custom grants.
export function share(scope: Selection[], projects: LocalProject[], enabled: boolean): Selection[] {
  if (!enabled) {
    const ids = new Set(projects.map(p => p.id))
    return scope.filter(row => !ids.has(row.project))
  }
  const selected = new Set(scope.map(row => row.project))
  return scope.concat(projects.filter(p => !selected.has(p.id)).map<Selection>(p => ({
    project: p.id, grants: ['status']
  })))
}

export type CheckState = boolean | 'mixed' | 'unavailable'
export function aggregate(projects: LocalProject[], scope: Selection[], level?: Level): CheckState {
  let total = 0, count = 0
  for (const project of projects) {
    const row = scope.find(s => s.project === project.id)
    if (!level) {
      total++
      if (row) count++
    } else if (row) {
      for (const grant of rights[level]) {
        if (!available(project).includes(grant)) continue
        total++
        if (row.grants.includes(grant)) {
          count++
          // A custom grant can exist without the read needed to use it.
          const needs = prerequisites[level]
          if (needs && !row.grants.includes(needs)) return 'mixed'
        }
      }
    }
  }
  return total === 0 ? 'unavailable' : count === total ? true : count === 0 ? false : 'mixed'
}

export function setLevel(scope: Selection[], projects: LocalProject[], level: Level, enabled: boolean): Selection[] {
  const targets = new Map(projects.map(p => [p.id, p]))
  const add = new Set(rights[level])
  const needs = prerequisites[level]
  if (needs) add.add(needs)
  return scope.map(row => {
    const project = targets.get(row.project)
    if (!project || (level === 'edit' && project.groupSession)) return row
    if (!enabled) {
      // The simple editor returns to the baseline when Read is removed.
      return { ...row, grants: row.grants.filter(g => level === 'read' ? g === 'status' : !rights[level].includes(g)) }
    }
    return { ...row, grants: available(project).filter(g => add.has(g) || row.grants.includes(g)) }
  })
}

/** One confirmation per gesture, including enabling typing on an existing terminal grant. */
export function addedRisks(scope: Selection[], next: Selection[]): Set<Grant> {
  const risk = new Set<Grant>()
  for (const row of next) {
    const before = scope.find(s => s.project === row.project)?.grants ?? []
    for (const g of row.grants) {
      if (rights.run.includes(g) && !before.includes(g)) risk.add(g)
    }
    if (row.grants.includes('terminal') && row.grants.includes('output') && !before.includes('output')) risk.add('terminal')
  }
  return risk
}
