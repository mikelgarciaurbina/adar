// Small building blocks shared by the right panel views.

import { Fragment, memo } from 'react'
import { Copy, TriangleAlert } from 'lucide-react'
import { api } from '@renderer/api/client'
import * as actions from '@renderer/actions/git'
import { Button, IconButton, Spinner } from '@renderer/components/common/Button'
import { toast } from '@renderer/components/common/toast'
import { absoluteTime, formatDate } from '@renderer/lib/format'
import type { MenuItem } from '@renderer/components/common/ContextMenu'
import type { UnixSeconds } from '@shared/types'
import { linkify } from './linkify'
import { useFileViewMode } from './viewMode'
import type { Mark } from './wipList'

export function listViewItems(): MenuItem[] {
  const { mode, setMode } = useFileViewMode.getState()
  return [
    { label: 'Folders when there are many', checked: mode === 'auto', onClick: () => setMode('auto') },
    { label: 'Paths', checked: mode === 'path', onClick: () => setMode('path') },
    { label: 'Folders', checked: mode === 'tree', onClick: () => setMode('tree') }
  ]
}

const STAGED: Record<Mark, string> = { off: 'not staged', on: 'staged', part: 'staged in part' }

export function StageBox({ mark, label, onToggle, tab }: { mark: Mark; label: string; onToggle: () => void; tab?: boolean }) {
  return (
    <label className="det-check" onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <input
        type="checkbox"
        tabIndex={tab ? 0 : -1}
        aria-label={`${label}: ${STAGED[mark]}`}
        checked={mark === 'on'}
        ref={(el) => {
          if (el) el.indeterminate = mark === 'part'
        }}
        onChange={(e) => {
          e.target.indeterminate = mark === 'part'
          onToggle()
        }}
      />
    </label>
  )
}

function openUrl(href: string) {
  api.openExternal(href).catch((err) => toast.error(err))
}

/** Text with clickable URLs (opened in the system browser). */
export const LinkifiedText = memo(function LinkifiedText({ text }: { text: string }) {
  const segments = linkify(text)
  return (
    <>
      {segments.map((s, i) =>
        s.kind === 'url' ? (
          <a
            key={i}
            href={s.href}
            className="det-link"
            data-tip={s.href}
            onClick={(e) => {
              e.preventDefault()
              openUrl(s.href)
            }}
          >
            {s.text}
          </a>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        )
      )}
    </>
  )
})

/** Date rendered per the user's date format, with the other format as tooltip. */
export function DateText({ ts, prefix }: { ts: UnixSeconds; prefix?: string }) {
  const text = formatDate(ts)
  const tip = absoluteTime(ts)
  return (
    <span className="det-date" data-tip={tip}>
      {prefix ? `${prefix} ` : ''}
      {text}
    </span>
  )
}

export function CopyButton({ text, label, what }: { text: string; label: string; what: string }) {
  return (
    <IconButton size="sm" label={label} onClick={() => void actions.copyText(text, what)}>
      <Copy size={13} />
    </IconButton>
  )
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="det-loading" role="status">
      <Spinner size="sm" />
      <span>{label}</span>
    </div>
  )
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="det-error" role="alert">
      <TriangleAlert size={14} />
      <span className="det-error-msg selectable">{message}</span>
      {onRetry && (
        <Button size="sm" variant="ghost" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  )
}
