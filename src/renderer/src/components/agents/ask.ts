import { create } from 'zustand'
import { platform } from '@renderer/api/client'
import { toast } from '@renderer/components/common/toast'
import { agentIn } from '@renderer/components/terminal/model'
import { putInto, useTerminals, workspaceOf } from '@renderer/components/terminal/terminalStore'
import { useApp } from '@renderer/store/appStore'
import { AGENT_NAMES, groupOwner, type TerminalInfo } from '@shared/terminal'
import type { DiffLine, DiffTarget } from '@shared/types'

export interface Place {
  repo: string
  path: string
  line: number
  removed?: boolean
  commit?: string
}

export const MAX_QUESTION = 2000

/** What an agent's prompt gets is one line of plain text: a line end would send it. */
const oneLine = (s: string): string => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim()

function pathFrom(cwd: string, repo: string, path: string): string {
  const base = cwd.replace(/\/+$/, '')
  if (repo === base) return path
  return repo.startsWith(`${base}/`) ? `${repo.slice(base.length + 1)}/${path}` : `${repo}/${path}`
}

export function whereOf(p: Place): string {
  return `${p.path}:${p.line}${p.removed ? ' (removed)' : ''}${p.commit ? ` in ${p.commit.slice(0, 7)}` : ''}`
}

export function askText(cwd: string, place: Place, question: string): string {
  const where = oneLine(whereOf({ ...place, path: pathFrom(cwd, place.repo, place.path) }))
  // "!", "/", "#" and "@" at the start are commands in the agents' prompts.
  return `${/^[\w.]|^\/[^/]+\//.test(where) ? '' : './'}${where} ${oneLine(question).slice(0, MAX_QUESTION)}`
}

export function placeOf(repo: string, target: DiffTarget, path: string, line: Pick<DiffLine, 'type' | 'oldLine' | 'newLine'>): Place | null {
  if (target.kind === 'compare' || target.kind === 'stash') return null
  const removed = line.type === 'del'
  const at = removed ? line.oldLine : line.newLine
  return at ? { repo, path, line: at, removed, commit: target.kind === 'commit' ? target.sha : undefined } : null
}

/** 'later' while it works or shows a choice, whose keys the question would press. */
export function takes(info: TerminalInfo | undefined): 'now' | 'later' | 'no' {
  if (platform === 'win32' || !agentIn(info)) return 'no'
  return info!.state === 'working' || info!.state === 'needs-you' ? 'later' : 'now'
}

export function agentName(info: TerminalInfo | undefined): string {
  const kind = agentIn(info)
  return kind ? AGENT_NAMES[kind] : ''
}

export function agentFor(repo: string): string | null {
  const { infos } = useTerminals.getState()
  const groups = useApp.getState().settings.tabGroups.filter((g) => g.repos.includes(repo)).map((g) => groupOwner(g.id))
  for (const owner of [repo, ...groups]) {
    const agents = Object.values(infos).filter((t) => t.owner === owner && takes(t) !== 'no')
    const ws = workspaceOf(owner)
    const front = ws.tabs.find((t) => t.id === ws.active)?.focused
    const best = agents.find((t) => t.id === front) ?? agents.sort((a, b) => b.startedAt - a.startedAt)[0]
    if (best) return best.id
  }
  return null
}

interface AskState {
  /** Questions waiting for the agent of each terminal to be free. */
  waiting: Record<string, readonly string[]>
}

export const useAsk = create<AskState>()(() => ({ waiting: {} }))

const setWaiting = (id: string, list: readonly string[]): void =>
  useAsk.setState(({ waiting: { [id]: _was, ...rest } }) => ({ waiting: list.length ? { ...rest, [id]: list } : rest }))

export function forgetQuestion(id: string, at: number): void {
  setWaiting(id, (useAsk.getState().waiting[id] ?? []).filter((_, i) => i !== at))
}

/** Put a question in the prompt of the agent running in a terminal; sending it is the user's Enter. */
export function askAgent(id: string, place: Place, question: string): 'put' | 'waits' | null {
  const info = useTerminals.getState().infos[id]
  const can = takes(info)
  if (can === 'no' || !oneLine(question)) return null
  const text = askText(info.cwd, place, question)
  if (can === 'later') {
    setWaiting(id, [...(useAsk.getState().waiting[id] ?? []), text])
    return 'waits'
  }
  put(id, [text])
  return 'put'
}

function put(id: string, list: readonly string[]): void {
  void putInto(id, `${list.join(' ')} `).then((said) => {
    if (said === 'busy') setWaiting(id, [...list, ...(useAsk.getState().waiting[id] ?? [])])
    else if (said === 'gone') giveBack(list)
  })
}

function giveBack(list: readonly string[]): void {
  toast.info('The agent ended before your question reached it', {
    duration: 0,
    actions: [{ label: 'Copy the question', onClick: () => void navigator.clipboard.writeText(list.join('\n')).catch(() => undefined) }]
  })
}

export function deliver(): void {
  const { infos } = useTerminals.getState()
  for (const [id, list] of Object.entries(useAsk.getState().waiting)) {
    const can = takes(infos[id])
    if (can === 'later') continue
    setWaiting(id, [])
    if (can === 'now') put(id, list)
    else giveBack(list)
  }
}
