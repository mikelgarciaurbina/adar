import { agentFor, agentName, askAgent, whereOf, type Place } from '@renderer/components/agents/ask'
import type { MenuItem } from '@renderer/components/common/ContextMenu'
import { prompt } from '@renderer/components/common/dialogs'
import { toast } from '@renderer/components/common/toast'
import { useTerminals } from '@renderer/components/terminal/terminalStore'
import { showTerminal } from './terminal'

export function askItems(place: Place | null): MenuItem[] {
  const id = place && agentFor(place.repo)
  if (!place || !id) return []
  const name = agentName(useTerminals.getState().infos[id])
  return [{ label: `Ask ${name} About This Line…`, onClick: () => void askAbout(id, name, place) }]
}

async function askAbout(id: string, name: string, place: Place): Promise<void> {
  const question = await prompt({ title: `Ask ${name}`, label: whereOf(place), placeholder: 'What about this line?', confirmLabel: 'Ask' })
  if (!question?.trim()) return
  const done = askAgent(id, place, question)
  if (!done) return void toast.info(`${name} is not running any more`)
  if (done === 'waits') return void toast.info(`${name} is busy: your question will be in its terminal when it stops`)
  showTerminal(useTerminals.getState().infos[id].owner, id)
}
