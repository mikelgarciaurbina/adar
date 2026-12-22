// Nothing left to commit: where the branch stands and what may come next, instead of an empty panel.

import { Check, ChevronRight } from 'lucide-react'
import { runStep, situationOf, STEP_ICON } from '@renderer/actions/nextSteps'
import { useSafeToDelete } from '@renderer/actions/cleanup'
import { usePulls } from '@renderer/components/pulls/pullStore'
import { nextSteps, standing } from '@renderer/lib/nextSteps'
import type { RepoTab } from '@renderer/store/appStore'

export function AllClear({ tab }: { tab: RepoTab }) {
  // Read again when these change: what comes next depends on them.
  usePulls((s) => s.repos)
  useSafeToDelete((s) => s.safe[tab.path])
  const now = situationOf(tab)
  if (!now) return null
  return (
    <div className="det-panel det-clear">
      <div className="det-clear-head">
        <span className="det-clear-mark" aria-hidden="true">
          <Check size={20} />
        </span>
        <h2 className="det-clear-title">{now.hasCommits ? 'Everything is committed' : 'Nothing to commit yet'}</h2>
        <p className="det-clear-text">{standing(now)}</p>
      </div>
      {nextSteps(now).map((s) => (
        <button key={s.kind} type="button" className="det-step" onClick={() => runStep(tab.path, s.kind)}>
          <span className="det-step-icon">{STEP_ICON[s.kind]}</span>
          <span className="det-step-text">
            <span className="det-step-label">{s.label}</span>
            <span className="det-step-detail">{s.detail}</span>
          </span>
          <ChevronRight size={14} className="det-step-go" />
        </button>
      ))}
    </div>
  )
}
