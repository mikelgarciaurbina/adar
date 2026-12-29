// The files Adar edits itself: a repository's files listed, one read for the editor, its text written back, a file
// or a folder made in the repository, and the drafts Adar keeps outside every repository.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { MAX_EDIT_BYTES, MAX_IMAGE_BYTES, contentOf } from '@shared/files'
import { createDraft, createFile, createFileOps, createFolder, deleteDraft, draftsFolder, listDrafts, listFiles, listFolder, pathKind, readImageFile, readTextFile, saveTextFile } from './files'
import { cleanupTmp, commitFile, expectCode, fakePlatform, git, initRepo, isolateGitConfig, testContext, tmpDir, write } from './git/write/__tests__/helpers'
import { createGitContext } from './git/context'

beforeAll(isolateGitConfig)
afterAll(cleanupTmp)

const windows = process.platform === 'win32'
const read = (file: string) => fs.readFileSync(file)

function project(): string {
  const dir = initRepo()
  commitFile(dir, 'README.md', '# Hello\n', 'readme')
  commitFile(dir, 'src/main.ts', 'export const a = 1\n', 'main')
  commitFile(dir, 'src/gone.ts', 'gone\n', 'gone')
  commitFile(dir, '.gitignore', '.env\nnode_modules/\n*.log\n', 'ignore')
  fs.rmSync(path.join(dir, 'src/gone.ts'))
  write(dir, 'src/new.ts', 'new\n')
  write(dir, '.env', 'TOKEN=abc\n')
  write(dir, 'debug.log', 'log\n')
  write(dir, 'node_modules/pkg/index.js', 'module.exports = 1\n')
  write(dir, 'node_modules/pkg/.git/config', '[core]\n')
  // Another repository inside, which git does not track.
  write(dir, 'vendor/lib/a.txt', 'a\n')
  git(path.join(dir, 'vendor/lib'), ['init', '-q', '--template=', '-b', 'main'])
  return dir
}

describe('the files of a repository', () => {
  it('are what git tracks and is there, what it does not know, and what it ignores', async () => {
    const dir = project()
    const list = await listFiles(testContext(), dir)
    expect([...list.files].sort()).toEqual(['.gitignore', 'README.md', 'src/main.ts', 'src/new.ts'])
    expect([...list.ignored].sort()).toEqual(['.env', 'debug.log'])
    expect(list.folders).toEqual(['node_modules'])
    expect(list.repositories).toEqual(['vendor/lib'])
    expect(list.truncated).toBe(false)
  })

  it('lists a file in conflict once', async () => {
    const dir = initRepo()
    commitFile(dir, 'a.txt', 'base\n', 'base')
    git(dir, ['checkout', '-q', '-b', 'other'])
    commitFile(dir, 'a.txt', 'theirs\n', 'theirs')
    git(dir, ['checkout', '-q', 'main'])
    commitFile(dir, 'a.txt', 'ours\n', 'ours')
    expect(() => git(dir, ['merge', 'other'])).toThrow()
    expect((await listFiles(testContext(), dir)).files).toEqual(['a.txt'])
  })

  it('is refused for what is not a repository', async () => {
    await expectCode(listFiles(testContext(), tmpDir()), 'NOT_A_REPO')
  })

  it('lists a folder whose content is all ignored by what it holds, and names alone only the folders git does not look into', async () => {
    const dir = project()
    // Git calls such a folder ignored too, and then names what is inside it: "gen/" and "gen/schemas/".
    commitFile(dir, 'desktop/.gitignore', '/gen/schemas\n/out/a/b\n', 'more to ignore')
    write(dir, 'desktop/gen/schemas/acl.json', '{}\n')
    write(dir, 'desktop/out/a/b/c.txt', 'c\n')
    write(dir, 'logs/today/app.log', 'log\n')
    write(dir, 'tools/node_modules/pkg/index.js', 'module.exports = 1\n')
    write(dir, 'tools/run.sh', 'true\n')
    const list = await listFiles(testContext(), dir)
    expect([...list.folders].sort()).toEqual(['desktop/gen/schemas', 'desktop/out/a/b', 'node_modules', 'tools/node_modules'])
    expect([...list.ignored].sort()).toEqual(['.env', 'debug.log', 'logs/today/app.log'])
    expect(list.files).toEqual(expect.arrayContaining(['desktop/.gitignore', 'tools/run.sh']))
    // Nothing is named inside a folder that is named alone.
    const alone = [...list.folders, ...list.repositories]
    const named = [...list.files, ...list.ignored, ...list.folders, ...list.repositories, ...list.empty]
    expect(named.filter((p) => alone.some((f) => p.startsWith(`${f}/`)))).toEqual([])
  })

  it('reads an ignored folder only when asked, by name and without Git’s own files', async () => {
    const dir = project()
    const ctx = testContext()
    expect(await listFolder(ctx, dir, 'node_modules')).toEqual([{ name: 'pkg', kind: 'folder' }])
    expect((await listFolder(ctx, dir, 'node_modules/pkg')).map((e) => e.name)).toEqual(['index.js'])
    await expectCode(listFolder(ctx, dir, '../outside'), 'INVALID_ARGUMENT')
    await expectCode(listFolder(ctx, dir, '.git'), 'INVALID_ARGUMENT')
    await expectCode(listFolder(ctx, dir, 'node_modules/pkg/.git'), 'INVALID_ARGUMENT')
    await expectCode(listFolder(ctx, dir, 'nowhere'), 'NOT_FOUND')
    await expectCode(listFolder(ctx, dir, 'README.md'), 'INVALID_ARGUMENT')
  })

  it.skipIf(windows)('does not look into a folder that is a link', async () => {
    const dir = project()
    const outside = tmpDir()
    write(outside, 'secret.txt', 'secret\n')
    fs.symlinkSync(outside, path.join(dir, 'link'))
    await expectCode(listFolder(testContext(), dir, 'link'), 'INVALID_ARGUMENT')
  })
})

describe('a file to edit', () => {
  it('is read as text with its version, and not again while it is the same', async () => {
    const dir = project()
    const file = path.join(dir, 'src/main.ts')
    const text = await readTextFile(file, { root: dir })
    expect(text).toMatchObject({ path: file, real: file, text: 'export const a = 1\n', size: 19, bom: false })
    expect(await readTextFile(file, { root: dir, unless: text!.version })).toBeNull()
    // Another size: read again, with another version.
    fs.writeFileSync(file, 'export const a = 22\n')
    const again = await readTextFile(file, { root: dir, unless: text!.version })
    expect(again?.text).toBe('export const a = 22\n')
    expect(contentOf(again!.version)).not.toBe(contentOf(text!.version))
  })

  it('names the same content the same whenever it is read', async () => {
    const dir = project()
    const file = path.join(dir, 'README.md')
    const first = await readTextFile(file)
    fs.utimesSync(file, new Date(2020, 1, 1), new Date(2020, 1, 1))
    const second = await readTextFile(file, { unless: first!.version })
    expect(second?.version).not.toBe(first!.version)
    expect(contentOf(second!.version)).toBe(contentOf(first!.version))
  })

  it('keeps a byte order mark apart from the text', async () => {
    const dir = project()
    write(dir, 'bom.txt', '﻿hello\n')
    expect(await readTextFile(path.join(dir, 'bom.txt'))).toMatchObject({ text: 'hello\n', bom: true })
  })

  it('may be anywhere when no repository is given, and must be inside the one that is', async () => {
    const dir = project()
    const outside = tmpDir()
    write(outside, 'notes.txt', 'notes\n')
    expect((await readTextFile(path.join(outside, 'notes.txt')))?.text).toBe('notes\n')
    await expectCode(readTextFile(path.join(outside, 'notes.txt'), { root: dir }), 'INVALID_ARGUMENT')
    await expectCode(readTextFile(path.join(dir, '..', path.basename(outside), 'notes.txt'), { root: dir }), 'INVALID_ARGUMENT')
    await expectCode(readTextFile(dir, { root: dir }), 'INVALID_ARGUMENT')
  })

  it('is refused when it is not text Adar can write back', async () => {
    const dir = project()
    fs.writeFileSync(path.join(dir, 'image.bin'), Buffer.from([1, 2, 0, 3]))
    fs.writeFileSync(path.join(dir, 'latin1.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]))
    fs.writeFileSync(path.join(dir, 'huge.txt'), '')
    fs.truncateSync(path.join(dir, 'huge.txt'), MAX_EDIT_BYTES + 1)
    expect((await expectCode(readTextFile(path.join(dir, 'image.bin')), 'INVALID_ARGUMENT')).message).toMatch(/not a text file/)
    expect((await expectCode(readTextFile(path.join(dir, 'latin1.txt')), 'INVALID_ARGUMENT')).message).toMatch(/not UTF-8/)
    expect((await expectCode(readTextFile(path.join(dir, 'huge.txt')), 'INVALID_ARGUMENT')).message).toMatch(/too large/)
    expect((await expectCode(readTextFile(path.join(dir, 'src')), 'INVALID_ARGUMENT')).message).toMatch(/is a folder/)
    await expectCode(readTextFile(path.join(dir, 'nowhere.txt')), 'NOT_FOUND')
    await expectCode(readTextFile(path.join(dir, 'no/such/folder.txt')), 'NOT_FOUND')
    await expectCode(readTextFile('relative.txt'), 'INVALID_ARGUMENT')
    await expectCode(readTextFile(path.join(dir, 'a\0b')), 'INVALID_ARGUMENT')
  })

  it('is never one of Git’s own files', async () => {
    const dir = project()
    for (const p of ['.git/config', '.git/hooks/pre-commit', '.GIT/config', 'node_modules/pkg/.git/config']) {
      expect((await expectCode(readTextFile(path.join(dir, p)), 'INVALID_ARGUMENT')).message).toMatch(/Git's own files/)
      await expectCode(saveTextFile(path.join(dir, p), { text: '#!/bin/sh\n', expected: null }), 'INVALID_ARGUMENT')
    }
    expect(fs.existsSync(path.join(dir, '.git/hooks/pre-commit'))).toBe(false)
    // A file that only looks like them is a file like any other.
    write(dir, '.gitignore', 'x\n')
    expect((await readTextFile(path.join(dir, '.gitignore')))?.text).toBe('x\n')
  })

  it.skipIf(windows)('is never read or written through a link, which names where it leads', async () => {
    const dir = project()
    const outside = tmpDir()
    write(outside, 'secret.txt', 'secret\n')
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(dir, 'trap.txt'))
    fs.symlinkSync(path.join(dir, 'README.md'), path.join(dir, 'inside.md'))
    for (const name of ['trap.txt', 'inside.md']) {
      const err = await expectCode(readTextFile(path.join(dir, name)), 'INVALID_ARGUMENT')
      expect(err.message).toMatch(/is a link to /)
      await expectCode(saveTextFile(path.join(dir, name), { text: 'x\n', expected: null }), 'INVALID_ARGUMENT')
    }
    expect(read(path.join(outside, 'secret.txt')).toString()).toBe('secret\n')
    expect(read(path.join(dir, 'README.md')).toString()).toBe('# Hello\n')
  })

  it.skipIf(windows)('follows the links among its folders, but not out of its repository', async () => {
    const dir = project()
    const outside = tmpDir()
    write(outside, 'notes.txt', 'notes\n')
    // A folder of the repository that is a link to one outside it.
    fs.symlinkSync(outside, path.join(dir, 'elsewhere'))
    const viaLink = path.join(dir, 'elsewhere', 'notes.txt')
    await expectCode(readTextFile(viaLink, { root: dir }), 'INVALID_ARGUMENT')
    await expectCode(saveTextFile(viaLink, { text: 'x\n', expected: null, root: dir }), 'INVALID_ARGUMENT')
    // Asked for by its own path, with no repository: the real file is what is edited.
    expect(await readTextFile(viaLink)).toMatchObject({ path: viaLink, real: path.join(outside, 'notes.txt'), text: 'notes\n' })
    expect(read(path.join(outside, 'notes.txt')).toString()).toBe('notes\n')
    // A repository reached through a link is still that repository.
    const parent = tmpDir()
    fs.symlinkSync(dir, path.join(parent, 'repo'))
    const through = path.join(parent, 'repo')
    expect(await readTextFile(path.join(through, 'README.md'), { root: through })).toMatchObject({ real: path.join(dir, 'README.md') })
  })
})

describe('saving a file', () => {
  it('writes the text in place and gives the new version', async () => {
    const dir = project()
    const file = path.join(dir, 'src/main.ts')
    if (!windows) fs.chmodSync(file, 0o755)
    const opened = await readTextFile(file, { root: dir })
    const saved = await saveTextFile(file, { text: 'export const a = 2\r\n', expected: opened!.version, root: dir })
    expect(read(file).toString()).toBe('export const a = 2\r\n')
    expect(saved.size).toBe(20)
    expect(saved.version).toBe((await readTextFile(file))!.version)
    if (!windows) expect(fs.statSync(file).mode & 0o777).toBe(0o755)
    // The next save starts from what the last one wrote.
    await saveTextFile(file, { text: 'export const a = 3\n', expected: saved.version, root: dir })
    expect(read(file).toString()).toBe('export const a = 3\n')
  })

  it('writes a byte order mark only when the text starts with one', async () => {
    const dir = project()
    const file = path.join(dir, 'bom.txt')
    write(dir, 'bom.txt', '﻿hello\n')
    const opened = await readTextFile(file)
    await saveTextFile(file, { text: '﻿bye\n', expected: opened!.version })
    expect([...read(file).subarray(0, 4)]).toEqual([0xef, 0xbb, 0xbf, 0x62])
  })

  it('is refused when the file changed since it was opened, until the version that is there is named', async () => {
    const dir = project()
    const file = path.join(dir, 'README.md')
    const opened = await readTextFile(file, { root: dir })
    fs.writeFileSync(file, '# Written by an agent\n')
    const err = await expectCode(saveTextFile(file, { text: '# Mine\n', expected: opened!.version, root: dir }), 'CONFLICT')
    expect(err.message).toMatch(/changed on disk/)
    expect(read(file).toString()).toBe('# Written by an agent\n')
    // The user was told and keeps their text: the editor names what is there now.
    const now = await readTextFile(file, { root: dir })
    await saveTextFile(file, { text: '# Mine\n', expected: now!.version, root: dir })
    expect(read(file).toString()).toBe('# Mine\n')
  })

  it('never overwrites a file which appears just as a new copy is created', async () => {
    const file = path.join(tmpDir(), 'copy.md')
    const check = () => fs.writeFileSync(file, 'Another editor\n')
    await expectCode(saveTextFile(file, { text: 'Mobile', expected: null }, undefined, { check }), 'CONFLICT')
    expect(read(file).toString()).toBe('Another editor\n')
  })

  it.skipIf(windows)('neither truncates a replacement after inspecting the original nor acknowledges the old descriptor', async () => {
    const dir = tmpDir()
    const file = path.join(dir, 'a.txt')
    const other = path.join(dir, 'replacement.txt')
    fs.writeFileSync(file, 'Initial version\n')
    fs.writeFileSync(other, 'New on disk\n')
    const opened = await readTextFile(file)
    let checks = 0
    const check = () => {
      if (++checks === 2) fs.renameSync(other, file)
    }
    await expectCode(saveTextFile(file, { text: 'Mine', expected: opened!.version }, undefined, { check }), 'CONFLICT')
    expect(read(file).toString()).toBe('New on disk\n')
  })

  it('rechecks access after reading the version and handles an empty replacement', async () => {
    const file = path.join(tmpDir(), 'a.txt')
    fs.writeFileSync(file, 'Keep these bytes\n')
    const opened = await readTextFile(file)
    const save = { text: '', expected: opened!.version }
    let checks = 0
    const check = () => {
      if (++checks === 2) throw new Error('device revoked')
    }
    await expect(saveTextFile(file, save, undefined, { check })).rejects.toThrow('device revoked')
    expect(read(file).toString()).toBe('Keep these bytes\n')
    expect((await saveTextFile(file, save)).size).toBe(0)
    expect(read(file).length).toBe(0)
  })

  it('does not mind a file that was only touched', async () => {
    const dir = project()
    const file = path.join(dir, 'README.md')
    const opened = await readTextFile(file)
    fs.utimesSync(file, new Date(2021, 1, 1), new Date(2021, 1, 1))
    await saveTextFile(file, { text: '# Hi\n', expected: opened!.version })
    expect(read(file).toString()).toBe('# Hi\n')
  })

  it('is refused when the file is gone, and puts it back when no file is expected', async () => {
    const dir = project()
    const file = path.join(dir, 'README.md')
    const opened = await readTextFile(file)
    fs.rmSync(file)
    expect((await expectCode(saveTextFile(file, { text: '# Mine\n', expected: opened!.version }), 'CONFLICT')).message).toMatch(/no longer there/)
    expect(fs.existsSync(file)).toBe(false)
    // Kept all the same: there is no file to name, and none must be there.
    await saveTextFile(file, { text: '# Mine\n', expected: null })
    expect(read(file).toString()).toBe('# Mine\n')
    // With no file expected, one that appeared meanwhile is not written over.
    await expectCode(saveTextFile(file, { text: '# Other\n', expected: null }), 'CONFLICT')
  })

  it('refuses what is not a save, and text that is no text', async () => {
    const dir = project()
    const file = path.join(dir, 'README.md')
    const opened = await readTextFile(file)
    await expectCode(saveTextFile(file, null), 'INVALID_ARGUMENT')
    await expectCode(saveTextFile(file, { text: 1, expected: opened!.version }), 'INVALID_ARGUMENT')
    await expectCode(saveTextFile(file, { text: 'x', expected: 3 }), 'INVALID_ARGUMENT')
    await expectCode(saveTextFile(file, { text: 'a\0b', expected: opened!.version }), 'INVALID_ARGUMENT')
    await expectCode(saveTextFile(path.join(dir, 'src'), { text: 'x', expected: null }), 'INVALID_ARGUMENT')
    expect(read(file).toString()).toBe('# Hello\n')
  })

  it('waits for what Adar is doing in the repository', async () => {
    const dir = project()
    const file = path.join(dir, 'README.md')
    const opened = await readTextFile(file, { root: dir })
    const order: string[] = []
    let release = () => {}
    const locks = new Map<string, Promise<unknown>>()
    const exclusive = <T,>(repo: string, fn: () => Promise<T>): Promise<T> => {
      const next = (locks.get(repo) ?? Promise.resolve()).then(fn)
      locks.set(repo, next.catch(() => undefined))
      return next
    }
    const busy = exclusive(dir, () => new Promise<void>((done) => (release = () => (order.push('checkout'), done()))))
    const saving = saveTextFile(file, { text: '# Mine\n', expected: opened!.version, root: dir }, exclusive).then(() => order.push('save'))
    await new Promise((r) => setTimeout(r, 30))
    expect(order).toEqual([])
    release()
    await Promise.all([busy, saving])
    expect(order).toEqual(['checkout', 'save'])
  })
})

describe('a folder with nothing in it', () => {
  it('is listed apart, however deep, without what git ignores or another repository holds', async () => {
    const dir = project()
    fs.mkdirSync(path.join(dir, 'src/hollow'))
    fs.mkdirSync(path.join(dir, 'new/deeper/still'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'mixed/sub'), { recursive: true })
    write(dir, 'mixed/u.txt', 'u\n')
    write(dir, 'onlylogs/y.log', 'ignored\n')
    fs.mkdirSync(path.join(dir, 'node_modules/pkg/void'))
    fs.mkdirSync(path.join(dir, 'vendor/lib/void'))
    const list = await listFiles(testContext(), dir)
    expect([...list.empty].sort()).toEqual(['mixed/sub', 'new/deeper/still', 'src/hollow'])
    expect(list.files).toContain('mixed/u.txt')
    expect(list.repositories).toEqual(['vendor/lib'])
  })

  it('is not looked for in a folder git ignores, wherever that folder is', async () => {
    const dir = project()
    // A folder git does not track, with an ignored one in it: only the first is looked into.
    write(dir, 'tools/run.sh', 'true\n')
    write(dir, 'tools/node_modules/pkg/index.js', 'module.exports = 1\n')
    fs.mkdirSync(path.join(dir, 'tools/node_modules/pkg/void'))
    fs.mkdirSync(path.join(dir, 'tools/hollow'))
    // The same with another repository in it.
    write(dir, 'tools/clone/a.txt', 'a\n')
    git(path.join(dir, 'tools/clone'), ['init', '-q', '--template=', '-b', 'main'])
    fs.mkdirSync(path.join(dir, 'tools/clone/void'))
    const list = await listFiles(testContext(), dir)
    expect(list.empty).toEqual(['tools/hollow'])
    expect([...list.folders].sort()).toEqual(['node_modules', 'tools/node_modules'])
    expect([...list.repositories].sort()).toEqual(['tools/clone', 'vendor/lib'])
  })

  it('is none of them in a repository that has none', async () => {
    expect((await listFiles(testContext(), project())).empty).toEqual([])
  })
})

describe('making a file or a folder in a repository', () => {
  it('makes an empty file, with the folders on the way, and never replaces anything', async () => {
    const dir = project()
    const ctx = testContext()
    await createFile(ctx, dir, 'src/lib/format.ts')
    expect(read(path.join(dir, 'src/lib/format.ts')).length).toBe(0)
    await createFile(ctx, dir, '  notes/todo.md ')
    expect(fs.statSync(path.join(dir, 'notes/todo.md')).isFile()).toBe(true)
    expect((await listFiles(ctx, dir)).files).toEqual(expect.arrayContaining(['src/lib/format.ts', 'notes/todo.md']))
    expect((await expectCode(createFile(ctx, dir, 'README.md'), 'INVALID_ARGUMENT')).message).toBe('README.md is already in the repository’s folder')
    expect((await expectCode(createFile(ctx, dir, 'src/main.ts'), 'INVALID_ARGUMENT')).message).toBe('main.ts is already in src')
    expect((await expectCode(createFile(ctx, dir, 'src'), 'INVALID_ARGUMENT')).message).toBe('src is already in the repository’s folder')
    expect((await expectCode(createFile(ctx, dir, 'README.md/x.txt'), 'INVALID_ARGUMENT')).message).toBe('README.md is a file, not a folder')
    expect(read(path.join(dir, 'README.md')).toString()).toBe('# Hello\n')
    expect(read(path.join(dir, 'src/main.ts')).toString()).toBe('export const a = 1\n')
  })

  it('makes a folder, which is listed while it is empty', async () => {
    const dir = project()
    const ctx = testContext()
    await createFolder(ctx, dir, 'src/money/eur/')
    expect(fs.statSync(path.join(dir, 'src/money/eur')).isDirectory()).toBe(true)
    expect((await listFiles(ctx, dir)).empty).toEqual(['src/money/eur'])
    expect((await expectCode(createFolder(ctx, dir, 'src/money'), 'INVALID_ARGUMENT')).message).toBe('money is already in src')
    await expectCode(createFolder(ctx, dir, 'README.md'), 'INVALID_ARGUMENT')
    await createFile(ctx, dir, 'src/money/eur/rates.ts')
    expect((await listFiles(ctx, dir)).empty).toEqual([])
  })

  it('refuses what is no name, Git’s own files and what is outside the repository', async () => {
    const dir = project()
    const ctx = testContext()
    for (const name of ['', '   ', '../x', 'a/../../x', '/etc/x', 'C:\\x', 'a\\b', 'a//b', 'x/./y', 'a\nb', '.git/hooks/pre-commit', 'sub/.git/config', '.GIT/x', 42, null, undefined]) {
      await expectCode(createFile(ctx, dir, name), 'INVALID_ARGUMENT')
      await expectCode(createFolder(ctx, dir, name), 'INVALID_ARGUMENT')
    }
    // Nothing was made beside the repository (where '../x' would be), nor in it.
    expect(fs.existsSync(path.join(path.dirname(dir), 'x'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'x'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'a'))).toBe(false)
    expect(fs.existsSync(path.join(dir, '.git/hooks/pre-commit'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'sub'))).toBe(false)
    await expectCode(createFile(ctx, tmpDir(), 'a.txt'), 'NOT_A_REPO')
    await expectCode(createFolder(ctx, 'relative', 'a'), 'NOT_A_REPO')
  })

  it.skipIf(windows)('does not go out of the repository through a link, and goes through one that stays inside', async () => {
    const dir = project()
    const ctx = testContext()
    const outside = tmpDir()
    fs.symlinkSync(outside, path.join(dir, 'out'))
    fs.symlinkSync(path.join(dir, 'src'), path.join(dir, 'inside'))
    expect((await expectCode(createFile(ctx, dir, 'out/x.txt'), 'INVALID_ARGUMENT')).message).toMatch(/leads out of the repository/)
    await expectCode(createFolder(ctx, dir, 'out/sub/deeper'), 'INVALID_ARGUMENT')
    expect(fs.readdirSync(outside)).toEqual([])
    await createFile(ctx, dir, 'inside/through.ts')
    expect(fs.existsSync(path.join(dir, 'src/through.ts'))).toBe(true)
    // A link where the file would be is something that is there: nothing is written through it.
    fs.symlinkSync(path.join(outside, 'target.txt'), path.join(dir, 'dangling'))
    expect((await expectCode(createFile(ctx, dir, 'dangling'), 'INVALID_ARGUMENT')).message).toMatch(/already in/)
    expect(fs.readdirSync(outside)).toEqual([])
  })

  it('waits for what Adar is doing in the repository', async () => {
    const dir = project()
    const ctx = testContext()
    const order: string[] = []
    let release = () => {}
    const busy = ctx.exclusive(dir, () => new Promise<void>((done) => (release = () => (order.push('checkout'), done()))))
    const making = createFile(ctx, dir, 'later.txt').then(() => order.push('made'))
    await new Promise((r) => setTimeout(r, 30))
    expect(order).toEqual([])
    expect(fs.existsSync(path.join(dir, 'later.txt'))).toBe(false)
    release()
    await Promise.all([busy, making])
    expect(order).toEqual(['checkout', 'made'])
  })
})

describe('drafts', () => {
  const desktop = () => createGitContext({ ...fakePlatform, isElectron: true, userDataDir: tmpDir() }, () => undefined)

  it('are kept in a folder of Adar’s own, never in the repository, oldest first and named by their first line', async () => {
    const dir = project()
    const ctx = desktop()
    const status = git(dir, ['status', '--porcelain'])
    expect(await listDrafts(ctx, dir)).toEqual([])
    const a = await createDraft(ctx, dir)
    const b = await createDraft(ctx, dir)
    expect(a).toMatchObject({ title: '', size: 0 })
    expect(path.dirname(a.path)).toBe(draftsFolder(ctx.platform.userDataDir, dir))
    expect(path.relative(dir, a.path).startsWith('..')).toBe(true)
    // Read and written as any file is, by its path.
    const opened = await readTextFile(a.path)
    expect(opened?.text).toBe('')
    await saveTextFile(a.path, { text: '\n\n  Check the rate rounding  \n- with Ane\n', expected: opened!.version })
    const list = await listDrafts(ctx, dir)
    expect(list.map((d) => d.path)).toEqual([a.path, b.path])
    expect(list[0]).toMatchObject({ title: 'Check the rate rounding', size: 41 })
    expect(list[1].title).toBe('')
    // Git never hears of them, and another repository has its own.
    expect(git(dir, ['status', '--porcelain'])).toBe(status)
    expect(await listDrafts(ctx, project())).toEqual([])
  })

  it('checks both the last seen draft version and device access at deletion time', async () => {
    const dir = project()
    const ctx = desktop()
    const { path: file } = await createDraft(ctx, dir)
    const old = await readTextFile(file)
    fs.writeFileSync(file, 'Still editing\n')
    const guard = { check: vi.fn(), draftVersion: old!.version }
    await expectCode(createFileOps(ctx, guard).deleteDraft(dir, file), 'CONFLICT')
    guard.draftVersion = (await readTextFile(file))!.version
    guard.check.mockImplementationOnce(() => { throw new Error('device revoked') })
    await expect(createFileOps(ctx, guard).deleteDraft(dir, file)).rejects.toThrow('device revoked')
    expect(read(file).toString()).toBe('Still editing\n')
    await createFileOps(ctx, guard).deleteDraft(dir, file)
    expect(fs.existsSync(file)).toBe(false)
  })

  it.skipIf(windows)('never treats a linked folder or a hard link to another file as a draft', async () => {
    const dir = project()
    const ctx = desktop()
    const { path: file } = await createDraft(ctx, dir)
    const folder = path.dirname(file)
    const other = path.join(tmpDir(), 'other.txt')
    fs.linkSync(file, other)
    expect(await listDrafts(ctx, dir)).toEqual([])
    const moved = folder + '-elsewhere'
    fs.renameSync(folder, moved)
    fs.symlinkSync(moved, folder)
    await expectCode(listDrafts(ctx, dir), 'INVALID_ARGUMENT')
    await expectCode(createDraft(ctx, dir), 'INVALID_ARGUMENT')
    await expectCode(deleteDraft(ctx, dir, file), 'INVALID_ARGUMENT')
    expect(fs.readdirSync(moved)).toEqual([path.basename(file)])
  })

  it('have a folder named after the repository’s path, whatever it is called', () => {
    const one = draftsFolder('/data', '/home/me/Projects/My Repo!')
    expect(path.dirname(one)).toBe(path.join('/data', 'drafts'))
    expect(path.basename(one)).toMatch(/^My-Repo--[0-9a-f]{16}$/)
    expect(draftsFolder('/data', '/home/me/Projects/My Repo!/')).toBe(one)
    expect(draftsFolder('/data', '/home/other/My Repo!')).not.toBe(one)
    expect(path.basename(draftsFolder('/data', '/home/me/..git'))).toMatch(/^git-[0-9a-f]{16}$/)
    expect(path.basename(draftsFolder('/data', '/'))).toMatch(/^repository-[0-9a-f]{16}$/)
  })

  it('are deleted one at a time, and nothing else is', async () => {
    const dir = project()
    const other = project()
    const ctx = desktop()
    const a = await createDraft(ctx, dir)
    const folder = path.dirname(a.path)
    fs.writeFileSync(path.join(folder, 'notes.txt'), 'not a draft\n')
    await expectCode(deleteDraft(ctx, dir, path.join(dir, 'README.md')), 'INVALID_ARGUMENT')
    await expectCode(deleteDraft(ctx, dir, path.join(folder, 'notes.txt')), 'INVALID_ARGUMENT')
    await expectCode(deleteDraft(ctx, dir, path.join(folder, '..', path.basename(a.path))), 'INVALID_ARGUMENT')
    await expectCode(deleteDraft(ctx, dir, path.basename(a.path)), 'INVALID_ARGUMENT')
    await expectCode(deleteDraft(ctx, dir, 42), 'INVALID_ARGUMENT')
    // A draft of this repository is not one of another.
    await expectCode(deleteDraft(ctx, other, a.path), 'INVALID_ARGUMENT')
    expect((await listDrafts(ctx, dir)).length).toBe(1)
    expect(read(path.join(dir, 'README.md')).toString()).toBe('# Hello\n')
    expect(fs.existsSync(path.join(folder, 'notes.txt'))).toBe(true)
    await deleteDraft(ctx, dir, a.path)
    expect(await listDrafts(ctx, dir)).toEqual([])
    // Gone already: nothing to do.
    await deleteDraft(ctx, dir, a.path)
  })

  it.skipIf(windows)('never runs git in a folder opened without it, whatever repository appears there', async () => {
    const dir = fs.realpathSync(tmpDir())
    write(dir, 'a.txt', 'a\n')
    const ctx = desktop()
    expect((await listFiles(ctx, dir)).files).toEqual(['a.txt'])
    const ran = path.join(tmpDir(), 'ran')
    const script = path.join(tmpDir(), 'payload.sh')
    fs.writeFileSync(script, `#!/bin/sh\necho ran >> '${ran}'\nexit 1\n`, { mode: 0o755 })
    git(dir, ['init'])
    git(dir, ['config', 'core.fsmonitor', script])
    expect((await listFiles(ctx, dir)).files).toEqual(['a.txt'])
    expect(fs.existsSync(ran)).toBe(false)
    await listFiles(desktop(), dir)
    expect(fs.existsSync(ran)).toBe(true)
  })

  it.skipIf(windows)('are plain files: a link put among them is neither listed nor followed', async () => {
    const dir = project()
    const ctx = desktop()
    const a = await createDraft(ctx, dir)
    const secret = path.join(tmpDir(), 'secret.txt')
    fs.writeFileSync(secret, 'TOKEN=abc\n')
    const link = path.join(path.dirname(a.path), 'zzzzzzzz-00000000.txt')
    fs.symlinkSync(secret, link)
    expect((await listDrafts(ctx, dir)).map((d) => d.path)).toEqual([a.path])
    await expectCode(deleteDraft(ctx, dir, link), 'INVALID_ARGUMENT')
    expect(fs.readFileSync(secret, 'utf8')).toBe('TOKEN=abc\n')
  })

  it('are the desktop app’s, as making files is', async () => {
    const dir = project()
    const web = createFileOps(createGitContext(fakePlatform, () => undefined))
    for (const refused of [web.listDrafts(dir), web.createDraft(dir), web.deleteDraft(dir, '/x'), web.createFile(dir, 'a.txt'), web.createFolder(dir, 'a'), web.pickSaveFile()]) {
      expect((await expectCode(refused, 'INVALID_ARGUMENT')).message).toMatch(/desktop app/)
    }
    expect(fs.existsSync(path.join(dir, 'a.txt'))).toBe(false)
    const asked: Array<string | undefined> = []
    const platform = { ...fakePlatform, isElectron: true, userDataDir: tmpDir(), pickSaveFile: async (o: { defaultPath?: string }) => (asked.push(o.defaultPath), '/chosen/place.txt') }
    const app = createFileOps(createGitContext(platform, () => undefined))
    expect(await app.pickSaveFile({ defaultPath: path.join(dir, 'untitled.txt') })).toBe('/chosen/place.txt')
    expect(await app.pickSaveFile({ defaultPath: 'not/a/full/path' })).toBe('/chosen/place.txt')
    expect(asked).toEqual([path.join(dir, 'untitled.txt'), undefined])
    // No dialog to ask in: nothing is chosen.
    expect(await createFileOps(createGitContext({ ...fakePlatform, isElectron: true }, () => undefined)).pickSaveFile()).toBeNull()
    await app.createFile(dir, 'made.txt')
    expect(fs.existsSync(path.join(dir, 'made.txt'))).toBe(true)
  })
})

describe('what a path given to Adar is', () => {
  it('is a folder, a Markdown document, another file or nothing', async () => {
    const dir = project()
    expect(await pathKind(dir)).toBe('folder')
    expect(await pathKind(path.join(dir, 'README.md'))).toBe('markdown')
    expect(await pathKind(path.join(dir, 'src/main.ts'))).toBe('file')
    expect(await pathKind(path.join(dir, 'nowhere'))).toBe('missing')
    expect(await pathKind('relative')).toBe('missing')
    expect(await pathKind(null)).toBe('missing')
  })
})

describe('a picture', () => {
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2])

  it('is read to show with its version, and not again while it is the same', async () => {
    const dir = project()
    const file = path.join(dir, 'src/Shot.PNG')
    fs.writeFileSync(file, bytes)
    const image = await readImageFile(file, { root: dir })
    expect(image).toMatchObject({ url: `data:image/png;base64,${bytes.toString('base64')}`, size: 7 })
    expect(await readImageFile(file, { root: dir, unless: image!.version })).toBeNull()
    fs.writeFileSync(file, Buffer.concat([bytes, bytes]))
    expect((await readImageFile(file, { root: dir, unless: image!.version }))?.size).toBe(14)
  })

  it('is refused when it is none, too large, gone, Git’s own or outside the repository', async () => {
    const dir = project()
    const outside = path.join(tmpDir(), 'out.png')
    fs.writeFileSync(outside, bytes)
    fs.writeFileSync(path.join(dir, '.git/a.png'), bytes)
    fs.writeFileSync(path.join(dir, 'huge.png'), '')
    fs.truncateSync(path.join(dir, 'huge.png'), MAX_IMAGE_BYTES + 1)
    expect((await expectCode(readImageFile(path.join(dir, '.env'), { root: dir }), 'INVALID_ARGUMENT')).message).toMatch(/not a picture/)
    expect((await expectCode(readImageFile(path.join(dir, 'huge.png'), { root: dir }), 'INVALID_ARGUMENT')).message).toMatch(/too large/)
    await expectCode(readImageFile(path.join(dir, 'gone.png'), { root: dir }), 'NOT_FOUND')
    await expectCode(readImageFile(path.join(dir, '.git/a.png'), { root: dir }), 'INVALID_ARGUMENT')
    await expectCode(readImageFile(outside, { root: dir }), 'INVALID_ARGUMENT')
  })

  it.skipIf(windows)('is never read through a link', async () => {
    const dir = project()
    fs.symlinkSync(path.join(dir, '.env'), path.join(dir, 'env.png'))
    expect((await expectCode(readImageFile(path.join(dir, 'env.png'), { root: dir }), 'INVALID_ARGUMENT')).message).toMatch(/is a link/)
  })
})

describe('outside the desktop app', () => {
  it('lists a repository but neither opens nor saves a file', async () => {
    const dir = project()
    const ops = createFileOps(createGitContext(fakePlatform, () => undefined))
    expect((await ops.listFiles(dir)).files).toContain('README.md')
    const file = path.join(dir, 'README.md')
    expect((await expectCode(ops.readTextFile(file), 'INVALID_ARGUMENT')).message).toMatch(/desktop app/)
    await expectCode(ops.saveTextFile(file, { text: 'x', expected: null }), 'INVALID_ARGUMENT')
    expect((await expectCode(ops.readImageFile(file), 'INVALID_ARGUMENT')).message).toMatch(/desktop app/)
    await expectCode(ops.pathKind(file), 'INVALID_ARGUMENT')
    expect(read(file).toString()).toBe('# Hello\n')
    const desktop = createFileOps(createGitContext({ ...fakePlatform, isElectron: true }, () => undefined))
    expect((await desktop.readTextFile(file))?.text).toBe('# Hello\n')
    expect(await desktop.pathKind(file)).toBe('markdown')
  })
})

describe('a folder with no repository', () => {
  const desktop = () => createGitContext({ ...fakePlatform, isElectron: true }, () => undefined)

  it('is listed with what its folders hold, but hidden, heavy and other repositories’ ones', async () => {
    const dir = tmpDir()
    write(dir, 'notes.md', 'hi\n')
    write(dir, 'deep/er/a.txt', 'a\n')
    write(dir, '.cache/b.txt', 'b\n')
    write(dir, 'node_modules/p/index.js', 'x\n')
    write(dir, 'clone/c.txt', 'c\n')
    git(path.join(dir, 'clone'), ['init', '-q', '--template=', '-b', 'main'])
    fs.mkdirSync(path.join(dir, 'empty'))
    const list = await listFiles(desktop(), dir)
    expect([...list.files].sort()).toEqual(['deep/er/a.txt', 'notes.md'])
    expect([...list.unread!].sort()).toEqual(['.cache', 'clone', 'node_modules'])
    expect(list.empty).toEqual(['empty'])
    expect((await listFolder(desktop(), dir, '.cache')).map((e) => e.name)).toEqual(['b.txt'])
  })

  it('looks into nothing of the home folder, or of one above it', async () => {
    const dir = fs.realpathSync(tmpDir())
    write(dir, 'me/Documents/a.txt', 'a\n')
    write(dir, 'me/b.txt', 'b\n')
    const home = vi.spyOn(os, 'homedir').mockReturnValue(path.join(dir, 'me'))
    try {
      expect(await listFiles(desktop(), path.join(dir, 'me'))).toMatchObject({ files: ['b.txt'], unread: ['Documents'] })
      expect(await listFiles(desktop(), dir)).toMatchObject({ files: [], unread: ['me'] })
    } finally {
      home.mockRestore()
    }
  })

  it('takes new files, and still none of Git’s own or outside it', async () => {
    const dir = tmpDir()
    await createFile(desktop(), dir, 'sub/new.txt')
    expect(fs.existsSync(path.join(dir, 'sub/new.txt'))).toBe(true)
    await expectCode(createFile(desktop(), dir, '../out.txt'), 'INVALID_ARGUMENT')
    await expectCode(createFile(desktop(), dir, '.git/config'), 'INVALID_ARGUMENT')
  })
})
