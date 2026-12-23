// The menu bar panel (macOS): the agents in Adar's terminals, what waits for the user first, and the open projects
// with something to push or pull. Runs in its own window (src/main/menuBar.ts); a click on an agent shows its terminal
// in Adar, where it is answered: nothing is typed from here.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Ellipsis, RefreshCw } from 'lucide-react'
import { describeError, toErrorPayload } from '@shared/errors'
import { AGENT_NAMES, type TerminalInfo } from '@shared/terminal'
import { DEFAULT_SETTINGS, type AppSettings, type WorkingStatus } from '@shared/types'
import { api, menuBar, onAdarEvent } from '@renderer/api/client'
import { buildBoard, howLong, type AgentRow } from '@renderer/components/agents/board'
import { AgentIcon } from '@renderer/components/terminal/LauncherIcon'
import { StateDot } from '@renderer/components/terminal/parts'
import { useAccentTokens } from '@renderer/lib/colors'
import { pluralize } from '@renderer/lib/format'
import { groupInk, groupLine } from '@renderer/lib/groupColors'
import { projectColor } from '@renderer/lib/tabGroups'
import { fetchedLabel, fetchEach, toSync, type SyncRow } from './model'

function applyTheme(theme: AppSettings['theme']): void {
  const resolved = theme === 'system' ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : theme
  document.documentElement.dataset.theme = resolved
}

const byId = (list: TerminalInfo[]) => Object.fromEntries(list.map((t) => [t.id, t]))

interface Note {
  text: string
  repo: string
}

export function MenuBarPanel() {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [infos, setInfos] = useState<Record<string, TerminalInfo>>({})
  const [statuses, setStatuses] = useState<Record<string, WorkingStatus>>({})
  const [lastFetch, setLastFetch] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const [now, setNow] = useState(Date.now)
  const request = useRef(0)
  const heard = useRef(0)
  const rootRef = useRef<HTMLDivElement>(null)

  const reload = useCallback(async () => {
    const id = ++request.current
    const upTo = heard.current
    const [s, state] = await Promise.all([api.getSettings(), menuBar.menuBarState()])
    if (id !== request.current) return
    const full = { ...DEFAULT_SETTINGS, ...s }
    applyTheme(full.theme)
    if (upTo === heard.current) setInfos(byId(state.terminals))
    setSettings(full)
    setLastFetch(state.lastFetch)
    setNow(Date.now())
    // A folder with no repository, and one Adar has not opened yet, have nothing to say.
    const read = await Promise.all(full.openTabs.map(async (p) => [p, await api.getStatus(p).catch(() => null)] as const))
    if (id === request.current) setStatuses(Object.fromEntries(read.filter((r): r is [string, WorkingStatus] => !!r[1])))
  }, [])

  useEffect(() => {
    let timer = 0
    const again = () => void reload().catch((err: unknown) => console.error('[adar] menu bar', err))
    again()
    const off = onAdarEvent((ev) => {
      if (ev.type === 'menubar-shown') {
        setNote(null)
        again()
      } else if (ev.type === 'menubar-terminals') {
        heard.current += 1
        setNow(Date.now())
        setInfos(byId(ev.terminals))
      } else if (ev.type === 'repo-changed') {
        // Changes arrive in bursts (a pull touches refs, index and worktree).
        window.clearTimeout(timer)
        timer = window.setTimeout(again, 300)
      }
    })
    const minute = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => {
      off()
      window.clearTimeout(timer)
      window.clearInterval(minute)
    }
  }, [reload])

  // Fit the window to the panel.
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    const report = () => void menuBar.menuBarSetHeight(Math.ceil(el.getBoundingClientRect().height)).catch(() => undefined)
    const ro = new ResizeObserver(report)
    ro.observe(el)
    report()
    return () => ro.disconnect()
  }, [])

  useAccentTokens(settings?.accentColor ?? 'fern', undefined)
  const board = useMemo(() => {
    const tabs = (settings?.openTabs ?? []).map((path) => ({ path, name: path.split(/[\\/]/).filter(Boolean).pop() ?? path, status: statuses[path] ?? null, refs: null }))
    return buildBoard(infos, tabs, settings?.tabGroups ?? [])
  }, [infos, settings, statuses])
  const lanes = board.lanes.filter((l) => l.lane !== 'idle')
  const repos = Object.keys(statuses)
  const sync = settings ? toSync(settings.openTabs, statuses) : []
  const colorOf = (path: string) => (settings && projectColor(settings, path)) ?? null

  const run = async (key: string, repo: string, action: () => Promise<Note | null>) => {
    if (busy) return
    setBusy(key)
    setNote(null)
    try {
      setNote(await action())
    } catch (err) {
      setNote({ repo, text: describeError(err) })
    } finally {
      setBusy(null)
      void reload().catch(() => undefined)
    }
  }

  const fetchAll = () =>
    run('fetch', '', async () => {
      const failed = await fetchEach(repos, (p) => api.fetch(p, { all: true, prune: true }))
      return failed.length ? { repo: failed[0], text: `Could not fetch ${failed.map((p) => p.split(/[\\/]/).pop()).join(', ')}.` } : null
    })

  const act = (row: SyncRow) => {
    const { path, branch } = row
    if (row.action === 'open') return void menuBar.menuBarOpenInAdar(path)
    if (row.action === 'push')
      return void run(path, path, async () => {
        try {
          await api.push(path)
          return null
        } catch (err) {
          const p = toErrorPayload(err)
          if (!/rejected|non-fast-forward|fetch first/i.test(`${p.message}\n${p.stderr ?? ''}`)) throw err
          return { repo: path, text: `The remote has commits ${branch} does not have.` }
        }
      })
    void run(path, path, async () => {
      const res = await api.pull(path, { mode: settings?.defaultPullMode ?? 'ff-only' })
      if (res.ok) return null
      if (res.conflicts.length) return { repo: path, text: `The pull stopped on ${pluralize(res.conflicts.length, 'conflict')}.` }
      return { repo: path, text: /not possible to fast-forward|diverg/i.test(res.message) ? `${branch} and its remote have diverged.` : res.message.split('\n')[0] || 'The pull failed.' }
    })
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    void menuBar.menuBarHide()
  }

  return (
    <div className="mb-panel" ref={rootRef} onKeyDown={onKeyDown}>
      <div className="mb-body-scroll">
        {lanes.map((l) => (
          <section key={l.lane} aria-label={l.title}>
            <h2 className="mb-title">{l.title}</h2>
            {l.rows.map((r) => (
              <Agent key={r.id} row={r} now={now} color={colorOf(r.repo ?? r.owner)} />
            ))}
          </section>
        ))}
        {settings && !lanes.length && <p className="mb-quiet">{board.count ? 'No agent is working' : 'No agent is running'}</p>}
        {sync.length > 0 && (
          <section className="mb-sync" aria-label="To sync">
            <h2 className="mb-title">To sync</h2>
            {sync.map((row) => {
              const color = colorOf(row.path)
              return (
                <div key={row.path} className="mb-project">
                  <span className="mb-dot" style={color ? { background: groupLine(color) } : undefined} />
                  <span className="mb-project-name">{row.name}</span>
                  <span className="mb-project-branch">{row.branch}</span>
                  <button type="button" className="mb-btn mb-btn-small" disabled={!!busy} onClick={() => act(row)}>
                    {busy === row.path ? (row.action === 'push' ? 'Pushing…' : 'Pulling…') : row.action === 'open' ? 'Diverged: open' : `${row.action === 'push' ? 'Push' : 'Pull'} ${row.count}`}
                  </button>
                </div>
              )
            })}
          </section>
        )}
        {note && (
          <p className="mb-note" role="status">
            {note.text}{' '}
            <button type="button" className="mb-link" onClick={() => void menuBar.menuBarOpenInAdar(note.repo || null)}>
              Open in Adar
            </button>
          </p>
        )}
      </div>
      <footer className="mb-footer">
        {repos.length > 0 && (
          <>
            <span className="mb-fetched">{fetchedLabel(repos.flatMap((p) => lastFetch[p] ?? []), now)}</span>
            <button type="button" className={`mb-icon-btn${busy === 'fetch' ? ' mb-spinning' : ''}`} aria-label="Fetch every project" data-tip="Fetch every project" disabled={!!busy} onClick={() => void fetchAll()}>
              <RefreshCw size={14} />
            </button>
          </>
        )}
        <span className="mb-space" />
        <button type="button" className="mb-icon-btn" aria-label="Menu" data-tip="Notifications, settings, quit" onClick={() => void menuBar.menuBarShowMenu()}>
          <Ellipsis size={16} />
        </button>
        <button type="button" className="mb-btn" onClick={() => void menuBar.menuBarOpenInAdar(null)}>
          Open Adar
        </button>
      </footer>
    </div>
  )
}

function Agent({ row, now, color }: { row: AgentRow; now: number; color: Parameters<typeof groupInk>[0] | null }) {
  const place = [row.place, row.lane === 'finished' && row.files ? pluralize(row.files, 'file') : ''].filter(Boolean).join(' · ')
  return (
    <button type="button" className="mb-agent" onClick={() => void menuBar.menuBarOpenTerminal(row.id)}>
      {row.lane !== 'idle' && <StateDot state={row.lane} title={row.task || AGENT_NAMES[row.agent]} color={color ? groupInk(color) : undefined} />}
      <span className="mb-agent-task">{row.task || AGENT_NAMES[row.agent]}</span>
      <span className="mb-agent-age">{howLong(row.since, now)}</span>
      {row.lane === 'needs-you' && row.message && <span className="mb-agent-says">{row.message}</span>}
      <span className="mb-agent-place">
        <AgentIcon agent={row.agent} size={12} />
        {place}
      </span>
    </button>
  )
}
