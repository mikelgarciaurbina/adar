import type { AppSettings } from '@shared/types'
import type { AppState, CenterView } from './appStore'

type PanelState = Pick<AppState, 'rightCollapsed' | 'asidePanel' | 'focus'> & { settings: Pick<AppSettings, 'filesPanel'> }

/** Views about something else than the panel's changes: it folds in them and is back on leaving. */
const ASIDE: ReadonlySet<CenterView['kind']> = new Set(['history', 'blame', 'reflog'])

export function panelPlace(kind: CenterView['kind'] | undefined): 'files' | 'aside' | 'main' {
  if (kind === 'files') return 'files'
  return kind && ASIDE.has(kind) ? 'aside' : 'main'
}

export function rightShown(s: PanelState, kind: CenterView['kind'] | undefined): boolean {
  if (kind === 'inbox') return false
  const place = panelPlace(kind)
  if (place === 'main') return !s.rightCollapsed
  return !s.focus && (place === 'files' ? s.settings.filesPanel : s.asidePanel)
}
