import { useEffect, useState } from 'react'
import { Bot, ChevronDown, ChevronRight, Eye, MessageCircleQuestion, Plus, SquareTerminal } from 'lucide-react'
import { showWorktree, startAgent } from '@renderer/actions/agents'
import { openDiff } from '@renderer/actions/git'
import { showTerminal } from '@renderer/actions/terminal'
import { openWorkReview, reviewTurn } from '@renderer/actions/workReview'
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
import { ActivityRows } from './Activity'
import { useActivity } from './activityStore'
import { itemsOf, reviewOf, turnWords } from './turn'
import { useBoard } from './AgentsButton'
import { changedFiles, howLong, type AgentRow, type Lane } from './board'

const WORD: Record<Lane, string> = { 'needs-you': 'Asks you', working: 'Working', finished: 'Finished', idle: 'Idle' }

const MOST_ROWS = 100

function Changes({ row }: { row: AgentRow }) {
  const turn = useActivity((s) => s.turns[row.id])
  const folder = row.files ? `${row.files} in the folder` : row.ahead ? `${pluralize(row.ahead, 'commit')} to push` : ''
  return (
    <span className="ag-changes">
      {turn && <span className="ag-changes-turn">{turnWords(turn)}</span>}
      {folder && <span>{folder}</span>}
    </span>
  )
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
                <Changes row={r} />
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
  const turn = useActivity((s) => s.turns[row.id])
  const items = turn ? itemsOf(turn) : []
  const touched = new Set(turn?.files.filter((f) => !f.committed).map((f) => f.path))
  const rest = turn ? files.filter((f) => !touched.has(f.path)) : files
  const review = turn && reviewOf(turn)
  const [unfolded, setUnfolded] = useState(false)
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
      {turn && items.length > 0 && (
        <>
          <div className="ag-files-title">Since you asked</div>
          <div className="ag-turn">
            <ActivityRows turn={turn} items={items.slice(0, MOST_ROWS)} />
            {items.length > MOST_ROWS && <div className="ag-card-more">and {items.length - MOST_ROWS} more</div>}
          </div>
        </>
      )}
      {repo && rest.length > 0 && turn && (
        <button className="ag-files-title ag-fold" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}>
          {unfolded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {rest.every((f) => turn.before?.has(f.path)) ? 'Changed before' : 'Other changes'} <span>{pluralize(rest.length, 'file')}</span>
        </button>
      )}
      {repo && rest.length > 0 && !turn && <div className="ag-files-title">{pluralize(rest.length, 'file')} changed in {row.place}</div>}
      {repo && rest.length > 0 && (!turn || unfolded) ? (
        <>
          <FileList
            files={rest}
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
      {repo && (files.length > 0 || review) && (
        <div className="ag-foot">
          <Button icon={<Eye size={14} />} onClick={() => void (turn && review ? reviewTurn(turn) : openWorkReview(repo))}>
            Review the changes
          </Button>
        </div>
      )}
    </aside>
  )
}
