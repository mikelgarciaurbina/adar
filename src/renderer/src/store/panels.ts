import type { AppSettings } from '@shared/types'
import type { AppState, CenterView } from './appStore'

type PanelState = Pick<AppState, 'rightCollapsed' | 'asidePanel' | 'focus'> & { settings: Pick<AppSettings, 'filesPanel'> }

type LeftState = Pick<AppState, 'leftCollapsed' | 'narrow' | 'leftOverNarrow'>

/** Views about something else than the panel's changes: it folds in them and is back on leaving. */
const ASIDE: ReadonlySet<CenterView['kind']> = new Set(['history', 'blame', 'reflog'])

export function panelPlace(kind: CenterView['kind'] | undefined): 'files' | 'aside' | 'main' {
  if (kind === 'files') return 'files'
  return kind && ASIDE.has(kind) ? 'aside' : 'main'
}

/** The graph is on screen: alone, or with the changes of what is selected under it. */
export function graphInSight(center: CenterView | undefined): boolean {
  return center?.kind === 'graph' || (center?.kind === 'changes' && !!center.below)
}

export const NARROW_PX = 1080

export function hasLeft(kind: CenterView['kind'] | undefined): boolean {
  return !!kind && kind !== 'review' && kind !== 'work-review' && kind !== 'files' && kind !== 'inbox'
}

/** A narrow window folds the left panel of the graph's views; Files and a group (`kind` undefined) keep their own list. */
export function leftHidden(s: LeftState, kind: CenterView['kind'] | undefined): boolean {
  return s.leftCollapsed || (s.narrow && !s.leftOverNarrow && hasLeft(kind))
}

export function leftShown(s: LeftState, kind: CenterView['kind'] | undefined): boolean {
  return hasLeft(kind) && !leftHidden(s, kind)
}

export function rightShown(s: PanelState, kind: CenterView['kind'] | undefined): boolean {
  if (kind === 'inbox') return false
  const place = panelPlace(kind)
  if (place === 'main') return !s.rightCollapsed
  return !s.focus && (place === 'files' ? s.settings.filesPanel : s.asidePanel)
}
