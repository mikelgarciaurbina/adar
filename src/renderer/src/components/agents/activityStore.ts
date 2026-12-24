import { useEffect } from 'react'
import { create } from 'zustand'
import { api } from '@renderer/api/client'
import { useWorktrees } from '@renderer/actions/worktrees'
import { agentIn } from '@renderer/components/terminal/model'
import { useTerminals } from '@renderer/components/terminal/terminalStore'
import { useApp, type RepoTab } from '@renderer/store/appStore'
import type { AgentRunState } from '@shared/terminal'
import { deliver } from './ask'
import { committedFiles, readTurn, startTurn, touchedFiles, type Look, type Turn } from './turn'
import { changedFiles, tabOf } from './board'

const AWAY_MS = 3000
const FINISHED_EVERY = 5
/** The watcher tells the last changes a moment after the agent says it is done. */
const SETTLE_MS = 1500

interface ActivityState {
  turns: Record<string, Turn>
  folded: Record<string, true>
  /** The commit message being written in each terminal's card. */
  messages: Record<string, string>
}

const FOLDED_KEY = 'adar.activity.folded'

function storedFolds(): Record<string, true> {
  try {
    const ids = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]') as unknown
    return Array.isArray(ids) ? Object.fromEntries(ids.map((id) => [String(id), true])) : {}
  } catch {
    return {}
  }
}

export const useActivity = create<ActivityState>()(() => ({ turns: {}, folded: storedFolds(), messages: {} }))

function setFolds(folded: Record<string, true>): void {
  if (folded === useActivity.getState().folded) return
  useActivity.setState({ folded })
  try {
    localStorage.setItem(FOLDED_KEY, JSON.stringify(Object.keys(folded)))
  } catch {
    return
  }
}

function lookOf(tab: RepoTab): Look | null {
  if (!tab.refs || !tab.status) return null
  const head = tab.refs.head
  const current = tab.refs.branches.find((b) => b.name === head.branch)
  const remote = current?.upstream && tab.refs.remotes.find((r) => r.name === current.upstream)
  return {
    branch: head.branch,
    head: head.sha,
    branches: Object.fromEntries(tab.refs.branches.map((b) => [b.name, b.sha])),
    remotes: tab.refs.remotes.map((r) => r.name),
    upstream: remote ? { name: remote.name, sha: remote.sha } : null,
    files: changedFiles(tab.status),
    commits: tab.commits
  }
}

const tabAt = (repo: string) => useApp.getState().tabs.find((t) => t.path === repo)
const turnOf = (id: string) => useActivity.getState().turns[id] as Turn | undefined

function update(id: string, start: number, change: (turn: Turn) => Turn): void {
  const turn = turnOf(id)
  if (!turn || turn.start !== start) return
  const next = change(turn)
  if (next !== turn) useActivity.setState((s) => ({ turns: { ...s.turns, [id]: next } }))
}

function without<T>(map: Record<string, T>, id: string): Record<string, T> {
  if (!(id in map)) return map
  const { [id]: _gone, ...rest } = map
  return rest
}

export function foldActivity(id: string, fold: boolean): void {
  const { folded } = useActivity.getState()
  setFolds(fold ? { ...folded, [id]: true } : without(folded, id))
}

export const writeMessage = (id: string, text: string): void => useActivity.setState((s) => ({ messages: text ? { ...s.messages, [id]: text } : without(s.messages, id) }))

/** Terminals that began to work before their shell said which program it runs. */
const unnamed = new Set<string>()
let started = false
const states = new Map<string, AgentRunState | null>()
const worktrees = new Map<string, Promise<Set<string>>>()
const ending = new Map<string, number>()
const readingAway = new Set<string>()
const read = new Map<string, { status: unknown; refs: unknown; commits: unknown; turn: number }>()

function begin(id: string, repo: string, start: number, found: boolean): void {
  const tab = tabAt(repo)
  const turn = startTurn(repo, start, found || !tab ? null : lookOf(tab), turnOf(id))
  useActivity.setState((s) => ({ turns: { ...s.turns, [id]: turn } }))
  void api.getIdentity(repo).then(({ email }) => update(id, start, (t) => ({ ...t, me: email })), () => undefined)
  if (tab && turn.last) read.set(id, { status: tab.status, refs: tab.refs, commits: tab.commits, turn: start })
  else read.delete(id)
  if (found) worktrees.delete(id)
  else worktrees.set(id, useWorktrees.getState().load(repo).then((list) => new Set(list.map((w) => w.path))))
}

async function findAway(id: string, turn: Turn): Promise<void> {
  const before = await worktrees.get(id)
  if (!before?.size) return
  const now = (await useWorktrees.getState().load(turn.repo)).filter((w) => !w.missing)
  // A listing that failed is an empty one: a repository has its own folder at least.
  if (!now.length) return
  const own = now.find((w) => w.path === turn.away?.path)
  const made = own && turn.away?.files.some((f) => !f.committed) ? own : (now.find((w) => !before.has(w.path)) ?? own)
  update(id, turn.start, (t) => (made?.path === t.away?.path ? t : { ...t, away: made ? { path: made.path, name: made.name, branch: made.branch, files: [] } : null }))
}

async function readAway(id: string, turn: Turn): Promise<void> {
  if (!turn.away) return
  const { path } = turn.away
  const files = changedFiles(await api.getStatus(path))
  if (turn.state !== 'working') {
    const here = new Set(files.map((f) => f.path))
    return update(id, turn.start, (t) => (t.away?.path !== path || t.away.files.every((f) => f.committed || here.has(f.path)) ? t : { ...t, away: { ...t.away, files: t.away.files.filter((f) => f.committed || here.has(f.path)) } }))
  }
  const times = await api.getFileTimes(path, files.map((f) => f.path))
  update(id, turn.start, (t) => {
    if (t.away?.path !== path) return t
    const next = [...touchedFiles(files, times, t.from, new Set(), t.away.files, Date.now()), ...committedFiles(t.away.files, files, t.commits.filter((c) => c.away))]
    return JSON.stringify(next) === JSON.stringify(t.away.files) ? t : { ...t, away: { ...t.away, files: next } }
  })
}

let polls = 0

function pollAway(): void {
  if (!useApp.getState().settings.terminalActivity) return
  const slow = ++polls % FINISHED_EVERY === 0
  for (const [id, turn] of Object.entries(useActivity.getState().turns)) {
    if (!turn.away || readingAway.has(id) || (turn.state !== 'working' && (!slow || turn.away.files.every((f) => f.committed)))) continue
    readingAway.add(id)
    void readAway(id, turn)
      .catch(() => findAway(id, turn))
      .catch(() => undefined)
      .finally(() => readingAway.delete(id))
  }
}

/** Only the first end counts: a finished terminal on screen is seen, and so idle, at once. */
function end(id: string, start: number, state: 'finished' | 'stopped'): void {
  if (ending.get(id) === start) return
  ending.set(id, start)
  setTimeout(() => {
    void (async () => {
      const turn = turnOf(id)
      if (turn?.start === start) await findAway(id, turn).then(() => readAway(id, turnOf(id) ?? turn)).catch(() => undefined)
      if (ending.get(id) === start) ending.delete(id)
      const now = states.get(id)
      if (now !== 'working' && now !== 'needs-you') update(id, start, (t) => ({ ...t, state }))
    })()
  }, SETTLE_MS)
}

async function look(id: string): Promise<void> {
  const turn = turnOf(id)
  const tab = turn && tabAt(turn.repo)
  if (!turn || !tab || tab.loading.refs || tab.loading.log || tab.loading.status) return
  const was = read.get(id)
  if (was && was.turn === turn.start && was.status === tab.status && was.refs === tab.refs && was.commits === tab.commits) return
  const now = lookOf(tab)
  if (!now) return
  read.set(id, { status: tab.status, refs: tab.refs, commits: tab.commits, turn: turn.start })
  if (was && was.refs !== tab.refs && turn.state === 'working') void findAway(id, turn).catch(() => undefined)
  const times = turn.state === 'working' && now.files.length ? await api.getFileTimes(turn.repo, now.files.map((f) => f.path)).catch(() => null) : {}
  if (!times) return
  if (read.get(id)?.status !== tab.status || read.get(id)?.refs !== tab.refs) return
  update(id, turn.start, (t) => readTurn(t, now, times, Date.now()))
}

export function followAgents(): void {
  const { infos, ready } = useTerminals.getState()
  if (!ready) return
  const { tabs } = useApp.getState()
  for (const info of Object.values(infos)) {
    const was = states.get(info.id) ?? null
    states.set(info.id, info.state)
    if (was === info.state && !unnamed.has(info.id)) continue
    const turn = turnOf(info.id)
    unnamed.delete(info.id)
    if (info.state === 'working' && (was !== 'needs-you' || !turn)) {
      const tab = tabOf(info, tabs)
      const repo = tab?.info?.plain ? undefined : tab?.path
      if (!agentIn(info)) unnamed.add(info.id)
      else if (repo) begin(info.id, repo, info.since ?? Date.now(), !started)
    } else if (info.state !== 'working' && info.state !== 'needs-you' && turn?.state === 'working') {
      end(info.id, turn.start, info.state === 'finished' ? 'finished' : 'stopped')
    }
  }
  if (!started && Object.keys(infos).length) setFolds(Object.fromEntries(Object.entries(useActivity.getState().folded).filter(([id]) => infos[id])))
  started = true
  for (const id of states.keys()) {
    if (infos[id]) continue
    states.delete(id)
    unnamed.delete(id)
    ending.delete(id)
    worktrees.delete(id)
    read.delete(id)
    foldActivity(id, false)
    useActivity.setState((s) => ({ turns: without(s.turns, id), messages: without(s.messages, id) }))
  }
}

export function useAgentActivity(): void {
  useEffect(() => {
    const lookAll = () => {
      for (const id of Object.keys(useActivity.getState().turns)) void look(id)
    }
    followAgents()
    const offs = [
      useTerminals.subscribe((s, p) => {
        if (s.infos !== p.infos || s.ready !== p.ready) followAgents()
        if (s.infos !== p.infos) deliver()
      }),
      useApp.subscribe((s, p) => {
        if (s.tabs !== p.tabs) lookAll()
      })
    ]
    // Nothing watches a worktree with no tab.
    const timer = setInterval(pollAway, AWAY_MS)
    return () => {
      clearInterval(timer)
      offs.forEach((off) => off())
    }
  }, [])
}
