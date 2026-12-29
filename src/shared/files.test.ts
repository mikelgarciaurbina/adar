import { describe, expect, it } from 'vitest'
import { sameListing, baseName, checkNewPath, contentOf, draftFileName, draftTitle, hasLoneCarriageReturn, isGitInternal, parsePathArgs, splitPosition } from './files'

describe('files Adar edits', () => {
  it('compares paths, unread folders and truncation without serializing the tree', () => {
    const a = { files: ['a'], ignored: [], repositories: [], folders: [], empty: [], truncated: false }
    expect(sameListing(a, { ...a, files: ['a'] })).toBe(true)
    expect(sameListing(a, { ...a, files: ['b'] })).toBe(false)
    expect(sameListing(a, { ...a, unread: ['src'] })).toBe(false)
    expect(sameListing(a, { ...a, truncated: true })).toBe(false)
  })

  it('never takes Git’s own files for one', () => {
    for (const p of ['.git', '.git/config', '/repo/.git/hooks/pre-commit', 'C:\\repo\\.git\\config', 'a/.GIT/b', 'sub/.git', '/repo/GIT~1/config', '/repo/.git./config', '/repo/.git /x']) {
      expect(isGitInternal(p), p).toBe(true)
    }
    for (const p of ['.gitignore', '.github/workflows/ci.yml', 'src/git/runner.ts', '.gitattributes', 'a.git', 'my.git/config', '.gitmodules', '..', '']) {
      expect(isGitInternal(p), p).toBe(false)
    }
  })

  it('reads the content of a version, whenever the file was looked at', () => {
    expect(contentOf('abc.12.1700000000000')).toBe('abc')
    expect(contentOf('abc')).toBe('abc')
    expect(contentOf(null)).toBe('')
    expect(contentOf(undefined)).toBe('')
  })

  it('finds the line endings an editor would not keep', () => {
    expect(hasLoneCarriageReturn('a\r\nb\r\n')).toBe(false)
    expect(hasLoneCarriageReturn('a\nb')).toBe(false)
    expect(hasLoneCarriageReturn('a\rb')).toBe(true)
    expect(hasLoneCarriageReturn('a\r\nb\r')).toBe(true)
  })

  it('names a file by the end of its path', () => {
    expect(baseName('/a/b/c.ts')).toBe('c.ts')
    expect(baseName('C:\\a\\b.txt')).toBe('b.txt')
    expect(baseName('.env')).toBe('.env')
    expect(baseName('/a/b/')).toBe('b')
  })

  it('splits a path from the line and column a program writes after it', () => {
    expect(splitPosition('src/a.ts:12:3')).toEqual({ path: 'src/a.ts', line: 12, column: 3 })
    expect(splitPosition('src/a.ts:12')).toEqual({ path: 'src/a.ts', line: 12 })
    expect(splitPosition('src/a.ts(12,3)')).toEqual({ path: 'src/a.ts', line: 12, column: 3 })
    expect(splitPosition('src/a.ts(12)')).toEqual({ path: 'src/a.ts', line: 12 })
    expect(splitPosition('src/a.ts')).toEqual({ path: 'src/a.ts' })
    expect(splitPosition('src/a.ts:0')).toEqual({ path: 'src/a.ts:0' })
    expect(splitPosition(':12')).toEqual({ path: ':12' })
    // A Windows drive is no line.
    expect(splitPosition('C:\\a\\b.ts')).toEqual({ path: 'C:\\a\\b.ts' })
    expect(splitPosition('C:\\a\\b.ts:7')).toEqual({ path: 'C:\\a\\b.ts', line: 7 })
  })

  it('takes the full paths a command line starts Adar with', () => {
    expect(parsePathArgs(['/opt/Adar/adar', '--no-sandbox', '/home/me/plan.txt', 'relative.txt', '--open-repo=/x/y.txt', '/home/me/plan.txt', '/home/me/code'])).toEqual(['/home/me/plan.txt', '/home/me/code'])
    expect(parsePathArgs(['C:\\Adar\\Adar.exe', 'C:\\docs\\plan.json', '\\\\server\\share\\a.ts'])).toEqual(['C:\\docs\\plan.json', '\\\\server\\share\\a.ts'])
    expect(parsePathArgs(['adar', 'file:///home/me/my%20plan.md', 'file://server/share/a.md', 'file:///home/me/a.txt'])).toEqual(['/home/me/my plan.md', '/home/me/a.txt'])
    // The program itself is never one, nor is what has a NUL in it.
    expect(parsePathArgs(['/tmp/odd.txt'])).toEqual([])
    expect(parsePathArgs(['adar', '/tmp/a\0b', 'file:///tmp/a%00b'])).toEqual([])
  })
})

describe('a draft', () => {
  it('is named by its first line with something on it', () => {
    expect(draftTitle('Check the rate rounding\n- with Ane')).toBe('Check the rate rounding')
    expect(draftTitle('\n\r\n   \n\t  TODO tomorrow  \nmore')).toBe('TODO tomorrow')
    expect(draftTitle('')).toBe('')
    expect(draftTitle(' \n\n\t')).toBe('')
    expect(draftTitle('old Mac\rsecond')).toBe('old Mac')
  })

  it('has a name that is short and holds nothing that would not show', () => {
    const long = draftTitle('x'.repeat(300))
    expect(long).toHaveLength(80)
    expect(long.endsWith('…')).toBe(true)
    // Control characters and the marks that turn text around are no part of a name.
    expect(draftTitle('a' + String.fromCharCode(7) + 'b' + String.fromCharCode(0x202e) + 'c' + String.fromCharCode(0x1b) + '[31m')).toBe('a b c [31m')
    expect(draftTitle(String.fromCharCode(0x200f, 0x2066))).toBe('')
  })

  it('offers a file name made of its own', () => {
    expect(draftFileName('Check the rate rounding with Ane')).toBe('Check the rate rounding with Ane.txt')
    expect(draftFileName('')).toBe('untitled.txt')
    expect(draftFileName('curl -s localhost:4321/api/rooms?x=1')).toBe('curl -s localhost 4321 api rooms x=1.txt')
    expect(draftFileName('../../etc/passwd')).toBe('etc passwd.txt')
    expect(draftFileName('--force')).toBe('force.txt')
    expect(draftFileName('...')).toBe('untitled.txt')
    expect(draftFileName('notes.')).toBe('notes.txt')
    expect(draftFileName(draftTitle('y'.repeat(300))).length).toBeLessThanOrEqual(64)
  })
})

describe('the name of a new file or folder', () => {
  it('may be a name, or a path of folders to it', () => {
    for (const name of ['todo.md', ' todo.md ', 'notes/todo.md', 'a/b/c/d.ts', '.env.local', 'with space.txt', '~backup', 'archivo-ñ.txt', 'src/lib/', '.gitignore', '.github/workflows/ci.yml']) {
      expect(checkNewPath(name), name).toBeNull()
    }
  })

  it('says why what was typed will not do', () => {
    expect(checkNewPath('')).toBe('Type a name')
    expect(checkNewPath('   ')).toBe('Type a name')
    expect(checkNewPath('a\\b')).toMatch(/with \//)
    expect(checkNewPath('/etc/passwd')).toMatch(/full path/)
    expect(checkNewPath('C:\\x')).not.toBeNull()
    expect(checkNewPath('C:/x')).toMatch(/full path/)
    expect(checkNewPath('~/x')).toMatch(/full path/)
    expect(checkNewPath('..')).toMatch(/\. or \.\./)
    expect(checkNewPath('a/../b')).toMatch(/\. or \.\./)
    expect(checkNewPath('./a')).toMatch(/\. or \.\./)
    expect(checkNewPath('a//b')).toMatch(/no name/)
    expect(checkNewPath('a/ /b')).toMatch(/no name/)
    expect(checkNewPath('a\nb')).toMatch(/control/)
    expect(checkNewPath('tab\there')).toMatch(/control/)
    expect(checkNewPath('.git')).toMatch(/Git/)
    // A name that some file systems would read as .git, with a character that does not show.
    expect(checkNewPath('.g' + String.fromCharCode(0x200c) + 'it/hooks/pre-commit')).toMatch(/do not show/)
    expect(checkNewPath('a' + String.fromCharCode(0x202e) + 'txt.exe')).toMatch(/do not show/)
    expect(checkNewPath('a' + String.fromCharCode(0xfeff) + 'x')).toMatch(/do not show/)
    expect(checkNewPath('.git/hooks/pre-commit')).toMatch(/Git/)
    expect(checkNewPath('sub/.GIT/config')).toMatch(/Git/)
    expect(checkNewPath('x'.repeat(256))).toMatch(/too long/)
    expect(checkNewPath('ñ'.repeat(128))).toMatch(/too long/)
    expect(checkNewPath(Array.from({ length: 33 }, () => 'a').join('/'))).toMatch(/too many/)
  })
})
