import { useApp, type CenterView } from '@renderer/store/appStore'
import type { TerminalViewMode } from '@shared/terminal'
import { closeFiles, showFiles } from './editor'
import { setTerminalView, viewOf } from './terminal'

export type Section = 'terminal' | 'graph' | 'files'

/** What a tab shows: with the terminal below, what is above it. A review, a diff or a history is the graph's. */
export function sectionOf(view: TerminalViewMode, center: CenterView['kind']): Section {
  if (view === 'terminal') return 'terminal'
  return center === 'files' ? 'files' : 'graph'
}

const isPlain = (repo: string) => !!useApp.getState().tabs.find((t) => t.path === repo)?.info?.plain
const centerOf = (repo: string) => useApp.getState().tabs.find((t) => t.path === repo)?.center

export function showSection(repo: string, to: Section): void {
  if (to === 'terminal') return setTerminalView(repo, 'terminal')
  if (viewOf(repo) === 'terminal') setTerminalView(repo, 'graph')
  const center = centerOf(repo)
  if (to === 'files' || isPlain(repo)) {
    if (center?.kind !== 'files') showFiles(repo)
    return
  }
  // Out of the Files view first: it settles the draft it was on.
  if (center?.kind === 'files') closeFiles(repo)
  if (centerOf(repo)?.kind !== 'graph') useApp.getState().setCenter(repo, { kind: 'graph' })
}

export function reachGraph(repo: string): void {
  if (viewOf(repo) === 'terminal' || centerOf(repo)?.kind === 'inbox') showSection(repo, 'graph')
}

/** The Files view, and back to where it was opened from. */
export function toggleFiles(repo: string): void {
  if (viewOf(repo) !== 'terminal' && centerOf(repo)?.kind === 'files') isPlain(repo) ? showSection(repo, 'terminal') : closeFiles(repo)
  else showSection(repo, 'files')
}

/** The terminal under the graph or the files, or not. */
export function toggleBelow(repo: string): void {
  setTerminalView(repo, viewOf(repo) === 'both' ? 'graph' : 'both')
}
