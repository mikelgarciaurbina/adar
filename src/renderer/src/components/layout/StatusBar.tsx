// Bottom status bar: live git progress, busy operations or the folder on the left; on the right, terminals that want
// the user, the last fetch, and what is out of the ordinary (a zoom, the git of a WSL distribution).

import { CloudDownload, TriangleAlert } from 'lucide-react'
import { runCommand } from '@renderer/commands'
import { relativeTime } from '@renderer/lib/format'
import { AgentsCount } from '@renderer/components/agents/AgentsButton'
import { AGENTS_VIEW, useActiveTab, useApp } from '@renderer/store/appStore'
import { busyLabelsFor, formatGitVersion, pickProgress, tildify } from './chrome'
import { useNow } from './hooks'
import { TerminalAttention } from '@renderer/components/terminal/parts'
import './layout.css'

const STATE_LABEL: Record<string, string> = {
  merge: 'MERGING',
  rebase: 'REBASING',
  'rebase-interactive': 'REBASING',
  'cherry-pick': 'CHERRY-PICKING',
  revert: 'REVERTING',
  bisect: 'BISECTING',
  am: 'APPLYING PATCHES'
}

export function StatusBar() {
  const tab = useActiveTab()
  const activePath = useApp((s) => s.activePath)
  const progress = useApp((s) => s.progress)
  const busy = useApp((s) => s.busy)
  const zoom = useApp((s) => s.settings.zoom || 1)
  const appInfo = useApp((s) => s.appInfo)
  const now = useNow(30_000)
  const agents = useApp((s) => s.groupView === AGENTS_VIEW)

  const prog = pickProgress(progress, activePath)
  const busyLabels = busyLabelsFor(busy, activePath)
  const state = tab?.info?.state ?? 'none'
  // A repository inside WSL runs its distribution's git, not Adar's own.
  const wsl = tab?.info?.wsl
  const percent = prog?.state.percent
  const zoomPct = Math.round(zoom * 100)

  let left: React.ReactNode
  if (prog) {
    left = (
      <span className="tb-status-progress" title={prog.state.message}>
        <span className="ui-spinner ui-spinner-sm" />
        <span className="tb-status-text">{prog.state.message || busyLabels[0] || 'Working…'}</span>
        {typeof percent === 'number' && (
          <>
            <span className="tb-status-bar" aria-hidden="true">
              <span className="tb-status-bar-fill" style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
            </span>
            <span className="tb-status-pct">{Math.round(percent)}%</span>
          </>
        )}
      </span>
    )
  } else if (busyLabels.length) {
    left = (
      <span className="tb-status-progress" title={busyLabels.join(' · ')}>
        <span className="ui-spinner ui-spinner-sm" />
        <span className="tb-status-text">{busyLabels.join(' · ')}</span>
      </span>
    )
  } else if (agents) {
    left = <span className="tb-status-text">Agents</span>
  } else if (tab) {
    left = (
      <span className="tb-status-text tb-status-path" title={tab.path}>
        <bdi>{tildify(tab.path, appInfo?.homeDir)}</bdi>
      </span>
    )
  } else {
    left = <span className="tb-status-text">Ready</span>
  }

  return (
    <div className="tb-statusbar" role="status" aria-live="polite">
      <div className="tb-status-left">
        {state !== 'none' && !agents && (
          <span className="tb-status-state" title={`A ${state} is in progress`}>
            <TriangleAlert size={11} />
            {STATE_LABEL[state] ?? state.toUpperCase()}
          </span>
        )}
        {left}
      </div>
      <div className="tb-status-right">
        {agents ? <AgentsCount /> : <TerminalAttention />}
        {tab && !agents && (
          <span className="tb-status-item" title={tab.lastFetch ? new Date(tab.lastFetch).toLocaleString() : 'Not fetched in this session'}>
            <CloudDownload size={11} />
            {tab.lastFetch ? `fetched ${relativeTime(Math.floor(tab.lastFetch / 1000), now)}` : 'not fetched yet'}
          </span>
        )}
        {zoomPct !== 100 && (
          <button className="tb-status-item tb-status-btn" title="Zoom — click to reset to 100%" onClick={() => runCommand('zoom-reset')}>
            {zoomPct}%
          </button>
        )}
        {wsl && (
          <span className="tb-status-item" title={`This repository uses the git of ${wsl.distro}`}>
            WSL {wsl.distro} · git {formatGitVersion(wsl.gitVersion)}
          </span>
        )}
      </div>
    </div>
  )
}
