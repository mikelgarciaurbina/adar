// Editing files in Adar: which view a file opens in, and what is asked before text that was not saved is left.
//
//  - A file of a repository that is open in a tab is edited in that tab's Files view (the tree on the left, the
//    changes panel on the right). One file at a time: going to another one settles the first.
//  - Any other file (opened with Adar from the Finder, a path in a terminal outside the repository) is edited in a
//    sheet over the window, as Markdown documents are read.
// Leaving the Files view keeps its text, saved or not: it is there when the view is opened again. Closing the tab,
// the sheet or Adar asks first.
//
// A draft is a file with no place yet: it is started here, kept by Adar as it is typed (in a folder of its own,
// outside the repository) and listed in the tree of the tab it was started in, until it is saved somewhere, which
// makes a file of it, or discarded. Nothing is asked when a draft is left: it is still there.

import { api } from '@renderer/api/client'
import { choose, confirm } from '@renderer/components/common/dialogs'
import { toast } from '@renderer/components/common/toast'
import { draftsOf, dropDraft, forgetDrafts, isDraft, startDraft } from '@renderer/components/editor/drafts'
import { closeDoc, closeRepoDocs, keepDraft, keepDrafts, keepMine, labelOf, openDoc, saveDoc, textOf, unsavedDocs, useEditor, viewOf as editorViewOf } from '@renderer/components/editor/editorStore'
import { forgetFiles, loadFiles } from '@renderer/components/editor/fileList'
import { tildify } from '@renderer/components/layout/chrome'
import { closeMarkdown, openMarkdown } from '@renderer/components/markdown/markdownStore'
import { focusTerminal, onTerminalFile } from '@renderer/components/terminal/terminalStore'
import { pluralize } from '@renderer/lib/format'
import { addCloseGuard, getActiveTab, useApp, type CenterView } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import { baseName, draftFileName, type FilePosition, type PathKind } from '@shared/files'
import { isMarkdownPath } from '@shared/markdown'
import type { DiffTarget } from '@shared/types'
import { absPath, copyText, openDiff, openRepoAt } from './git'
import { viewOf } from './terminal'

const slashes = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '')

/** The open tab whose repository holds a file, and the file's path in it; null when none does. */
export function tabOf(file: string): { repo: string; rel: string } | null {
  const target = slashes(file)
  let best: { repo: string; rel: string; depth: number } | null = null
  for (const tab of useApp.getState().tabs) {
    const root = slashes(tab.path)
    if (!target.startsWith(`${root}/`)) continue
    // A worktree inside another repository's folder: the deepest one is the file's.
    if (!best || root.length > best.depth) best = { repo: tab.path, rel: target.slice(root.length + 1), depth: root.length }
  }
  return best ? { repo: best.repo, rel: best.rel } : null
}

/** A file's path inside its repository, from its full path. */
export function relOf(repo: string, key: string): string {
  const root = slashes(repo)
  const target = slashes(key)
  return target.startsWith(`${root}/`) ? target.slice(root.length + 1) : target
}

/**
 * Settle the text of a file before it is left for good: nothing to do when it was saved; otherwise the user saves it,
 * gives it up or stays. False when they stay (or the save failed).
 */
export async function settle(key: string): Promise<boolean> {
  const doc = useEditor.getState().docs[key]
  if (!doc || !doc.dirty) return true
  const answer = await choose<'save' | 'discard'>({
    title: `Save the changes to ${doc.name}?`,
    message: doc.disk
      ? 'The file also changed on disk while you were editing it: saving writes your text over it.'
      : 'They are only in Adar until you save them.',
    options: [
      { value: 'save', label: 'Save' },
      { value: 'discard', label: 'Do not save', description: 'Your changes to this file are lost.', danger: true }
    ],
    cancelLabel: 'Keep editing'
  })
  if (answer === null) return false
  if (answer === 'discard') return true
  if (doc.disk) await keepMine(key)
  return saveDoc(key)
}

/** What a repository's Files view is on (a file of it, or a draft), or was on when it was last shown. */
function showingOf(repo: string): string | undefined {
  const tab = useApp.getState().tabs.find((t) => t.path === repo)
  if (tab?.center.kind === 'files') {
    if (tab.center.draft) return tab.center.draft
    if (tab.center.path) return absPath(repo, tab.center.path)
  }
  return useEditor.getState().last[repo]
}

/** A draft that says nothing, as far as its text is known here. */
function saysNothing(repo: string, key: string): boolean {
  const text = textOf(key)
  if (text !== null) return !text.trim()
  const draft = draftsOf(repo).find((d) => d.path === key)
  return draft?.size === 0 && !draft.title
}

/**
 * Leave what a Files view shows, to show something else in its place. A draft is written and stays in its list (one
 * that says nothing is deleted); a file with changes that were not saved asks first. False when the user stays.
 */
async function leave(repo: string, key: string): Promise<boolean> {
  if (useEditor.getState().docs[key]?.draft) {
    await tidyDraft(repo, key)
    return true
  }
  if (!(await settle(key))) return false
  // Given up, or saved and left: its text is not kept (a file it is opened again from disk).
  if (useEditor.getState().docs[key]?.dirty) closeDoc(key)
  return true
}

/** Write a draft that is being left; one that says nothing is deleted, as if it had never been started. */
export async function tidyDraft(repo: string, key: string): Promise<void> {
  await keepDraft(key)
  if (!saysNothing(repo, key)) return
  closeDoc(key)
  await dropDraft(repo, key).catch(() => undefined)
}

/** The view to go back to from the Files view: where it was opened from, unless that was the graph. */
export function backOf(center: CenterView): CenterView | undefined {
  if (center.kind === 'files') return center.back
  // The diff of the file being edited, on its way back to it: going round is not one more step.
  if (center.kind === 'diff' && center.back?.kind === 'files') return center.back.back
  return center.kind === 'graph' ? undefined : center
}

/** What changed in the file being edited: closing the diff goes back to it. */
export function showDiffOf(repo: string, target: DiffTarget): void {
  const center = useApp.getState().tabs.find((t) => t.path === repo)?.center
  openDiff(repo, target, undefined, center?.kind === 'files' ? center : undefined)
}

function showFilesView(repo: string, what: { rel?: string; draft?: string }): void {
  const s = useApp.getState()
  const tab = s.tabs.find((t) => t.path === repo)
  if (!tab) return
  // Opened from the terminal alone: the terminal stays, under the file.
  const terminalOnly = viewOf(repo) === 'terminal'
  s.setCenter(repo, { kind: 'files', ...(what.draft ? { draft: what.draft } : what.rel ? { path: what.rel } : {}), ...(backOf(tab.center) ? { back: backOf(tab.center) } : {}) })
  // Set as the setting it is, not through `setTerminalView`: that would hand the keyboard back to the terminal.
  if (terminalOnly) void s.updateSettings({ terminalViews: { ...useApp.getState().settings.terminalViews, [repo]: 'both' } })
  if (s.activePath !== repo || s.groupView) s.setActive(repo)
}

/**
 * Edit a file of an open repository in its tab's Files view, at a line when one is named. False when the user chose to
 * stay on a file with changes that were not saved.
 */
export async function editFile(repo: string, rel: string, at?: FilePosition): Promise<boolean> {
  if (!useApp.getState().tabs.some((t) => t.path === repo)) return false
  const key = absPath(repo, rel)
  const showing = showingOf(repo)
  if (showing && showing !== key && !(await leave(repo, showing))) return false
  useEditor.setState((s) => ({ last: { ...s.last, [repo]: key } }))
  showFilesView(repo, { rel })
  await openDoc(key, repo, at)
  trim(repo, key)
  return true
}

/** Show a draft of a repository in its tab's Files view. False when the user chose to stay on a file with changes. */
export async function openDraft(repo: string, path: string): Promise<boolean> {
  if (!useApp.getState().tabs.some((t) => t.path === repo)) return false
  const showing = showingOf(repo)
  if (showing && showing !== path && !(await leave(repo, showing))) return false
  useEditor.setState((s) => ({ last: { ...s.last, [repo]: path } }))
  showFilesView(repo, { draft: path })
  await openDoc(path, repo, undefined, { draft: true })
  trim(repo, path)
  return true
}

/** Start a draft in a repository's tab and show it, ready to type in. */
export async function newDraft(repo: string): Promise<void> {
  const showing = showingOf(repo)
  const tab = useApp.getState().tabs.find((t) => t.path === repo)
  // Asked for again on a draft that says nothing yet: that one is the new draft.
  if (showing && tab?.center.kind === 'files' && tab.center.draft === showing && useEditor.getState().docs[showing]?.phase === 'ready' && saysNothing(repo, showing)) {
    return void editorViewOf(showing)?.focus()
  }
  // What is shown is settled first: a draft started and then not shown would be left behind.
  if (showing && !(await leave(repo, showing))) return
  try {
    const draft = await startDraft(repo)
    await openDraft(repo, draft.path)
  } catch (err) {
    toast.error(describeError(err))
  }
}

/** Take a draft away: out of the view if it is there, out of its list, and its file deleted. */
async function removeDraft(repo: string, path: string): Promise<void> {
  const s = useApp.getState()
  const tab = s.tabs.find((t) => t.path === repo)
  if (tab?.center.kind === 'files' && tab.center.draft === path) s.setCenter(repo, { kind: 'files', ...(tab.center.back ? { back: tab.center.back } : {}) })
  closeDoc(path)
  await dropDraft(repo, path)
}

/** Discard a draft. One with text asks first: nothing keeps a copy of it. False when the user kept it. */
export async function discardDraft(repo: string, path: string): Promise<boolean> {
  if (!saysNothing(repo, path)) {
    const doc = useEditor.getState().docs[path]
    const title = (doc ? labelOf(doc) : draftsOf(repo).find((d) => d.path === path)?.title) || 'Untitled'
    const text = textOf(path)
    const ok = await confirm({
      title: 'Discard this draft?',
      message: `“${title}”${text !== null ? ` has ${pluralize(text.split('\n').length, 'line')}` : ''}. Adar deletes its text and keeps no copy: this cannot be undone.`,
      confirmLabel: 'Discard',
      danger: true
    })
    if (!ok) return false
  }
  try {
    await removeDraft(repo, path)
    return true
  } catch (err) {
    toast.error(describeError(err))
    return false
  }
}

/** A draft's text, read from its file when it is not open here. */
async function draftText(path: string): Promise<string> {
  const open = textOf(path)
  if (open !== null) return open
  return (await api.readTextFile(path))?.text ?? ''
}

/** Copy all of a draft's text. */
export async function copyDraft(path: string): Promise<void> {
  try {
    await copyText(await draftText(path), 'Draft copied')
  } catch (err) {
    toast.error(describeError(err))
  }
}

/**
 * Save a draft as a file, where the system's own dialog says (it starts in the repository's folder and asks itself
 * before a file that is there is replaced). The draft is then a file like another: it leaves its list and the file
 * is what is open. False when it was not saved.
 */
export async function saveDraftAs(repo: string, path: string): Promise<boolean> {
  await keepDraft(path)
  let text: string
  try {
    text = await draftText(path)
  } catch (err) {
    toast.error(describeError(err))
    return false
  }
  const doc = useEditor.getState().docs[path]
  const title = doc?.title ?? draftsOf(repo).find((d) => d.path === path)?.title ?? ''
  const target = await api.pickSaveFile({ defaultPath: absPath(repo, draftFileName(title)) }).catch(() => null)
  if (!target) return false
  const inTab = tabOf(target)
  const root = inTab ? { root: inTab.repo } : {}
  try {
    const kind = await api.pathKind(target)
    if (kind === 'folder') throw new Error(`${baseName(target)} is a folder`)
    // A file that is there: the dialog asked before replacing it, and Adar reads it first, as before any save.
    const there = kind === 'missing' ? null : await api.readTextFile(target, inTab ? root : undefined)
    await api.saveTextFile(target, { text, expected: there?.version ?? null, ...root })
  } catch (err) {
    toast.error(describeError(err))
    return false
  }
  await removeDraft(repo, path).catch(() => undefined)
  if (inTab) {
    void useApp.getState().refresh(inTab.repo, ['status'])
    await loadFiles(inTab.repo)
  }
  await openFile(target)
  toast.success(`Saved as ${inTab ? inTab.rel : tildify(target, useApp.getState().appInfo?.homeDir)}`)
  return true
}

/**
 * Make an empty file or a folder in a repository, where the tree was asked for one. What went wrong, in words to show
 * beside the name, or null when it is made (and listed).
 */
export async function createInRepo(repo: string, rel: string, what: 'file' | 'folder'): Promise<string | null> {
  try {
    if (what === 'file') await api.createFile(repo, rel)
    else await api.createFolder(repo, rel)
  } catch (err) {
    return describeError(err)
  }
  void useApp.getState().refresh(repo, ['status'])
  await loadFiles(repo)
  return null
}

/** Files kept open without changes, so going back to one finds it where it was: only the last few, and no picture. */
function trim(repo: string, current: string): void {
  const kept = Object.values(useEditor.getState().docs).filter((d) => d.repo === repo && !d.dirty && !d.draft && d.key !== current)
  for (const doc of kept) if (doc.picture) closeDoc(doc.key)
  for (const doc of kept.slice(0, Math.max(0, kept.length - 8))) closeDoc(doc.key)
}

/** Show a repository's Files view, on what it was last on (a file, or a draft). */
export function showFiles(repo: string): void {
  const last = useEditor.getState().last[repo]
  const draft = !!last && (useEditor.getState().docs[last]?.draft || isDraft(repo, last))
  showFilesView(repo, !last ? {} : draft ? { draft: last } : { rel: relOf(repo, last) })
  if (last) void openDoc(last, repo, undefined, { draft })
}

/** Leave the Files view for where it was opened from. Its text stays, saved or not. */
export function closeFiles(repo: string): void {
  const s = useApp.getState()
  const tab = s.tabs.find((t) => t.path === repo)
  if (tab?.center.kind !== 'files') return
  const draft = tab.center.draft
  s.setCenter(repo, tab.info?.plain ? { kind: 'files' } : (tab.center.back ?? { kind: 'graph' }))
  if (draft) void tidyDraft(repo, draft)
}

/**
 * Open any file to edit, by its full path: in its repository's tab when that is open, else in the sheet over the
 * window. `terminal` is the terminal it was opened from, which gets the keyboard back when the sheet closes.
 */
export async function openFile(path: string, at?: FilePosition, opts?: { terminal?: string }): Promise<boolean> {
  const inTab = tabOf(path)
  if (inTab) return editFile(inTab.repo, inTab.rel, at)
  const sheet = useEditor.getState().sheet
  if (sheet && sheet.key !== path) {
    if (!(await settle(sheet.key))) return false
    closeDoc(sheet.key)
  }
  useEditor.setState({ sheet: { key: path, ...(opts?.terminal ? { terminal: opts.terminal } : {}) } })
  await openDoc(path, null, at)
  return true
}

/** Close the sheet. False when the user chose to stay on text that was not saved. */
export async function closeSheet(): Promise<boolean> {
  const sheet = useEditor.getState().sheet
  if (!sheet) return true
  if (!(await settle(sheet.key))) return false
  closeDoc(sheet.key)
  useEditor.setState({ sheet: null })
  if (sheet.terminal) focusTerminal(sheet.terminal)
  return true
}

/** One line for each file with text that was not saved: what quitting or restarting Adar would lose. */
export function unsavedFileLines(): string[] {
  const docs = unsavedDocs()
  if (!docs.length) return []
  const names = docs.map((d) => d.name)
  return [names.length === 1 ? `Unsaved changes to ${names[0]}` : `Unsaved changes to ${names.length} files (${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''})`]
}

/** One line for the drafts whose text could not be written, after trying: what quitting Adar would lose of them. */
export async function draftsNotKept(repo?: string): Promise<string[]> {
  const failed = await keepDrafts(repo)
  if (!failed.length) return []
  const names = failed.map((d) => `“${labelOf(d)}”`)
  return [names.length === 1 ? `The draft ${names[0]}, which could not be written to disk` : `${names.length} drafts that could not be written to disk`]
}

// A tab that closes takes its files with it, and asks first about text that was not saved. Its drafts are written
// and stay where Adar keeps them.
addCloseGuard(async (repo,remote) => {
  if (remote && unsavedDocs(repo).length) return false
  for (const doc of unsavedDocs(repo)) {
    if (!(await settle(doc.key))) return false
  }
  const lost = await draftsNotKept(repo)
  if (lost.length && remote) return false
  if (lost.length && !(await confirm({ title: 'Close this tab?', message: `This would be lost: ${lost[0]}.`, confirmLabel: 'Close Anyway', danger: true }))) return false
  return () => {
    closeRepoDocs(repo)
    forgetFiles(repo)
    forgetDrafts(repo)
  }
})

/**
 * Open what Adar was handed from outside (the Finder, `adar <path>`, a launch argument, File → Open File…): a folder
 * as a repository's tab, a Markdown document's preview, any other file to edit.
 */
export async function openPath(path: string): Promise<void> {
  if (isMarkdownPath(path)) return openMarkdown(path)
  const kind = await api.pathKind(path).catch((): PathKind => 'folder')
  if (kind === 'markdown') return openMarkdown(path)
  if (kind === 'file') return void (await openFile(path))
  // A folder, or nothing at all: opening it as a repository is what says so.
  await openRepoAt(path)
}

/** File → Open File…: pick any file and open it in Adar. */
export async function openFileDialog(): Promise<void> {
  const tab = getActiveTab()
  const picked = await api.pickFile(tab ? { defaultPath: tab.path } : undefined)
  if (picked) await openPath(picked)
}

/** Edit the document a Markdown preview shows: the preview gives way to the editor. */
export async function editMarkdown(path: string): Promise<void> {
  closeMarkdown()
  await openFile(path)
}

/** Edit, from its diff, the file as it is in the working tree now, at a line of the diff. */
export async function editFromDiff(repo: string, rel: string, line?: number): Promise<void> {
  const kind = await api.pathKind(absPath(repo, rel)).catch((): PathKind => 'file')
  if (kind === 'missing' || kind === 'folder') return void toast.error(`${baseName(rel)} is not in the working tree any more`)
  await editFile(repo, rel, line ? { line } : undefined)
}

// ⌘-click on the path of a file of text or code in a terminal: it is opened to edit, when it is there.
onTerminalFile((path, at, terminal) => {
  void api
    .pathKind(path)
    .catch((): PathKind => 'file')
    .then((kind) => {
      if (kind === 'missing' || kind === 'folder') return void toast.error(`There is no file at ${path}`)
      return openFile(path, at, { terminal })
    })
})
