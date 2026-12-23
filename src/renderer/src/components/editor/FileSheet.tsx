// A file that is in no open repository (opened with Adar from the Finder, a path in a terminal elsewhere), edited in
// a sheet over the window, as Markdown documents are read. Esc, × or a click beside it closes it, asking first when
// its text was not saved.

import { useEffect, useRef } from 'react'
import { closeSheet } from '@renderer/actions/editor'
import { EditorPane } from './EditorPane'
import { useEditor } from './editorStore'
import './editor.css'

export function FileSheet() {
  const sheet = useEditor((s) => s.sheet)
  const name = useEditor((s) => (s.sheet ? s.docs[s.sheet.key]?.name : undefined))
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (sheet && !box.current?.contains(document.activeElement)) box.current?.focus()
  }, [sheet?.key])
  const open = !!sheet
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('.ui-backdrop:not(.ed-sheet-back), .ui-menu, .pal-overlay')) return
      if ((e.target as HTMLElement | null)?.closest('.cm-editor, .ed-find')) return
      e.preventDefault()
      void closeSheet()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  if (!sheet) return null
  return (
    <div className="ui-backdrop ed-sheet-back" role="dialog" aria-label={name ?? 'File'} onMouseDown={(e) => e.target === e.currentTarget && void closeSheet()}>
      <div ref={box} className="ed-sheet" tabIndex={-1}>
        <EditorPane key={sheet.key} docKey={sheet.key} autoFocus onClose={() => void closeSheet()} />
      </div>
    </div>
  )
}
