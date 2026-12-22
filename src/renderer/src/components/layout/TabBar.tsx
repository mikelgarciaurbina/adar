// Top tab strip: one tab per open repository (GitKraken style). The bar doubles as
// the window drag region; tabs and buttons opt out with no-drag.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeft, ArrowRight, ChevronDown, CircleArrowUp, Code, Copy, Download, Folder, FolderInput, FolderOpen, FolderPlus, GitBranch, Layers, Network, Palette, Plus, RefreshCw, SquareTerminal, Terminal, UserRound, X } from 'lucide-react'
import { isElectron, isMac, platform } from '@renderer/api/client'
import * as git from '@renderer/actions/git'
import { closeGroup, fetchGroup, forgetGroup, newGroup, openGroup, renameGroup, setGroupColor, setTabColor } from '@renderer/actions/groups'
import { showContextMenu, showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { getCommand } from '@renderer/commands'
import { useUpdates } from '@renderer/components/update/updateStore'
import { focusTerminalSoon, terminalsAvailable } from '@renderer/actions/terminal'
import { ownerNews } from '@renderer/components/terminal/model'
import { AgentsButton } from '@renderer/components/agents/AgentsButton'
import { StateDot } from '@renderer/components/terminal/parts'
import { useNews, useTerminals } from '@renderer/components/terminal/terminalStore'
import { groupOwner, topState } from '@shared/terminal'
import { customColorsInUse, GROUP_COLOR_LABELS, groupInk, groupLine } from '@renderer/lib/groupColors'
import { isMod, shortcutLabel } from '@renderer/lib/keys'
import { dropPlacement, groupOf, tabSegments } from '@renderer/lib/tabGroups'
import { useApp } from '@renderer/store/appStore'
import { TAB_GROUP_COLORS, type GroupColor, type TabGroup } from '@shared/types'
import { distinctParents, groupWidth, pendingUpdateVersion, tabHints, tabWidth } from './chrome'
import { GroupColourPopover } from './GroupColourPopover'
import { groupStyle } from './GroupTray'
import { useWindowFullscreen } from './hooks'
import './layout.css'

const TAB_MIME = 'application/x-adar-tab'
/** A group dragged by its label: it moves with all its tabs. */
const GROUP_MIME = 'application/x-adar-tab-group'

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

/** The colours a group or a tab can take; one that another group uses says which. */
export function colourItems(current: GroupColor | null, others: readonly TabGroup[], pick: (color: GroupColor) => void, custom: () => void): MenuItem[] {
  const item = (color: GroupColor, label: string): MenuItem => {
    const other = others.find((g) => g.color === color)
    return {
      label,
      icon: <GroupDot group={{ color }} />,
      checked: color === current,
      shortcut: other ? other.name || 'Unnamed group' : undefined,
      onClick: () => pick(color)
    }
  }
  const inUse = customColorsInUse(current ? [...others, { name: '', color: current }] : others)
  return [
    ...TAB_GROUP_COLORS.map((c) => item(c, GROUP_COLOR_LABELS[c])),
    { type: 'separator' },
    ...inUse.map(({ color }) => item(color, color.toUpperCase())),
    ...(inUse.length ? [{ type: 'separator' } as const] : []),
    { label: 'Custom Colour…', icon: <span className="tb-group-dot tb-group-dot-custom" />, onClick: custom }
  ]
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
  return [{ type: 'separator' }, { type: 'header', label: 'Recent' }, ...recent.map((r): MenuItem => ({ label: hints.has(r.path) ? `${r.name} — ${hints.get(r.path)}` : r.name, onClick: () => git.openRepoAt(r.path) }))]
}

export function repoLifecycleItems(): MenuItem[] {
  const s = useApp.getState()
  return [
    { label: 'Open Folder…', icon: <FolderOpen size={14} />, shortcut: shortcutOf('open-repo'), onClick: () => git.openRepoDialog() },
    ...(isElectron ? [] : [{ label: 'Open by Path…', icon: <FolderInput size={14} />, onClick: () => s.openModal({ kind: 'open' }) }]),
    ...(isElectron && platform === 'win32' ? [{ label: 'Open in WSL…', icon: <Terminal size={14} />, onClick: () => git.openWslRepoDialog() }] : []),
    { label: 'Clone Repository…', icon: <Download size={14} />, shortcut: shortcutOf('clone-repo'), onClick: () => s.openModal({ kind: 'clone' }) },
    { label: 'Init Repository…', icon: <FolderPlus size={14} />, shortcut: shortcutOf('init-repo'), onClick: () => s.openModal({ kind: 'init' }) },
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
  const tabs = useMemo<TabLite[]>(
    () =>
      tabsKey
        ? tabsKey.split('\u0001').map((k) => {
            const [path, name, mainWorktree = '', branch = '', plain = ''] = k.split('\u0000')
            return { path, name, mainWorktree, branch, plain: !!plain }
          })
        : [],
    [tabsKey]
  )
  const groups = useApp((s) => s.settings.tabGroups)
  const tabColors = useApp((s) => s.settings.tabColors)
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

  const stripRef = useRef<HTMLDivElement>(null)
  const tabEls = useRef(new Map<string, HTMLDivElement>())
  /** Drop indicator: before/after tab `index`, or before the chip of group `chip` (a drop that lands outside it). */
  const [drop, setDrop] = useState<{ index: number; after: boolean; chip?: string } | null>(null)
  /** Group chip under a dragged tab (dropping there joins the group). */
  const [chipDrop, setChipDrop] = useState<string | null>(null)
  const [colourEdit, setColourEdit] = useState<ColourEdit | null>(null)
  const [colourPreview, setColourPreview] = useState<{ id: string; color: GroupColor } | null>(null)
  const colourOf = colourEdit && colourTarget(colourEdit, tabs, groups, tabColors)
  // A tab's id is its path: left set, the picker would open again with the repository.
  const colourLost = !!colourEdit && !colourOf
  useEffect(() => {
    if (!colourLost) return
    setColourEdit(null)
    setColourPreview(null)
  }, [colourLost])
  const dragFrom = useRef<number | null>(null)
  /** The group dragged by its label, and where it would land: before or after an ungrouped tab or another group. */
  const [groupDrag, setGroupDrag] = useState<string | null>(null)
  const [groupDrop, setGroupDrop] = useState<{ key: string; after: boolean } | null>(null)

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

  const close = (path: string) => void useApp.getState().closeTab(path)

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
          onClick: () => useApp.getState().setTabGroup(tab.path, g.id)
        }))
      })
    }
    if (own) items.push({ label: `Remove from “${own.name || 'group'}”`, onClick: () => useApp.getState().setTabGroup(tab.path, null) })
    return items
  }

  const tabColourItem = (tab: TabLite, anchor: DOMRect): MenuItem => {
    const current = tabColors[tab.path] ?? null
    return {
      label: 'Colour',
      icon: current ? <GroupDot group={{ color: current }} /> : <Palette size={14} />,
      submenu: [
        { label: 'No Colour', checked: !current, onClick: () => setTabColor(tab.path, null) },
        { type: 'separator' },
        ...colourItems(
          current,
          groups,
          (color) => setTabColor(tab.path, color),
          () => setColourEdit({ kind: 'tab', id: tab.path, anchor })
        )
      ]
    }
  }

  const onContextMenu = (e: React.MouseEvent, tab: TabLite, index: number) => {
    const anchor = e.currentTarget.getBoundingClientRect()
    showContextMenu(e, [
      { type: 'header', label: tab.name },
      { label: 'Close', icon: <X size={14} />, shortcut: shortcutOf('close-tab'), onClick: () => close(tab.path) },
      { label: 'Close Others', disabled: tabs.length < 2, onClick: () => closeOthers(tab.path) },
      { label: 'Close Tabs to the Right', disabled: index >= tabs.length - 1, onClick: () => closeToRight(tab.path) },
      { type: 'separator' },
      ...(groupOf(groups, tab.path) ? [] : [tabColourItem(tab, anchor)]),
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

  const onDragStart = (e: React.DragEvent, index: number) => {
    dragFrom.current = index
    e.dataTransfer.setData(TAB_MIME, String(index))
    e.dataTransfer.effectAllowed = 'move'
  }

  const onDragOver = (e: React.DragEvent, index: number) => {
    if (!Array.from(e.dataTransfer.types).includes(TAB_MIME)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const after = e.clientX > r.left + r.width / 2
    // The left edge of a group's first tab puts an outsider before the group: show the line before its chip.
    let chip: string | undefined
    const from = dragFrom.current
    const g = groupOf(groups, tabs[index]?.path ?? '')
    if (!after && g && from !== null && dropPlacement(tabs, groups, from, index, false, useApp.getState().activePath).groupId === null) chip = g.id
    setDrop((d) => (d && d.index === index && d.after === after && d.chip === chip ? d : { index, after, chip }))
  }

  const onDrop = (e: React.DragEvent, index: number) => {
    if (!Array.from(e.dataTransfer.types).includes(TAB_MIME)) return
    e.preventDefault()
    const raw = e.dataTransfer.getData(TAB_MIME)
    const from = raw !== '' ? Number(raw) : dragFrom.current
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const after = e.clientX > r.left + r.width / 2
    setDrop(null)
    dragFrom.current = null
    if (from === null || !Number.isInteger(from) || from < 0) return
    const { to, groupId } = dropPlacement(tabs, groups, from, index, after, useApp.getState().activePath)
    if (to !== from || (groupOf(groups, tabs[from]?.path ?? '')?.id ?? null) !== groupId) useApp.getState().moveTabTo(from, to, groupId)
  }

  const isGroupDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(GROUP_MIME)
  const halfAfter = (e: React.DragEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return e.clientX > r.left + r.width / 2
  }

  /** A dragged group over an ungrouped tab or another group (key "tab:<path>" or "group:<id>"): lands on the nearer side. */
  const onGroupOver = (e: React.DragEvent, key: string) => {
    if (key === `group:${groupDrag}`) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const after = halfAfter(e)
    setGroupDrop((d) => (d && d.key === key && d.after === after ? d : { key, after }))
  }

  /** Drop a dragged group before or after tab `over` (an ungrouped tab, or the first tab of another group). */
  const onGroupDrop = (e: React.DragEvent, over: number) => {
    e.preventDefault()
    const id = e.dataTransfer.getData(GROUP_MIME) || groupDrag
    const after = halfAfter(e)
    setGroupDrop(null)
    setGroupDrag(null)
    if (id) useApp.getState().moveGroup(id, over, after)
  }

  /** A tab dropped on a group's chip joins the group (at its end). */
  const onChipDrop = (e: React.DragEvent, group: TabGroup) => {
    if (!Array.from(e.dataTransfer.types).includes(TAB_MIME)) return
    e.preventDefault()
    const raw = e.dataTransfer.getData(TAB_MIME)
    const from = raw !== '' ? Number(raw) : dragFrom.current
    setDrop(null)
    setChipDrop(null)
    dragFrom.current = null
    if (from === null || !Number.isInteger(from) || from < 0 || !tabs[from]) return
    const members = tabs.map((t, i) => (group.repos.includes(t.path) ? i : -1)).filter((i) => i >= 0)
    const last = members[members.length - 1] ?? tabs.length - 1
    useApp.getState().moveTabTo(from, from <= last ? last : last + 1, group.id)
  }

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
      {
        label: 'Colour',
        submenu: colourItems(
          group.color,
          groups.filter((g) => g.id !== group.id),
          (color) => setGroupColor(group.id, color),
          () => setColourEdit({ kind: 'group', id: group.id, anchor })
        )
      },
      { label: group.collapsed ? 'Expand' : 'Collapse', onClick: () => st.updateGroup(group.id, { collapsed: !group.collapsed }) },
      ...(terminalsAvailable ? [{ label: 'Open the Group’s Terminal', icon: <SquareTerminal size={14} />, onClick: () => (st.setGroupView(groupOwner(group.id)), focusTerminalSoon(groupOwner(group.id))) }] : []),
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
  const zoom = useApp((s) => s.settings.zoom || 1)
  const fullscreen = useWindowFullscreen(macChrome, zoom)
  const reserveTrafficLights = macChrome && !fullscreen

  const updateVersion = useUpdates((s) => pendingUpdateVersion(s.status))
  const updateReady = useUpdates((s) => s.status?.state === 'downloaded')

  const renderTab = (tab: TabLite, i: number, group: TabGroup | null) => {
    // While a group's own view is in front, no tab is.
    const active = tab.path === activePath && !groupView
    const isBusy = busyRepos.has(tab.path)
    const color = colourPreview?.id === (group?.id ?? tab.path) ? colourPreview?.color : (group?.color ?? tabColors[tab.path])
    const groupHere = !group && groupDrop?.key === `tab:${tab.path}` ? groupDrop : null
    const indicator = groupHere
      ? groupHere.after
        ? ' tb-drop-after'
        : ' tb-drop-before'
      : drop && drop.index === i && !drop.chip
        ? drop.after
          ? ' tb-drop-after'
          : ' tb-drop-before'
        : ''
    return (
      <div
        key={tab.path}
        ref={(el) => {
          if (el) tabEls.current.set(tab.path, el)
          else tabEls.current.delete(tab.path)
        }}
        className={`tb-tab${active ? ' tb-tab-active' : ''}${isBusy ? ' tb-tab-busy' : ''}${group ? ' tb-tab-grouped' : ''}${color && !group ? ' tb-tab-coloured' : ''}${indicator}`}
        style={{ ...(color && !group ? groupStyle(color) : {}), flexBasis: tabWidth(tab, hints.get(tab.path)) }}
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
        draggable
        onDragStart={(e) => onDragStart(e, i)}
        onDragOver={(e) => {
          // A dragged group is handled here only beside an ungrouped tab; over a group's tab, by its tray.
          if (isGroupDrag(e)) return group ? undefined : onGroupOver(e, `tab:${tab.path}`)
          onDragOver(e, i)
        }}
        onDragLeave={(e) => {
          if ((e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) return
          setDrop((d) => (d?.index === i ? null : d))
          setGroupDrop((d) => (d?.key === `tab:${tab.path}` ? null : d))
        }}
        onDrop={(e) => {
          if (isGroupDrag(e)) return group ? undefined : onGroupDrop(e, i)
          onDrop(e, i)
        }}
        onDragEnd={() => {
          setDrop(null)
          setChipDrop(null)
          dragFrom.current = null
        }}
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
        <TabDot path={tab.path} color={color} />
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
    <div className={`tb-tabbar${reserveTrafficLights ? ' tb-tabbar-mac' : ''}`} role="tablist" aria-label="Open repositories">
      <div
        ref={stripRef}
        className="tb-tabs"
        onWheel={(e) => {
          const el = stripRef.current
          if (el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY
        }}
      >
        {segments.map((seg) => {
          if (seg.kind === 'tab') return renderTab(seg.tab, seg.index, null)
          const { group } = seg
          // A collapsed group still shows the active tab, so the open repository is never hidden.
          const shown = group.collapsed ? seg.tabs.filter((x) => x.tab.path === activePath) : seg.tabs
          const label = group.name || 'Unnamed group'
          return (
            <div
              key={`group:${group.id}`}
              className={`tb-group${group.collapsed ? ' tb-group-collapsed' : ''}${groupView === groupOwner(group.id) ? ' tb-group-front' : ''}${chipDrop === group.id ? ' tb-group-drop' : ''}${drop?.chip === group.id || (groupDrop?.key === `group:${group.id}` && !groupDrop.after) ? ' tb-drop-before' : ''}${groupDrop?.key === `group:${group.id}` && groupDrop.after ? ' tb-drop-after' : ''}${groupDrag === group.id ? ' tb-group-dragging' : ''}`}
              style={{
                ...groupStyle(colourPreview?.id === group.id ? colourPreview.color : group.color),
                flexBasis: groupWidth(label, shown.map((x) => tabWidth(x.tab, hints.get(x.tab.path))), group.collapsed && seg.tabs.length > 1)
              }}
              onDragOver={(e) => isGroupDrag(e) && onGroupOver(e, `group:${group.id}`)}
              onDragLeave={(e) => {
                if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setGroupDrop((d) => (d?.key === `group:${group.id}` ? null : d))
              }}
              onDrop={(e) => isGroupDrag(e) && groupDrag !== group.id && onGroupDrop(e, seg.tabs[0].index)}
            >
              <button
                className="tb-group-chip"
                data-tip={`${label}: ${seg.tabs.map((x) => x.tab.name).join(', ')}\nClick to ${group.collapsed ? 'expand' : 'collapse'}, drag to move the group, right-click for options`}
                aria-expanded={!group.collapsed}
                aria-label={`Group ${label}, ${seg.tabs.length} ${seg.tabs.length === 1 ? 'tab' : 'tabs'}`}
                onClick={() => useApp.getState().updateGroup(group.id, { collapsed: !group.collapsed })}
                onContextMenu={(e) => onChipContextMenu(e, group)}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(GROUP_MIME, group.id)
                  e.dataTransfer.effectAllowed = 'move'
                  setGroupDrag(group.id)
                }}
                onDragEnd={() => {
                  setGroupDrag(null)
                  setGroupDrop(null)
                }}
                onDragOver={(e) => {
                  if (!Array.from(e.dataTransfer.types).includes(TAB_MIME)) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  setChipDrop(group.id)
                }}
                onDragLeave={() => setChipDrop((d) => (d === group.id ? null : d))}
                onDrop={(e) => onChipDrop(e, group)}
              >
                {group.collapsed ? <Folder className="tb-group-mark" size={13} /> : <FolderOpen className="tb-group-mark" size={13} />}
                <span className="tb-group-name">{label}</span>
                {group.collapsed && seg.tabs.length > 1 && <span className="ui-badge">{seg.tabs.length}</span>}
                {group.collapsed && <GroupTabsDot paths={seg.tabs.map((x) => x.tab.path)} />}
              </button>
              {terminalsAvailable && <GroupTerminalButton group={group} label={label} front={groupView === groupOwner(group.id)} />}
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

/** A collapsed group hides its tabs: their dots add up on its label. */
function GroupTabsDot({ paths }: { paths: string[] }) {
  const state = useTerminals((s) => topState(paths.map((p) => ownerNews(s.infos, p, s.told))))
  return state ? <StateDot state={state} color="var(--tb-group-ink)" /> : null
}

/** The group's own terminals, started in the folder its repositories share: opens their view; says what runs there. */
function GroupTerminalButton({ group, label, front }: { group: TabGroup; label: string; front: boolean }) {
  const owner = groupOwner(group.id)
  const state = useNews(owner)
  return (
    <button
      className={`tb-group-term${front ? ' tb-group-term-on' : ''}`}
      data-tip={`The terminal of ${label}: a shell in the folder its repositories share`}
      aria-label={`Open the terminal of the group ${label}`}
      aria-pressed={front}
      onClick={() => {
        useApp.getState().setGroupView(front ? null : owner)
        if (!front) focusTerminalSoon(owner)
      }}
    >
      <SquareTerminal size={13} />
      {state && <StateDot state={state} color="var(--tb-group-ink)" />}
    </button>
  )
}
