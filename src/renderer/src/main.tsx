import { StrictMode } from 'react'
import { textOf, useEditor, viewOf } from '@renderer/components/editor/editorStore'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ErrorBoundary } from './components/common/ErrorBoundary'
import { WindowFailed } from './components/layout/WindowFailed'
import { api, isElectron, isMac, onAdarEvent } from './api/client'
import { mobileTab } from './actions/mobileTab'
import { useApp } from './store/appStore'
import { useUpdates } from './components/update/updateStore'
import { confirmCloseWindow, confirmQuit, pageFailed } from './components/update/restart'
import { forgetConsole } from './components/palette/storage'
import { termOf, useTerminals } from './components/terminal/terminalStore'
import './styles/theme.css'
import './styles/base.css'
import './components/common/common.css'

forgetConsole()
if (isElectron && isMac) onAdarEvent(event => {
  if (event.type === 'mobile-tab') void mobileTab(event).catch(() => undefined)
})

// Debug/e2e handle (renderer-only; exposes nothing the UI cannot already do).
;(window as unknown as { __adar: unknown }).__adar = { store: useApp, api, updates: useUpdates, terminals: useTerminals, term: termOf, editor: useEditor, editorText: textOf, editorView: viewOf }
// Asked by the main process before quitting (src/main/quitGuard.ts) and before the window closes (src/main/closeGuard.ts).
Object.assign(window, { __adarConfirmQuit: confirmQuit, __adarConfirmClose: confirmCloseWindow })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary
      area="the window"
      onError={() => pageFailed(true)}
      fallback={(error, retry) => (
        <WindowFailed
          error={error}
          onRetry={() => {
            pageFailed(false)
            retry()
          }}
        />
      )}
    >
      <App />
    </ErrorBoundary>
  </StrictMode>
)
