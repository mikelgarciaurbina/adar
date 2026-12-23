// One file open to edit, wherever it is shown (a repository's Files view, or the sheet over the window): its bar
// (name, Save, what else can be done with the file), what there is to say about it (it changed on disk under the
// text, it cannot be changed here) and the editor. A draft is shown the same way: it has a name of its own (its
// first line), Save… asks where it goes, and nothing says "not saved", since Adar keeps it as it is typed.

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ClipboardCopy, Copy, Ellipsis, ExternalLink, Eye, FileDiff, FileWarning, FolderOpen, RotateCcw, RotateCcwClock, Save, ScanText, Search, Trash2, TriangleAlert, WrapText, X } from 'lucide-react'
import * as git from '@renderer/actions/git'
import { copyDraft, discardDraft, relOf, saveDraftAs, showDiffOf } from '@renderer/actions/editor'
import { api, isMac } from '@renderer/api/client'
import { Button, EmptyState, IconButton } from '@renderer/components/common/Button'
import { askItems } from '@renderer/actions/askAgent'
import { showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { confirm } from '@renderer/components/common/dialogs'
import { tildify } from '@renderer/components/layout/chrome'
import { openMarkdown } from '@renderer/components/markdown/markdownStore'
import { isMod, shortcutLabel } from '@renderer/lib/keys'
import { useApp } from '@renderer/store/appStore'
import { isPicturePath, isSvgPath } from '@shared/files'
import { isMarkdownPath } from '@shared/markdown'
import { CodeEditor, type CodeEditorHandle } from './CodeEditor'
import { checkDisk, isWatchedPicture, keepMine, labelOf, openDoc, reloadDoc, saveDoc, setDrawn, setWrap, showChanges, textOf, useEditor, viewOf } from './editorStore'
import { changedLines, targetOf } from './model'
import { Picture } from './Picture'

const FOLDER = isMac ? 'Show in Finder' : 'Show in folder'

/** How often an open file is looked at on disk, to notice what an agent writes meanwhile. */
const LOOK_EVERY_MS = 1500

export interface EditorPaneProps {
  docKey: string
  /** Leave the file (Esc, ×): the view decides whether anything is asked. */
  onClose(): void
  autoFocus?: boolean
}

export function EditorPane({ docKey, onClose, autoFocus }: EditorPaneProps) {
  const doc = useEditor((s) => s.docs[docKey])
  const wrap = useEditor((s) => s.wrap)
  const home = useApp((s) => s.appInfo?.homeDir)
  const editor = useRef<CodeEditorHandle>(null)
  const [updated, setUpdated] = useState(false)
  const entered = useRef(false)

  // Look at the file on disk while it is shown, and whenever the window comes back.
  const ready = doc?.phase === 'ready'
  // A picture drawn again while the user types elsewhere must not take the keyboard.
  useEffect(() => {
    if (doc && doc.phase !== 'loading') entered.current = true
  }, [doc?.phase])
  const watched = ready || (!!doc && isWatchedPicture(doc))
  useEffect(() => {
    if (!watched) return
    const look = (): void => {
      if (document.visibilityState === 'visible') void checkDisk(docKey)
    }
    const timer = window.setInterval(look, LOOK_EVERY_MS)
    window.addEventListener('focus', look)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', look)
    }
  }, [docKey, watched])

  const status = useApp((s) => s.tabs.find((t) => t.path === doc?.repo)?.status)
  const plain = useApp((s) => !!s.tabs.find((t) => t.path === doc?.repo)?.info?.plain)
  const inRepo = doc?.repo && !doc.draft ? relOf(doc.repo, docKey) : null
  const changed = inRepo ? targetOf(status ?? null, inRepo) : null
  const marked = changed?.kind === 'unstaged' && !changed.untracked
  const settled = ready && !doc?.dirty
  useEffect(() => {
    if (!settled || !doc?.repo || !inRepo) return
    if (!marked) return showChanges(docKey, [])
    let live = true
    api.getDiff(doc.repo, { kind: 'unstaged', path: inRepo }, { context: 0 }).then(
      (d) => live && !useEditor.getState().docs[docKey]?.dirty && showChanges(docKey, changedLines(d.hunks)),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [docKey, settled, marked, status, doc?.version])

  // "Updated", for a moment, when the text followed what something else wrote.
  useEffect(() => {
    if (!doc?.updated) return
    setUpdated(true)
    const timer = window.setTimeout(() => setUpdated(false), 2500)
    return () => window.clearTimeout(timer)
  }, [doc?.updated])

  if (!doc) return null
  const repo = doc.repo
  const draft = !!doc.draft && !!repo
  const called = labelOf(doc)
  const rel = repo && !draft ? relOf(repo, docKey) : null
  const shown = draft ? '' : (rel ?? tildify(docKey, home))
  const cut = shown.lastIndexOf('/')
  const folder = cut > 0 ? shown.slice(0, cut) : ''
  const failed = (err: unknown): void => void err
  const saveAs = (): void => void (repo && saveDraftAs(repo, docKey))

  const discard = async (): Promise<void> => {
    const ok = await confirm({
      title: `Discard your changes to ${doc.name}?`,
      message: 'The file goes back to what is on disk. This cannot be undone.',
      confirmLabel: 'Discard changes',
      danger: true
    })
    if (ok) void reloadDoc(docKey)
  }

  const asks = (): MenuItem[] => {
    const state = viewOf(docKey)?.state
    const items = repo && rel && state ? askItems({ repo, path: rel, line: state.doc.lineAt(state.selection.main.head).number }) : []
    return items.length ? [...items, { type: 'separator' }] : []
  }

  const pictured = !draft && isPicturePath(doc.name)
  const svg = ready && !draft && isSvgPath(doc.name)
  const asPicture = svg && !!doc.drawn

  const saveKey = (e: KeyboardEvent): void => {
    if (!isMod(e) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 's') return
    e.preventDefault()
    void saveDoc(docKey)
  }

  const more = (el: HTMLElement): void => {
    const text: MenuItem[] = [
      { label: 'Find…', icon: <Search size={14} />, shortcut: shortcutLabel('Mod+F'), disabled: !ready || asPicture, onClick: () => editor.current?.find(false) },
      { label: 'Replace…', icon: <Search size={14} />, shortcut: shortcutLabel('Mod+Alt+F'), disabled: !ready || asPicture || !!doc.readOnly, onClick: () => editor.current?.find(true) },
      { label: 'Wrap long lines', icon: <WrapText size={14} />, checked: wrap, onClick: () => setWrap(!wrap) },
      { type: 'separator' }
    ]
    if (draft && repo) {
      return showMenuBelow(el, [
        ...text,
        { label: 'Save…', icon: <Save size={14} />, shortcut: shortcutLabel('Mod+S'), disabled: !ready, onClick: saveAs },
        { label: 'Copy text', icon: <Copy size={14} />, disabled: !ready, onClick: () => void copyDraft(docKey) },
        { type: 'separator' },
        { label: 'Discard draft…', icon: <Trash2 size={14} />, danger: true, onClick: () => void discardDraft(repo, docKey) }
      ])
    }
    const items: MenuItem[] = [
      ...(pictured
        ? []
        : ([
            ...text,
            { label: 'Discard my changes…', icon: <RotateCcw size={14} />, disabled: !doc.dirty, danger: true, onClick: () => void discard() },
            { type: 'separator' },
            ...asks()
          ] as MenuItem[])),
      ...(repo && rel && !plain
        ? ([
            { label: 'File history', icon: <RotateCcwClock size={14} />, onClick: () => git.openFileHistory(repo, rel) },
            ...(pictured ? [] : [{ label: 'Blame', icon: <ScanText size={14} />, onClick: () => git.openBlame(repo, rel) }]),
            { type: 'separator' }
          ] as MenuItem[])
        : []),
      { label: 'Open in your editor', icon: <ExternalLink size={14} />, onClick: () => void git.openInEditor(docKey).catch(failed) },
      { label: FOLDER, icon: <FolderOpen size={14} />, onClick: () => void git.showInFolder(docKey) },
      { type: 'separator' },
      ...(rel ? ([{ label: 'Copy path', icon: <Copy size={14} />, onClick: () => git.copyText(rel, 'Path copied') }] as MenuItem[]) : []),
      { label: 'Copy full path', icon: <ClipboardCopy size={14} />, onClick: () => git.copyText(docKey, 'Full path copied') }
    ]
    showMenuBelow(el, items)
  }

  /** No file to save over yet (it is gone and the text is kept): Save puts it back. */
  const toPutBack = ready && doc.version === undefined && !doc.disk
  const canSave = ready && !doc.readOnly && !doc.disk && (doc.dirty || toPutBack)

  return (
    <div className="ed-pane" onKeyDown={asPicture ? saveKey : undefined}>
      <div className="ed-bar">
        {draft ? (
          <div className="ed-bar-file" data-tip="A draft&#10;A file with no place yet. Adar keeps it, outside the repository, until you save or discard it.">
            <span className={`ed-bar-name${doc.title ? '' : ' ed-bar-untitled'}`}>{called}</span>
          </div>
        ) : (
          <div className="ed-bar-file" data-tip={docKey}>
            {doc.dirty && <span className="ed-bar-dot" role="img" aria-label="Not saved" data-tip="Not saved" />}
            {folder && (
              <>
                <span className="ed-bar-folder">{folder}</span>
                <span className="ed-bar-sep">/</span>
              </>
            )}
            <span className="ed-bar-name">{doc.name}</span>
          </div>
        )}
        {draft && <span className="ui-tag">Draft</span>}
        {updated && <span className="ui-tag ed-badge-news">Updated</span>}
        <span className="ed-bar-fill" />
        {repo && changed && (
          <IconButton size="sm" label={doc.dirty ? 'What changed, as it was last saved' : 'What changed'} className="ed-show-diff" onClick={() => showDiffOf(repo, { kind: changed.kind, path: rel! })}>
            <FileDiff size={15} />
          </IconButton>
        )}
        {ready && !draft && isMarkdownPath(docKey) && (
          <IconButton size="sm" label={doc.dirty ? 'Preview, as it was last saved' : 'Preview'} className="ed-preview" onClick={() => openMarkdown(docKey)}>
            <Eye size={15} />
          </IconButton>
        )}
        {svg && (
          <IconButton size="sm" label="Preview" active={asPicture} aria-pressed={asPicture} className="ed-preview" onClick={() => setDrawn(docKey, !asPicture)}>
            <Eye size={15} />
          </IconButton>
        )}
        {ready && draft && (
          <Button size="sm" className="ed-save" data-tip={`Save it as a file (${shortcutLabel('Mod+S')})`} onClick={saveAs}>
            Save…
          </Button>
        )}
        {(canSave || doc.saving) && !draft && (
          <Button size="sm" className="ed-save" loading={doc.saving} data-tip={`Save (${shortcutLabel('Mod+S')})`} onClick={() => void saveDoc(docKey)}>
            Save
          </Button>
        )}
        <IconButton size="sm" label="More" onClick={(e) => more(e.currentTarget)}>
          <Ellipsis size={15} />
        </IconButton>
        <IconButton size="sm" label="Close (Esc)" onClick={onClose}>
          <X size={15} />
        </IconButton>
      </div>

      {doc.disk === 'changed' && (
        <div className="ed-notice ed-notice-warn" role="alert">
          <TriangleAlert size={15} />
          <span className="ed-notice-text">
            <strong>{called} changed on disk</strong> while you were editing it. Saving would write your text over what is there now.
          </span>
          <Button size="sm" onClick={() => void reloadDoc(docKey)} data-tip="Give up your changes and take the file as it is now">
            Reload from disk
          </Button>
          <Button size="sm" onClick={() => void keepMine(docKey)} data-tip="Keep your text: the next save writes over the file">
            Keep my text
          </Button>
        </div>
      )}
      {doc.disk === 'gone' && (
        <div className="ed-notice ed-notice-warn" role="alert">
          <TriangleAlert size={15} />
          <span className="ed-notice-text">
            <strong>{called} was deleted</strong> while it was open here.
          </span>
          <Button size="sm" onClick={onClose}>
            Close it
          </Button>
          <Button size="sm" onClick={() => void keepMine(docKey)} data-tip="Keep the text: saving puts the file back">
            Keep the text
          </Button>
        </div>
      )}
      {doc.readOnly && (
        <div className="ed-notice">
          <FileWarning size={15} />
          <span className="ed-notice-text">{doc.readOnly}</span>
          <Button size="sm" onClick={() => void git.openInEditor(docKey).catch(failed)}>
            Open in your editor
          </Button>
        </div>
      )}

      {doc.phase === 'failed' ? (
        <div className="ed-failed">
          <EmptyState icon={<FileWarning size={28} />} title={draft ? 'This draft is not there any more' : doc.missing ? 'This file is not there' : pictured ? 'Adar cannot show this picture' : 'Adar cannot edit this file'}>
            <p className="ed-failed-why">{doc.error}</p>
            <div className="ed-failed-actions">
              {draft ? (
                <Button size="sm" onClick={onClose}>
                  Close it
                </Button>
              ) : doc.missing ? (
                <Button size="sm" onClick={() => void openDoc(docKey, repo)}>
                  Look again
                </Button>
              ) : (
                <>
                  <Button size="sm" onClick={() => void git.openInEditor(docKey).catch(failed)}>
                    Open in your editor
                  </Button>
                  <Button size="sm" onClick={() => void git.showInFolder(docKey)}>
                    {FOLDER}
                  </Button>
                </>
              )}
            </div>
          </EmptyState>
        </div>
      ) : doc.picture ? (
        <Picture url={doc.picture.url} size={doc.picture.size} name={doc.name} autoFocus={autoFocus && !entered.current} />
      ) : asPicture ? (
        <Picture url={`data:image/svg+xml;charset=utf-8,${encodeURIComponent((textOf(docKey) ?? '').replace(/\p{Surrogate}/gu, '\uFFFD'))}`} name={doc.name} />
      ) : (
        <CodeEditor ref={editor} docKey={docKey} autoFocus={autoFocus} onEscape={() => (onClose(), true)} onSave={draft ? saveAs : undefined} />
      )}
    </div>
  )
}
