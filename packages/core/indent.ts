// How a file's text is indented, read the same way by the desktop's editor and the phone's.

export interface Indent {
  /** Indented with tabs. */
  tabs: boolean
  /** Spaces of one level; with tabs, how wide a tab is shown. */
  size: number
  mixed?: true
}

/**
 * How a file is indented, read from its first lines: with tabs when more lines start with one than with spaces, else
 * with the step most often found between a line and the next deeper one (2 or 4 as a rule). Two spaces when the file
 * does not say, unless another answer is given for that.
 */
export function detectIndent(text: string, otherwise: Indent = { tabs: false, size: 2 }): Indent {
  let tabs = 0
  let spaces = 0
  const steps = new Map<number, number>()
  let previous = 0
  let line = 0
  for (let at = 0; at < text.length && line < 2000; line++) {
    let end = text.indexOf('\n', at)
    if (end < 0) end = text.length
    let i = at
    while (i < end && text.charCodeAt(i) === 32) i++
    const width = i - at
    const first = i < end ? text.charCodeAt(i) : 0
    if (width === 0 && first === 9) {
      tabs++
      previous = 0
    } else if (first && first !== 13) {
      // A line of text. " * " of a comment block is no indent of its own.
      if (width > 0 && first !== 42) {
        spaces++
        const step = width - previous
        if (step > 1 && step <= 8) steps.set(step, (steps.get(step) ?? 0) + 1)
      }
      if (first !== 42) previous = width
    }
    at = end + 1
  }
  const mixed = tabs && spaces ? { mixed: true as const } : {}
  if (tabs > spaces) return { tabs: true, size: 4, ...mixed }
  let size = 2
  let best = 0
  for (const [step, count] of steps) {
    if (count > best || (count === best && step < size)) {
      size = step
      best = count
    }
  }
  return { ...(best ? { tabs: false, size } : otherwise), ...mixed }
}

/** How a file is indented, or how files of its kind are when it does not say. A Makefile only works with tabs. */
export function indentFor(path: string, text: string): Indent {
  const name = path.slice(path.lastIndexOf('/') + 1)
  if (/^(?:gnu)?makefile(?:\..*)?$|\.(?:mk|mak)$/i.test(name)) return { tabs: true, size: 4 }
  if (/\.go$/i.test(name)) return detectIndent(text, { tabs: true, size: 4 })
  return detectIndent(text, { tabs: false, size: /\.pyi?$/i.test(name) ? 4 : 2 })
}
