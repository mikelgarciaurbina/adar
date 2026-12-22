import { forwardRef, memo, useImperativeHandle, useRef } from 'react'
import { Ellipsis } from 'lucide-react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { ChunkChoice, PaneRow, Side } from './conflictParser'
import { sideChecked } from './conflictParser'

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
  choices: ReadonlyArray<ChunkChoice | null | undefined>
  currentChunk: number
  /** Longest line in columns — sizes the horizontal scroll area (same for both panes). */
  columns: number
  /** Per-chunk tooltip with the common-ancestor lines (diff3), if any. */
  baseTitles?: ReadonlyArray<string | undefined>
  onUse(chunk: number): void
  onSelectChunk(chunk: number): void
  onChunkMenu(e: React.MouseEvent, chunk: number): void
  onScroll(side: Side, el: HTMLDivElement): void
}

export const MergePane = forwardRef<MergePaneHandle, MergePaneProps>(function MergePane(props, ref) {
  const { side, label, rows, choices, currentChunk, columns, baseTitles } = props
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
      <header className="cf-pane-header" title={label}>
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
            const chunk = row.kind === 'common' ? -1 : row.chunk
            return (
              <PaneRowView
                key={vi.index}
                row={row}
                side={side}
                top={vi.start}
                choice={chunk >= 0 ? (choices[chunk] ?? null) : null}
                current={chunk >= 0 && chunk === currentChunk}
                baseTitle={chunk >= 0 && row.kind !== 'common' && row.first ? baseTitles?.[chunk] : undefined}
                label={label}
                onUse={props.onUse}
                onSelectChunk={props.onSelectChunk}
                onChunkMenu={props.onChunkMenu}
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

interface RowProps {
  row: PaneRow
  side: Side
  top: number
  choice: ChunkChoice | null
  current: boolean
  baseTitle?: string
  label: string
  onUse(chunk: number): void
  onSelectChunk(chunk: number): void
  onChunkMenu(e: React.MouseEvent, chunk: number): void
}

export const PaneRowView = memo(function PaneRowView({ row, side, top, choice, current, baseTitle, label, onUse, onSelectChunk, onChunkMenu }: RowProps) {
  const style = { transform: `translateY(${top}px)`, height: PANE_ROW_H }
  if (row.kind === 'common') {
    return (
      <div className="cf-row" style={style}>
        <span className="cf-gutter">{row.lineNo}</span>
        <span className="cf-text">{row.text || ' '}</span>
      </div>
    )
  }

  const taken = sideChecked(choice, side)
  const other: Side = side === 'ours' ? 'theirs' : 'ours'
  const state = !choice ? 'cf-unresolved' : taken ? 'cf-taken' : sideChecked(choice, other) ? 'cf-rejected' : 'cf-neither'
  const cls = [
    'cf-row',
    'cf-row-chunk',
    state,
    row.kind === 'filler' ? 'cf-row-filler' : '',
    current ? 'cf-current' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={cls}
      style={style}
      onMouseDown={() => onSelectChunk(row.chunk)}
      onContextMenu={(e) => {
        onSelectChunk(row.chunk)
        onChunkMenu(e, row.chunk)
      }}
      title={baseTitle}
    >
      <span className="cf-gutter">{row.kind === 'chunk' ? row.lineNo : ''}</span>
      {row.kind === 'chunk' ? (
        <span className="cf-text">{row.text || ' '}</span>
      ) : (
        <span className="cf-text cf-text-placeholder">{row.first && row.empty ? 'No lines here' : ''}</span>
      )}
      {row.first && (
        <span className="cf-use" onMouseDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="cf-use-btn"
            aria-pressed={taken}
            aria-label={`Use conflict ${row.chunk + 1} from ${label}`}
            onClick={() => {
              onSelectChunk(row.chunk)
              onUse(row.chunk)
            }}
          >
            {taken ? 'Used' : 'Use this'}
          </button>
          <button type="button" className="cf-use-btn cf-use-more" aria-label="Both, neither" title="Both, neither" onClick={(e) => onChunkMenu(e, row.chunk)}>
            <Ellipsis size={13} />
          </button>
        </span>
      )}
    </div>
  )
})
