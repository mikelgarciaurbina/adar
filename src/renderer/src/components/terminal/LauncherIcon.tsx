import { Play, SquareTerminal } from 'lucide-react'
import { agentOfCommand, type AgentKind, type TerminalLauncher } from '@shared/terminal'
import { MARKS } from '../../../../../packages/core/marks'

export function AgentIcon({ agent, size = 14 }: { agent: AgentKind; size?: number }) {
  return (
    <svg className={`tm-mark tm-mark-${agent}`} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden="true">
      <path d={MARKS[agent]} />
    </svg>
  )
}

export function LauncherIcon({ launcher, size = 14 }: { launcher: Pick<TerminalLauncher, 'command'> | null; size?: number }) {
  if (!launcher) return <SquareTerminal size={size} />
  const agent = agentOfCommand(launcher.command)
  return agent ? <AgentIcon agent={agent} size={size} /> : <Play size={size} />
}
