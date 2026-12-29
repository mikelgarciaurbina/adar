// Files Adar edits itself (a quick fix in the code, a .env, a JSON opened from the Finder): what the main process
// lists of a repository for the file tree and the palette, what it reads of one file for the editor and what the
// editor sends back to save. A file's text is only ever shown and written: nothing here runs it.

/** The largest file opened to edit (bytes). */
export const MAX_EDIT_BYTES = 5 * 1024 * 1024

/** The most files listed of a repository; a larger one is cut, and says so. */
export const MAX_LISTED_FILES = 100_000
/** The most ignored files and folders listed of a repository. */
export const MAX_LISTED_IGNORED = 2_000
/** The most entries listed of one folder. */
export const MAX_FOLDER_ENTRIES = 5_000

/** The files of a repository's working tree, as git knows them. Paths are relative to it, with "/". */
export interface FileListing {
  /** Tracked files that are there, and the ones git does not know and does not ignore. */
  files: string[]
  /** Ignored files (a .env, a local configuration). */
  ignored: string[]
  /** Ignored folders (node_modules, dist), by name only: the tree reads one when it is opened. */
  folders: string[]
  /** Other repositories inside this one (submodules, a clone git does not track), by name only as well. */
  repositories: string[]
  /** Folders with nothing in them: git tracks no folder, so they are found apart (one just made in the tree). */
  empty: string[]
  /** A folder with no repository: the folders not looked into, by name only. */
  unread?: string[]
  /** There were more than the limits above: some are missing. */
  truncated: boolean
}

export function sameListing(a: FileListing, b: FileListing): boolean {
  if (a.truncated !== b.truncated) return false
  for (const key of ['files', 'ignored', 'folders', 'repositories', 'empty', 'unread'] as const) {
    const left = a[key]
    const right = b[key]
    if (left === right) continue
    if (!left || !right || left.length !== right.length) return false
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false
  }
  return true
}

export const MAX_PLAIN_FILES = 5_000
export const MAX_PLAIN_FOLDERS = 1_000

/** The most empty folders listed of a repository, and the most folders looked into to find them. */
export const MAX_LISTED_EMPTY = 500

/**
 * A draft: a file with no place yet (a note, some lines to keep for a while), which Adar keeps in a folder of its
 * own, never inside a repository, until it is saved somewhere or discarded. It belongs to the repository's tab it
 * was started in.
 */
export interface DraftInfo {
  /** Its file in Adar's folder: what the editor reads and writes. */
  path: string
  /** Its first line with something on it ('' for one that says nothing yet): what names it. */
  title: string
  /** Its size (bytes). */
  size: number
}

/** The most drafts kept for one repository. */
export const MAX_DRAFTS = 200
/** How much of a draft is read to name it (bytes). */
export const DRAFT_TITLE_BYTES = 4096
const DRAFT_TITLE_LENGTH = 80

/** The first line of a text with something on it, as a draft's name: without control characters, cut short. */
export function draftTitle(text: string): string {
  for (const line of text.split(/\r\n|\r|\n/, 200)) {
    // Control characters and the marks that turn text around (they could make a name read as another).
    const clean = line.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim()
    if (clean) return clean.length > DRAFT_TITLE_LENGTH ? `${clean.slice(0, DRAFT_TITLE_LENGTH - 1).trimEnd()}…` : clean
  }
  return ''
}

/** A file name to offer when a draft is saved, from its name: "Check the rate rounding.txt"; "untitled.txt" for none. */
export function draftFileName(title: string): string {
  const name = title
    .replace(/…$/, '')
    // What a file name cannot hold on some system, and what would read as a folder or an option.
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.-]+|[\s.]+$/g, '')
    .slice(0, 60)
    .trim()
  return `${name || 'untitled'}.txt`
}

/**
 * Why what was typed for a new file or folder cannot be its name; null when it can. The name is relative to the
 * folder it is made in and may hold "/" for the folders on the way ("notes/todo.md").
 */
export function checkNewPath(typed: string): string | null {
  const name = typed.trim()
  if (!name) return 'Type a name'
  if (/[\u0000-\u001f\u007f]/.test(name)) return 'A name cannot hold control characters'
  // Characters that do not show: some file systems drop them, so that a name could be another one (.git) in disguise.
  if (/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/.test(name)) return 'A name cannot hold characters that do not show'
  if (name.includes('\\')) return 'Write folders with /, not \\'
  if (name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.startsWith('~/')) return 'Give a name inside this folder, not a full path'
  const parts = name.replace(/\/+$/, '').split('/')
  for (const part of parts) {
    if (!part.trim()) return 'A folder on the way has no name'
    if (part === '.' || part === '..') return 'A name cannot be . or ..'
    if (isGitInternal(part)) return 'Adar does not create Git’s own files (.git)'
    if (new TextEncoder().encode(part).length > 255) return 'That name is too long'
  }
  if (parts.length > 32) return 'That is too many folders deep'
  return null
}

/** What is in a folder whose content was not listed. */
export interface FolderEntry {
  name: string
  /** A link is shown and never followed. */
  kind: 'file' | 'folder' | 'link' | 'other'
}

/** A file as read for the editor. */
export interface TextFile {
  /** Its path as it was asked for. */
  path: string
  /** The file itself, behind any link among the folders above it: what a save writes. */
  real: string
  /** Its text, without the byte order mark. */
  text: string
  /** Its size on disk (bytes). */
  size: number
  /** Changes whenever the file does: what a save names to say which text it started from. */
  version: string
  /** It starts with a UTF-8 byte order mark, which a save keeps. */
  bom: boolean
}

/** What the editor sends to save a file. */
export interface TextFileSave {
  /** The whole text, with the line endings and the byte order mark it is written with. */
  text: string
  /**
   * The version the editor started from (null: there was no file). The save is refused, with code CONFLICT, when the
   * file is another one now: something else wrote it meanwhile (an agent, another editor). To write over it all the
   * same, the editor first takes the version that is there now (the user was told, and kept their text).
   */
  expected: string | null
  /** The repository the file is edited in: the file must be inside it, behind any link too. */
  root?: string
}

/** A file after a save. */
export interface SavedFile {
  version: string
  size: number
}

/** Where a path given to Adar leads: what opening it shows. */
export type PathKind = 'folder' | 'markdown' | 'file' | 'missing'

const SEGMENTS = /[\\/]+/

/**
 * A path inside a `.git` folder (hooks, config, the objects), or a `.git` file itself: Git's own files, which Adar
 * never opens to edit (a hook is a program git runs; the config may name credentials). `GIT~1` is how Windows may also
 * call that folder.
 */
export function isGitInternal(p: string): boolean {
  return p.split(SEGMENTS).some((part) => /^(?:\.git|git~1)$/i.test(part.replace(/[. ]+$/, '')))
}

/** The part of a version that names the content (the rest only says when the file was last looked at). */
export function contentOf(version: string | null | undefined): string {
  if (!version) return ''
  const i = version.indexOf('.')
  return i < 0 ? version : version.slice(0, i)
}

/** A lone carriage return (the line ending of old Macs, or one inside a line): an editor would not keep it. */
export function hasLoneCarriageReturn(text: string): boolean {
  return /\r(?!\n)/.test(text)
}

/** "src/main/index.ts" → "index.ts". */
export function baseName(p: string): string {
  const parts = p.split(SEGMENTS).filter(Boolean)
  return parts[parts.length - 1] ?? p
}

/** A position in a file as a program writes it after the path: "index.ts:120:7" → line 120, column 7 (from 1). */
export interface FilePosition {
  line?: number
  column?: number
}

/** Split "src/a.ts:12:3" (or "src/a.ts:12", or "src/a.ts(12,3)") into the path and the position it names. */
export function splitPosition(text: string): { path: string } & FilePosition {
  const m = /^(.*?)(?::(\d{1,7})(?::(\d{1,5}))?|\((\d{1,7})(?:,\s?(\d{1,5}))?\))$/.exec(text)
  if (!m || !m[1]) return { path: text }
  const line = Number(m[2] ?? m[4])
  const column = m[3] ?? m[5]
  if (!line) return { path: text }
  return { path: m[1], line, ...(column && Number(column) ? { column: Number(column) } : {}) }
}

/**
 * Bare command-line arguments that are full paths: how Windows and Linux hand over what is opened with Adar, as a
 * path or (Linux file managers) as a `file://` address of this machine. Whether each is a folder, a document or
 * nothing is for the main process to look up.
 */
export function parsePathArgs(argv: readonly string[]): string[] {
  const out: string[] = []
  for (const raw of argv.slice(1)) {
    if (typeof raw !== 'string' || !raw || raw.startsWith('-') || raw.includes('\0')) continue
    let arg = raw
    if (/^file:\/\/\//i.test(arg)) {
      try {
        arg = decodeURIComponent(new URL(arg).pathname)
      } catch {
        continue
      }
      if (arg.includes('\0')) continue
    }
    // Full paths only: /home/me/notes.txt, C:\notes\plan.txt, \\server\share\plan.txt.
    if (!/^(?:\/|[a-zA-Z]:[\\/]|\\\\)/.test(arg)) continue
    if (!out.includes(arg)) out.push(arg)
  }
  return out
}

const BINARY = /\.(?:png|jpe?g|gif|webp|bmp|ico|icns|avif|heic|tiff?|pdf|zip|gz|tgz|7z|jar|woff2?|ttf|otf|eot|mp[34]|mov|webm|wav|ogg|exe|dll|dylib|so|node|wasm|sqlite|db)$/i
/** By its name: no text to edit in it (an .svg is text). */
export const isBinaryPath = (path: string): boolean => BINARY.test(path)

/** Pictures Adar can show, by extension. */
export const IMAGE_TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  ico: 'image/x-icon'
}

/** The largest picture read to show (bytes). */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024

export const isSvgPath = (path: string): boolean => /\.svg$/i.test(path)

/** A file shown as a picture instead of as text (an .svg is text, with a preview). */
export const isPicturePath = (path: string): boolean => /\.(?:png|jpe?g|gif|webp|bmp|avif|ico)$/i.test(path)

export interface ImageFile {
  /** A data: URL. */
  url: string
  size: number
  version: string
}
