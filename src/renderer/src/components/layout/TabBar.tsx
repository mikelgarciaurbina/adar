// Top tab strip: one tab per open repository (GitKraken style). The bar doubles as
// the window drag region; tabs and buttons opt out with no-drag.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, CircleArrowUp, Code, Copy, Download, Folder, FolderGit2, FolderInput, FolderOpen, FolderPlus, GitBranch, Layers, Network, Palette, Plus, RefreshCw, SquareTerminal, Terminal, UserRound, X } from 'lucide-react'
import { filePath, isElectron, isMac, platform } from '@renderer/api/client'
import * as git from '@renderer/actions/git'
import { clickGroup, closeGroup, fetchGroup, forgetGroup, moveToGroup, newGroup, openGroup, placeTab, renameGroup, setGroupColor, setTabColor, setTabIcon } from '@renderer/actions/groups'
import { showContextMenu, showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { getCommand } from '@renderer/commands'
import { useUpdates } from '@renderer/components/update/updateStore'
import { focusTerminalSoon, terminalsAvailable } from '@renderer/actions/terminal'
import { ownerNews } from '@renderer/components/terminal/model'
import { AgentsButton } from '@renderer/components/agents/AgentsButton'
import { StateDot } from '@renderer/components/terminal/parts'
import { useNews, useTerminals } from '@renderer/components/terminal/terminalStore'
import { groupOwner, topState } from '@shared/terminal'
import { groupInk, groupLine } from '@renderer/lib/groupColors'
import { useKeepsColours } from '@renderer/lib/iconFiles'
import { isMod, shortcutLabel } from '@renderer/lib/keys'
import { arrangeTabs, groupOf, projectColor, tabSegments } from '@renderer/lib/tabGroups'
import { placed } from '@renderer/lib/stripPlace'
import { useStripDrag } from '@renderer/components/common/useStripDrag'
import { closeProject, openDropped, openProjects } from '@renderer/actions/projects'
import { IconMark, ProjectIcon } from '@renderer/components/common/ProjectIcon'
import { useApp } from '@renderer/store/appStore'
import type { AppSettings, GroupColor, TabGroup } from '@shared/types'
import { distinctParents, groupWidth, pendingUpdateVersion, tabHints, tabWidth } from './chrome'
import { GroupColourPopover } from './GroupColourPopover'
import { groupStyle } from './GroupTray'
import { LookPopover, type LookProps } from './LookPopover'
import './layout.css'

const carriesFiles = (e: React.DragEvent): boolean => Array.from(e.dataTransfer.types).includes('Files')

function shortcutOf(id: string): string | undefined {
  const spec = getCommand(id)?.shortcut
  return spec ? shortcutLabel(spec) : undefined
}

/** Coloured dot for menus and lists. */
export function GroupDot({ group }: { group: Pick<TabGroup, 'color'> }) {
  return <span className="tb-group-dot" style={{ background: groupLine(group.color) }} />
}

interface ColourEdit {
  kind: 'group' | 'tab'
  id: string
  anchor: DOMRect
}

export function lookTarget(edit: Pick<ColourEdit, 'kind' | 'id'>, tabs: readonly { path: string; name: string }[], settings: Pick<AppSettings, 'tabGroups' | 'tabColors' | 'tabIcons'>): Pick<LookProps, 'name' | 'repo' | 'color' | 'icon' | 'colours'> | null {
  if (edit.kind === 'group') {
    const group = settings.tabGroups.find((g) => g.id === edit.id)
    return group ? { name: group.name || 'Unnamed group', color: group.color, icon: group.icon ?? null, colours: 'required' } : null
  }
  const tab = tabs.find((t) => t.path === edit.id)
  if (!tab) return null
  return { name: tab.name, repo: tab.path, color: projectColor(settings, tab.path), icon: settings.tabIcons[tab.path] ?? null, colours: groupOf(settings.tabGroups, tab.path) ? 'none' : 'any' }
}

/** What the colour picker is open on, or null once it is gone (a tab in a group shows the group's colour). */
export function colourTarget(
  edit: Pick<ColourEdit, 'kind' | 'id'>,
  tabs: readonly { path: string; name: string }[],
  groups: readonly TabGroup[],
  tabColors: Readonly<Record<string, GroupColor>>
): { name: string; color: GroupColor | null } | null {
  if (edit.kind === 'group') {
    const group = groups.find((g) => g.id === edit.id)
    return group ? { name: group.name || 'Unnamed group', color: group.color } : null
  }
  const tab = groupOf(groups, edit.id) ? undefined : tabs.find((t) => t.path === edit.id)
  return tab ? { name: tab.name, color: tabColors[tab.path] ?? null } : null
}

/** "Open Group" entries (one per saved group), or nothing when there are no groups. */
export function openGroupItems(): MenuItem[] {
  const s = useApp.getState()
  const groups = s.settings.tabGroups
  if (!groups.length) return []
  const open = new Set(s.tabs.map((t) => t.path))
  return [
    { type: 'separator' },
    {
      label: 'Open Group',
      icon: <Layers size={14} />,
      submenu: groups.map((g) => ({
        label: `${g.name || 'Unnamed group'} (${g.repos.length})`,
        icon: <GroupDot group={g} />,
        checked: g.repos.every((p) => open.has(p)),
        onClick: () => void openGroup(g.id)
      }))
    }
  ]
}

function recentItems(): MenuItem[] {
  const s = useApp.getState()
  const open = new Set(s.tabs.map((t) => t.path))
  const recent = [...s.recent].sort((a, b) => b.lastOpened - a.lastOpened).filter((r) => !open.has(r.path)).slice(0, 8)
  if (!recent.length) return []
  const hints = distinctParents(recent)
  return [
    { type: 'separator' },
    { type: 'header', label: 'Recent' },
    ...recent.map((r): MenuItem => ({
      label: hints.has(r.path) ? `${r.name} — ${hints.get(r.path)}` : r.name,
      icon: <ProjectIcon path={r.path} plain={r.plain} />,
      shortcut: groupOf(s.settings.tabGroups, r.path)?.name || undefined,
      onClick: () => git.openRepoAt(r.path)
    }))
  ]
}

export function repoLifecycleItems(): MenuItem[] {
  const s = useApp.getState()
  return [
    { label: 'Open Project…', icon: <FolderOpen size={14} />, shortcut: shortcutOf('open-repo'), onClick: openProjects },
    ...(isElectron ? [] : [{ label: 'Open by Path…', icon: <FolderInput size={14} />, onClick: () => s.openModal({ kind: 'open' }) }]),
    ...(isElectron && platform === 'win32' ? [{ label: 'Open in WSL…', icon: <Terminal size={14} />, onClick: () => git.openWslRepoDialog() }] : []),
    { label: 'Clone Repository…', icon: <Download size={14} />, onClick: () => s.openModal({ kind: 'clone' }) },
    { label: 'Init Repository…', icon: <FolderPlus size={14} />, onClick: () => s.openModal({ kind: 'init' }) },
    ...openGroupItems(),
    ...recentItems()
  ]
}

interface TabLite {
  path: string
  name: string
  /** A linked worktree: the main worktree's path ('' otherwise). */
  mainWorktree: string
  branch: string
  plain: boolean
}

export function TabBar() {
  // Select a primitive key so the bar only re-renders when paths/names change,
  // not on every status/log refresh of a tab.
  const tabsKey = useApp((s) => s.tabs.map((t) => `${t.path}\u0000${t.name}\u0000${t.info?.mainWorktree ?? ''}\u0000${t.info?.head.branch ?? ''}\u0000${t.info?.plain ? 1 : ''}`).join('\u0001'))
  const activePath = useApp((s) => s.activePath)
  const groupView = useApp((s) => s.groupView)
  const busyKey = useApp((s) => Object.keys(s.busy).join('\u0001'))
  const openTabs = useMemo<TabLite[]>(
    () =>
      tabsKey
        ? tabsKey.split('\u0001').map((k) => {
            const [path, name, mainWorktree = '', branch = '', plain = ''] = k.split('\u0000')
            return { path, name, mainWorktree, branch, plain: !!plain }
          })
        : [],
    [tabsKey]
  )
  const savedGroups = useApp((s) => s.settings.tabGroups)
  const tabColors = useApp((s) => s.settings.tabColors)
  const tabIcons = useApp((s) => s.settings.tabIcons)
  const keepsColours = useKeepsColours()
  const stripRef = useRef<HTMLDivElement>(null)
  const { over: dragged, onPointerDown } = useStripDrag(stripRef, (id, place) => {
    const next = placed(openTabs.map((t) => t.path), savedGroups, id, place)
    if (savedGroups.some((g) => g.id === id)) useApp.getState().placeTabs(next.order)
    else void placeTab(next.order, id, place.group)
  })
  // While something is dragged the bar is drawn as dropping it would leave it.
  const { tabs, groups } = useMemo(() => {
    if (!dragged?.place) return { tabs: openTabs, groups: savedGroups }
    const next = placed(openTabs.map((t) => t.path), savedGroups, dragged.id, dragged.place)
    return { tabs: arrangeTabs(next.order.flatMap((p) => openTabs.find((t) => t.path === p) ?? []), next.groups), groups: next.groups }
  }, [openTabs, savedGroups, dragged])
  const [filesOver, setFilesOver] = useState<string | null>(null)
  const joining = filesOver ?? (dragged?.place?.group && groupOf(savedGroups, dragged.id)?.id !== dragged.place.group ? dragged.place.group : null)
  const hints = useMemo(() => tabHints(tabs, groups), [tabs, groups])
  const segments = useMemo(() => tabSegments(tabs, groups), [tabs, groups])
  const busyRepos = useMemo(() => {
    const set = new Set<string>()
    for (const key of busyKey ? busyKey.split('\u0001') : []) {
      const i = key.indexOf(':')
      if (i >= 0) set.add(key.slice(i + 1))
    }
    return set
  }, [busyKey])

  const tabEls = useRef(new Map<string, HTMLDivElement>())
  const [colourEdit, setColourEdit] = useState<ColourEdit | null>(null)
  const [colourPreview, setColourPreview] = useState<{ id: string; color: GroupColor } | null>(null)
  const colourOf = colourEdit && colourTarget(colourEdit, tabs, groups, tabColors)
  const [lookEdit, setLookEdit] = useState<ColourEdit | null>(null)
  const look = lookEdit && lookTarget(lookEdit, openTabs, { tabGroups: savedGroups, tabColors, tabIcons })
  const lookLost = !!lookEdit && !look
  useEffect(() => {
    if (lookLost) setLookEdit(null)
  }, [lookLost])
  // A tab's id is its path: left set, the picker would open again with the repository.
  const colourLost = !!colourEdit && !colourOf
  useEffect(() => {
    if (!colourLost) return
    setColourEdit(null)
    setColourPreview(null)
  }, [colourLost])
  // Keep the active tab visible.
  useEffect(() => {
    if (!activePath) return
    tabEls.current.get(activePath)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activePath, tabsKey])

  // Tabs shrink to share the bar; only when even their smallest size does not fit does the strip scroll,
  // and then a list of every open repository appears at the end of the bar.
  const [overflow, setOverflow] = useState(false)
  useLayoutEffect(() => {
    const el = stripRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const check = () => setOverflow(el.scrollWidth > el.clientWidth + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [tabsKey, groups, activePath])

  // Mod+1…9 switches tabs (9 = last), like browsers.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !isMod(e) || e.shiftKey || e.altKey) return
      if (!/^[1-9]$/.test(e.key)) return
      if (document.querySelector('.ui-backdrop, .pal-overlay')) return
      const list = useApp.getState().tabs
      if (!list.length) return
      const n = Number(e.key)
      const target = n === 9 ? list[list.length - 1] : list[n - 1]
      if (!target) return
      e.preventDefault()
      useApp.getState().setActive(target.path)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const close = (path: string) => void closeProject(path)

  const closeOthers = (path: string) => {
    for (const t of useApp.getState().tabs) if (t.path !== path) void useApp.getState().closeTab(t.path)
    useApp.getState().setActive(path)
  }

  const closeToRight = (path: string) => {
    const list = useApp.getState().tabs
    const idx = list.findIndex((t) => t.path === path)
    for (const t of list.slice(idx + 1)) void useApp.getState().closeTab(t.path)
  }

  const groupItems = (tab: TabLite): MenuItem[] => {
    const own = groupOf(groups, tab.path)
    const others = groups.filter((g) => g.id !== own?.id)
    const items: MenuItem[] = [{ label: 'Add to New Group…', icon: <Layers size={14} />, onClick: () => void newGroup([tab.path]) }]
    if (others.length) {
      items.push({
        label: own ? 'Move to Group' : 'Add to Group',
        submenu: others.map((g) => ({
          label: g.name || 'Unnamed group',
          icon: <GroupDot group={g} />,
          onClick: () => void moveToGroup(tab.path, g.id)
        }))
      })
    }
    if (own) items.push({ label: `Remove from “${own.name || 'group'}”`, onClick: () => void moveToGroup(tab.path, null) })
    return items
  }

  const onContextMenu = (e: React.MouseEvent, tab: TabLite, index: number) => {
    const anchor = e.currentTarget.getBoundingClientRect()
    showContextMenu(e, [
      { type: 'header', label: tab.name },
      { label: 'Close', icon: <X size={14} />, shortcut: shortcutOf('close-tab'), onClick: () => close(tab.path) },
      { label: 'Close Others', disabled: tabs.length < 2, onClick: () => closeOthers(tab.path) },
      { label: 'Close Tabs to the Right', disabled: index >= tabs.length - 1, onClick: () => closeToRight(tab.path) },
      { type: 'separator' },
      { label: groupOf(groups, tab.path) ? 'Icon…' : 'Colour and Icon…', icon: <Palette size={14} />, onClick: () => setLookEdit({ kind: 'tab', id: tab.path, anchor }) },
      ...groupItems(tab),
      ...((tab.plain
        ? []
        : [
            { type: 'separator' },
            { label: 'Manage Remotes…', icon: <Network size={14} />, onClick: () => useApp.getState().openModal({ kind: 'remotes', repo: tab.path }) },
            { label: 'Author Identity…', icon: <UserRound size={14} />, onClick: () => useApp.getState().openModal({ kind: 'identity', repo: tab.path }) }
          ]) as MenuItem[]),
      { type: 'separator' },
      { label: isMac ? 'Reveal in Finder' : 'Show in Folder', icon: <FolderOpen size={14} />, onClick: () => git.showInFolder(tab.path) },
      { label: 'Open in Editor', icon: <Code size={14} />, onClick: () => git.openInEditor(tab.path) },
      { label: 'Open in Terminal', icon: <SquareTerminal size={14} />, onClick: () => git.openInTerminal(tab.path) },
      { label: 'Copy Path', icon: <Copy size={14} />, onClick: () => git.copyText(tab.path, 'Path copied') }
    ])
  }

  const groupUnder = (e: React.DragEvent) => (e.target as HTMLElement).closest<HTMLElement>('[data-strip-group]')?.dataset.strip ?? null

  const tabItem = (t: TabLite): MenuItem => ({
    label: hints.has(t.path) ? `${t.name} — ${hints.get(t.path)}` : t.name,
    checked: t.path === activePath,
    onClick: () => useApp.getState().setActive(t.path)
  })

  /** Every open repository, in tab order and under its group's name. */
  const tabListItems = (): MenuItem[] => {
    const items: MenuItem[] = []
    segments.forEach((seg, i) => {
      if (seg.kind === 'tab') {
        items.push(tabItem(seg.tab))
        return
      }
      if (i > 0 && items.length) items.push({ type: 'separator' })
      items.push({ type: 'header', label: seg.group.name || 'Unnamed group' })
      for (const x of seg.tabs) items.push(tabItem(x.tab))
      if (segments[i + 1]?.kind === 'tab') items.push({ type: 'separator' })
    })
    return items
  }

  /** Move Group Left / Right: past the ungrouped tab or the group beside it (also what dragging the label does). */
  const moveItems = (group: TabGroup): MenuItem[] => {
    const at = segments.findIndex((x) => x.kind === 'group' && x.group.id === group.id)
    if (at < 0 || segments.length < 2) return []
    const first = (i: number) => {
      const seg = segments[i]
      return seg ? (seg.kind === 'tab' ? seg.index : seg.tabs[0].index) : null
    }
    const left = first(at - 1)
    const right = first(at + 1)
    return [
      { label: 'Move Group Left', icon: <ArrowLeft size={14} />, disabled: left === null, onClick: () => left !== null && useApp.getState().moveGroup(group.id, left, false) },
      { label: 'Move Group Right', icon: <ArrowRight size={14} />, disabled: right === null, onClick: () => right !== null && useApp.getState().moveGroup(group.id, right, true) }
    ]
  }

  const onChipContextMenu = (e: React.MouseEvent, group: TabGroup) => {
    const st = useApp.getState()
    const openCount = tabs.filter((t) => group.repos.includes(t.path)).length
    const anchor = e.currentTarget.getBoundingClientRect()
    showContextMenu(e, [
      { type: 'header', label: group.name || 'Unnamed group' },
      { label: 'Rename Group…', onClick: () => void renameGroup(group.id) },
      { label: 'Colour and Icon…', icon: <Palette size={14} />, onClick: () => setLookEdit({ kind: 'group', id: group.id, anchor }) },
      { label: group.collapsed ? 'Expand' : 'Collapse', onClick: () => st.updateGroup(group.id, { collapsed: !group.collapsed }) },
      ...(terminalsAvailable ? [{ label: 'Open the Group', icon: <SquareTerminal size={14} />, onClick: () => (st.setGroupView(groupOwner(group.id)), focusTerminalSoon(groupOwner(group.id))) }] : []),
      ...moveItems(group),
      ...(openCount < group.repos.length ? [{ label: 'Open All Repositories', onClick: () => void openGroup(group.id) }] : []),
      {
        label: openCount > 1 ? `Fetch All (${openCount} repositories)` : 'Fetch All',
        icon: <RefreshCw size={14} />,
        disabled: openCount === 0,
        onClick: () => void fetchGroup(group.id)
      },
      { type: 'separator' },
      { label: 'Ungroup', onClick: () => void forgetGroup(group.id) },
      { label: 'Close Group', icon: <X size={14} />, onClick: () => void closeGroup(group.id) }
    ])
  }

  // macOS traffic lights sit over the bar's left end, except in full screen (hidden there).
  const macChrome = isElectron && isMac
  const fullscreen = useApp((s) => s.fullscreen)
  const reserveTrafficLights = macChrome && !fullscreen

  const updateVersion = useUpdates((s) => pendingUpdateVersion(s.status))
  const updateReady = useUpdates((s) => s.status?.state === 'downloaded')

  const renderTab = (tab: TabLite, i: number, group: TabGroup | null) => {
    // While a group's own view is in front, no tab is.
    const active = tab.path === activePath && !groupView
    const isBusy = busyRepos.has(tab.path)
    const color = colourPreview?.id === (group?.id ?? tab.path) ? colourPreview?.color : (group?.color ?? tabColors[tab.path])
    const icon = tabIcons[tab.path]
    return (
      <div
        key={tab.path}
        ref={(el) => {
          if (el) tabEls.current.set(tab.path, el)
          else tabEls.current.delete(tab.path)
        }}
        className={`tb-tab${active ? ' tb-tab-active' : ''}${isBusy ? ' tb-tab-busy' : ''}${group ? ' tb-tab-grouped' : ''}${color && !group && (!icon || keepsColours(icon)) ? ' tb-tab-coloured' : ''}${dragged?.id === tab.path ? ' tb-dragged' : ''}`}
        data-strip={tab.path}
        style={{ ...(color && !group ? groupStyle(color) : {}), flexBasis: tabWidth(tab, hints.get(tab.path), !!icon) }}
        role="tab"
        aria-selected={active}
        tabIndex={active ? 0 : -1}
        data-tip={[
          tab.path,
          tab.mainWorktree ? `Worktree of ${tab.mainWorktree}${tab.branch ? ` · ${tab.branch}` : ''}` : null,
          group ? `Group: ${group.name || 'Unnamed group'}` : null
        ]
          .filter(Boolean)
          .join('\n')}
        onMouseDown={(e) => {
          if (e.button === 1) e.preventDefault()
        }}
        onClick={() => useApp.getState().setActive(tab.path)}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault()
            close(tab.path)
          }
        }}
        onContextMenu={(e) => onContextMenu(e, tab, i)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]
            // Render first: a hidden tab of a collapsed group only exists once it is active.
            flushSync(() => useApp.getState().setActive(next.path))
            tabEls.current.get(next.path)?.focus()
          }
        }}
      >
        {icon ? (
          <span className="tb-tab-icon">
            <IconMark icon={icon} color={color ?? null} size={16} Fallback={tab.plain ? Folder : FolderGit2} />
            <TabDot path={tab.path} color={color} />
          </span>
        ) : (
          <TabDot path={tab.path} color={color} />
        )}
        <span className="tb-tab-name">
          {tab.name}
          {hints.has(tab.path) && <span className="tb-tab-hint">{hints.get(tab.path)}</span>}
        </span>
        {tab.mainWorktree && (
          <span className="tb-tab-worktree" aria-label="Worktree">
            <GitBranch size={10} />
            worktree
          </span>
        )}
        <button
          className="tb-tab-close"
          tabIndex={-1}
          aria-label={`Close ${tab.name}`}
          data-tip={`Close${shortcutOf('close-tab') ? ` (${shortcutOf('close-tab')})` : ''}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            close(tab.path)
          }}
        >
          <X size={12} />
          {isBusy && <span className="ui-spinner ui-spinner-sm" />}
        </button>
      </div>
    )
  }

  return (
    <div
      className={`tb-tabbar${reserveTrafficLights ? ' tb-tabbar-mac' : ''}${filesOver === '' ? ' tb-tabbar-over' : ''}`}
      role="tablist"
      aria-label="Open repositories"
      onDragOver={(e) => {
        if (!isElectron || !carriesFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setFilesOver(groupUnder(e) ?? '')
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setFilesOver(null)}
      onDrop={(e) => {
        if (!isElectron || !carriesFiles(e)) return
        e.preventDefault()
        setFilesOver(null)
        void openDropped(Array.from(e.dataTransfer.files, filePath).filter(Boolean), groupUnder(e))
      }}
    >
      <div
        ref={stripRef}
        className="tb-tabs"
        onPointerDown={onPointerDown}
        onWheel={(e) => {
          const el = stripRef.current
          if (el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY
        }}
      >
        {segments.map((seg) => {
          if (seg.kind === 'tab') return renderTab(seg.tab, seg.index, null)
          const { group } = seg
          // A collapsed group still shows the active tab, so the open repository is never hidden.
          const shown = group.collapsed ? seg.tabs.filter((x) => x.tab.path === activePath || x.tab.path === dragged?.id) : seg.tabs
          const label = group.name || 'Unnamed group'
          return (
            <div
              key={`group:${group.id}`}
              className={`tb-group${group.collapsed ? ' tb-group-collapsed' : ''}${groupView === groupOwner(group.id) ? ' tb-group-front' : ''}${joining === group.id ? ' tb-group-drop' : ''}${dragged?.id === group.id ? ' tb-dragged' : ''}`}
              style={{
                ...groupStyle(colourPreview?.id === group.id ? colourPreview.color : group.color),
                flexBasis: groupWidth(label, shown.map((x) => tabWidth(x.tab, hints.get(x.tab.path), !!tabIcons[x.tab.path])), group.collapsed && seg.tabs.length > 1)
              }}
              data-strip={group.id}
              data-strip-group=""
            >
              <GroupChip
                group={group}
                color={colourPreview?.id === group.id ? colourPreview.color : group.color}
                label={label}
                tabs={seg.tabs.map((x) => x.tab)}
                front={groupView === groupOwner(group.id)}
                onContextMenu={(e) => onChipContextMenu(e, group)}
              />
              {shown.map((x) => renderTab(x.tab, x.index, group))}
            </div>
          )
        })}
        <button
          className="tb-tab-add"
          data-tip="Open, clone or init a repository"
          aria-label="New tab"
          onClick={(e) => showMenuBelow(e.currentTarget, repoLifecycleItems())}
        >
          <Plus size={15} />
        </button>
      </div>
      {reserveTrafficLights && <div className="tb-tabbar-grip" />}
      {overflow && (
        <button className="tb-tab-list" data-tip="All open repositories" aria-label="All open repositories" onClick={(e) => showMenuBelow(e.currentTarget, tabListItems())}>
          <ChevronDown size={15} />
        </button>
      )}
      {terminalsAvailable && <AgentsButton />}
      {updateVersion && (
        <button
          className="tb-update-pill"
          data-tip={`Adar ${updateVersion} ${updateReady ? 'is ready to install' : 'is available'}\nSee what's new`}
          onClick={() => useUpdates.getState().setNotesOpen(true)}
        >
          <CircleArrowUp size={12} />
          <span>Update</span>
        </button>
      )}
      {lookEdit && look && (
        <LookPopover
          key={lookEdit.id}
          {...look}
          anchor={lookEdit.anchor}
          others={savedGroups.filter((g) => g.id !== lookEdit.id)}
          onColor={(color) => (lookEdit.kind === 'tab' ? setTabColor(lookEdit.id, color) : color && setGroupColor(lookEdit.id, color))}
          onCustom={() => {
            setLookEdit(null)
            setColourEdit(lookEdit)
          }}
          onIcon={(icon) => (lookEdit.kind === 'tab' ? setTabIcon(lookEdit.id, icon) : useApp.getState().updateGroup(lookEdit.id, { icon: icon ?? undefined }))}
          onClose={() => setLookEdit(null)}
        />
      )}
      {colourEdit && colourOf && (
        <GroupColourPopover
          key={colourEdit.id}
          kind={colourEdit.kind}
          groupId={colourEdit.kind === 'group' ? colourEdit.id : undefined}
          name={colourOf.name}
          current={colourOf.color}
          anchor={colourEdit.anchor}
          onPreview={(color) => setColourPreview(color ? { id: colourEdit.id, color } : null)}
          onPick={(color) => (colourEdit.kind === 'group' ? setGroupColor(colourEdit.id, color) : setTabColor(colourEdit.id, color))}
          onClose={() => setColourEdit(null)}
        />
      )}
    </div>
  )
}

function TabDot({ path, color }: { path: string; color?: GroupColor }) {
  const news = useNews(path)
  const accent = useApp((s) => s.settings.accentColor)
  return news && <StateDot state={news} color={groupInk(color ?? accent)} />
}

interface GroupChipProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'color'> {
  group: TabGroup
  color: GroupColor
  label: string
  tabs: TabLite[]
  front: boolean
}

function GroupChip({ group, color, label, tabs, front, ...drag }: GroupChipProps) {
  const owner = groupOwner(group.id)
  const folded = group.collapsed
  const state = useTerminals((s) => topState([owner, ...(folded ? tabs.map((t) => t.path) : [])].map((o) => ownerNews(s.infos, o, s.told))))
  const fold = () => useApp.getState().updateGroup(group.id, { collapsed: !folded })
  const Folded = folded ? Folder : FolderOpen
  const Arrow = folded ? ChevronRight : ChevronDown
  return (
    <div className="tb-group-chip" {...drag}>
      <button className="tb-group-fold" data-tip={folded ? 'Show its tabs' : 'Hide its tabs'} aria-label={`${folded ? 'Show' : 'Hide'} the tabs of ${label}`} aria-expanded={!folded} onClick={fold}>
        <span className="tb-group-mark">{group.icon ? <IconMark icon={group.icon} color={color} size={14} Fallback={Folded} /> : <Folded size={13} />}</span>
        <Arrow className="tb-group-arrow" size={13} />
      </button>
      <button
        className="tb-group-open"
        data-tip={`${label}: ${tabs.map((t) => t.name).join(', ')}\n${terminalsAvailable ? 'Click to open it, double-click' : 'Click'} to ${folded ? 'show' : 'hide'} its tabs`}
        aria-label={`Group ${label}, ${tabs.length} ${tabs.length === 1 ? 'tab' : 'tabs'}`}
        aria-pressed={terminalsAvailable ? front : undefined}
        onClick={(e) => (terminalsAvailable ? clickGroup(group.id, e.detail) : fold())}
      >
        <span className="tb-group-name">{label}</span>
        {folded && tabs.length > 1 && <span className="ui-badge">{tabs.length}</span>}
        {state && <StateDot state={state} color="var(--tb-group-ink)" />}
      </button>
    </div>
  )
}
