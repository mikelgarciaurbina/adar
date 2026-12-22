import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { placeTip, repeats, tipParts, type Box } from './tip'
import { tipFlow } from './tipFlow'
import './tooltip.css'

const WIDE = 160
const TALL = 48

interface Shown {
  el: HTMLElement
  tip: string
  at: Point | null
  box: Box
}
interface Point {
  x: number
  y: number
}

const isCut = (el: Element): boolean => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible'

function saysMore(el: HTMLElement, tip: string): boolean {
  return el.dataset.tipPerson !== undefined || !repeats(tip, el.textContent ?? '') || isCut(el) || [...el.querySelectorAll('*')].some(isCut)
}

const tipped = (target: EventTarget | null): HTMLElement | null => (target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null)

function find(from: HTMLElement): Pick<Shown, 'el' | 'tip'> | null {
  if (!from.getClientRects().length) return null
  for (let el: HTMLElement | null = from; el; el = tipped(el.parentElement)) {
    const tip = el.dataset.tip?.trim()
    if (tip && saysMore(el, tip)) return { el, tip }
  }
  return null
}

function boxOf(el: HTMLElement, at: Point | null): Box {
  const r = el.getBoundingClientRect()
  const wide = at && r.width > WIDE
  const tall = at && r.height > TALL
  return { left: wide ? at.x : r.left, width: wide ? 0 : r.width, top: tall ? at.y - 4 : r.top, bottom: tall ? at.y + 14 : r.bottom }
}

export type PersonPicture = (who: { name: string; email: string; sha?: string }) => ReactNode

/** Mounted once in each window. `picture` is handed in: the menu bar panel has no use for the stores an Avatar brings. */
export function TooltipHost({ picture }: { picture?: PersonPicture }) {
  const [shown, setShown] = useState<Shown | null>(null)
  const node = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let at: Point | null = null
    let tabbed = false
    let drawn: Shown | null = null
    const flow = tipFlow<HTMLElement>({
      show(from, by, again) {
        const found = find(from)
        if (!found) return false
        const point = again && drawn ? drawn.at : by === 'pointer' ? at : null
        const box = boxOf(found.el, point)
        if (again && drawn && (box.left !== drawn.box.left || box.top !== drawn.box.top)) return false
        if (drawn?.el !== found.el || drawn.tip !== found.tip) setShown((drawn = { ...found, at: point, box }))
        return true
      },
      hide() {
        drawn = null
        setShown(null)
      }
    })

    const gone = new AbortController()
    const on = <K extends keyof WindowEventMap>(type: K, run: (e: WindowEventMap[K]) => unknown) =>
      window.addEventListener(type, run, { capture: true, passive: true, signal: gone.signal })

    // Not pointerover: it also comes when the page moves under a pointer at rest.
    on('pointermove', (e) => {
      if (e.pointerType === 'touch' || (at?.x === e.clientX && at.y === e.clientY)) return
      at = { x: e.clientX, y: e.clientY }
      if (!e.buttons) flow.move(tipped(e.target))
    })
    on('pointerout', (e) => !e.relatedTarget && flow.move(null))
    on('focusin', (e) => tabbed && e.target instanceof HTMLElement && e.target.dataset.tip && flow.focus(e.target))
    on('focusout', flow.unfocus)
    on('keydown', (e) => {
      tabbed = e.key === 'Tab'
      flow.dismiss()
    })
    for (const type of ['pointerdown', 'contextmenu', 'dragstart'] as const)
      on(type, () => {
        tabbed = false
        flow.dismiss()
      })
    on('scroll', (e) => flow.scrolled((el) => e.target instanceof Node && e.target.contains(el)))
    on('resize', flow.dismiss)
    on('blur', (e) => e.target === window && flow.dismiss())
    return () => {
      gone.abort()
      flow.dismiss()
    }
  }, [])

  useLayoutEffect(() => {
    if (!shown || !node.current) return
    const { width, height } = node.current.getBoundingClientRect()
    const { x, y } = placeTip(shown.box, { width, height }, { width: window.innerWidth, height: window.innerHeight })
    node.current.style.transform = `translate(${x}px, ${y}px)`
  }, [shown])

  const el = shown?.el
  useEffect(() => {
    if (!el || el.hasAttribute('aria-describedby')) return
    el.setAttribute('aria-describedby', 'ui-tip')
    return () => el.removeAttribute('aria-describedby')
  }, [el])

  if (!shown) return null
  const { tipPerson: email, tipSha: sha } = shown.el.dataset
  const { text, keys, detail } = email === undefined ? tipParts(shown.tip) : { text: shown.tip, detail: email, keys: undefined }
  return createPortal(
    <div ref={node} id="ui-tip" role="tooltip" className={`ui-tip${email === undefined ? '' : ' ui-tip-person'}`}>
      {email !== undefined && picture?.({ name: text, email, sha })}
      <div>
        <div className="ui-tip-text">
          {text}
          {keys && <span className="ui-tip-keys">{keys}</span>}
        </div>
        {detail && <div className="ui-tip-detail">{detail}</div>}
      </div>
    </div>,
    document.body
  )
}
