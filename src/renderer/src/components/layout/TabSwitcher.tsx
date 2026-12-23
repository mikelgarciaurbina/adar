import { useEffect, useState } from 'react'
import { Folder, FolderGit2 } from 'lucide-react'
import { groupInk } from '@renderer/lib/groupColors'
import { groupOf, projectColor } from '@renderer/lib/tabGroups'
import { useApp } from '@renderer/store/appStore'
import { endSwitch, switcherKeys, useSwitcher } from '@renderer/store/recentTabs'

/** A quick press only goes back to the last project: the list would flash. */
const SHOW_AFTER = 160

export function TabSwitcher() {
  const paths = useSwitcher((s) => s.paths)
  useEffect(switcherKeys, [])
  return paths && paths.length > 1 ? <SwitcherList paths={paths} /> : null
}

function SwitcherList({ paths }: { paths: readonly string[] }) {
  const index = useSwitcher((s) => s.index)
  const tabs = useApp((s) => s.tabs)
  const settings = useApp((s) => s.settings)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHOW_AFTER)
    return () => clearTimeout(timer)
  }, [])
  if (!shown) return null
  return (
    <div className="tb-switcher" role="listbox" aria-label="Projects by last use">
      {paths.map((path, i) => {
        const tab = tabs.find((t) => t.path === path)
        if (!tab) return null
        const color = projectColor(settings, path)
        const Icon = tab.info?.plain ? Folder : FolderGit2
        return (
          <div
            key={path}
            ref={(el) => {
              if (el && i === index) el.scrollIntoView({ block: 'nearest' })
            }}
            className="tb-switcher-row"
            role="option"
            aria-selected={i === index}
            onMouseMove={() => i !== index && useSwitcher.setState({ index: i })}
            onClick={() => endSwitch(true)}
          >
            <Icon size={14} color={color ? groupInk(color) : undefined} />
            <span className="tb-switcher-name">{tab.name}</span>
            <span className="tb-switcher-group">{groupOf(settings.tabGroups, path)?.name}</span>
          </div>
        )
      })}
    </div>
  )
}
