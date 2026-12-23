// Command palette (Mod+P): fuzzy search over registered commands plus dynamic
// entries (checkout branches, switch tabs, open recent repos, open diffs) and, by
// name, the files of the repository in front, to edit one in Adar.

import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AppWindow,
  Archive,
  Cloud,
  Eye,
  FileCode2,
  FileDiff,
  FileWarning,
  Folder,
  FolderClock,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  Globe,
  Layers,
  Search,
  SquareStack,
  SquareTerminal
} from 'lucide-react'
import * as git from '@renderer/actions/git'
import { wipSiblings, type WipKind } from '@renderer/components/details/wipList'
import { editFile } from '@renderer/actions/editor'
import { openedOver, returnKeyboard } from '@renderer/components/common/modalFocus'
import { loadFiles, useFileLists } from '@renderer/components/editor/fileList'
import { findFiles } from '@renderer/components/editor/model'
import { openGroup } from '@renderer/actions/groups'
import { runStep, STEP_ICON, stepsFor } from '@renderer/actions/nextSteps'
import { actsOnRepo, COMMANDS, getCommand, runCommand, type Command } from '@renderer/commands'
import { tildify } from '@renderer/components/layout/chrome'
import { shortcutLabel } from '@renderer/lib/keys'
import { AGENTS_VIEW, getActiveTab, useApp } from '@renderer/store/appStore'
import type { StepKind } from '@renderer/lib/nextSteps'
import type { DiffTarget } from '@shared/types'
import { fuzzyFilter, highlightSegments, type FuzzyResult } from './fuzzy'
import { groupInk } from '@renderer/lib/groupColors'
import { projectColor } from '@renderer/lib/tabGroups'
import { buildBoard, type AgentRow } from '@renderer/components/agents/board'
import { StateDot } from '@renderer/components/terminal/parts'
import { useTerminals } from '@renderer/components/terminal/terminalStore'
import { showTerminal } from '@renderer/actions/terminal'
import { AGENT_NAMES } from '@shared/terminal'
import { recentEntries, remembered } from './idle'
import { findProjects, projectEntries } from './projects'
import { loadStringList, writeJson } from './storage'
import './palette.css'

const MAX_RESULTS = 50
/** The most files a query lists, and how many of them may go before the commands. */
const MAX_FILES = 20
const FILES_FIRST = 5
const RECENT_KEY = 'adar.palette.recent'

export interface Entry {
  id: string
  label: string
  group: string
  detail?: string
  /** The detail is a filesystem path: truncate it from the left so its end stays visible. */
  detailIsPath?: boolean
  shortcut?: string
  icon: ReactNode
  run: () => void | Promise<void>
  /** What it is called when nothing is typed: "web" for "Switch to tab web". */
  name?: string
  /** The detail says nothing more than the name while nothing is typed. */
  detailTyped?: boolean
  /** At the right, in grey: the group a project is in. */
  aside?: string
}

interface Snapshot {
  entries: Entry[]
  now: Entry[]
  recent: Entry[]
}

const GROUP_ORDER: Command['group'][] = ['Remote', 'Branch', 'Stash', 'Changes', 'Repository', 'Terminal', 'View', 'App']

const GROUP_ICON: Record<Command['group'], ReactNode> = {
  Repository: <SquareStack size={14} />,
  Branch: <GitBranch size={14} />,
  Remote: <Globe size={14} />,
  Stash: <Archive size={14} />,
  View: <Eye size={14} />,
  App: <AppWindow size={14} />,
  Changes: <GitCommitHorizontal size={14} />,
  Terminal: <SquareTerminal size={14} />
}

function remember(id: string) {
  writeJson(RECENT_KEY, remembered(loadStringList(RECENT_KEY), id))
}

/** Snapshot of everything the palette can run, built once when it opens. */
export function waitingAgents(): AgentRow[] {
  const { infos, told } = useTerminals.getState()
  const { tabs, settings } = useApp.getState()
  return (buildBoard(infos, tabs, settings.tabGroups).lanes.find((l) => l.lane === 'needs-you')?.rows ?? []).filter((r) => !told.includes(r.id))
}

export function buildSnapshot(waiting: readonly AgentRow[] = waitingAgents()): Snapshot {
  const s = useApp.getState()
  // Behind the agents or a group's terminals: nothing here says which repository it would act on.
  const tab = s.groupView ? undefined : getActiveTab()
  const home = s.appInfo?.homeDir
  const out: Entry[] = []

  const commands = COMMANDS.filter((c) => !c.unlisted && c.id !== 'command-palette' && !(s.groupView === AGENTS_VIEW && actsOnRepo(c)) && (!c.when || c.when()))
  const commandEntry = (c: Command): Entry => ({
    id: `cmd:${c.id}`,
    label: c.label,
    group: c.group,
    shortcut: c.shortcut ? shortcutLabel(c.shortcut) : undefined,
    icon: GROUP_ICON[c.group],
    // Picked by its name: it means what it says (Close Tab is the tab, also among terminals).
    run: () => runCommand(c.id, true)
  })

  const names = s.tabs.map((t) => t.name)
  const inkOf = (path: string): string | undefined => {
    const color = projectColor(s.settings, path)
    return color ? groupInk(color) : undefined
  }
  for (const t of s.tabs) {
    if (t.path === tab?.path) continue
    out.push({
      id: `tab:${t.path}`,
      label: `Switch to tab ${t.name}`,
      name: t.name,
      group: 'Tab',
      detail: tildify(t.path, home),
      detailIsPath: true,
      detailTyped: names.indexOf(t.name) === names.lastIndexOf(t.name),
      icon: t.info?.plain ? <Folder size={14} color={inkOf(t.path)} /> : <FolderGit2 size={14} color={inkOf(t.path)} />,
      run: () => s.setActive(t.path)
    })
  }

  const others = [...out]
  const sorted = [...commands].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))
  for (const c of sorted) out.push(commandEntry(c))

  if (tab?.refs) {
    const repo = tab.path
    for (const b of tab.refs.branches) {
      if (b.isHead) continue
      out.push({
        id: `branch:${b.fullName}`,
        label: `Checkout ${b.name}`,
        name: b.name,
        group: 'Branch',
        detail: b.upstream ? `↔ ${b.upstream}` : undefined,
        icon: <GitBranch size={14} />,
        run: () => void git.checkout(repo, b.name)
      })
    }
    for (const r of tab.refs.remotes) {
      if (r.isSymbolic) continue
      out.push({
        id: `remote:${r.fullName}`,
        label: `Checkout ${r.name}`,
        name: r.name,
        group: 'Remote branch',
        icon: <Cloud size={14} />,
        run: () => void git.checkoutRemote(repo, r)
      })
    }
  }

  const openPaths = new Set(s.tabs.map((t) => t.path))
  for (const g of s.settings.tabGroups) {
    if (g.repos.every((p) => openPaths.has(p))) continue
    out.push({
      id: `group:${g.id}`,
      label: `Open group ${g.name || 'Unnamed group'}`,
      group: 'Groups',
      detail: g.repos.map((p) => p.split(/[\\/]/).pop()).join(', '),
      icon: <Layers size={14} />,
      run: () => void openGroup(g.id)
    })
  }
  for (const r of s.recent) {
    if (openPaths.has(r.path)) continue
    out.push({
      id: `recent:${r.path}`,
      label: `Open recent ${r.name}`,
      group: 'Recent',
      detail: tildify(r.path, home),
      detailIsPath: true,
      icon: <FolderClock size={14} />,
      run: () => void git.openRepoAt(r.path)
    })
  }

  if (tab?.status) {
    const repo = tab.path
    const st = tab.status
    for (const c of st.conflicted) {
      out.push({
        id: `conflict:${c.path}`,
        label: `Resolve conflict ${c.path}`,
        group: 'Conflict',
        detail: c.kind,
        icon: <FileWarning size={14} />,
        run: () => {
          s.select(repo, { kind: 'wip' })
          git.openConflict(repo, c.path)
        }
      })
    }
    const conflicted = new Set(st.conflicted.map((c) => c.path))
    const open = (kind: WipKind, path: string) => git.openDiff(repo, { kind, path }, wipSiblings(repo, st, { kind, path }))
    for (const f of st.unstaged) {
      if (conflicted.has(f.path)) continue
      out.push({
        id: `unstaged:${f.path}`,
        label: `Open diff ${f.path}`,
        group: 'Changes',
        detail: f.status === 'untracked' ? 'untracked' : 'unstaged',
        icon: <FileDiff size={14} />,
        run: () => {
          s.select(repo, { kind: 'wip' })
          open('unstaged', f.path)
        }
      })
    }
    for (const f of st.staged) {
      out.push({
        id: `staged:${f.path}`,
        label: `Open diff ${f.path}`,
        group: 'Changes',
        detail: 'staged',
        icon: <FileDiff size={14} />,
        run: () => {
          s.select(repo, { kind: 'wip' })
          open('staged', f.path)
        }
      })
    }
  }

  const steps = tab
    ? stepsFor(tab).map((step): Entry => {
        const shortcut = STEP_COMMAND[step.kind] && getCommand(STEP_COMMAND[step.kind]!)?.shortcut
        return {
          id: `step:${step.kind}`,
          label: step.label,
          group: 'Now',
          detail: step.detail,
          shortcut: shortcut ? shortcutLabel(shortcut) : undefined,
          icon: STEP_ICON[step.kind],
          run: () => runStep(tab.path, step.kind)
        }
      })
    : []
  const now = [
    ...waiting.map(
      (r): Entry => ({
        id: `agent:${r.id}`,
        label: `Answer ${AGENT_NAMES[r.agent]}`,
        group: 'Now',
        detail: [r.place, r.task].filter(Boolean).join(' · '),
        icon: <StateDot state="needs-you" color={inkOf(r.repo ?? r.owner)} />,
        run: () => showTerminal(r.owner, r.id)
      })
    ),
    ...steps
  ]
  const starters = tab ? others : [...others, ...out.filter((e) => e.id.startsWith('recent:')), ...out.filter((e) => e.id === 'cmd:open-repo' || e.id === 'cmd:clone-repo')]
  return { entries: [...now.slice(0, waiting.length), ...out], now, recent: recentEntries(out, loadStringList(RECENT_KEY), starters) }
}

/** The command a step stands for, for its shortcut. */
const STEP_COMMAND: Partial<Record<StepKind, string>> = { pull: 'pull', push: 'push', review: 'pull-requests' }

const NOTHING: Snapshot = { entries: [], now: [], recent: [] }

export function CommandPalette() {
  const open = useApp((s) => s.paletteOpen)
  if (!open) return null
  return open === 'projects' ? <PalettePanel key="projects" projects /> : <PalettePanel key="all" />
}

function PalettePanel({ projects = false }: { projects?: boolean }) {
  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // Rebuild only when the underlying data changes while the palette is open.
  const refsVersion = useApp((s) => s.tabs.find((t) => t.path === s.activePath)?.refs)
  const statusVersion = useApp((s) => s.tabs.find((t) => t.path === s.activePath)?.status)
  const tabsCount = useApp((s) => s.tabs.length)
  const recent = useApp((s) => s.recent)
  // Read once: an entry coming or going at the top would put another one under the selection.
  const [waiting] = useState(waitingAgents)
  // The selected values above are only change signals for rebuilding the snapshot.
  const snapshot = useMemo(() => (projects ? null : buildSnapshot(waiting)) ?? NOTHING, [projects, refsVersion, statusVersion, tabsCount, recent, waiting])
  const { entries } = snapshot

  // The files of the repository in front, by name: listed when the palette opens (and kept for the next time).
  const repo = useApp((s) => (s.groupView || projects ? null : s.activePath))
  const listing = useFileLists((s) => (repo ? s.repos[repo]?.listing : null) ?? null)
  useEffect(() => {
    if (repo) void loadFiles(repo)
  }, [repo])

  const results = useMemo(() => {
    const q = deferredQuery.trim()
    if (projects) return findProjects(projectEntries(), q)
    if (!q) return [...snapshot.now, ...snapshot.recent].map((item): FuzzyResult<Entry> => ({ item, score: 0, indexes: [] }))
    const commands = fuzzyFilter(entries, q, (e) => e.label, MAX_RESULTS)
    if (!repo || !listing) return commands
    const lower = q.toLowerCase()
    const strong: FuzzyResult<Entry>[] = []
    const others: FuzzyResult<Entry>[] = []
    for (const file of findFiles(listing, q, MAX_FILES)) {
      const cut = file.path.lastIndexOf('/') + 1
      const name = file.path.slice(cut)
      const result: FuzzyResult<Entry> = {
        item: {
          id: `file:${file.path}`,
          label: name,
          group: file.ignored ? 'Ignored file' : 'File',
          detail: cut ? file.path.slice(0, cut - 1) : undefined,
          detailIsPath: true,
          icon: <FileCode2 size={14} />,
          run: () => void editFile(repo, file.path)
        },
        score: file.score,
        indexes: file.indexes.filter((i) => i >= cut).map((i) => i - cut)
      }
      // A name that starts with what was typed is very likely what is looked for.
      if (name.toLowerCase().startsWith(lower)) strong.push(result)
      else others.push(result)
    }
    // Typed like a file ("user.ts", "src/us"): the files come first. Otherwise only the ones whose name starts so.
    if (/[./]/.test(q)) return [...strong, ...others, ...commands]
    return [...strong.slice(0, FILES_FIRST), ...commands, ...strong.slice(FILES_FIRST), ...others]
  }, [projects, snapshot, entries, deferredQuery, repo, listing, tabsCount, recent])

  useEffect(() => {
    setActive(0)
  }, [deferredQuery])

  const [before] = useState(() => openedOver())
  useEffect(() => {
    inputRef.current?.focus()
    return () => returnKeyboard(before)
  }, [])

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const close = () => useApp.getState().setPaletteOpen(false)

  const runEntry = (entry: Entry | undefined) => {
    if (!entry) return
    if (/^(cmd|tab|branch|remote|group):/.test(entry.id)) remember(entry.id)
    close()
    // Let the palette unmount (and focus return) before running.
    setTimeout(() => void entry.run(), 0)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const n = results.length
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        if (n) setActive((i) => (i + 1) % n)
        break
      case 'ArrowUp':
        e.preventDefault()
        if (n) setActive((i) => (i - 1 + n) % n)
        break
      case 'PageDown':
        e.preventDefault()
        if (n) setActive((i) => Math.min(n - 1, i + 8))
        break
      case 'PageUp':
        e.preventDefault()
        if (n) setActive((i) => Math.max(0, i - 8))
        break
      case 'Enter':
        e.preventDefault()
        runEntry(results[active]?.item)
        break
      case 'Escape':
        e.preventDefault()
        e.stopPropagation()
        close()
        break
      case 'Tab':
        e.preventDefault()
        break
    }
  }

  const stale = query !== deferredQuery
  const typed = projects || !!deferredQuery.trim()

  return (
    <div
      className="pal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="pal-panel" role="dialog" aria-modal="true" aria-label={projects ? 'Open a project' : 'Command palette'} onKeyDown={onKeyDown}>
        <div className="pal-input-row">
          <Search size={15} className="pal-input-icon" />
          <input
            ref={inputRef}
            className="pal-input"
            placeholder={projects ? 'Open a project' : 'Commands, branches, files, projects'}
            value={query}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setQuery(e.target.value)}
            role="combobox"
            aria-expanded="true"
            aria-controls="pal-results"
            aria-activedescendant={results[active] ? `pal-opt-${active}` : undefined}
          />
        </div>
        <div ref={listRef} id="pal-results" className={`pal-results${stale ? ' pal-stale' : ''}`} role="listbox">
          {results.length === 0 ? (
            <div className="pal-empty">Nothing by that name</div>
          ) : (
            results.map((r, i) => {
              const e = r.item
              const isActive = i === active
              const header = projects ? (e.group !== results[i - 1]?.item.group ? e.group : null) : typed || !snapshot.now.length || !snapshot.recent.length ? null : i === 0 && snapshot.now.length ? 'Now' : i === snapshot.now.length ? 'Recent' : null
              return (
                <div key={e.id}>
                  {header && <div className="pal-group-header">{header}</div>}
                  <div
                    id={`pal-opt-${i}`}
                    data-index={i}
                    role="option"
                    aria-selected={isActive}
                    className={`pal-item${isActive ? ' pal-active' : ''}`}
                    onMouseMove={() => !isActive && setActive(i)}
                    onMouseDown={(ev) => ev.preventDefault()}
                    onClick={() => runEntry(e)}
                  >
                    <span className="pal-item-icon">{e.icon}</span>
                    <span className="pal-item-text">
                      <span className="pal-item-label">
                        {highlightSegments(typed ? e.label : (e.name ?? e.label), r.indexes).map((s, k) =>
                          s.match ? (
                            <mark key={k} className="pal-match">
                              {s.text}
                            </mark>
                          ) : (
                            <span key={k}>{s.text}</span>
                          )
                        )}
                      </span>
                      {e.detail &&
                        (typed || !e.detailTyped) &&
                        (e.detailIsPath ? (
                          <span className="pal-item-detail pal-item-path">
                            <bdi>{e.detail}</bdi>
                          </span>
                        ) : (
                          <span className="pal-item-detail">{e.detail}</span>
                        ))}
                    </span>
                    {typed && !projects && <span className="ui-tag">{e.group}</span>}
                    {e.aside && <span className="pal-item-aside">{e.aside}</span>}
                    {e.shortcut && <kbd className="pal-item-kbd">{e.shortcut}</kbd>}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
