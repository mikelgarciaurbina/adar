// Clone / Init / Open repository modals.

import { useEffect, useMemo, useRef, useState } from 'react'
import { FolderGit2 } from 'lucide-react'
import { newOpId } from '@renderer/api/client'
import * as git from '@renderer/actions/git'
import { Button } from '@renderer/components/common/Button'
import { Modal } from '@renderer/components/common/Modal'
import { readJson, writeJson } from '@renderer/components/palette/storage'
import { distinctParents, tildify } from '@renderer/components/layout/chrome'
import { useApp } from '@renderer/store/appStore'
import {
  cloneUrlWarning,
  expandHome,
  isAbsolutePath,
  joinPath,
  normalizePathInput,
  repoNameFromUrl,
  splitTarget,
  validateCloneUrl,
  validateFolderName
} from './cloneUrl'
import { closeIfTopmost, PathField, ProgressBar, TextField } from './controls'

const PARENT_KEY = 'adar.clone.parentDir'

function useDefaultParent(): [string, (v: string) => void] {
  const home = useApp((s) => s.appInfo?.homeDir)
  const [parent, setParent] = useState(() => {
    const saved = readJson<string>(PARENT_KEY, '')
    return typeof saved === 'string' && saved ? saved : home ? joinPath(home, 'Projects') : ''
  })
  // appInfo may arrive after the modal opened: fill the default once, never after
  // the user has typed (clearing the field must not refill it).
  const initialised = useRef(!!parent)
  useEffect(() => {
    if (initialised.current || !home) return
    initialised.current = true
    setParent((p) => p || joinPath(home, 'Projects'))
  }, [home])
  const set = (v: string) => {
    initialised.current = true
    setParent(v)
  }
  return [parent, set]
}

function parentError(parent: string): string | null {
  if (!parent.trim()) return 'Choose a parent folder'
  if (!isAbsolutePath(parent)) return 'Use an absolute path'
  return null
}

function useMounted() {
  const ref = useRef(true)
  useEffect(() => {
    ref.current = true
    return () => {
      ref.current = false
    }
  }, [])
  return ref
}

// ── Clone ─────────────────────────────────────────────────────────────────

export function CloneModal({ initialUrl }: { initialUrl?: string }) {
  const home = useApp((s) => s.appInfo?.homeDir)
  const [opId, setOpId] = useState<string | null>(null)
  const progress = useApp((s) => (opId ? s.progress[opId] : undefined))
  const [url, setUrl] = useState(initialUrl ?? '')
  const [parent, setParent] = useDefaultParent()
  const [into, setInto] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)
  const [cloning, setCloning] = useState(false)
  const [failed, setFailed] = useState(false)
  const mounted = useMounted()

  const urlError = validateCloneUrl(url)
  const folder = into ?? tildify(joinPath(expandHome(parent, home), repoNameFromUrl(url)), home)
  const target = splitTarget(expandHome(normalizePathInput(folder), home))
  const intoError = parentError(target.parent) ?? (into === null && !repoNameFromUrl(url) ? null : validateFolderName(target.name))
  const hasErrors = !!(urlError || intoError)
  const warning = !urlError ? cloneUrlWarning(url) : null

  const submit = async () => {
    setTouched(true)
    if (hasErrors || cloning) return
    setCloning(true)
    setFailed(false)
    writeJson(PARENT_KEY, target.parent)
    const id = newOpId('clone')
    setOpId(id)
    const ok = await git.cloneRepo(url.trim(), target.parent, target.name, id)
    if (!mounted.current) return
    setCloning(false)
    setOpId(null)
    if (ok) {
      if (useApp.getState().modal?.kind === 'clone') useApp.getState().closeModal()
    } else setFailed(true)
  }

  return (
    <Modal
      title="Clone a repository"
      className="md-modal md-clone"
      width={560}
      dismissable={!cloning}
      onClose={() => closeIfTopmost('md-clone')}
      footer={
        <>
          <Button variant="ghost" onClick={() => closeIfTopmost('md-clone')}>{cloning ? 'Hide' : 'Cancel'}</Button>
          <Button variant="primary" onClick={() => void submit()} loading={cloning} disabled={touched && hasErrors}>
            {cloning ? 'Cloning…' : 'Clone'}
          </Button>
        </>
      }
    >
      <form
        className="ui-form"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <TextField
          label="URL"
          value={url}
          onChange={(v) => {
            setUrl(v)
            setFailed(false)
          }}
          placeholder="git@github.com:org/repo.git"
          monospace
          autoFocus
          disabled={cloning}
          error={touched ? urlError : url.trim() && urlError && url.trim().length > 6 ? urlError : null}
          hint={warning ?? undefined}
        />
        <PathField
          label="Into"
          value={folder}
          onChange={setInto}
          onPick={(dir) => {
            setParent(dir)
            setInto(null)
          }}
          error={touched || into !== null ? intoError : null}
          disabled={cloning}
          pickerTitle="Choose where to clone the repository"
        />

        {cloning && (
          <div className="md-clone-progress" aria-live="polite">
            <div className="md-clone-progress-line">
              <span className="md-clone-progress-msg">{progress?.message || 'Connecting…'}</span>
              {typeof progress?.percent === 'number' && <span className="md-clone-progress-pct">{Math.round(progress.percent)}%</span>}
            </div>
            <ProgressBar percent={progress?.percent} />
          </div>
        )}
        {failed && !cloning && (
          <div className="md-alert md-alert-error">
            Could not clone. Check the URL, your access and that the folder does not exist yet.
          </div>
        )}

        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

// ── Init ──────────────────────────────────────────────────────────────────

export function InitModal() {
  const home = useApp((s) => s.appInfo?.homeDir)
  const [parent, setParent] = useDefaultParent()
  const [name, setName] = useState('')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const mounted = useMounted()

  const pError = parentError(parent)
  const nError = validateFolderName(name)
  const hasErrors = !!(pError || nError)
  const parentAbs = expandHome(parent, home)
  const target = joinPath(parentAbs, name.trim())

  const submit = async () => {
    setTouched(true)
    if (hasErrors || busy) return
    setBusy(true)
    writeJson(PARENT_KEY, parent.trim())
    const ok = await git.initRepoAt(target)
    if (!mounted.current) return
    setBusy(false)
    if (ok && useApp.getState().modal?.kind === 'init') useApp.getState().closeModal()
  }

  return (
    <Modal
      title="New repository"
      className="md-modal md-init"
      width={520}
      onClose={() => closeIfTopmost('md-init')}
      footer={
        <>
          <Button variant="ghost" onClick={() => closeIfTopmost('md-init')}>Cancel</Button>
          <Button variant="primary" onClick={() => void submit()} loading={busy} disabled={touched && hasErrors}>
            Create
          </Button>
        </>
      }
    >
      <form
        className="ui-form"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <TextField label="Name" value={name} onChange={setName} placeholder="my-project" autoFocus monospace disabled={busy} error={touched ? nError : null} />
        <PathField
          label="In"
          value={parent}
          onChange={setParent}
          error={touched ? pError : null}
          disabled={busy}
          pickerTitle="Choose the parent folder"
        />
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}

// ── Open ──────────────────────────────────────────────────────────────────

export function OpenModal() {
  const home = useApp((s) => s.appInfo?.homeDir)
  const recent = useApp((s) => s.recent)
  const openPaths = useApp((s) => s.tabs.map((t) => t.path).join('\n'))
  const quick = useMemo(() => {
    const open = new Set(openPaths.split('\n'))
    return recent.filter((r) => !open.has(r.path)).slice(0, 6)
  }, [recent, openPaths])
  const hints = useMemo(() => distinctParents(quick), [quick])
  const [path, setPath] = useState('')
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const mounted = useMounted()

  const cleaned = normalizePathInput(path)
  const error = !cleaned ? 'Enter the path of a repository' : !isAbsolutePath(cleaned) ? 'Use an absolute path (or start with ~)' : null
  const target = expandHome(cleaned, home)

  const openAt = async (p: string) => {
    if (busy) return
    setBusy(true)
    const ok = await git.openRepoAt(expandHome(p, home))
    if (!mounted.current) return
    setBusy(false)
    if (ok && useApp.getState().modal?.kind === 'open') useApp.getState().closeModal()
  }

  const submit = () => {
    setTouched(true)
    if (error) return
    void openAt(cleaned)
  }

  // Show what will actually be opened once "~", quotes or shell escapes are resolved.
  const hint =
    !error && target !== path.trim() ? (
      <span className="md-path-preview">{target}</span>
    ) : (
      <>
        Any folder inside a Git working tree works.
        {home && (
          <>
            {' '}
            <code>~</code> is your home folder (<code>{home}</code>).
          </>
        )}
      </>
    )

  return (
    <Modal
      title="Open a repository"
      className="md-modal md-open"
      width={540}
      onClose={() => closeIfTopmost('md-open')}
      footer={
        <>
          <Button variant="ghost" onClick={() => closeIfTopmost('md-open')}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={touched && !!error}>
            Open
          </Button>
        </>
      }
    >
      <form
        className="ui-form"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <PathField
          label="Repository folder"
          value={path}
          onChange={setPath}
          error={touched ? error : null}
          disabled={busy}
          autoFocus
          placeholder={home ? '~/path/to/repository' : '/path/to/repository'}
          pickerTitle="Open a Git repository"
          hint={hint}
        />
        {quick.length > 0 && (
          <div className="md-quick">
            <div className="md-quick-title">Recent</div>
            {quick.map((r) => (
              <button key={r.path} type="button" className="md-quick-item" disabled={busy} onClick={() => void openAt(r.path)} data-tip={r.path}>
                <FolderGit2 size={14} />
                <span className="md-quick-name">{r.name}</span>
                {hints.has(r.path) && <span className="md-quick-hint">{hints.get(r.path)}</span>}
                <span className="md-quick-path">
                  <bdi>{tildify(r.path, home)}</bdi>
                </span>
              </button>
            ))}
          </div>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
