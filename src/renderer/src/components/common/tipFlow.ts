export const TIP_WAIT = 400
const STILL_WARM = 300
const CHECK = 200
const LONGEST = 10_000

/** When a tip shows and goes. `show` draws the one of an element and says whether there is anything to show. */
export function tipFlow<T>({ show, hide }: { show(from: T, by: 'pointer' | 'focus', again: boolean): boolean; hide(): void }) {
  let over: T | null = null
  let target: T | null = null
  let by: 'pointer' | 'focus' = 'pointer'
  let open = false
  let closedAt = -Infinity
  let timer: ReturnType<typeof setTimeout> | undefined

  const close = () => {
    clearTimeout(timer)
    if (open) {
      closedAt = Date.now()
      hide()
    }
    open = false
    target = null
  }
  const dismiss = () => {
    close()
    closedAt = -Infinity
  }
  const draw = (from: T, since: number) => {
    if (Date.now() - since >= LONGEST || !show(from, by, open)) return dismiss()
    open = true
    timer = setTimeout(() => draw(from, since), CHECK)
  }
  const start = (el: T, how: typeof by) => {
    close()
    target = el
    by = how
    if (Date.now() - closedAt < STILL_WARM) draw(el, Date.now())
    else timer = setTimeout(() => draw(el, Date.now()), TIP_WAIT)
  }

  return {
    move(el: T | null) {
      if (el === over) return
      over = el
      if (el) start(el, 'pointer')
      else close()
    },
    focus: (el: T) => start(el, 'focus'),
    // The pointer's element stays: what a click dismissed must not come back with the next move.
    unfocus: () => by === 'focus' && close(),
    dismiss,
    scrolled: (holds: (el: T) => boolean) => target && holds(target) && dismiss()
  }
}
