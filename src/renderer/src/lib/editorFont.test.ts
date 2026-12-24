import { expect, it } from 'vitest'
import { fontStack } from './editorFont'

it('puts the chosen font before the bundled one, and never lets its name end the string', () => {
  expect(fontStack(' Fira Code ', 'mono')).toBe('"Fira Code", mono')
  expect(fontStack('  ', 'mono')).toBe('mono')
  expect(fontStack('a", serif; \\', 'mono')).toBe('"a, serif; ", mono')
})
