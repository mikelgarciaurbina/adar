import { undo } from '@codemirror/commands'
import type { EditorState, TransactionSpec } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { saveResolution } from './ConflictView'
import { cacheKeyOf, editorCache, keptState, unsavedConflictEdits } from './editorCache'
import { conflictsIn, createMerge, goBack, reference, taking } from './merge'

const names = { ours: 'main', theirs: 'feature' }
const block = (ours: string[], theirs: string[], base?: string[]) => ['<<<<<<< HEAD', ...ours, ...(base ? ['||||||| base', ...base] : []), '=======', ...theirs, '>>>>>>> feature']
const file = (...lines: string[]) => lines.join('\n')
const two = file('top', ...block(['mine'], ['theirs'], ['old']), 'mid', ...block([], ['added']), 'end', '')
const after = (state: EditorState, spec: TransactionSpec) => state.update(spec).state
const back = (state: EditorState): EditorState => {
  let next = state
  undo({ state, dispatch: (tr) => (next = tr.state) })
  return next
}

describe('conflicts in the text itself', () => {
  it('offers no side of a conflict with two separators, whose markers show in the text', () => {
    const heading = file(...block(['License', '=======', 'MIT ours'], ['License', '=======', 'MIT theirs']), 'end', '')
    expect(conflictsIn(createMerge(heading, names)).count).toBe(0)
    const s = createMerge(two, names)
    const typed = after(s, { changes: { from: s.doc.line(3).to, insert: '\n=======' } })
    expect(conflictsIn(typed).count).toBe(1)
    expect(typed.doc.toString()).toContain('mine\n=======\n||||||| base')
    expect(conflictsIn(back(typed)).count).toBe(2)
  })

  it('forgets the edits of a file that is another one on disk', () => {
    const key = cacheKeyOf('/r', 'a.ts')
    const state = createMerge(two, names)
    editorCache.set(key, { merged: two, state })
    expect(keptState(key, two)).toBe(state)
    expect(keptState(key, 'other')).toBeNull()
    expect(unsavedConflictEdits()).toEqual([])
  })

  it('gives back a line ending in two carriage returns', () => {
    const odd = 'a\r\r\nb\n'
    const s = createMerge(odd, names)
    expect(saveResolution(s.doc.toString(), s.field(reference), { merged: odd }, '\n').content).toBe(odd)
  })

  it('goes back and forth over what was taken, never while it is being saved', () => {
    const s = createMerge(two, names)
    const view = { state: s, dispatch: (tr: { state: EditorState } | TransactionSpec) => void (view.state = 'state' in tr ? (tr as { state: EditorState }).state : after(view.state, tr as TransactionSpec)) }
    view.dispatch(taking(s, new Map([[0, 'ours']])))
    goBack(view as never, false)
    expect(conflictsIn(view.state).count).toBe(2)
    goBack(view as never, true)
    expect(conflictsIn(view.state).count).toBe(1)
    goBack({ state: { readOnly: true }, dispatch: () => expect.unreachable() } as never, false)
  })

  it('takes one side, both or all of them, and undoes it', () => {
    const s = createMerge(two, names)
    expect(conflictsIn(s)).toEqual({ count: 2, current: 0 })
    const one = taking(s, new Map([[0, 'both-ours-first']])).state
    expect(one.doc.toString()).toBe(file('top', 'mine', 'theirs', 'mid', ...block([], ['added']), 'end', ''))
    expect(conflictsIn(one).count).toBe(1)
    expect(conflictsIn(back(one)).count).toBe(2)
    expect(taking(s, new Map([[0, 'theirs'], [1, 'ours']])).state.doc.toString()).toBe('top\ntheirs\nmid\nend\n')
  })

  it('lets both sides be written over, never their hidden markers', () => {
    const s = createMerge(two, names)
    const mine = two.indexOf('mine')
    expect(conflictsIn(after(s, { changes: { from: mine, to: mine + 4, insert: 'mine\nand more' } })).count).toBe(2)
    expect(after(s, { changes: { from: 3, insert: '!' } }).doc.line(1).text).toBe('top!')
    for (const change of [{ from: 3, to: 4 }, { from: mine - 1, to: mine }, { from: mine, to: two.indexOf('theirs') }, { from: 5, insert: 'x' }]) {
      expect(after(s, { changes: change }).doc.toString(), JSON.stringify(change)).toBe(two)
    }
    expect(after(s, { changes: { from: 0, to: two.length, insert: 'mine only\n' } }).doc.toString()).toBe('mine only\n')
  })

  it('gives each line the ending it had on the side it was taken from', () => {
    const merged = 'a\r\n<<<<<<< HEAD\r\nx\r\n=======\r\nx\n>>>>>>> feature\r\nz\r\n'
    const saved = (choice: 'ours' | 'theirs') => {
      const s = taking(createMerge(merged, names), new Map([[0, choice]])).state
      return saveResolution(s.doc.toString(), s.field(reference), { merged }, '\r\n').content
    }
    expect(saved('ours')).toBe('a\r\nx\r\nz\r\n')
    expect(saved('theirs')).toBe('a\r\nx\nz\r\n')
    const again = taking(back(taking(createMerge(merged, names), new Map([[0, 'ours']])).state), new Map([[0, 'theirs']])).state
    expect(saveResolution(again.doc.toString(), again.field(reference), { merged }, '\r\n').content).toBe('a\r\nx\nz\r\n')
  })

  it('keeps a carriage return that ends no line', () => {
    expect(createMerge('a\rb\n', names).doc.toString()).toBe('a\rb\n')
  })
})
