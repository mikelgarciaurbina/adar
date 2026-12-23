import { useMemo } from 'react'
import { Bot } from 'lucide-react'
import { toggleAgents } from '@renderer/actions/agents'
import { agentIn } from '@renderer/components/terminal/model'
import { useTerminals } from '@renderer/components/terminal/terminalStore'
import { AGENTS_VIEW, useApp } from '@renderer/store/appStore'
import { buildBoard, type Board } from './board'
import './agents.css'

export function useBoard(): Board {
  const infos = useTerminals((s) => s.infos)
  const tabs = useApp((s) => s.tabs)
  const groups = useApp((s) => s.settings.tabGroups)
  return useMemo(() => buildBoard(infos, tabs, groups), [infos, tabs, groups])
}

export function AgentsButton() {
  const front = useApp((s) => s.groupView === AGENTS_VIEW)
  const any = useTerminals((s) => Object.values(s.infos).some((t) => agentIn(t)))
  const waiting = useTerminals((s) => Object.values(s.infos).filter((t) => t.state === 'needs-you' && agentIn(t)).length)
  if (!any && !front) return null
  const label = waiting ? `Agents: ${waiting} ${waiting === 1 ? 'needs' : 'need'} you` : 'Agents in every project'
  return (
    <button className={`ag-button${front ? ' ag-button-on' : ''}${waiting ? ' ag-button-waiting' : ''}`} data-tip={label} aria-label={label} aria-pressed={front} onClick={toggleAgents}>
      <Bot size={15} />
      {waiting > 1 && <span className="ui-badge ag-waiting">{waiting}</span>}
    </button>
  )
}
