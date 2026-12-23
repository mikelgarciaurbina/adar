import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import { stripPlace, type StripItem, type StripPlace } from '@renderer/lib/stripPlace'

const STARTS_AT = 5
const SLIDE_MS = 160
const EDGE = 36
const EDGE_STEP = 9

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const itemsIn = (el: Element) => [...el.querySelectorAll<HTMLElement>('[data-strip]')]
const idOf = (el: HTMLElement) => el.dataset.strip!

/** Never by getBoundingClientRect: it moves with the transforms and slides under way. */
function leftIn(el: HTMLElement, strip: HTMLElement): number {
  let x = 0
  for (let e: HTMLElement | null = el; e && e !== strip; e = e.offsetParent as HTMLElement | null) x += e.offsetLeft
  return x
}

function layout(strip: HTMLElement): StripItem[] {
  const item = (el: HTMLElement): StripItem => ({ id: idOf(el), left: leftIn(el, strip), width: el.offsetWidth })
  return itemsIn(strip)
    .filter((el) => !el.parentElement?.closest('[data-strip]'))
    .map((el) => (el.dataset.stripGroup !== undefined ? { ...item(el), tabs: itemsIn(el).map(item) } : item(el)))
}

function swallowClick(): void {
  const swallow = (c: MouseEvent) => (c.preventDefault(), c.stopPropagation())
  window.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', swallow, true), 0)
}

interface Drag {
  id: string
  x: number
  grab: number
  room: number
  end: () => void
}

/** What moves are the strip's `[data-strip="id"]` elements; it must be their offsetParent and be drawn with the dragged one where `over` says. */
export function useStripDrag(strip: RefObject<HTMLElement | null>, onDrop: (id: string, place: StripPlace) => void) {
  const [over, setOver] = useState<{ id: string; place: StripPlace | null } | null>(null)
  const drag = useRef<Drag | null>(null)
  const lefts = useRef(new Map<string, number>())
  const settling = useRef<{ id: string; from: number } | null>(null)
  const drop = useRef(onDrop)
  drop.current = onDrop
  const place = useRef<StripPlace | null>(null)

  const elementOf = (id: string) => (strip.current ? itemsIn(strip.current).find((el) => idOf(el) === id) : undefined)

  const wanted = (d: Drag, box: HTMLElement, el: HTMLElement) => Math.max(0, Math.min(d.x - box.getBoundingClientRect().left + box.scrollLeft - d.grab, d.room - el.offsetWidth))

  const follow = () => {
    const d = drag.current
    const box = strip.current
    const el = d && elementOf(d.id)
    if (d && box && el) el.style.transform = `translateX(${wanted(d, box, el) - leftIn(el, box)}px)`
  }

  const look = () => {
    const d = drag.current
    const box = strip.current
    const el = d && elementOf(d.id)
    if (!d || !box || !el) return
    const left = wanted(d, box, el)
    const next = stripPlace(layout(box), d.id, d.x - box.getBoundingClientRect().left + box.scrollLeft, left, el.offsetWidth)
    const was = place.current
    if (!was || was.group !== next.group || was.before !== next.before) {
      place.current = next
      setOver({ id: d.id, place: next })
    }
    follow()
  }

  useLayoutEffect(() => {
    const box = strip.current
    if (!box) return
    const before = lefts.current
    const now = new Map(itemsIn(box).map((el) => [idOf(el), leftIn(el, box)]))
    lefts.current = now
    const settle = settling.current
    settling.current = null
    if ((drag.current && over) || settle) {
      const moved = drag.current?.id ?? settle!.id
      const slide = (el: HTMLElement, from: number) => from && !calm() && el.animate([{ transform: `translateX(${from}px)` }, { transform: 'none' }], { duration: SLIDE_MS, easing: 'ease-out' })
      const shift = (id: string | undefined) => (id !== undefined && before.has(id) && now.has(id) ? before.get(id)! - now.get(id)! : 0)
      for (const el of itemsIn(box)) {
        const id = idOf(el)
        const group = el.parentElement?.closest<HTMLElement>('[data-strip]')
        if (group && idOf(group) === moved) continue
        if (id !== moved) slide(el, shift(id) - shift(group ? idOf(group) : undefined))
        else if (settle) slide(el, settle.from - now.get(id)! - shift(group ? idOf(group) : undefined))
      }
    }
    follow()
  })

  useEffect(() => () => drag.current?.end(), [])

  const finish = (keep: boolean) => {
    const d = drag.current
    if (!d) return
    const box = strip.current
    const el = elementOf(d.id)
    const at = place.current
    drag.current = null
    place.current = null
    d.end()
    if (el && box) {
      settling.current = { id: d.id, from: wanted(d, box, el) }
      el.style.transform = ''
    }
    setOver(null)
    if (keep && at) drop.current(d.id, at)
  }

  const onPointerDown = (e: ReactPointerEvent) => {
    const box = strip.current
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-strip]')
    if (e.button !== 0 || !box || !el || drag.current) return
    const from = e.clientX
    const id = idOf(el)
    const grab = from - box.getBoundingClientRect().left + box.scrollLeft - leftIn(el, box)
    let frame = 0
    const scroll = () => {
      const d = drag.current
      if (!d) return
      const r = box.getBoundingClientRect()
      const step = d.x < r.left + EDGE ? -EDGE_STEP : d.x > r.right - EDGE ? EDGE_STEP : 0
      const was = box.scrollLeft
      if (step) box.scrollLeft += step
      if (box.scrollLeft !== was) look()
      frame = requestAnimationFrame(scroll)
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      if (!drag.current) {
        if (Math.abs(ev.clientX - from) < STARTS_AT) return
        drag.current = { id, x: ev.clientX, grab, room: Math.max(box.scrollWidth, box.clientWidth), end: stop }
        setOver({ id, place: null })
        frame = requestAnimationFrame(scroll)
      }
      drag.current.x = ev.clientX
      look()
    }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      if (!drag.current) return stop()
      swallowClick()
      finish(true)
    }
    const cancel = () => (drag.current ? finish(false) : stop())
    const key = (k: KeyboardEvent) => {
      if (k.key !== 'Escape' || !drag.current) return
      k.preventDefault()
      k.stopImmediatePropagation()
      finish(false)
      window.addEventListener('pointerup', swallowClick, { once: true })
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', key, true)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', key, true)
  }

  return { over, onPointerDown }
}
