import { useEffect, useState } from 'react'
import { Bot, Eye, MessageCircleQuestion, Plus, SquareTerminal } from 'lucide-react'
import { showWorktree, startAgent } from '@renderer/actions/agents'
import { openDiff } from '@renderer/actions/git'
import { showTerminal } from '@renderer/actions/terminal'
import { Button, EmptyState } from '@renderer/components/common/Button'
import { showMenuBelow, type MenuItem } from '@renderer/components/common/ContextMenu'
import { FileList } from '@renderer/components/details/FileList'
import { useNow } from '@renderer/components/layout/hooks'
import { repoColour } from '@renderer/components/pulls/InboxView'
import { AgentIcon, LauncherIcon } from '@renderer/components/terminal/LauncherIcon'
import { offeredLaunchers } from '@renderer/components/terminal/model'
import { StateDot } from '@renderer/components/terminal/parts'
import { lookUpLaunchers, useTerminals } from '@renderer/components/terminal/terminalStore'
import { pluralize } from '@renderer/lib/format'
import { groupLine } from '@renderer/lib/groupColors'
import { isEditableTarget } from '@renderer/lib/keys'
import { projectColor } from '@renderer/lib/tabGroups'
import { useApp } from '@renderer/store/appStore'
import { AGENT_NAMES, agentOfCommand } from '@shared/terminal'
import { useBoard } from './AgentsButton'
import { changedFiles, howLong, type AgentRow, type Lane } from './board'

const WORD: Record<Lane, string> = { 'needs-you': 'Asks you', working: 'Working', finished: 'Finished', idle: 'Idle' }

function changesOf(row: AgentRow): string {
  if (row.files) return `${pluralize(row.files, 'file')} changed`
  return row.ahead ? `${pluralize(row.ahead, 'commit')} to push` : ''
}

function Place({ row }: { row: AgentRow }) {
  const color = useApp((s) => (row.repo ? projectColor(s.settings, row.repo) : null))
  return (
    <span className="ag-place">
      <i style={{ background: color ? groupLine(color) : repoColour(row.repo ?? row.owner, row.place) }} />
      {row.place}
      {row.branch && <span className="ag-branch">{row.branch}</span>}
    </span>
  )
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
  const width = useApp((s) => s.settings.rightPanelWidth)
  const now = useNow(30_000)
  const [chosen, setChosen] = useState<string | null>(null)
  const rows = board.lanes.flatMap((l) => l.rows)
  const row = rows.find((r) => r.id === chosen) ?? rows[0]
  const repos = [...new Set(rows.flatMap((r) => r.repo ?? []))].join('\n')

  useEffect(() => void lookUpLaunchers(), [])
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

  const start = (
    <Button icon={<Plus size={14} />} disabled={!tabs.length} onClick={(e) => showMenuBelow(e.currentTarget, startItems())}>
      Start an agent
    </Button>
  )
  if (!row)
    return (
      <div className="ag-view ag-none">
        <EmptyState icon={<Bot size={28} />} title="No agents running">
          <p>The ones you start in a project’s terminal show here, with what each is doing.</p>
          {start}
        </EmptyState>
      </div>
    )
  return (
    <div className="ag-view">
      <div className="ag-main">
        <div className="ag-head">
          <h1>Agents</h1>
          {start}
        </div>
        {board.lanes.map((l) => (
          <section key={l.lane} aria-label={l.title}>
            <h2>
              {l.title} <span>{l.rows.length}</span>
            </h2>
            {l.rows.map((r) => (
              <button
                key={r.id}
                className={`ag-row${r.id === row.id ? ' ag-row-on' : ''}`}
                aria-current={r.id === row.id}
                onClick={() => setChosen(r.id)}
                onDoubleClick={() => showTerminal(r.owner, r.id)}
              >
                <span className="ag-mark">
                  <AgentIcon agent={r.agent} size={15} />
                </span>
                <span className="ag-what">
                  <span className="ag-task">{r.task || AGENT_NAMES[r.agent]}</span>
                  <Place row={r} />
                </span>
                <span className="ag-changes">{changesOf(r)}</span>
                <span className={`ag-state tm-state-${r.lane}`}>
                  {r.lane !== 'idle' && <StateDot state={r.lane} title={WORD[r.lane]} />}
                  {WORD[r.lane]}
                </span>
                <span className="ag-since">{howLong(r.since, now)}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
      <AgentDetail key={row.id} row={row} width={width} />
    </div>
  )
}

function AgentDetail({ row, width }: { row: AgentRow; width: number }) {
  const status = useApp((s) => s.tabs.find((t) => t.path === row.repo)?.status)
  const files = changedFiles(status)
  const { repo } = row
  const asks = row.lane === 'needs-you'
  const name = AGENT_NAMES[row.agent]
  const show = () => showTerminal(row.owner, row.id)
  return (
    <aside className="ag-detail" style={{ width }} aria-label={row.task || name}>
      <div className="ag-detail-head">
        <span className="ag-detail-task">
          <AgentIcon agent={row.agent} size={16} />
          {row.task || name}
        </span>
        <Place row={row} />
      </div>
      <div className="ag-detail-body">
        {asks ? (
          <div className="ag-asks">
            <span className="ag-asks-title">
              <MessageCircleQuestion size={14} /> Needs you
            </span>
            <p>{row.message || `${name} asked something and waits for your answer in its terminal.`}</p>
            <Button variant="primary" icon={<SquareTerminal size={14} />} onClick={show}>
              Answer in the terminal
            </Button>
          </div>
        ) : (
          <Button icon={<SquareTerminal size={14} />} onClick={show}>
            Show its terminal
          </Button>
        )}
      </div>
      {repo && files.length > 0 ? (
        <>
          <div className="ag-files-title">{pluralize(files.length, 'file')} changed in {row.place}</div>
          <FileList
            files={files}
            mode="path"
            ariaLabel="Files changed"
            onRowClick={(f) => {
              void showWorktree(repo, repo, 'changes').then(() => {
                if (f.status !== 'conflicted') openDiff(repo, { kind: status?.unstaged.some((u) => u.path === f.path) ? 'unstaged' : 'staged', path: f.path })
              })
            }}
          />
        </>
      ) : (
        <div className="ag-spacer" />
      )}
      {repo && files.length > 0 && (
        <div className="ag-foot">
          <Button icon={<Eye size={14} />} onClick={() => void showWorktree(repo, repo, 'changes')}>
            Review the changes
          </Button>
        </div>
      )}
    </aside>
  )
}
