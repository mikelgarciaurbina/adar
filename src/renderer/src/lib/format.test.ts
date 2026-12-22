import { describe, expect, it } from 'vitest'
import { commitDay, summarizeList } from './format'

describe('summarizeList', () => {
  it('joins short lists and counts the rest of long ones', () => {
    expect(summarizeList([])).toBe('')
    expect(summarizeList(['a'])).toBe('a')
    expect(summarizeList(['a', 'b'])).toBe('a and b')
    expect(summarizeList(['a', 'b', 'c'])).toBe('a, b and c')
    expect(summarizeList(['a', 'b', 'c', 'd', 'e'])).toBe('a, b, c and 2 more')
    expect(summarizeList(['a', 'b', 'c'], 2)).toBe('a, b and 1 more')
  })
})

describe('commitDay', () => {
  const now = new Date(2026, 11, 16, 12, 0).getTime()
  const at = (...d: [number, number, number, number?, number?]) => commitDay(new Date(...d).getTime() / 1000, now)

  it('says the day in the words people use, by the calendar and not by hours', () => {
    expect(at(2026, 11, 16, 0, 5)).toMatchObject({ group: 0, word: 'Today' })
    expect(at(2026, 11, 15, 23, 59)).toMatchObject({ group: 1, word: 'Yesterday' })
    expect(at(2026, 11, 14, 17, 10)).toMatchObject({ group: 2, word: '', text: expect.stringMatching(/^Mon (17:10|5:10 PM)$/) })
    expect(at(2026, 11, 9)).toEqual({ group: 3, word: '', text: '9 Dec' })
    expect(at(2025, 2, 12)).toEqual({ group: 4, word: '', text: '12 Mar 2025' })
  })

  it('survives a date no calendar has', () => {
    expect(commitDay(9_999_999_999_999, now).text).toBe('no valid date')
  })

  it('does not call a commit from a clock that runs ahead today', () => {
    expect(at(2027, 0, 2)).toEqual({ group: 0, word: '', text: '2 Jan 2027' })
  })
})
