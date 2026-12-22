import { memo, useCallback, useRef, type Ref } from 'react'
import { COLUMN_LIMITS, type ColumnId } from './columns'

interface ColResizerProps {
  id: ColumnId
  /** 'end': handle on the right edge, dragging right grows. 'start': left edge, dragging left grows. */
  side: 'end' | 'start'
  width: number
  onResize(id: ColumnId, width: number | null): void
}

/** The handles lie over the rows: a click that is no drag is for the row under it. */
function passToRow(e: React.MouseEvent<HTMLElement>): void {
  e.preventDefault()
  e.stopPropagation()
  const row = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.closest('[role="row"]'))
  const { clientX, clientY, metaKey, ctrlKey, shiftKey, altKey, button } = e
  row?.dispatchEvent(new MouseEvent(e.type, { bubbles: true, cancelable: true, clientX, clientY, metaKey, ctrlKey, shiftKey, altKey, button }))
}

function passToList(e: React.WheelEvent<HTMLElement>): void {
  e.currentTarget.closest('.gr-body')?.querySelector('.gr-scroll')?.scrollBy(e.deltaX, e.deltaY)
}

function ColResizer({ id, side, width, onResize }: ColResizerProps) {
  const dragged = useRef(false)
  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      const el = e.currentTarget
      const startX = e.clientX
      const startW = width
      dragged.current = false
      const { min, max } = COLUMN_LIMITS[id]
      el.setPointerCapture(e.pointerId)
      document.body.classList.add('ui-resizing')
      el.classList.add('gr-active')
      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        if (Math.abs(dx) > 2) dragged.current = true
        const next = side === 'end' ? startW + dx : startW - dx
        onResize(id, Math.max(min, Math.min(max, next)))
      }
      const up = () => {
        document.body.classList.remove('ui-resizing')
        el.classList.remove('gr-active')
        el.removeEventListener('pointermove', move)
        el.removeEventListener('pointerup', up)
        el.removeEventListener('pointercancel', up)
      }
      el.addEventListener('pointermove', move)
      el.addEventListener('pointerup', up)
      el.addEventListener('pointercancel', up)
    },
    [id, side, width, onResize]
  )
  return (
    <div
      className={`gr-col-resizer gr-col-resizer-${side}`}
      role="separator"
      aria-orientation="vertical"
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onClick={(e) => (dragged.current ? e.stopPropagation() : passToRow(e))}
      onContextMenu={passToRow}
      onWheel={passToList}
      onDoubleClick={(e) => {
        e.stopPropagation()
        onResize(id, null)
      }}
    />
  )
}

export interface GraphColumnsProps {
  widths: { refs: number; graph: number; author: number; date: number; sha: number }
  /** Right padding matching the body's vertical scrollbar. */
  scrollbar: number
  /** Lanes of the rows in view that the GRAPH column is too narrow to show ("+N" badge). */
  hiddenLanes: number
  /** Widen the GRAPH column so the lanes in view fit (badge click). */
  onFitLanes(): void
  /** The graph's column (measured: its rendered width is the real one). */
  graphCellRef?: Ref<HTMLDivElement>
  onResize(id: ColumnId, width: number | null): void
}

function hiddenLanesTitle(n: number): string {
  return `${n} ${n === 1 ? 'lane' : 'lanes'} hidden — drag to widen, or click to fit`
}

export const GraphColumns = memo(function GraphColumns(props: GraphColumnsProps) {
  const { widths, scrollbar, hiddenLanes, onFitLanes, graphCellRef, onResize } = props
  return (
    <div className="gr-columns" style={{ paddingRight: scrollbar }}>
      <div className="gr-column gr-c-refs">
        <ColResizer id="refs" side="end" width={widths.refs} onResize={onResize} />
      </div>
      <div ref={graphCellRef} className="gr-column gr-c-graph">
        {hiddenLanes > 0 && (
          <button type="button" className="gr-lanes-more" title={hiddenLanesTitle(hiddenLanes)} aria-label={hiddenLanesTitle(hiddenLanes)} onClick={onFitLanes}>
            +{hiddenLanes}
          </button>
        )}
        <ColResizer id="graph" side="end" width={widths.graph} onResize={onResize} />
      </div>
      <div className="gr-column gr-c-msg" />
      <div className="gr-column gr-c-author">
        <ColResizer id="author" side="start" width={widths.author} onResize={onResize} />
      </div>
      <div className="gr-column gr-c-date">
        <ColResizer id="date" side="start" width={widths.date} onResize={onResize} />
      </div>
      <div className="gr-column gr-c-sha">
        <ColResizer id="sha" side="start" width={widths.sha} onResize={onResize} />
      </div>
    </div>
  )
})
