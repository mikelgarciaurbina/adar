import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { showGraph } from '@renderer/actions/git'
import { RowResizer } from '@renderer/components/common/Resizer'
import { isOf, selectedScope, showChangesOf } from '@renderer/components/details/selectedChanges'
import type { ChangeScope } from '@renderer/components/details/targets'
import { CommitGraph } from '@renderer/components/graph/CommitGraph'
import { useApp, type CenterView, type RepoTab } from '@renderer/store/appStore'
import { CHANGES_MIN_H, fitsBelow, GRAPH_MIN_H } from './changesModel'
import { ChangesView } from './ChangesView'

type Changes = Extract<CenterView, { kind: 'changes' }>

const HEIGHT_KEY = 'adar.changes.height'
/** Commits gone through with a held arrow are not read one by one. */
const SETTLE_MS = 120

function storedHeight(): number {
  try {
    return Number(localStorage.getItem(HEIGHT_KEY)) || 0
  } catch {
    return 0
  }
}

function keepHeight(height: number): void {
  try {
    localStorage.setItem(HEIGHT_KEY, String(height))
  } catch {
    return
  }
}

/** The graph, with the changes of what is selected in it below; the graph stays mounted as they come and go. */
export function GraphAndChanges({ tab }: { tab: RepoTab }) {
  const view = tab.center.kind === 'changes' ? tab.center : null
  return (
    <>
      <CommitGraph tab={tab} />
      {view && <ChangesBelow tab={tab} view={view} />}
    </>
  )
}

function ChangesBelow({ tab, view }: { tab: RepoTab; view: Changes }) {
  const box = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(storedHeight)
  const [room, setRoom] = useState(() => document.querySelector('.app-center-body')?.clientHeight ?? 0)
  useFollowSelection(tab, view)
  useLayoutEffect(() => {
    const el = box.current?.parentElement
    if (!el) return
    const measure = (): void => {
      if (!el.clientHeight) return
      setRoom(el.clientHeight)
      const center = useApp.getState().tabs.find((t) => t.path === tab.path)?.center
      if (!fitsBelow(el.clientHeight) && center?.kind === 'changes' && center.below) useApp.getState().setCenter(tab.path, { ...center, below: undefined })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [tab.path])
  const max = Math.max(CHANGES_MIN_H, room - GRAPH_MIN_H)
  const shown = Math.min(height || Math.round(room * 0.55), max)
  return (
    <>
      <RowResizer
        height={shown}
        min={CHANGES_MIN_H}
        max={() => max}
        onResize={(h) => {
          setHeight(h)
          keepHeight(h)
        }}
      />
      <div ref={box} className="chg-below" style={{ height: shown }}>
        <ChangesView key={changesKey(view)} tab={tab} view={view} />
      </div>
    </>
  )
}

export const changesKey = (view: Changes): string => JSON.stringify({ ...view.targets[0], path: '', oldPath: '' })

function useFollowSelection(tab: RepoTab, view: Changes): void {
  const repo = tab.path
  const { selection, multiSelect, commits, refs } = tab
  const scope = useMemo(() => JSON.stringify(selectedScope({ selection, multiSelect, commits, refs })), [selection, multiSelect, commits, refs])
  const shown = useRef<string | null>(null)
  useEffect(() => {
    if (shown.current === scope) return
    const first = shown.current === null
    shown.current = scope
    const next = JSON.parse(scope) as ChangeScope | null
    if (first && next && isOf(view.targets[0], next)) return
    if (!next) return showGraph(repo)
    let live = true
    const timer = setTimeout(() => void showChangesOf(repo, next, () => live), SETTLE_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [repo, scope])
}
