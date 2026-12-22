import { expect, it } from 'vitest'
import type { FileDiff } from '@shared/types'
import { lineUnder } from './DiffRenderer'

const lines = [
  { type: 'del', oldLine: 4, newLine: null, content: 'a' },
  { type: 'add', oldLine: null, newLine: 4, content: 'b' }
]
const diff = { hunks: [{ lines }] } as unknown as FileDiff
const cell = (row: number, right = false) => {
  const it = { querySelector: () => ({ dataset: { row: String(row) } }), previousElementSibling: right ? { classList: { contains: () => true } } : null }
  return { closest: () => it } as unknown as Element
}

it('finds the line of a row, and in two columns the one of its side', () => {
  const rows = [
    { kind: 'hunk', hunkIndex: 0 },
    { kind: 'line', hunkIndex: 0, lineIndex: 1 },
    { kind: 'split', hunkIndex: 0, left: 0, right: 1 },
    { kind: 'split', hunkIndex: 0, left: 0, right: null }
  ] as unknown as Parameters<typeof lineUnder>[2]
  expect([cell(0), cell(1), cell(2), cell(2, true), cell(3, true)].map((el) => lineUnder(el, diff, rows)?.content)).toEqual([undefined, 'b', 'a', 'b', undefined])
  expect(lineUnder({ closest: () => null } as unknown as Element, diff, rows)).toBeNull()
})
