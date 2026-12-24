import { useEffect, useRef, useState } from 'react'
import { Bot, Plus } from 'lucide-react'
import { showWorktree, startAgent } from '@renderer/actions/agents'
import { showTerminal } from '@renderer/actions/terminal'
import { openWorkReview, reviewTurn } from '@renderer/actions/workReview'
import { Button, EmptyState, IconButton } from '@renderer/components/common/Button'
import { showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { IconMark } from '@renderer/components/common/ProjectIcon'
import { useNow } from '@renderer/components/layout/hooks'
import { AgentIcon, LauncherIcon } from '@renderer/components/terminal/LauncherIcon'
import { offeredLaunchers } from '@renderer/components/terminal/model'
import { ReminderMark, StateDot } from '@renderer/components/terminal/parts'
import { LoneTerminal } from '@renderer/components/terminal/TerminalView'
import { focusTerminal, lookUpLaunchers, useTerminals } from '@renderer/components/terminal/terminalStore'
import { pluralize } from '@renderer/lib/format'
import { isEditableTarget } from '@renderer/lib/keys'
import { projectColor } from '@renderer/lib/tabGroups'
import { useApp } from '@renderer/store/appStore'
import { WebPane } from '@renderer/components/web/WebPane'
import { useWeb } from '@renderer/components/web/webStore'
import { AGENT_NAMES, agentOfCommand, groupOwner } from '@shared/terminal'
import { useUncommitted } from './Activity'
import { useActivity } from './activityStore'
import { reviewOf, turnWords } from './turn'
import { useBoard } from './AgentsButton'
import { changedFiles, howLong, type AgentRow } from './board'

function Changes({ row }: { row: AgentRow }) {
  const turn = useActivity((s) => s.turns[row.id])
  return turn ? <span className="ag-changes">{turnWords(turn)}</span> : null
}

function startItems(): MenuItem[] {
  const { tabs, settings } = useApp.getState()
  const { missing } = useTerminals.getState()
  return tabs.map((t): MenuItem => {
    const agents = offeredLaunchers(settings.terminalLaunchers, missing, t.path).filter((l) => agentOfCommand(l.command))
    return {
      label: t.name,
      disabled: !agents.length,
      submenu: agents.map((l) => ({ label: l.name, icon: <LauncherIcon launcher={l} />, onClick: () => startAgent(t.path, l.id) }))
    }
  })
}

export function AgentsView() {
  const board = useBoard()
  const tabs = useApp((s) => s.tabs)
  const now = useNow(30_000)
  const [chosen, setChosen] = useState<string | null>(null)
  const rows = board.lanes.flatMap((l) => l.rows)
  const row = rows.find((r) => r.id === chosen) ?? rows[0]
  const web = useWeb((s) => !!row && s.agent === row.id && !!s.pages[row.owner])
  const list = useRef<HTMLDivElement>(null)
  const repos = [...new Set(rows.flatMap((r) => r.repo ?? []))].join('\n')

  useEffect(() => void lookUpLaunchers(), [])
  useEffect(() => () => useWeb.setState({ agent: null }), [])
  // The first of the list is another one as soon as it is answered: never the terminal changed under who types.
  useEffect(() => setChosen(row?.id ?? null), [row?.id])
  useEffect(() => {
    for (const repo of repos ? repos.split('\n') : []) void useApp.getState().refresh(repo, ['status'])
  }, [repos])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isEditableTarget(e.target) || document.querySelector('.ui-backdrop, .ui-menu')) return
      e.preventDefault()
      useApp.getState().setGroupView(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onArrow = (e: React.KeyboardEvent): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const next = rows[rows.findIndex((r) => r.id === row?.id) + (e.key === 'ArrowDown' ? 1 : -1)]
    e.preventDefault()
    if (!next) return
    setChosen(next.id)
    list.current?.querySelector<HTMLElement>(`[data-agent="${CSS.escape(next.id)}"]`)?.focus()
  }

  if (!row)
    return (
      <div className="ag-view ag-none">
        <EmptyState icon={<Bot size={28} />} title="No agents running">
          <Button disabled={!tabs.length} onClick={(e) => showMenuBelow(e.currentTarget, startItems())}>
            Start an agent
          </Button>
        </EmptyState>
      </div>
    )
  return (
    <div className="ag-view">
      <div className="ag-main" hidden={web} ref={list} onKeyDown={onArrow}>
        <IconButton className="ag-start" label="Start an agent" disabled={!tabs.length} onClick={(e) => showMenuBelow(e.currentTarget, startItems())}>
          <Plus size={15} />
        </IconButton>
        {board.lanes.map((l) => (
          <section key={l.lane} aria-label={l.title}>
            <h2>
              {l.lane !== 'idle' && <StateDot state={l.lane} title={l.title} />}
              {l.title}
            </h2>
            {l.rows.map((r) => (
              <button
                key={r.id}
                className={`ag-row${r.id === row.id ? ' ag-row-on' : ''}`}
                aria-current={r.id === row.id}
                data-agent={r.id}
                onClick={() => {
                  setChosen(r.id)
                  focusTerminal(r.id)
                }}
                onDoubleClick={() => showTerminal(r.owner, r.id)}
              >
                <AgentIcon agent={r.agent} size={15} />
                <span className="ag-what">
                  <span className="ag-task">{r.task || AGENT_NAMES[r.agent]}</span>
                  <span className="ag-place">
                    <PlaceIcon row={r} />
                    {[r.place, r.branch].filter(Boolean).join(' / ')}
                  </span>
                </span>
                <Changes row={r} />
                <span className="ag-since">{howLong(r.since, now)}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
      <AgentPane key={row.id} row={row} />
      {web && <WebPane owner={row.owner} />}
    </div>
  )
}

function PlaceIcon({ row }: { row: AgentRow }) {
  const project = row.repo ?? row.owner
  const own = useApp((s) => s.settings.tabIcons[project])
  const color = useApp((s) => projectColor(s.settings, project))
  const group = useApp((s) => (row.repo ? undefined : s.settings.tabGroups.find((g) => groupOwner(g.id) === row.owner)))
  const icon = own ?? group?.icon
  return icon ? <IconMark icon={icon} color={color ?? group?.color ?? null} size={12} /> : null
}

export function AgentPane({ row }: { row: AgentRow }) {
  const reminders = useTerminals((s) => s.infos[row.id]?.reminders)
  const turn = useActivity((s) => s.turns[row.id])
  const hasCard = useUncommitted(row.id) !== null
  // What the card would say, when there is none: nothing was asked of the agent since Adar opened, or it is off.
  const files = useApp((s) => (hasCard ? 0 : changedFiles(s.tabs.find((t) => t.path === row.repo)?.status).length))
  const review = !hasCard && turn && reviewOf(turn)
  const { repo } = row
  return (
    <section className="ag-pane" aria-label={row.task || AGENT_NAMES[row.agent]}>
      <header className="ag-pane-head">
        <button className="ag-pane-place" data-tip="Show it in its project" onClick={() => showTerminal(row.owner, row.id)}>
          {row.place}
        </button>
        {reminders && <ReminderMark reminders={reminders} who={AGENT_NAMES[row.agent]} words />}
        {repo && files > 0 && (
          <button data-tip="Show the changes" onClick={() => void showWorktree(repo, repo, 'changes')}>
            {pluralize(files, 'file')}
          </button>
        )}
        {repo && (files > 0 || review) && (
          <Button size="sm" onClick={() => void (turn && review ? reviewTurn(turn) : openWorkReview(repo))}>
            Review
          </Button>
        )}
      </header>
      <LoneTerminal id={row.id} />
    </section>
  )
}
