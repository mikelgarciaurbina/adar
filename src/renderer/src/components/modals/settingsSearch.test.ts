import { describe, expect, it } from 'vitest'
import { markWords, matchesWords, wordsOf } from './settingsSearch'

describe('searching the settings', () => {
  it('finds a row with every word, in its name, its text or its group', () => {
    expect(matchesWords(wordsOf('font SIZE'), 'Font size', 'Appearance')).toBe(true)
    expect(matchesWords(wordsOf('font appearance'), 'Font size', 'Appearance')).toBe(true)
    expect(matchesWords(wordsOf('font colour'), 'Font size', 'Appearance')).toBe(false)
  })

  it('marks the words where they are, together when they touch', () => {
    expect(markWords('Font size', ['font'])).toEqual([
      { text: 'Font', match: true },
      { text: ' size', match: false }
    ])
    expect(markWords('Auto-fetch', ['fe', 'etch'])).toEqual([
      { text: 'Auto-', match: false },
      { text: 'fetch', match: true }
    ])
    expect(markWords('Café size', ['size']).map((p) => p.text).join('')).toBe('Café size')
  })
})
