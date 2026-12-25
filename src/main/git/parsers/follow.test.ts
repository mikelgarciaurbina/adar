import { describe, expect, it } from 'vitest'
import { parseFollowLog } from './follow'

describe('parseFollowLog', () => {
  it('maps commits to the file path and status, following renames', () => {
    const sha1 = 'a'.repeat(40)
    const sha2 = 'b'.repeat(40)
    const sha3 = 'c'.repeat(40)
    const sha4 = 'd'.repeat(40)
    const out = [
      '\x01' + sha1,
      '',
      'M\tsrc/new name.ts',
      '\x01' + sha2,
      '',
      'R087\tsrc/old.ts\tsrc/new name.ts',
      '\x01' + sha3,
      '',
      'A\tsrc/old.ts',
      '\x01' + sha4,
      ''
    ].join('\n')
    const map = parseFollowLog(out)
    expect(map[sha1]).toEqual({ status: 'modified', path: 'src/new name.ts' })
    expect(map[sha2]).toEqual({ status: 'renamed', oldPath: 'src/old.ts', path: 'src/new name.ts' })
    expect(map[sha3]).toEqual({ status: 'added', path: 'src/old.ts' })
    expect(sha4 in map).toBe(false) // merge commit without name-status
  })

  it('reads a path git quotes', () => {
    const sha = 'a'.repeat(40)
    expect(parseFollowLog(`\x01${sha}\n\nR090\t"a\\tb.ts"\t"say \\"hi\\".ts"\n`)[sha]).toEqual({ status: 'renamed', oldPath: 'a\tb.ts', path: 'say "hi".ts' })
  })
})
