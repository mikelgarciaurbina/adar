// Terminals end with Adar, and it quits for every update. What it needs to open them again is kept in a file of its
// own (<userData>/terminal/open.json): each one's id (the layout the window stores is by id), its folder and, where
// Claude Code or Codex is in a conversation, which one. When Adar starts again those agents are resumed and the other
// terminals get a new shell: no other program is ever run again, and nothing that was typed or shown is kept.

import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { agentOfCommand } from '@shared/terminal'

/** The agents Adar can take back to a conversation. */
export type ResumableAgent = 'claude' | 'codex'

/** A conversation of an agent's: its own id for it, always a UUID (it goes on a command line). */
export interface Conversation {
  agent: ResumableAgent
  id: string
}

export interface KeptTerminal {
  id: string
  owner: string
  cwd: string
  /** The launcher that started the agent; '' when it was typed by hand. */
  by: string
  conversation: Conversation | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isConversationId = (id: unknown): id is string => typeof id === 'string' && UUID.test(id)

/** Read what the last run kept; what is not a terminal of Adar's is left out. */
export function parseKept(v: unknown, max: number): KeptTerminal[] {
  const out: KeptTerminal[] = []
  for (const raw of Array.isArray(v) ? v : []) {
    if (out.length >= max) break
    if (!raw || typeof raw !== 'object') continue
    const { id, owner, cwd, by, conversation } = raw as Record<string, unknown>
    if (typeof id !== 'string' || !/^t\d{1,9}-[0-9a-z]{1,16}$/.test(id) || out.some((k) => k.id === id)) continue
    if (typeof owner !== 'string' || !owner || owner.length > 4096) continue
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) continue
    const c = (conversation && typeof conversation === 'object' ? conversation : {}) as Record<string, unknown>
    const known = (c.agent === 'claude' || c.agent === 'codex') && isConversationId(c.id) ? { agent: c.agent, id: c.id } : null
    out.push({ id, owner, cwd, by: typeof by === 'string' ? by : '', conversation: known } as KeptTerminal)
  }
  return out
}

/**
 * The command that takes an agent back to a conversation. The options of the launcher that started it stay when they
 * are only options; anything else there (a prompt, which would be sent again, or another conversation) leaves the
 * program alone.
 */
export function resumeCommand({ agent, id }: Conversation, launcher = ''): string {
  const words = agentOfCommand(launcher) === agent ? launcher.trim().split(/\s+/) : [agent]
  const [program, ...options] = words
  const plain = options.every((w, i) => /^[\w./:@%+,=~-]+$/.test(w) && (w.startsWith('-') || (i > 0 && options[i - 1].startsWith('-') && !options[i - 1].includes('='))))
  const elsewhere = agent === 'claude' && options.some((w) => /^(-r|-c|--resume|--continue|--session-id|--from-pr|-p|--print)(=|$)/.test(w))
  const start = plain && !elsewhere ? words.join(' ') : program
  return agent === 'claude' ? `${start} --resume ${id}` : `${start} resume ${id}`
}

function run(file: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    // lsof ends with 1 when one of several processes is gone: what it printed still counts.
    execFile(file, args, { timeout: 4000, maxBuffer: 8_000_000, env: { PATH: '/usr/sbin:/usr/bin:/bin', LC_ALL: 'C' } }, (_err, stdout) => resolve(String(stdout ?? '')))
  })
}

/** The first Codex among a process and what it started, from `ps -axo pid=,ppid=,comm=`. */
export function codexProcess(ps: string, root: number): number | null {
  const children = new Map<number, number[]>()
  const names = new Map<number, string>()
  for (const line of ps.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    if (!m) continue
    names.set(Number(m[1]), path.basename(m[3].trim()))
    children.set(Number(m[2]), [...(children.get(Number(m[2])) ?? []), Number(m[1])])
  }
  const seen = new Set<number>()
  for (let level = [root]; level.length; level = level.flatMap((p) => children.get(p) ?? []).filter((p) => !seen.has(p))) {
    const found = level.find((p) => names.get(p) === 'codex')
    if (found) return found
    level.forEach((p) => seen.add(p))
  }
  return null
}

/** The files a process has open. */
async function openFiles(pid: number): Promise<string[]> {
  if (process.platform === 'linux') {
    const dir = `/proc/${pid}/fd`
    const fds = await fs.readdir(dir).catch(() => [])
    return (await Promise.all(fds.map((fd) => fs.readlink(path.join(dir, fd)).catch(() => '')))).filter(Boolean)
  }
  return (await run('/usr/sbin/lsof', ['-a', '-p', String(pid), '-Fn']))
    .split('\n')
    .filter((l) => l.startsWith('n/'))
    .map((l) => l.slice(1))
}

/** The conversation a file of Codex's is the record of ("rollout-<time>-<id>.jsonl"); '' for any other file, and for one of its subagents'. */
export function rolloutConversation(file: string, head: string): string {
  const id = /^rollout-.*-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$/i.exec(path.basename(file))?.[1] ?? ''
  // A subagent's record names the session it belongs to, which is another one.
  const session = /"session_id"\s*:\s*"([^"]*)"/.exec(head)?.[1]
  return isConversationId(id) && (!session || session === id) ? id : ''
}

/**
 * The conversation of the Codex that runs in a terminal, by the record it keeps open while it runs ('' when there is
 * none yet, or it cannot be told). Codex tells its terminal what it is doing, but not which conversation it is in.
 */
export async function codexConversation(shellPid: number): Promise<string> {
  const pid = codexProcess(await run('/bin/ps', ['-axo', 'pid=,ppid=,comm=']), shellPid)
  if (!pid) return ''
  let best = { id: '', at: -1 }
  for (const file of (await openFiles(pid)).filter((f) => path.basename(f).startsWith('rollout-'))) {
    try {
      const handle = await fs.open(file, 'r')
      try {
        const { bytesRead, buffer } = await handle.read(Buffer.alloc(4096), 0, 4096, 0)
        const id = rolloutConversation(file, buffer.subarray(0, bytesRead).toString('utf8'))
        const at = (await handle.stat()).mtimeMs
        if (id && at > best.at) best = { id, at }
      } finally {
        await handle.close()
      }
    } catch {
      // Gone meanwhile.
    }
  }
  return best.id
}
