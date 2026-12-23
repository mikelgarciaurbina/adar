import { Download, Folder, FolderGit2, FolderOpen, FolderPlus, Layers } from 'lucide-react'
import { isElectron, isMac } from '@renderer/api/client'
import { openRepoAt } from '@renderer/actions/git'
import { openGroup } from '@renderer/actions/groups'
import { chooseFolder } from '@renderer/actions/projects'
import { distinctParents } from '@renderer/components/layout/chrome'
import { groupInk } from '@renderer/lib/groupColors'
import { groupOf, projectColor } from '@renderer/lib/tabGroups'
import { useApp } from '@renderer/store/appStore'
import type { Entry } from './CommandPalette'
import { fuzzyFilter, type FuzzyResult } from './fuzzy'

const OTHERS = 'Somewhere else'

export function ProjectIcon({ path, plain }: { path: string; plain?: boolean }) {
  const settings = useApp.getState().settings
  const color = projectColor(settings, path)
  const Icon = plain ? Folder : FolderGit2
  return <Icon size={14} color={color ? groupInk(color) : undefined} />
}

export function projectEntries(): Entry[] {
  const s = useApp.getState()
  const front = s.groupView ? null : s.activePath
  const open = new Set(s.tabs.map((t) => t.path))
  const recent = [...s.recent].filter((r) => !open.has(r.path)).sort((a, b) => b.lastOpened - a.lastOpened)
  const hints = distinctParents([...s.tabs, ...recent])
  const entry = (group: string, p: { path: string; name: string }, plain: boolean | undefined, run: () => void): Entry => ({
    id: `project:${p.path}`,
    label: p.name,
    group,
    detail: hints.get(p.path),
    aside: groupOf(s.settings.tabGroups, p.path)?.name || undefined,
    icon: <ProjectIcon path={p.path} plain={plain} />,
    run
  })
  return [
    ...s.tabs.filter((t) => t.path !== front).map((t) => entry('Open', t, t.info?.plain, () => s.setActive(t.path))),
    ...recent.map((r) => entry('Recent', r, r.plain, () => void openRepoAt(r.path))),
    ...s.settings.tabGroups
      .filter((g) => g.repos.some((p) => !open.has(p)))
      .map((g): Entry => ({
        id: `group:${g.id}`,
        label: g.name || 'Unnamed group',
        group: 'Groups',
        aside: `${g.repos.length} ${g.repos.length === 1 ? 'project' : 'projects'}`,
        icon: <Layers size={14} color={groupInk(g.color)} />,
        run: () => void openGroup(g.id)
      })),
    { id: 'project-choose', label: !isElectron ? 'Open by path…' : isMac ? 'Choose in Finder…' : 'Choose a folder…', group: OTHERS, icon: <FolderOpen size={14} />, run: chooseFolder },
    { id: 'project-clone', label: 'Clone a repository…', group: OTHERS, icon: <Download size={14} />, run: () => s.openModal({ kind: 'clone' }) },
    { id: 'project-create', label: 'Create a repository…', group: OTHERS, icon: <FolderPlus size={14} />, run: () => s.openModal({ kind: 'init' }) }
  ]
}

export function findProjects(entries: readonly Entry[], query: string): FuzzyResult<Entry>[] {
  const plain = (item: Entry): FuzzyResult<Entry> => ({ item, score: 0, indexes: [] })
  if (!query) return entries.map(plain)
  const found = fuzzyFilter(entries.filter((e) => e.group !== OTHERS), query, (e) => e.label)
  const named = new Set(found.map((r) => r.item))
  const q = query.toLowerCase()
  const inGroup = entries.filter((e) => e.id.startsWith('project:') && !named.has(e) && e.aside?.toLowerCase().includes(q))
  const rows = [...found, ...inGroup.map(plain), ...entries.filter((e) => e.group === OTHERS).map(plain)]
  const order = [...new Set(rows.map((r) => r.item.group))]
  return rows.sort((a, b) => order.indexOf(a.item.group) - order.indexOf(b.item.group))
}
