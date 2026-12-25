import { AlertTriangle } from 'lucide-react'
import { useEditor } from '@renderer/components/editor/editorStore'

export function WindowFailed({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const unsaved = Object.values(useEditor.getState().docs).filter((d) => d.dirty && !d.draft)
  return (
    <div className="app app-failed" role="alert">
      <div className="ui-empty">
        <div className="ui-empty-icon">
          <AlertTriangle size={28} />
        </div>
        <div className="ui-empty-title">Something went wrong</div>
        <div className="ui-empty-body">
          <p>Your terminals are still running.</p>
          {unsaved.length > 0 && <p>Reloading loses what was not saved in {unsaved.map((d) => d.name).join(', ')}.</p>}
          <code>{error.message}</code>
        </div>
        <div className="app-failed-actions">
          <button className="ui-btn ui-btn-default" onClick={onRetry}>
            Try again
          </button>
          <button className="ui-btn ui-btn-default" onClick={() => location.reload()}>
            Reload window
          </button>
        </div>
      </div>
    </div>
  )
}
