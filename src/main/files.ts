// The files Adar edits itself: a repository's files listed for the tree and the palette, one file read for the
// editor and its text written back, a file or a folder made in the repository, and the drafts (files with no place
// yet) kept in a folder of Adar's own. Rules that hold whatever asks:
//  - Only a regular file is read or written, never through a link: a link is refused and names the file it leads to.
//    The folders above it may be links (/tmp is one on a Mac), and with a repository given the file behind them must
//    still be inside it.
//  - Git's own files (anything in a .git folder) are never opened: a hook is a program git runs.
//  - A save names the version it started from and is refused when the file is another one now (an agent wrote it
//    meanwhile): nothing is written over without the editor having seen it.
//  - Reading and saving are the desktop app's: never the HTTP bridge, which would hand any text file of the machine to
//    whoever holds its token. So are making files and keeping drafts.
//  - What is made in a repository never replaces anything, and is made inside it: a folder on the way that is a link
//    must still lead inside. Only a draft is ever deleted here, and only from the folder Adar keeps them in.
// Nothing here runs a file, and a file's text is never logged.

import { createHash, randomBytes } from 'node:crypto'
import { constants as fsConstants, lstatSync, promises as fs, type Stats } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AdarApi } from '@shared/api'
import { AdarError } from '@shared/errors'
import {
  DRAFT_TITLE_BYTES,
  IMAGE_TYPES,
  MAX_DRAFTS,
  MAX_EDIT_BYTES,
  MAX_IMAGE_BYTES,
  MAX_PLAIN_FILES,
  MAX_PLAIN_FOLDERS,
  MAX_FOLDER_ENTRIES,
  MAX_LISTED_EMPTY,
  MAX_LISTED_FILES,
  MAX_LISTED_IGNORED,
  checkNewPath,
  contentOf,
  draftTitle,
  isGitInternal,
  isPicturePath,
  type DraftInfo,
  type FileListing,
  type FolderEntry,
  type ImageFile,
  type PathKind,
  type SavedFile,
  type TextFile
} from '@shared/files'
import { isMarkdownPath } from '@shared/markdown'
import type { GitContext } from './git/context'
import { assertRepo, validateRelPath } from './git/read/common'
import { looksBinary } from './git/parsers/util'

const invalid = (message: string) => new AdarError({ message, code: 'INVALID_ARGUMENT' })
const notFound = (message: string) => new AdarError({ message, code: 'NOT_FOUND' })

const absolute = (p: unknown): p is string => typeof p === 'string' && !!p && !p.includes('\0') && path.isAbsolute(p)

/** open() flag refusing a symbolic link as the last path component; 0 where there is none (Windows). */
const O_NOFOLLOW: number = fsConstants.O_NOFOLLOW ?? 0
/** Never wait for a FIFO put where a file was. */
const O_NONBLOCK: number = fsConstants.O_NONBLOCK ?? 0

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel))
}

const gone = (err: unknown): boolean => {
  const code = (err as NodeJS.ErrnoException)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

const megabytes = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1024 / 1024))} MB`

/** What names a file's content, and when it was last seen with it: `<hash>.<size>.<time>`. */
function versionOf(data: Buffer, stat: Stats): string {
  return `${createHash('sha256').update(data).digest('hex').slice(0, 32)}.${stat.size}.${Math.round(stat.mtimeMs)}`
}

const seenAt = (stat: Stats): string => `.${stat.size}.${Math.round(stat.mtimeMs)}`

/**
 * Where the file at `p` really is: its folder with every link above it followed, then its own name. Refused: a path
 * that is not a full one, one outside `root` (as written, or behind a link), Git's own files, a folder that is not
 * there.
 */
export async function locate(p: unknown, root: unknown): Promise<string> {
  if (!absolute(p)) throw invalid('A file to edit needs its full path')
  if (root !== undefined && !absolute(root)) throw invalid('The repository of a file to edit needs its full path')
  const lexical = path.resolve(p)
  if (root !== undefined && (!isInside(path.resolve(root), lexical) || path.resolve(root) === lexical)) {
    throw invalid(`${path.basename(lexical)} is outside the repository`)
  }
  if (isGitInternal(lexical)) throw invalid("Adar does not open Git's own files (what is inside a .git folder)")
  let folder: string
  try {
    folder = await fs.realpath(path.dirname(lexical))
  } catch (err) {
    if (gone(err)) throw notFound(`There is no file at ${lexical}`)
    throw err
  }
  if (root !== undefined) {
    const realRoot = await fs.realpath(root).catch(() => null)
    if (!realRoot || !isInside(realRoot, folder)) throw invalid(`${path.basename(lexical)} is outside the repository: a link among its folders leads elsewhere`)
  }
  const real = path.join(folder, path.basename(lexical))
  if (isGitInternal(real)) throw invalid("Adar does not open Git's own files (what is inside a .git folder)")
  return real
}

/** What is at `real`: null when nothing is. Refused: a link (it names where it leads), a folder, anything else that is no file. */
export async function fileAt(real: string): Promise<Stats | null> {
  let stat: Stats
  try {
    stat = await fs.lstat(real)
  } catch (err) {
    if (gone(err)) return null
    throw err
  }
  const name = path.basename(real)
  if (stat.isSymbolicLink()) {
    const target = await fs.realpath(real).catch(() => null)
    throw invalid(target ? `${name} is a link to ${target}. Open that file to edit it.` : `${name} is a link that leads nowhere`)
  }
  if (stat.isDirectory()) throw invalid(`${name} is a folder`)
  if (!stat.isFile()) throw invalid(`${name} is not a file Adar can edit`)
  return stat
}

/** The bytes of the file at `real`, never through a link put there meanwhile. */
export async function readBytes(real: string): Promise<{ data: Buffer; stat: Stats }> {
  const handle = await fs.open(real, fsConstants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
  try {
    const stat = await handle.stat()
    if (!stat.isFile()) throw invalid(`${path.basename(real)} is not a file Adar can edit`)
    return { data: await handle.readFile(), stat }
  } finally {
    await handle.close()
  }
}

const BOM = Buffer.from([0xef, 0xbb, 0xbf])

/**
 * A file to edit. Null when `unless` is the version it still has (the editor asks again and again, to notice what an
 * agent writes meanwhile). Refused: what `locate` and `fileAt` refuse, a file too large, and one that is not UTF-8
 * text, which could not be written back as it is.
 */
export async function readTextFile(p: unknown, opts?: { root?: string; unless?: string }): Promise<TextFile | null> {
  const real = await locate(p, opts?.root)
  const before = await fileAt(real)
  const name = path.basename(real)
  if (!before) throw notFound(`There is no file at ${real}`)
  if (before.size > MAX_EDIT_BYTES) throw invalid(`${name} is too large to edit here (${megabytes(before.size)})`)
  // Same size and time as when it was last read: not read again.
  if (opts && typeof opts.unless === 'string' && opts.unless.endsWith(seenAt(before))) return null
  const { data, stat } = await readBytes(real)
  if (stat.size > MAX_EDIT_BYTES) throw invalid(`${name} is too large to edit here (${megabytes(stat.size)})`)
  if (looksBinary(data)) throw invalid(`${name} is not a text file`)
  const bom = data.length >= 3 && data.subarray(0, 3).equals(BOM)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bom ? data.subarray(3) : data)
  } catch {
    throw invalid(`${name} is not UTF-8 text: Adar could not save it back as it is`)
  }
  return { path: p as string, real, text, size: stat.size, version: versionOf(data, stat), bom }
}

export async function readImageFile(p: unknown, opts?: { root?: string; unless?: string }): Promise<ImageFile | null> {
  const real = await locate(p, opts?.root)
  const name = path.basename(real)
  if (!isPicturePath(real)) throw invalid(`${name} is not a picture Adar can show`)
  const before = await fileAt(real)
  if (!before) throw notFound(`There is no file at ${real}`)
  const tooLarge = (size: number) => invalid(`${name} is too large to show here (${megabytes(size)})`)
  if (before.size > MAX_IMAGE_BYTES) throw tooLarge(before.size)
  if (opts && typeof opts.unless === 'string' && opts.unless.endsWith(seenAt(before))) return null
  const { data, stat } = await readBytes(real)
  if (data.length > MAX_IMAGE_BYTES) throw tooLarge(data.length)
  const type = IMAGE_TYPES[path.extname(real).slice(1).toLowerCase()]
  return { url: `data:${type};base64,${data.toString('base64')}`, size: data.length, version: versionOf(data, stat) }
}

/** What a path given to Adar is: a folder (a repository to open), a Markdown document, another file, or nothing. */
export async function pathKind(p: unknown): Promise<PathKind> {
  if (!absolute(p)) return 'missing'
  try {
    const stat = await fs.stat(p)
    if (stat.isDirectory()) return 'folder'
    if (!stat.isFile()) return 'missing'
    return isMarkdownPath(await fs.realpath(p)) ? 'markdown' : 'file'
  } catch {
    return 'missing'
  }
}

function parseSave(save: unknown): { text: string; expected: string | null; root?: string } {
  if (!save || typeof save !== 'object') throw invalid('Nothing to save')
  const s = save as Record<string, unknown>
  if (typeof s.text !== 'string') throw invalid('Nothing to save')
  if (s.expected !== null && typeof s.expected !== 'string') throw invalid('A save names the version it started from')
  if (s.root !== undefined && typeof s.root !== 'string') throw invalid('The repository of a file to edit needs its full path')
  return { text: s.text, expected: s.expected, ...(s.root !== undefined ? { root: s.root } : {}) }
}

/** Supplied by main only. A device can lose access during an asynchronous file operation. */
export interface FileGuard {
  check: () => void
  draftVersion?: string
}

function conflict(name: string, missing = false) {
  return new AdarError({
    message: missing ? `${name} is no longer there` : `${name} changed on disk since it was opened`,
    code: 'CONFLICT'
  })
}

function sameFile(a: Stats, b: Stats | null): b is Stats {
  return !!b && a.dev === b.dev && a.ino === b.ino
}

function unchanged(a: Stats, b: Stats | null) {
  return sameFile(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs
}

/**
 * Write in place to preserve permissions. Inspect and update the very same descriptor. Never open a path
 * with O_TRUNC after checking it: an editor on the Mac may have replaced it in the meantime.
 */
export async function saveTextFile(
  p: unknown, save: unknown, exclusive?: <T>(repo: string, fn: () => Promise<T>) => Promise<T>, guard?: FileGuard
): Promise<SavedFile> {
  const { text, expected, root } = parseSave(save)
  if (!absolute(p)) throw invalid('A file to edit needs its full path')
  if (root !== undefined && !absolute(root)) throw invalid('The repository of a file to edit needs its full path')
  const name = path.basename(p)
  if (text.includes('\0')) throw invalid(`${name} would no longer be a text file`)
  const data = Buffer.from(text, 'utf8')
  if (data.length > MAX_EDIT_BYTES * 2) throw invalid(`${name} would be too large (${megabytes(data.length)})`)
  const write = async (): Promise<SavedFile> => {
    if (guard && !root) checkDraftFolder(path.dirname(p))
    const real = await locate(p, root)
    const there = await fileAt(real)
    if ((expected === null) !== (there === null)) throw conflict(name, !there)
    let handle
    const flags = expected === null ? fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL : fsConstants.O_RDWR
    guard?.check()
    try {
      handle = await fs.open(real, flags | O_NOFOLLOW | O_NONBLOCK, 0o666)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'EEXIST') throw conflict(name)
      if (code === 'ELOOP' || code === 'EMLINK') throw invalid(`${name} is a link: Adar does not write through one`)
      if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') throw invalid(`${name} cannot be written: you do not have permission to change it`)
      if (gone(err)) throw there ? conflict(name, true) : notFound(`The folder of ${name} is no longer there`)
      throw err
    }
    try {
      const opened = await handle.stat()
      if (!opened.isFile()) throw invalid(`${name} is not a file Adar can edit`)
      if (guard && opened.nlink !== 1) throw conflict(name)
      if (expected !== null) {
        if (!sameFile(opened, there) || opened.size > MAX_EDIT_BYTES * 2) throw conflict(name)
        const current = versionOf(await handle.readFile(), opened)
        if (contentOf(current) !== contentOf(expected)) throw conflict(name)
      } else if (opened.size) throw conflict(name)
      if (!unchanged(opened, await fileAt(real))) throw conflict(name)
      if (guard && !root) checkDraftFolder(path.dirname(p))
      guard?.check()
      // readFile advances the descriptor's cursor. Use explicit offsets and only then remove the old tail.
      for (let offset = 0; offset < data.length;) {
        const { bytesWritten } = await handle.write(data, offset, data.length - offset, offset)
        if (!bytesWritten) throw invalid(`${name} could not be written`)
        offset += bytesWritten
      }
      if (opened.size > data.length) await handle.truncate(data.length)
      const saved = await handle.stat()
      if (saved.size !== data.length || !unchanged(saved, await fileAt(real))) throw conflict(name)
      return { version: versionOf(data, saved), size: data.length }
    } finally {
      await handle.close()
    }
  }
  // Inside a repository, after whatever Adar is doing there (a checkout, a stash): the version check then sees its result.
  return root !== undefined && exclusive ? exclusive(root, write) : write()
}

async function hasGit(ctx: GitContext, repo: unknown): Promise<boolean> {
  if (typeof repo === 'string' && ctx.plainFolders.has(repo)) return false
  try {
    await assertRepo(ctx, repo)
    return true
  } catch (err) {
    if (ctx.platform.isElectron && err instanceof AdarError && err.code === 'NOT_A_REPO' && absolute(repo) && (await fs.stat(repo)).isDirectory()) {
      ctx.plainFolders.add(repo)
      return false
    }
    throw err
  }
}

const NOT_WALKED = new Set(['node_modules', 'Library'])

/** The home folder, or one above it, is never read past its first level: Documents or Photos make macOS ask the user. */
async function listPlain(root: string): Promise<FileListing> {
  const out: Required<FileListing> = { files: [], ignored: [], folders: [], repositories: [], empty: [], unread: [], truncated: false }
  const home = await fs.realpath(os.homedir()).catch(() => os.homedir())
  const shallow = isInside(await fs.realpath(root), home)
  const queue = ['']
  for (let looked = 0; looked < queue.length; looked++) {
    const rel = queue[looked]
    if (rel && (shallow || looked >= MAX_PLAIN_FOLDERS || out.files.length >= MAX_PLAIN_FILES)) {
      out.unread.push(rel)
      continue
    }
    const entries = await fs.readdir(path.join(root, rel), { withFileTypes: true }).catch((err: unknown) => {
      if (!rel) throw err
      return null
    })
    if (!entries || (rel && entries.some((e) => isGitInternal(e.name)))) {
      out.unread.push(rel)
      continue
    }
    if (rel && !entries.length) out.empty.push(rel)
    for (const entry of entries) {
      if (isGitInternal(entry.name)) continue
      const inside = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isFile() || entry.isSymbolicLink()) out.files.push(inside)
      else if (entry.isDirectory()) (entry.name.startsWith('.') || NOT_WALKED.has(entry.name) ? out.unread : queue).push(inside)
    }
  }
  if (out.files.length > MAX_LISTED_FILES) {
    out.files.length = MAX_LISTED_FILES
    out.truncated = true
  }
  return out
}

/** NUL-separated paths as git prints them with -z. */
const names = (out: string): string[] => out.split('\0').filter(Boolean)

/**
 * The files of a repository's working tree: what git tracks and is there, what it does not know, and what it ignores
 * (with the folders it ignores whole, and other repositories inside, by name only).
 */
export async function listFiles(ctx: GitContext, repo: unknown): Promise<FileListing> {
  if (!(await hasGit(ctx, repo))) return listPlain(repo as string)
  const root = repo as string
  const run = (args: string[]) => ctx.git(root, ['ls-files', '-z', ...args], { env: { GIT_OPTIONAL_LOCKS: '0' } })
  const [tracked, deleted, others, ignored, dirs] = await Promise.all([
    run(['--stage']),
    run(['--deleted']),
    run(['--others', '--exclude-standard']),
    run(['--others', '--ignored', '--exclude-standard', '--directory']),
    run(['--others', '--exclude-standard', '--directory'])
  ])
  const missing = new Set(names(deleted.stdout))
  const files = new Set<string>()
  const folders = new Set<string>()
  const repositories = new Set<string>()
  for (const entry of names(tracked.stdout)) {
    // "<mode> <object> <stage>\t<path>"; a file in conflict is listed once per side.
    const tab = entry.indexOf('\t')
    if (tab < 0) continue
    const file = entry.slice(tab + 1)
    if (missing.has(file)) continue
    // Another repository checked out here (a submodule): a folder.
    if (entry.startsWith('160000 ')) repositories.add(file)
    else files.add(file)
  }
  for (const file of names(others.stdout)) {
    // A repository git does not track, inside this one: named with a slash, never looked into.
    if (file.endsWith('/')) repositories.add(file.slice(0, -1))
    else files.add(file)
  }
  const ignoredFiles: string[] = []
  let truncated = false
  let count = 0
  for (const file of names(ignored.stdout)) {
    if (++count > MAX_LISTED_IGNORED) {
      truncated = true
      break
    }
    if (file.endsWith('/')) folders.add(file.slice(0, -1))
    else ignoredFiles.push(file)
  }
  let list = [...files]
  if (list.length > MAX_LISTED_FILES) {
    list = list.slice(0, MAX_LISTED_FILES)
    truncated = true
  }
  const named = (set: Set<string>): string[] => [...set].filter((f) => !isGitInternal(f))
  // Git also calls a folder ignored when all it holds is, and then names what is inside as well ("gen/" and
  // "gen/schemas/", "logs/" and "logs/a.log"). Such a folder is listed by what it holds, like any other: only a
  // folder git does not look into is named alone, for the tree to read when it is opened.
  const whole = new Set(folders)
  for (const inside of [...folders, ...ignoredFiles]) {
    for (let cut = inside.lastIndexOf('/'); cut > 0; cut = inside.lastIndexOf('/', cut - 1)) whole.delete(inside.slice(0, cut))
  }
  // Git names the folders it does not track, empty ones among them; which hold nothing at all is looked up here,
  // never in a folder git calls ignored (it holds no empty one that is not ignored too) or in another repository.
  const closed = new Set([...folders, ...repositories])
  const untracked = names(dirs.stdout)
    .filter((d) => d.endsWith('/'))
    .map((d) => d.slice(0, -1))
    .filter((d) => !closed.has(d) && !isGitInternal(d))
  const empty = await emptyFolders(root, untracked, closed)
  return { files: list, ignored: ignoredFiles, folders: named(whole), repositories: named(repositories).filter((f) => !folders.has(f)), empty, truncated }
}

/**
 * The folders with nothing in them, among `candidates` and what they hold. No link is followed and a folder in
 * `closed` (one git ignores, another repository) is never looked into; a very large tree is given up on after a while.
 */
async function emptyFolders(root: string, candidates: readonly string[], closed: ReadonlySet<string>): Promise<string[]> {
  const out: string[] = []
  const queue = [...candidates]
  let looked = 0
  while (queue.length && out.length < MAX_LISTED_EMPTY && looked < MAX_LISTED_EMPTY * 4) {
    const rel = queue.shift()!
    looked++
    const entries = await fs.readdir(path.join(root, rel), { withFileTypes: true }).catch(() => null)
    if (!entries) continue
    if (!entries.length) {
      out.push(rel)
      continue
    }
    if (entries.some((e) => isGitInternal(e.name))) continue
    for (const entry of entries) {
      const inside = `${rel}/${entry.name}`
      if (entry.isDirectory() && !closed.has(inside)) queue.push(inside)
    }
  }
  return out
}

// ── Making a file or a folder ───────────────────────────────────────────────────────────────────────────────────────

const cannotMake = (err: unknown, name: string): AdarError | null => {
  const code = (err as NodeJS.ErrnoException)?.code
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return invalid(`${name} cannot be made here: you do not have permission`)
  if (code === 'ENAMETOOLONG') return invalid('That name is too long')
  if (code === 'ENOSPC') return invalid('The disk is full')
  return null
}

/**
 * The folder something new goes in, and what it is to be called. The folders on the way that are not there are made
 * (plain folders); the ones that are must be folders, and one that is a link must still lead inside the repository.
 */
async function placeFor(ctx: GitContext, repo: unknown, p: unknown, what: 'file' | 'folder', guard?: FileGuard): Promise<{ folder: string; name: string; shown: string }> {
  await hasGit(ctx, repo)
  const root = repo as string
  const why = typeof p === 'string' ? checkNewPath(p) : 'Type a name'
  if (why) throw invalid(why)
  const rel = validateRelPath((p as string).trim().replace(/\/+$/, ''), what)
  if (isGitInternal(rel)) throw invalid("Adar does not create Git's own files (what is inside a .git folder)")
  const realRoot = await fs.realpath(root)
  const parts = rel.split('/')
  const name = parts.pop()!
  let folder = realRoot
  for (const part of parts) {
    const next = path.join(folder, part)
    let stat = await fs.lstat(next).catch((err: unknown) => {
      if (gone(err)) return null
      throw err
    })
    if (!stat) {
      guard?.check()
      try {
        await fs.mkdir(next)
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw cannotMake(err, part) ?? err
      }
      stat = await fs.lstat(next)
    }
    if (stat.isSymbolicLink()) {
      if (guard) throw invalid('A mobile device cannot create a file through a link')
      const target = await fs.realpath(next).catch(() => null)
      if (!target || !isInside(realRoot, target)) throw invalid(`${part} is a link that leads out of the repository`)
      if (!(await fs.stat(target)).isDirectory()) throw invalid(`${part} is not a folder`)
      folder = target
    } else if (stat.isDirectory()) {
      folder = next
    } else {
      throw invalid(`${part} is a file, not a folder`)
    }
    if (isGitInternal(path.relative(realRoot, folder))) throw invalid("Adar does not create Git's own files (what is inside a .git folder)")
  }
  return { folder, name, shown: parts.length ? parts.join('/') : 'the repository’s folder' }
}

/** Make an empty file in a repository, with the folders on the way. Refused when something has that name already. */
export async function createFile(ctx: GitContext, repo: unknown, p: unknown, guard?: FileGuard): Promise<void> {
  const make = async (): Promise<void> => {
    const { folder, name, shown } = await placeFor(ctx, repo, p, 'file', guard)
    const taken = invalid(`${name} is already in ${shown}`)
    // Whatever is there (a file, a folder, a link) is something that is there.
    const there = await fs.lstat(path.join(folder, name)).catch((err: unknown) => {
      if (gone(err)) return null
      throw err
    })
    if (there) throw taken
    guard?.check()
    try {
      // Made only where nothing is, should something have come to be there since.
      const handle = await fs.open(path.join(folder, name), fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | O_NOFOLLOW, 0o666)
      await handle.close()
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'EEXIST' || code === 'EISDIR') throw taken
      throw cannotMake(err, name) ?? err
    }
  }
  // After whatever Adar is doing in the repository (a checkout, a stash).
  return typeof repo === 'string' && repo ? ctx.exclusive(repo, make) : make()
}

/** Make a folder in a repository, with the folders on the way. Refused when something has that name already. */
export async function createFolder(ctx: GitContext, repo: unknown, p: unknown, guard?: FileGuard): Promise<void> {
  const make = async (): Promise<void> => {
    const { folder, name, shown } = await placeFor(ctx, repo, p, 'folder', guard)
    guard?.check()
    try {
      await fs.mkdir(path.join(folder, name))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw invalid(`${name} is already in ${shown}`)
      throw cannotMake(err, name) ?? err
    }
  }
  return typeof repo === 'string' && repo ? ctx.exclusive(repo, make) : make()
}

// ── Drafts ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// Files with no place yet. They are kept in a folder of Adar's own, one per repository, and never inside a
// repository: git never sees one, and none can slip into a commit. This is the one text Adar writes without being
// asked to save (it is what a draft is for); the files of a repository are still only written when saved.

/** "mgx3k2a1-9f3c5e7a.txt": when it was started (which is also its place in the list) and something random. */
const DRAFT_NAME = /^[0-9a-z]{6,12}-[0-9a-f]{8}\.txt$/
let lastDraftAt = 0

/** The folder that keeps a repository's drafts: named after the repository's path, and never inside it. */
export function draftsFolder(userData: string, repo: string): string {
  const real = path.resolve(repo)
  const label =
    path
      .basename(real)
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .replace(/^[.-]+/, '')
      .slice(0, 40) || 'repository'
  return path.join(userData, 'drafts', `${label}-${createHash('sha256').update(real).digest('hex').slice(0, 16)}`)
}

// Adar owns these two directories. Never list or mutate a replacement link as a collection of drafts.
function checkDraftFolder(folder: string) {
  for (const dir of [path.dirname(folder), folder]) {
    const stat = lstatSync(dir, { throwIfNoEntry: false })
    if (stat && !stat.isDirectory()) throw invalid('That is not a draft folder')
  }
}

/** What a draft's file says of it; null when what is there is not a plain file. */
async function draftAt(file: string): Promise<DraftInfo | null> {
  let handle
  try {
    handle = await fs.open(file, fsConstants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
  } catch {
    return null
  }
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.nlink !== 1) return null
    const start = Buffer.alloc(Math.min(stat.size, DRAFT_TITLE_BYTES))
    const { bytesRead } = await handle.read(start, 0, start.length, 0)
    return { path: file, title: draftTitle(new TextDecoder('utf-8').decode(start.subarray(0, bytesRead))), size: stat.size }
  } finally {
    await handle.close()
  }
}

async function draftNames(folder: string): Promise<string[]> {
  checkDraftFolder(folder)
  try {
    return (await fs.readdir(folder)).filter((name) => DRAFT_NAME.test(name)).sort()
  } catch (err) {
    if (gone(err)) return []
    throw err
  }
}

/** A repository's drafts, oldest first. */
export async function listDrafts(ctx: GitContext, repo: unknown): Promise<DraftInfo[]> {
  await hasGit(ctx, repo)
  const folder = draftsFolder(ctx.platform.userDataDir, repo as string)
  const out: DraftInfo[] = []
  for (const name of (await draftNames(folder)).slice(0, MAX_DRAFTS)) {
    const info = await draftAt(path.join(folder, name))
    if (info) out.push(info)
  }
  return out
}

/** Start a draft: an empty file of the user's own in Adar's folder. */
export async function createDraft(ctx: GitContext, repo: unknown, guard?: FileGuard): Promise<DraftInfo> {
  await hasGit(ctx, repo)
  const folder = draftsFolder(ctx.platform.userDataDir, repo as string)
  checkDraftFolder(folder)
  guard?.check()
  await fs.mkdir(folder, { recursive: true, mode: 0o700 })
  if ((await draftNames(folder)).length >= MAX_DRAFTS) throw invalid(`There are ${MAX_DRAFTS} drafts here already: save or discard some first`)
  // Its name starts with when it was made, so the list is in that order (two made at once still differ).
  lastDraftAt = Math.max(Date.now(), lastDraftAt + 1)
  const file = path.join(folder, `${lastDraftAt.toString(36)}-${randomBytes(4).toString('hex')}.txt`)
  checkDraftFolder(folder)
  guard?.check()
  const handle = await fs.open(file, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | O_NOFOLLOW, 0o600)
  await handle.close()
  return { path: file, title: '', size: 0 }
}

/** Delete a draft. Only a draft of that repository, named as Adar names them: nothing else is deleted this way. */
export async function deleteDraft(ctx: GitContext, repo: unknown, p: unknown, guard?: FileGuard): Promise<void> {
  await hasGit(ctx, repo)
  if (!absolute(p)) throw invalid('A draft is named by its full path')
  const folder = draftsFolder(ctx.platform.userDataDir, repo as string)
  const file = path.resolve(p)
  if (path.dirname(file) !== folder || !DRAFT_NAME.test(path.basename(file))) throw invalid('That is not a draft of this repository')
  checkDraftFolder(folder)
  const stat = await fs.lstat(file).catch((err: unknown) => {
    if (gone(err)) return null
    throw err
  })
  if (!stat) {
    if (guard) throw conflict('Draft', true)
    return
  }
  if (!stat.isFile()) throw invalid('That is not a draft')
  if (guard) {
    if (stat.nlink !== 1 || stat.size > MAX_EDIT_BYTES * 2 || !guard.draftVersion) throw conflict('Draft')
    const opened = await readBytes(file)
    if (!unchanged(stat, opened.stat) || versionOf(opened.data, opened.stat) !== guard.draftVersion ||
        !unchanged(stat, await fileAt(file))) throw conflict('Draft')
    checkDraftFolder(folder)
    guard.check()
  }
  await fs.unlink(file)
}

/** What is in a folder of a repository whose content was not listed (an ignored one): names only, no link followed. */
export async function listFolder(ctx: GitContext, repo: unknown, dir: unknown): Promise<FolderEntry[]> {
  await hasGit(ctx, repo)
  const root = repo as string
  const rel = validateRelPath(dir, 'folder')
  if (isGitInternal(rel)) throw invalid("Adar does not open Git's own files (what is inside a .git folder)")
  const stat = await fs.lstat(path.join(root, rel)).catch(() => null)
  if (!stat) throw notFound(`There is no folder at ${rel}`)
  if (stat.isSymbolicLink()) throw invalid(`${rel} is a link: Adar does not look into one`)
  if (!stat.isDirectory()) throw invalid(`${rel} is not a folder`)
  // The folder is found as a file inside it would be: links above it followed, and still inside the repository.
  const real = path.dirname(await locate(path.join(root, rel, 'x'), root))
  const entries = await fs.readdir(real, { withFileTypes: true })
  const out: FolderEntry[] = []
  for (const entry of entries) {
    if (isGitInternal(entry.name)) continue
    if (out.length >= MAX_FOLDER_ENTRIES) break
    out.push({
      name: entry.name,
      kind: entry.isSymbolicLink() ? 'link' : entry.isDirectory() ? 'folder' : entry.isFile() ? 'file' : 'other'
    })
  }
  return out
}

type FileOps = Pick<
  AdarApi,
  'listFiles' | 'listFolder' | 'readTextFile' | 'readImageFile' | 'saveTextFile' | 'pathKind' | 'pickFile' | 'pickSaveFile' | 'createFile' | 'createFolder' | 'listDrafts' | 'createDraft' | 'deleteDraft'
>

export function createFileOps(ctx: GitContext, guard?: FileGuard): FileOps {
  const desktop = (what: string): void => {
    if (!ctx.platform.isElectron) throw invalid(`${what} is only done in the desktop app`)
  }
  return {
    listFiles: (repo) => listFiles(ctx, repo),
    listFolder: (repo, dir) => listFolder(ctx, repo, dir),
    async readTextFile(p, opts) {
      desktop('Opening a file to edit')
      return readTextFile(p, opts)
    },
    async readImageFile(p, opts) {
      desktop('Opening a picture')
      return readImageFile(p, opts)
    },
    async saveTextFile(p, save) {
      desktop('Saving a file')
      return saveTextFile(p, save, ctx.exclusive, guard)
    },
    async pathKind(p) {
      desktop('Opening a file')
      return pathKind(p)
    },
    async pickFile(opts) {
      desktop('Opening a file')
      if (!ctx.platform.pickFile) return null
      return ctx.platform.pickFile({ title: 'Open a file', defaultPath: typeof opts?.defaultPath === 'string' ? opts.defaultPath : undefined, filters: [] })
    },
    async pickSaveFile(opts) {
      desktop('Saving a file')
      if (!ctx.platform.pickSaveFile) return null
      return ctx.platform.pickSaveFile({ title: 'Save', defaultPath: absolute(opts?.defaultPath) ? opts.defaultPath : undefined })
    },
    async createFile(repo, p) {
      desktop('Making a file')
      return createFile(ctx, repo, p, guard)
    },
    async createFolder(repo, p) {
      desktop('Making a folder')
      return createFolder(ctx, repo, p, guard)
    },
    async listDrafts(repo) {
      desktop('Keeping drafts')
      return listDrafts(ctx, repo)
    },
    async createDraft(repo) {
      desktop('Keeping drafts')
      return createDraft(ctx, repo, guard)
    },
    async deleteDraft(repo, p) {
      desktop('Keeping drafts')
      return deleteDraft(ctx, repo, p, guard)
    }
  }
}
