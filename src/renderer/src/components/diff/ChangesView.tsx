import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, ChevronsDown, ChevronsUp, Ellipsis, Maximize2, X } from 'lucide-react'
import { create } from 'zustand'
import { api } from '@renderer/api/client'
import * as git from '@renderer/actions/git'
import { IconButton, Spinner } from '@renderer/components/common/Button'
import { showMenuBelow } from '@renderer/components/common/ContextMenu'
import { LineCounts } from '@renderer/components/common/LineCounts'
import { isEditableTarget } from '@renderer/lib/keys'
import { pluralize } from '@renderer/lib/format'
import { useApp, type CenterView, type RepoTab } from '@renderer/store/appStore'
import { describeError } from '@shared/errors'
import type { DiffTarget, DiffViewMode, FileChange, FileDiff } from '@shared/types'
import { DiffBody } from './DiffBody'
import { fileAt, foldedWhy, heightGuess, MAX_FILES, needsOwnScroll, nothingToShow } from './changesModel'
import { diffViewItems, FileBar, PathLabel, StatusBadge } from './parts'
import { useDiffPrefs } from './prefs'
import './diff.css'

type View = Extract<CenterView, { kind: 'changes' }>

/** The file being read in each repository's view, for the list in the right panel. */
export const useReading = create<{ files: Record<string, string | null> }>(() => ({ files: {} }))

export function ChangesView({ tab, view }: { tab: RepoTab; view: View }) {
  const repo = tab.path
  const { files, targets, path, n, below } = view
  const only = files.length === 1 ? files[0] : null
  const many = files.length > MAX_FILES
  const prefs = useDiffPrefs()
  const { mode, ignoreWhitespace, contextLines } = prefs
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set())
  const scroller = useRef<HTMLDivElement>(null)
  const goingTo = useRef<string | null>(null)

  const close = useCallback(() => git.showGraph(repo), [repo])
  const toggle = useCallback((p: string) => setToggled((prev) => (prev.has(p) ? new Set([...prev].filter((x) => x !== p)) : new Set([...prev, p]))), [])
  const alone = useCallback((target: DiffTarget) => git.openDiff(repo, target, targets, { ...view, path: target.path }), [repo, targets, view])

  const cards = () => [...(scroller.current?.querySelectorAll<HTMLElement>('.chg-file') ?? [])]
  const read = useCallback(() => {
    const top = scroller.current?.getBoundingClientRect().top ?? 0
    const at = only?.path ?? goingTo.current ?? fileAt(cards().map((el) => ({ path: el.dataset.path!, top: el.getBoundingClientRect().top - top })), 40)
    if (useReading.getState().files[repo] !== at) useReading.setState((s) => ({ files: { ...s.files, [repo]: at } }))
  }, [repo, only?.path])
  const goTo = useCallback(
    (to: string) => {
      const card = cards().find((el) => el.dataset.path === to)
      if (!card || !scroller.current) return
      goingTo.current = to
      scroller.current.scrollTop += card.getBoundingClientRect().top - scroller.current.getBoundingClientRect().top - 12
      read()
    },
    [read]
  )

  useLayoutEffect(() => {
    if (path) goTo(path)
    else read()
  }, [path, n, goTo, read])
  // In the same phase as the view that takes its place, which has set its own by a later one.
  useLayoutEffect(() => () => useReading.setState((s) => ({ files: { ...s.files, [repo]: null } })), [repo])

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let raf = 0
    const onScroll = () => (raf ||= requestAnimationFrame(() => ((raf = 0), read())))
    const byHand = () => (goingTo.current = null)
    el.addEventListener('scroll', onScroll, { passive: true })
    for (const type of ['wheel', 'pointerdown', 'keydown'] as const) el.addEventListener(type, byHand, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('scroll', onScroll)
      for (const type of ['wheel', 'pointerdown', 'keydown'] as const) el.removeEventListener(type, byHand)
    }
  }, [read])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) return
      if (document.querySelector('.ui-backdrop, .ui-menu, .pal-overlay, .gr-pop')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      } else if (e.key === '[' || e.key === ']') {
        const at = files.findIndex((f) => f.path === useReading.getState().files[repo])
        const next = files[at + (e.key === ']' ? 1 : -1)]
        if (!next) return
        e.preventDefault()
        goTo(next.path)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close, files, goTo, repo])

  const options = useMemo(() => ({ context: contextLines, ignoreWhitespace }), [contextLines, ignoreWhitespace])
  const buttons = (
    <>
      <IconButton size="sm" label="More" aria-haspopup="menu" onClick={(e) => showMenuBelow(e.currentTarget, diffViewItems(prefs))}>
        <Ellipsis size={15} />
      </IconButton>
      {only && (
        <IconButton size="sm" label="Open this file on its own" onClick={() => alone(targets[0])}>
          <Maximize2 size={14} />
        </IconButton>
      )}
      {(below === false || (below && files.length > 1 && !many)) && (
        <IconButton size="sm" label={below ? 'Use the whole height' : 'Show the graph above'} onClick={() => useApp.getState().setCenter(repo, { ...view, path: useReading.getState().files[repo] ?? path, below: !below })}>
          {below ? <ChevronsUp size={15} /> : <ChevronsDown size={15} />}
        </IconButton>
      )}
      <IconButton size="sm" label={below ? 'Close (Esc)' : 'Back to the graph (Esc)'} onClick={close}>
        <X size={15} />
      </IconButton>
    </>
  )
  return (
    <div className="diff-view">
      <div className="diff-header">
        {only ? (
          <FileBar status={only.status} path={only.path} oldPath={only.oldPath} stats={only}>
            {buttons}
          </FileBar>
        ) : (
          <div className="diff-bar">
            <span className="diff-bar-title">{files.length ? pluralize(files.length, 'file') : 'No file changes'}</span>
            <span className="diff-spacer" />
            {buttons}
          </div>
        )}
      </div>
      <div className={`chg-scroll${only ? ' chg-only' : ''}`} ref={scroller} tabIndex={-1}>
        {only && <FileChanges repo={repo} file={only} target={targets[0]} mode={mode} options={options} />}
        {many && <div className="chg-file-note">Too many to show one after another. Choose one in the list.</div>}
        {!only && !many && files.map((file, i) => (
          <FileCard
            key={file.path}
            repo={repo}
            file={file}
            target={targets[i]}
            open={toggled.has(file.path) === !!foldedWhy(file)}
            mode={mode}
            options={options}
            onToggle={toggle}
            onAlone={alone}
          />
        ))}
      </div>
    </div>
  )
}

interface FileCardProps {
  repo: string
  file: FileChange
  target: DiffTarget
  open: boolean
  mode: DiffViewMode
  options: { context: number; ignoreWhitespace: boolean }
  onToggle(path: string): void
  onAlone(target: DiffTarget): void
}

const FileCard = memo(function FileCard({ repo, file, target, open, mode, options, onToggle, onAlone }: FileCardProps) {
  const why = foldedWhy(file)
  return (
    <section className="chg-file" data-path={file.path} aria-label={file.path}>
      <div className="chg-file-head">
        <button type="button" className="chg-file-toggle" aria-expanded={open} onClick={() => onToggle(file.path)}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <StatusBadge status={file.status} />
          <PathLabel path={file.path} />
          <LineCounts additions={file.additions} deletions={file.deletions} />
          {why && !open && <span className="chg-file-why">{why}</span>}
        </button>
        <IconButton size="sm" label="Open this file on its own" onClick={() => onAlone(target)}>
          <Maximize2 size={13} />
        </IconButton>
      </div>
      {open && <FileChanges repo={repo} file={file} target={target} mode={mode} options={options} />}
    </section>
  )
})

function FileChanges({ repo, file, target, mode, options }: Pick<FileCardProps, 'repo' | 'file' | 'target' | 'mode' | 'options'>) {
  const [near, setNear] = useState(false)
  const [asked, setAsked] = useState(false)
  const [height, setHeight] = useState(() => heightGuess(file))
  const [diff, setDiff] = useState<FileDiff | null>(null)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const key = JSON.stringify(target)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new IntersectionObserver(
      (seen) => {
        const last = seen[seen.length - 1]
        if (last.isIntersecting) setAsked(true)
        else if (last.boundingClientRect.height) setHeight(last.boundingClientRect.height)
        setNear(last.isIntersecting)
      },
      { root: el.closest('.chg-scroll'), rootMargin: '1200px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!asked) return
    let live = true
    setError(null)
    api.getDiff(repo, JSON.parse(key) as DiffTarget, options).then(
      (d) => live && setDiff(d),
      (err) => live && setError(describeError(err))
    )
    return () => {
      live = false
    }
  }, [asked, repo, key, options])

  const nothing = diff && nothingToShow(diff, options.ignoreWhitespace)
  let body: ReactNode
  if (error || nothing) body = <div className="chg-file-note">{error ?? nothing}</div>
  else if (!diff || !near)
    body = (
      <div className="chg-file-wait" style={{ height }}>
        {near && <Spinner size="sm" />}
      </div>
    )
  else
    body = (
      <div className={`chg-file-body${diff.isImage ? ' chg-file-image' : needsOwnScroll(diff) ? ' chg-file-long' : ''}`}>
        <DiffBody repo={repo} diff={diff} target={target} mode={mode} ignoreWhitespace={options.ignoreWhitespace} />
      </div>
    )
  return (
    <div ref={box} className="chg-file-box">
      {body}
    </div>
  )
}
