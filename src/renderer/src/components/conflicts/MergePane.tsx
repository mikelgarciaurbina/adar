import { forwardRef, memo, useImperativeHandle, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { PaneRow, Side } from './conflictParser'

export const PANE_ROW_H = 20

export interface MergePaneHandle {
  element: HTMLDivElement | null
  /** Scroll so that `row` sits about a third down the viewport. */
  revealRow(row: number, behavior?: ScrollBehavior): void
}

export interface MergePaneProps {
  side: Side
  label: string
  rows: PaneRow[]
  /** Longest line in columns — sizes the horizontal scroll area (same for both panes). */
  columns: number
  /** Per-chunk tooltip with the common-ancestor lines (diff3), if any. */
  baseTitles?: ReadonlyArray<string | undefined>
  onScroll(side: Side, el: HTMLDivElement): void
}

export const MergePane = forwardRef<MergePaneHandle, MergePaneProps>(function MergePane(props, ref) {
  const { side, label, rows, columns, baseTitles } = props
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => PANE_ROW_H,
    overscan: 24
  })

  useImperativeHandle(
    ref,
    () => ({
      get element() {
        return scrollRef.current
      },
      revealRow(row: number, behavior: ScrollBehavior = 'auto') {
        const el = scrollRef.current
        if (!el) return
        el.scrollTo({ top: Math.max(0, row * PANE_ROW_H - el.clientHeight / 3), behavior })
      }
    }),
    []
  )

  const maxLineNo = rows.length ? lastLineNo(rows) : 1
  const gutterCh = Math.max(3, String(maxLineNo).length)
  const sizerWidth = `max(100%, calc(${columns + gutterCh + 4}ch + 34px))`

  return (
    <section className={`cf-pane cf-pane-${side}`} aria-label={label}>
      <header className="cf-pane-header" data-tip={label}>
        {label}
      </header>
      <div
        ref={scrollRef}
        className="cf-pane-scroll"
        onScroll={(e) => props.onScroll(side, e.currentTarget)}
        style={{ ['--cf-gutter-ch' as string]: gutterCh }}
      >
        <div className="cf-pane-sizer" style={{ height: virtualizer.getTotalSize(), width: sizerWidth }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const row = rows[vi.index]
            return (
              <PaneRowView
                key={vi.index}
                row={row}
                side={side}
                top={vi.start}
                baseTitle={row.kind !== 'common' && row.first ? baseTitles?.[row.chunk] : undefined}
              />
            )
          })}
        </div>
      </div>
    </section>
  )
})

function lastLineNo(rows: PaneRow[]): number {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]
    if (r.kind !== 'filler') return r.lineNo
  }
  return 1
}

const PaneRowView = memo(function PaneRowView({ row, side, top, baseTitle }: { row: PaneRow; side: Side; top: number; baseTitle?: string }) {
  const cls = row.kind === 'common' ? '' : row.kind === 'filler' ? ' cf-row-filler' : ` cf-side-${side}`
  return (
    <div className={`cf-row${cls}`} style={{ transform: `translateY(${top}px)`, height: PANE_ROW_H }} data-tip={baseTitle}>
      <span className="cf-gutter">{row.kind === 'filler' ? '' : row.lineNo}</span>
      {row.kind === 'filler' ? <span className="cf-text cf-text-placeholder">{row.first && row.empty ? 'No lines here' : ''}</span> : <span className="cf-text">{row.text || ' '}</span>}
    </div>
  )
})
