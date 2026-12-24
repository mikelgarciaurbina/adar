import { useState } from 'react'
import { isElectron, isMac } from '@renderer/api/client'
import { Kbd } from '@renderer/components/common/Button'
import { Modal } from '@renderer/components/common/Modal'
import { shortcutLabel } from '@renderer/lib/keys'
import { useApp, useSettings } from '@renderer/store/appStore'
import { findShortcuts, shortcutGroups } from './shortcuts'

export function ShortcutsModal() {
  const [query, setQuery] = useState('')
  const { globalShortcut } = useSettings()
  const groups = findShortcuts(shortcutGroups(isElectron, isElectron && isMac && globalShortcut), query)
  return (
    <Modal title="Keyboard shortcuts" onClose={() => useApp.getState().closeModal()} width={760} className="md-keys">
      <input className="ui-input" autoFocus placeholder="Search shortcuts" aria-label="Search shortcuts" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="md-keys-list">
        <div className="md-keys-columns">
          {groups.map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              {g.rows.map((r) => (
                <div key={r.label} className="md-keys-row">
                  <span>{r.label}</span>
                  <span className="md-keys-combo">
                    {r.keys.map((k) => (
                      <Kbd key={k}>{shortcutLabel(k)}</Kbd>
                    ))}
                  </span>
                </div>
              ))}
            </section>
          ))}
        </div>
        {!groups.length && <p className="md-keys-none">No shortcut for “{query.trim()}”.</p>}
      </div>
    </Modal>
  )
}
