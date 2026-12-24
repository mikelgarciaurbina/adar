import { invertedEffects, redo, undo } from '@codemirror/commands'
import { EditorState, Facet, RangeSetBuilder, StateEffect, StateField, Text, type ChangeSpec, type Extension, type Transaction } from '@codemirror/state'
import { Decoration, EditorView, lineNumbers, WidgetType, type DecorationSet } from '@codemirror/view'
import { createState, languageOf, mount, remeasure, setLanguage, setReadOnly, unmount } from '@renderer/components/editor/cm'
import { detectIndent } from '@renderer/components/editor/model'
import { basename } from '@renderer/lib/format'
import { buildOutput, conflictBlocks, parseConflicts, type ChunkChoice, type ConflictBlock } from './conflictParser'

export interface Labels {
  ours: string
  theirs: string
}

const labels = Facet.define<Labels, Labels>({ combine: (all) => all[0] ?? { ours: 'Current', theirs: 'Incoming' } })
const setCurrent = StateEffect.define<number>()
/** The file as it was loaded with the same sides taken: its lines say which line ending each one had. */
const setReference = StateEffect.define<string>()

export const reference = StateField.define<string>({
  create: () => '',
  update: (text, tr) => tr.effects.reduce((cur, e) => (e.is(setReference) ? e.value : cur), text)
})

class Choices extends WidgetType {
  constructor(
    readonly index: number,
    readonly names: Labels,
    readonly current: boolean
  ) {
    super()
  }
  override eq(other: Choices): boolean {
    return other.index === this.index && other.current === this.current && other.names.ours === this.names.ours && other.names.theirs === this.names.theirs
  }
  override toDOM(view: EditorView): HTMLElement {
    const row = document.createElement('div')
    row.className = `cf-choices${this.current ? ' cf-choices-current' : ''}`
    row.dataset.conflict = String(this.index)
    const button = (text: string, choice: ChunkChoice): void => {
      const b = row.appendChild(document.createElement('button'))
      b.type = 'button'
      b.className = 'ui-btn ui-btn-sm'
      b.textContent = text
      b.onmousedown = (e) => e.preventDefault()
      b.onclick = () => take(view, this.index, choice)
    }
    button(`Use ${this.names.ours}`, 'ours')
    button(`Use ${this.names.theirs}`, 'theirs')
    button('Use both', 'both-ours-first')
    return row
  }
}

class Divider extends WidgetType {
  constructor(readonly text: string) {
    super()
  }
  override eq(other: Divider): boolean {
    return other.text === this.text
  }
  override toDOM(): HTMLElement {
    const row = document.createElement('div')
    row.className = this.text ? 'cf-divider cf-divider-empty' : 'cf-divider'
    row.textContent = this.text
    return row
  }
}

interface Shown {
  blocks: ConflictBlock[]
  current: number
  marks: DecorationSet
  hidden: DecorationSet
}

function show(state: EditorState, current: number): Shown {
  const { doc } = state
  const names = state.facet(labels)
  const blocks = conflictBlocks(parseConflicts(doc.toString()))
  const at = Math.max(0, Math.min(blocks.length - 1, current))
  const marks = new RangeSetBuilder<Decoration>()
  const hidden = new RangeSetBuilder<Decoration>()
  const hide = (from: number, to: number, widget: WidgetType): void => {
    const d = Decoration.replace({ widget, block: true })
    marks.add(doc.line(from + 1).from, doc.line(to + 1).to, d)
    hidden.add(doc.line(from + 1).from, doc.line(to + 1).to, d)
  }
  const tint = (from: number, to: number, side: 'ours' | 'theirs'): void => {
    for (let n = from; n < to; n++) {
      const first = n === from
      const pos = doc.line(n + 1).from
      marks.add(pos, pos, Decoration.line({ class: `cf-side cf-side-${side}`, attributes: first ? { 'data-branch': names[side] } : {} }))
    }
  }
  blocks.forEach((b, i) => {
    hide(b.start, b.start, new Choices(i, names, i === at))
    tint(b.start + 1, b.oursEnd, 'ours')
    const none = [b.oursEnd === b.start + 1 && names.ours, b.end === b.middle + 1 && names.theirs].filter(Boolean)
    hide(b.oursEnd, b.middle, new Divider(none.length ? `${none.join(' and ')} ${none.length > 1 ? 'have' : 'has'} no lines here` : ''))
    tint(b.middle + 1, b.end, 'theirs')
    hide(b.end, b.end, new Divider(''))
  })
  return { blocks, current: at, marks: marks.finish(), hidden: hidden.finish() }
}

const shown = StateField.define<Shown>({
  create: (state) => show(state, 0),
  update(value, tr) {
    let current = value.current
    for (const e of tr.effects) if (e.is(setCurrent)) current = e.value
    if (tr.docChanged) return show(tr.state, current)
    if (tr.selection) {
      const line = tr.state.doc.lineAt(tr.state.selection.main.head).number - 1
      const inside = value.blocks.findIndex((b) => line >= b.start && line <= b.end)
      if (inside >= 0) current = inside
    }
    return current === value.current ? value : show(tr.state, current)
  },
  provide: (f) => [EditorView.decorations.from(f, (s) => s.marks), EditorView.atomicRanges.of((view) => view.state.field(f).hidden)]
})

const markersOf = (b: ConflictBlock): Array<[number, number]> => [
  [b.start, b.start],
  [b.oursEnd, b.middle],
  [b.end, b.end]
]

/** The markers are not on screen: only taking a side, or deleting the whole conflict, may touch them. */
function keepsMarkers(tr: Transaction): boolean {
  const { doc } = tr.startState
  return tr.startState.field(shown).blocks.every((b) => {
    const from = doc.line(b.start + 1).from
    const to = doc.line(b.end + 1).to
    let whole = false
    tr.changes.iterChangedRanges((a, z) => {
      if (a <= from && z >= to) whole = true
    })
    if (whole) return true
    return markersOf(b).every(([first, last]) => {
      const a = doc.line(first + 1).from
      const z = doc.line(last + 1).to
      const start = tr.changes.mapPos(a, 1)
      const end = tr.changes.mapPos(z, -1)
      return end > start && tr.newDoc.lineAt(start).from === start && tr.newDoc.lineAt(end).to === end && tr.newDoc.sliceString(start, end) === doc.sliceString(a, z)
    })
  })
}

const numbers = lineNumbers({
  formatNumber(n, state) {
    let before = 0
    for (const b of state.field(shown, false)?.blocks ?? []) for (const [first, last] of markersOf(b)) before += Math.max(0, Math.min(last + 1, n - 1) - first)
    return String(n - before)
  }
})

export function createMerge(text: string, names: Labels): EditorState {
  // Only a file that holds a "\r" of its own (not of a line ending) keeps it: CodeMirror would make it a line.
  const own: Extension = /\r(?!\n)/.test(text) ? EditorState.lineSeparator.of('\n') : []
  const state = createState(text.replace(/\r\n/g, '\n'), {
    indent: detectIndent(text),
    readOnly: false,
    wrap: false,
    extra: [
      own,
      labels.of(names),
      reference.init(() => text),
      invertedEffects.of((tr) => (tr.effects.some((e) => e.is(setReference)) ? [setReference.of(tr.startState.field(reference))] : [])),
      shown,
      numbers,
      EditorState.transactionFilter.of((tr) => (!tr.docChanged || keepsMarkers(tr) ? tr : []))
    ]
  })
  return state
}

export const conflictsIn = (state: EditorState): { count: number; current: number } => {
  const { blocks, current } = state.field(shown)
  return { count: blocks.length, current }
}

export function taking(state: EditorState, picks: ReadonlyMap<number, ChunkChoice>): Transaction {
  const { doc } = state
  const { blocks } = state.field(shown)
  const segments = parseConflicts(doc.toString()).filter((s) => s.type === 'conflict')
  const changes: ChangeSpec[] = [...picks].flatMap(([i, choice]) => {
    const b = blocks[i]
    if (!b) return []
    const from = doc.line(b.start + 1).from
    const to = Math.min(doc.length, doc.line(b.end + 1).to + 1)
    return [{ from, to, insert: Text.of(buildOutput([{ ...segments[i], index: 0 }], [choice]).split('\n')) }]
  })
  const known = parseConflicts(state.field(reference))
  const same = known.filter((s) => s.type === 'conflict').length === blocks.length
  return state.update({
    changes,
    effects: same ? setReference.of(buildOutput(known, blocks.map((_, i) => picks.get(i)))) : [],
    filter: false,
    userEvent: 'input.take'
  })
}

function reveal(view: EditorView, index: number): void {
  const { blocks } = view.state.field(shown)
  const block = blocks[index]
  if (!block) return
  view.dispatch({ effects: [setCurrent.of(index), EditorView.scrollIntoView(view.state.doc.line(block.start + 1).from, { y: 'center' })] })
}

export function step(view: EditorView, by: 1 | 0 | -1): void {
  const { count, current } = conflictsIn(view.state)
  if (count) reveal(view, Math.max(0, Math.min(count - 1, current + by)))
}

export function take(view: EditorView, index: number, choice: ChunkChoice): void {
  if (view.state.readOnly) return
  view.dispatch(taking(view.state, new Map([[index, choice]])))
  const { count } = conflictsIn(view.state)
  if (count) reveal(view, index % count)
  // The button pressed went with its conflict, and the keyboard with it.
  if (document.activeElement === document.body) view.dom.closest<HTMLElement>('.cf-editor')?.focus({ preventScroll: true })
}

export function goBack(view: EditorView, again: boolean): void {
  if (!view.state.readOnly) (again ? redo : undo)(view)
}

export function takeAll(view: EditorView, choice: ChunkChoice): void {
  if (view.state.readOnly) return
  const { count } = conflictsIn(view.state)
  view.dispatch(taking(view.state, new Map(Array.from({ length: count }, (_, i) => [i, choice]))))
}

export async function colour(view: EditorView, path: string, live: () => boolean): Promise<void> {
  const support = await languageOf(basename(path))
  if (support && live()) setLanguage(view, support)
}

export { mount, remeasure, setReadOnly, unmount }
