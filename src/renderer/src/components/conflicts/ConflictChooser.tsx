import { useMemo, useState, type ReactNode } from 'react'
import { FileCheck2, History, Trash2 } from 'lucide-react'
import { Spinner } from '@renderer/components/common/Button'
import type { ConflictResolution, ConflictVersions } from '@shared/types'
import { describeSide, sideExists, splitLines, stripEol, type Side } from './conflictParser'

const PREVIEW_LINES = 400

/** Why the line-by-line merge tool is not offered, for the chooser's heading. */
export function chooserIntro(versions: Pick<ConflictVersions, 'binary' | 'nonUtf8' | 'symlink'>): { title: string; sub: string } {
  const pick = 'Choose the version to keep.'
  if (versions.symlink)
    return {
      title: 'This is a symbolic link, so it cannot be merged line by line.',
      sub: 'Choose which link to keep: the link itself, never the file it points to.'
    }
  if (versions.nonUtf8)
    return {
      title: 'This file is not UTF-8 text, so it cannot be merged line by line.',
      sub:
        'Keep one version, or merge it in an editor that knows its encoding and then use “Mark resolved as it is” in ⋯.'
    }
  if (versions.binary) return { title: 'This binary file cannot be merged line by line.', sub: pick }
  return { title: 'This conflict cannot be merged line by line.', sub: pick }
}

export interface ConflictChooserProps {
  versions: ConflictVersions
  oursLabel: string
  theirsLabel: string
  busy: boolean
  onResolve(resolution: ConflictResolution, label: string): void
}

interface Option {
  id: string
  resolution: ConflictResolution
  title: string
  description?: string
  icon: ReactNode
  danger?: boolean
  recommended?: boolean
}

export function ConflictChooser({ versions, oursLabel, theirsLabel, busy, onResolve }: ConflictChooserProps) {
  const { kind, binary } = versions
  const oursExists = sideExists(kind, 'ours')
  const theirsExists = sideExists(kind, 'theirs')
  const [preview, setPreview] = useState<Side>(oursExists ? 'ours' : 'theirs')

  const options = useMemo<Option[]>(() => {
    const side = (id: Side, label: string): Option => ({ id, resolution: { kind: id }, title: `Keep the one on ${label}`, icon: <FileCheck2 size={16} /> })
    const opts: Option[] = [
      ...(oursExists ? [side('ours', oursLabel)] : []),
      ...(theirsExists ? [side('theirs', theirsLabel)] : []),
      { id: 'delete', resolution: { kind: 'delete' }, title: 'Delete the file', icon: <Trash2 size={16} />, danger: oursExists || theirsExists, recommended: kind === 'both-deleted' }
    ]
    if (kind === 'both-deleted' && versions.base !== null && !binary) {
      opts.push({
        id: 'base',
        resolution: { kind: 'content', content: versions.base },
        title: 'Restore it',
        description: 'As it was before both deleted it.',
        icon: <History size={16} />
      })
    }
    return opts
  }, [kind, binary, oursExists, theirsExists, oursLabel, theirsLabel, versions.base])

  const previewText = preview === 'ours' ? versions.ours : versions.theirs
  const previewLines = useMemo(() => (previewText != null ? splitLines(previewText) : []), [previewText])
  const canPreview = !binary && ((oursExists && versions.ours != null) || (theirsExists && versions.theirs != null))
  const intro = chooserIntro(versions)

  return (
    <div className="cf-chooser">
      <div className="cf-chooser-intro">
        <div className="cf-chooser-title">{intro.title}</div>
        <div className="cf-chooser-sub">{intro.sub}</div>
      </div>

      {!binary && (
        <div className="cf-chooser-sides">
          <span>
            <b>{oursLabel}</b> {describeSide(kind, 'ours')}
          </span>
          <span>
            <b>{theirsLabel}</b> {describeSide(kind, 'theirs')}
          </span>
        </div>
      )}

      <div className="cf-chooser-options" role="group" aria-label="Resolution">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            className={`cf-option${o.danger ? ' cf-option-danger' : ''}`}
            disabled={busy}
            onClick={() => onResolve(o.resolution, o.title)}
          >
            <span className="cf-option-icon">{o.icon}</span>
            <span className="cf-option-body">
              <span className="cf-option-title">
                {o.title}
                {o.recommended && <span className="ui-tag ui-tag-accent">Recommended</span>}
              </span>
              {o.description && <span className="cf-option-desc">{o.description}</span>}
            </span>
          </button>
        ))}
        {busy && (
          <div className="cf-chooser-busy">
            <Spinner size="sm" /> Resolving…
          </div>
        )}
      </div>

      {canPreview && (
        <div className="cf-chooser-preview">
          <div className="cf-chooser-preview-tabs" role="tablist">
            {oursExists && versions.ours != null && (
              <button role="tab" aria-selected={preview === 'ours'} className={preview === 'ours' ? 'cf-active' : ''} onClick={() => setPreview('ours')}>
                {oursLabel}
              </button>
            )}
            {theirsExists && versions.theirs != null && (
              <button
                role="tab"
                aria-selected={preview === 'theirs'}
                className={preview === 'theirs' ? 'cf-active' : ''}
                onClick={() => setPreview('theirs')}
              >
                {theirsLabel}
              </button>
            )}
          </div>
          <pre className="cf-chooser-preview-body selectable">
            {previewLines.slice(0, PREVIEW_LINES).map((l, i) => (
              <div key={i} className="cf-preview-line">
                <span className="cf-gutter">{i + 1}</span>
                <span>{stripEol(l) || ' '}</span>
              </div>
            ))}
            {previewLines.length > PREVIEW_LINES && (
              <div className="cf-preview-more">… {previewLines.length - PREVIEW_LINES} more lines</div>
            )}
            {previewLines.length === 0 && <div className="cf-preview-more">Empty file</div>}
          </pre>
        </div>
      )}
    </div>
  )
}
