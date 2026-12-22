// A tab group's colours as CSS variables (--tb-group, --tb-group-ink: see layout.css), and the group's
// label drawn like the tab bar does, for the colour picker's and the New tab group dialog's previews.

import { FolderGit2 } from 'lucide-react'
import { groupInk, groupLine } from '@renderer/lib/groupColors'
import type { GroupColor } from '@shared/types'

/** CSS variables that colour a group or a single tab. */
export function groupStyle(color: GroupColor): React.CSSProperties {
  return { '--tb-group': groupLine(color), '--tb-group-ink': groupInk(color) } as React.CSSProperties
}

/** A single tab as the tab bar draws it in its colour, for the picker's preview. */
export function TabColourPreview({ name, color }: { name: string; color: GroupColor }) {
  return (
    <span className="tb-colour-tray" style={groupStyle(color)}>
      <span className="tb-colour-chip tb-colour-chip-tab">
        <FolderGit2 size={13} />
        <span className="tb-colour-name">{name}</span>
      </span>
    </span>
  )
}

/** A group's label (and a tab) as the tab bar draws them, for previews. */
export function GroupTrayPreview({ name, color, tab }: { name: string; color: GroupColor; tab?: string }) {
  return (
    <span className="tb-colour-tray" style={groupStyle(color)}>
      <span className="tb-colour-chip">
        <span className="tb-group-mark" aria-hidden="true" />
        <span className="tb-colour-name">{name || 'Group'}</span>
      </span>
      {tab && <span className="tb-colour-tab">{tab}</span>}
    </span>
  )
}
