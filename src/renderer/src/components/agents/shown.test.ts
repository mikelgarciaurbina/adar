import { expect, it } from 'vitest'
import { changesSince } from './shown'

it('tells a card shown for the first time, a new file and one written again', () => {
  const was = new Map([['a', 1], ['b', 2], ['gone', 3]])
  expect(changesSince(undefined, was)).toEqual({ first: true, added: ['a', 'b', 'gone'], touched: [] })
  expect(changesSince(was, new Map([['new', 9], ['a', 5], ['b', 2]]))).toEqual({ first: false, added: ['new'], touched: ['a'] })
})
