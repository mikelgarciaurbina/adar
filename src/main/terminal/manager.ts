// The terminals Adar runs: each one a pseudo-terminal with the user's login shell (node-pty), started in a
// repository's or a tab group's folder, optionally with a launcher's program ("claude"). The manager keeps their
// recent output for the UI to paint when it starts drawing one, reads the output for signals (@shared/terminal:
// title, bell, what an agent says about itself) and tells the UI what each one is doing with 'terminal-info'
// events. Terminals outlive Adar's window: they end when closed, when their shell exits or when Adar quits.

import { randomUUID } from 'node:crypto'
import { mkdirSync, promises as fs, renameSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import type { IPty } from 'node-pty'
import { AdarError } from '@shared/errors'
import {
  ADAR_OSC,
  AGENT_NAMES,
  afterInput,
  afterSeen,
  afterSignal,
  afterTitle,
  agentIn,
  agentOfCommand,
  CLAUDE_APP,
  cleanText,
  TAKES_AGENT_STATE,
  titleState,
  typedOf,
  IDLE_RUN,
  MAX_TERMINALS,
  newScan,
  scanOutput,
  SHELL_LAUNCHER,
  type AgentKind,
  type RunState,
  type ScanState,
  type TerminalAttach,
  type TerminalInfo,
  type TerminalLauncher,
  type TerminalOpen,
  type TerminalSignal,
  type TerminalPut,
  type TerminalRun
} from '@shared/terminal'
import { parseReminders, type ReminderSeen } from '@shared/reminders'
import type { AdarEvent, AppSettings } from '@shared/types'
import { wslExecutable, wslTarget } from '../git/wsl'
import { writeJsonAtomic } from '../system/settings'
import { codexConversation, isConversationId, parseKept, resumeCommand, type Conversation, type KeptTerminal } from './reopen'
import { integrates, shellIntegration } from './shell'
import { TerminalReplay } from './replay'

type Pty = typeof import('node-pty')

export interface TerminalDeps {
  emit(event: AdarEvent): void
  settings(): Promise<
    Pick<AppSettings, 'terminalLaunchers' | 'terminalShellIntegration'> & Partial<Pick<AppSettings, 'terminalReopen' | 'openTabs' | 'tabGroups'>>
  >
  /** Where the agents' settings file is kept. */
  userDataDir: string
  appVersion: string
  /** Tests: another way to load node-pty, and no waiting between output and its event. */
  load?: () => Promise<Pty>
  flushMs?: number
  /** Tests: how long after a key a bell is still the shell's answer to it (default TYPING_BELL_MS). */
  typingBellMs?: number
  firstPromptMs?: number
  /** Tests: another way to know which conversation a Codex is in, and how long after it says something Adar looks. */
  codexConversation?: (shellPid: number) => Promise<string>
  codexLookMs?: number
}

/** A bell this soon after a key is the shell answering it (nothing to complete), not a call for attention. */
const TYPING_BELL_MS = 1500
/** The signals file is also looked at this often (file events are not reliable everywhere), and emptied past this size. */
const SIGNALS_POLL_MS = 1500
const SIGNALS_MAX_BYTES = 256_000
/** Output is sent on in batches: at most this often, or sooner when this much is waiting. */
const FLUSH_MS = 6
const FLUSH_AT = 64_000
/** Output sent and not yet drawn: above HIGH the program is paused, below LOW it goes on. */
const HIGH = 1_500_000
const LOW = 300_000
const PROCESS_POLL_MS = 1500
/** After the shell says it started a command, how long until the program is the one in front. */
const COMMAND_LOOK_MS = 150
const FIRST_PROMPT_MS = 4000
/** Codex starts the record of a conversation a moment after it starts to work on its first message. */
const CODEX_LOOK_MS = 1500
/** What is open is written down this long after it changed. */
const KEEP_MS = 400
/** How long a program is left with one row less, for it to notice and draw everything again. */
const REDRAW_MS = 120
const MAX_WRITE = 2_000_000

const invalid = (message: string) => new AdarError({ message, code: 'INVALID_ARGUMENT' })

/** A second display must not attach as the main window, reset its acknowledgement
 * count, or ever block a running shell. Only the mobile service installs this tap. */
export interface TerminalObserver {
  opened?(owner: string): void
  data(id: string, from: number, data: string): void
  local(id: string): void
  input?(id: string): void
  claudeSettings?(id:string,owner:string):string|undefined
  resize(id: string, cols: number, rows: number, temporary?: boolean): void
  exit(id: string, final?: { startedAt: number; offset: number; replay: string }): void
}

interface Session {
  info: TerminalInfo
  pty: IPty
  /** Dimensions to restore when a mobile width override ends. */
  desktopGrid?: { cols:number; rows:number }
  /** Its real rows, while it has one less to be drawn again. */
  redrawing?: { rows: number; timer: NodeJS.Timeout }
  scan: ScanState
  run: RunState
  /** The shell's own name ("zsh"): anything else in front is a program running. */
  shell: string
  /** The name its launcher gave it, for when an agent typed by hand is gone again; '' for a plain shell, and once something was typed into the shell that took over. */
  launcherName: string
  /** A launcher's program has not been seen in front yet: the login shell that starts it is no program of its own. */
  starting: boolean
  /** The launcher's program has ended: a shell took over. */
  over: boolean
  /** Its shell says when it is at its prompt (Adar's start-up files). */
  integrated: boolean
  agent: AgentKind | null
  /** Its shell said it is at its prompt, and nothing was typed since. */
  atPrompt: boolean
  /** It said so at least once: its start-up files, which may ask something, are over. */
  prompted: boolean
  /** Typed while it started and not sent: it waits at the first prompt. */
  typedAhead: boolean
  /** The launcher `run` just started in it, until its program is in front. */
  running: string
  /** The launcher whose program is in it, by id; '' for what was typed by hand. */
  by: string
  /** Claude Code's hooks have spoken for what runs in it: they say more than it tells its terminal. */
  hooked: boolean
  /** What Claude Code last told its terminal of itself; '' for one that does not. */
  told: string
  /** The conversation its agent is in, to go back to. */
  conversation: Conversation | null
  looking: NodeJS.Timeout | null
  replay: TerminalReplay
  outputOffset: number
  pending: string
  timer: NodeJS.Timeout | null
  /** When the user last typed into it. */
  lastInput: number
  /** A UI is drawing it: output goes out as events and is counted until acknowledged. */
  attached: boolean
  drawn: boolean
  unacked: number
  paused: boolean
  ended: boolean
  stopped?: () => void
}

/** Variables of Adar's own process that mean nothing, or the wrong thing, to a shell started from it. */
const DROPPED_ENV = /^(ELECTRON_|ADAR_|CHROME_|VITE_|npm_|ORIGINAL_XDG_|GOOGLE_API_KEY$|INIT_CWD$|NODE_ENV$|NODE_CHANNEL_FD$)/

/** What a terminal whose agent was typed by hand is called while Claude Code's hooks speak for it. */
const CLAUDE_NAME = AGENT_NAMES.claude
const NESTED_ENV = /^(CLAUDECODE$|CLAUDE_|ANTHROPIC_BASE_URL$|MCP_)/

/** "es-ES" → "es_ES.UTF-8": what a terminal app sets when the system gave the process no locale. */
export function defaultLang(locale: string): string {
  const m = /^([a-z]{2,3})[-_]([A-Za-z]{2})\b/.exec(locale)
  return m ? `${m[1].toLowerCase()}_${m[2].toUpperCase()}.UTF-8` : 'en_US.UTF-8'
}

/** The environment a terminal's shell starts with. */
export function terminalEnv(base: NodeJS.ProcessEnv, extra: Record<string, string>, version: string, locale: string): Record<string, string> {
  const env: Record<string, string> = {}
  // Started from inside an agent's session (a development run): its markers and its sign-in are not for the
  // agents run here, which must start as from a terminal of the user's own.
  const nested = base.CLAUDECODE !== undefined
  for (const [k, v] of Object.entries(base)) {
    if (typeof v !== 'string' || DROPPED_ENV.test(k) || (nested && NESTED_ENV.test(k))) continue
    env[k] = v
  }
  env.TERM = 'xterm-256color'
  env.COLORTERM = 'truecolor'
  env.TERM_PROGRAM = 'Adar'
  env.TERM_PROGRAM_VERSION = version
  if (process.platform !== 'win32' && !env.LANG && !env.LC_ALL) env.LANG = defaultLang(locale)
  return Object.assign(env, extra)
}

/** Over ssh a shell names a folder of the other machine. */
function isThisMachine(host: string | undefined): boolean {
  const name = (h: string) => h.toLowerCase().split('.')[0]
  return !host || name(host) === name(os.hostname())
}

/**
 * A shell line that tells Adar something from a hook: a line appended to the file it watches ($ADAR_SIGNALS), with
 * the terminal it is about. Hooks have no terminal of their own to print to; outside Adar's terminals the variable
 * is not there and the line does nothing.
 */
function sayLine(what: string): string {
  return `[ -n "$ADAR_SIGNALS" ] && printf '%s ${what}\\n' "$ADAR_TERMINAL" >> "$ADAR_SIGNALS"; true`
}

/** The same with a few words taken from the JSON the hook reads (the value of `key`; quotes inside it end the capture). */
function sayWith(what: string, key: string, prefix = ''): string {
  return (
    `[ -n "$ADAR_SIGNALS" ] || exit 0; m=$(sed -n 's/.*"${key}"[[:space:]]*:[[:space:]]*"\\([^"\\\\]*\\).*/\\1/p' | head -c 200 | tr -d '\\000-\\037'); ` +
    `printf '%s ${what} ${prefix}%s\\n' "$ADAR_TERMINAL" "$m" >> "$ADAR_SIGNALS"; true`
  )
}

const CONVERSATION = String.raw`s/.*"session_id"[[:space:]]*:[[:space:]]*"\([0-9A-Fa-f-]*\)".*/\1/p`

/**
 * A session starts: which conversation it is, when it goes back to one. A new one (`claude`, /clear) has nothing in it
 * to go back to until something is asked in it.
 */
function sayStart(): string {
  return (
    `[ -n "$ADAR_SIGNALS" ] || exit 0; i=$(tr -d '\\n'); c=-; ` +
    `printf '%s' "$i" | grep -Eq '"source"[[:space:]]*:[[:space:]]*"(resume|compact)"' && c=$(printf '%s' "$i" | sed -n '${CONVERSATION}'); ` +
    // Compacting happens in the middle of a turn too, which goes on.
    `printf '%s' "$i" | grep -Eq '"source"[[:space:]]*:[[:space:]]*"compact"' || printf '%s idle\\n' "$ADAR_TERMINAL" >> "$ADAR_SIGNALS"; ` +
    `printf '%s conversation %s\\n' "$ADAR_TERMINAL" "\${c:--}" >> "$ADAR_SIGNALS"; true`
  )
}

/** Something was asked: it works, in the conversation it says. What was asked stays in the hook. */
function sayPrompt(): string {
  return (
    `[ -n "$ADAR_SIGNALS" ] || exit 0; c=$(tr -d '\\n' | LC_ALL=C sed -n '${CONVERSATION}' | head -c 40); ` +
    `printf '%s working\\n%s conversation %s\\n' "$ADAR_TERMINAL" "$ADAR_TERMINAL" "\${c:--}" >> "$ADAR_SIGNALS"; true`
  )
}

/**
 * The end of a turn, and with it what the session has set for later: Claude Code hands this hook `session_crons`, a
 * list of `{ id, schedule, recurring, prompt }`. The list goes on as it is, from its first bracket to the end of the
 * line, for Adar to read (parseReminders); what each reminder will ask is taken out first, and nothing that comes
 * before the list (the agent's last message) is passed on. A Claude Code that hands over no list says nothing of it.
 */
function sayStop(): string {
  return (
    `[ -n "$ADAR_SIGNALS" ] || exit 0; ` +
    String.raw`c=$({ tr -d '\n'; echo; } | LC_ALL=C sed -E 's/"prompt"[[:space:]]*:[[:space:]]*"([^"\\]|\\.)*"/"prompt":""/g' | ` +
    String.raw`LC_ALL=C sed -n 's/.*"session_crons"[[:space:]]*:[[:space:]]*\[/[/p' | head -c 8000 | tr -d '\000-\037'); ` +
    String.raw`[ -n "$c" ] && printf '%s reminders %s\n' "$ADAR_TERMINAL" "$c" >> "$ADAR_SIGNALS"; ` +
    String.raw`printf '%s finished\n' "$ADAR_TERMINAL" >> "$ADAR_SIGNALS"; true`
  )
}

/**
 * Claude Code settings that make it say what it is doing: hooks for when a prompt is sent, when it asks for a
 * permission or a question, when a tool is done and when its turn ends (and what it has then set for later). Loaded
 * with `claude --settings <file>`, on top of the user's own settings; they do nothing outside Adar's terminals.
 */
export function claudeHooks(request?:string): unknown {
  const hook = (command: string, matcher?: string) => [{ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command }] }]
  return {
    hooks: {
      SessionStart: hook(sayStart()),
      UserPromptSubmit: hook(sayPrompt()),
      // It needs the user: a permission to give, a question, a plan to approve.
      PermissionRequest: [
        ...hook(sayWith('asks', 'tool_name', 'Permission to use ')),
        ...(request ? [{matcher:'Bash|Read|Edit|Write|AskUserQuestion',hooks:[{type:'command',command:request,timeout:55}]}] : [])
      ],
      PreToolUse: hook(sayLine('asks'), 'AskUserQuestion|ExitPlanMode'),
      Notification: hook(sayWith('notify', 'message'), 'permission_prompt|elicitation_dialog'),
      // A tool ran: whatever it was waiting for was answered.
      PostToolUse: hook(sayLine('working')),
      PostToolUseFailure: hook(sayLine('working')),
      Stop: hook(sayStop()),
      StopFailure: hook(sayLine('finished')),
      SessionEnd: hook(sayLine('idle'))
    }
  }
}

/** One line of the signals file: "<terminal> <what> [text]". */
export function parseSignalLine(line: string): { id: string; signal: TerminalSignal } | null {
  const m = /^(\S{1,64}) (working|asks|notify|finished|idle|reminders|conversation)(?: (.*))?$/.exec(line)
  if (!m) return null
  if (m[2] === 'reminders') {
    const reminders = parseReminders(m[3] ?? '')
    return reminders && { id: m[1], signal: { kind: 'reminders', reminders } }
  }
  if (m[2] === 'conversation') return m[3] === '-' || isConversationId(m[3]) ? { id: m[1], signal: { kind: 'conversation', id: m[3] === '-' ? '' : m[3] } } : null
  return { id: m[1], signal: { kind: 'agent', what: m[2] as 'working' | 'asks' | 'notify' | 'finished' | 'idle', message: cleanText(m[3] ?? '') } }
}

/** A launcher's command with what makes its agent report its state (nothing for programs Adar does not know). */
export function withAgentState(command: string, on: boolean): string {
  if (!on || process.platform === 'win32') return command
  const agent = agentOfCommand(command)
  if (agent === 'claude' && !/(^|\s)--settings(=|\s|$)/.test(command)) return `${command} --settings "$ADAR_CLAUDE_SETTINGS"`
  // Codex tells its terminal when a turn ends or it needs approval (a desktop notification: OSC 9).
  if (agent === 'codex' && !/tui\.notifications/.test(command)) return `${command} -c tui.notifications=true`
  return command
}

const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

interface SpawnPlan {
  file: string
  args: string[]
  cwd: string
  /** Typed into the shell once it runs (where the program cannot be given on the command line). */
  type?: string
  shell: string
}

/** How a terminal is started on this system: the login shell there, alone or running the launcher's command first. */
export function spawnPlan(
  cwd: string,
  command: string | null,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  /** The shell that takes over from a launcher reads Adar's start-up files too (they gave $ZDOTDIR back). */
  integrated = false
): SpawnPlan {
  if (platform === 'win32') {
    const wsl = wslTarget(cwd, platform)
    // A folder inside WSL: a shell of its distribution there.
    if (wsl) return { file: wslExecutable(env), args: ['-d', wsl.distro, '--cd', wsl.linux], cwd: os.homedir(), type: command ?? undefined, shell: 'bash' }
    const file = env.COMSPEC && /powershell|pwsh/i.test(env.COMSPEC) ? env.COMSPEC : 'powershell.exe'
    return { file, args: ['-NoLogo'], cwd, type: command ?? undefined, shell: path.basename(file).replace(/\.exe$/i, '') }
  }
  const file = env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
  const shell = path.basename(file)
  if (!command) return { file, args: ['-l', '-i'], cwd, shell }
  // The program first, in a login shell that has read the user's files (PATH, aliases); the shell again when it ends.
  const line = `${command}; printf '\\033]${ADAR_OSC};adar;idle\\007'; ${integrated ? 'ZDOTDIR="$ADAR_ZDOTDIR" ' : ''}exec ${shellQuote(file)} -l -i`
  return { file, args: ['-l', '-i', '-c', line], cwd, shell }
}

/** node-pty, loaded when the first terminal is asked for (a native module: nothing else waits for it). */
async function loadPty(): Promise<Pty> {
  const unwrap = (mod: Pty | { default: Pty }): Pty => ('spawn' in mod ? mod : mod.default)
  try {
    return unwrap(await import('node-pty'))
  } catch (err) {
    // A development build made outside the project (scripts/e2e.sh) finds its dependencies where it was started.
    if (!(process as { defaultApp?: boolean }).defaultApp) throw err
    return unwrap(createRequire(path.join(process.cwd(), 'package.json'))('node-pty') as Pty)
  }
}

export class TerminalManager {
  private readonly sessions = new Map<string, Session>()
  private seq = 0
  private pty: Promise<Pty> | null = null
  private poll: NodeJS.Timeout | null = null
  private hooksFile: Promise<string> | null = null
  /** The file hooks append to, how far it was read, and what watches it. */
  private signals: Promise<string> | null = null
  private signalsRead = 0
  private signalsWatch: FSWatcher | null = null
  private signalsPoll: NodeJS.Timeout | null = null
  private readingSignals = false
  /** The terminals of the last run were opened again (or there were none): from now on what is open is written down. */
  private reopened: Promise<void> | null = null
  private keeping = false
  private keepTimer: NodeJS.Timeout | null = null
  /** Adar is quitting: nothing starts any more, and the window is not told that each terminal ends (it would forget where they were). */
  private disposed = false
  private closing?: Promise<void>
  private observer?: TerminalObserver

  constructor(private readonly deps: TerminalDeps) {}

  observe(observer?: TerminalObserver): void {
    this.observer = observer
  }

  snapshot(id: string) {
    const s = this.get(id)
    if (s.ended) throw invalid('Terminal ended')
    return {
      owner: s.info.owner, startedAt: s.info.startedAt, replay: s.replay.text, initial: s.replay.initial, mouse: s.replay.mouse, cut: s.replay.cut, offset: s.outputOffset,
      cols: s.pty.cols || 80, rows: s.redrawing?.rows || s.pty.rows || 24, temporary: !!s.desktopGrid
    }
  }

  private load(): Promise<Pty> {
    if (!this.pty) {
      this.pty = (this.deps.load ? this.deps.load() : loadPty()).catch((err) => {
        this.pty = null
        throw new AdarError({ message: `Terminals cannot start on this system: ${err instanceof Error ? err.message : String(err)}`, code: 'UNKNOWN' })
      })
    }
    return this.pty
  }

  /** The agents' settings file, written once per run. */
  private claudeSettings(): Promise<string> {
    if (!this.hooksFile) {
      const file = path.join(this.deps.userDataDir, 'terminal', 'claude-hooks.json')
      this.hooksFile = writeJsonAtomic(file, claudeHooks()).then(
        () => file,
        () => {
          this.hooksFile = null
          return ''
        }
      )
    }
    return this.hooksFile
  }

  /** The file agents' hooks write to, emptied once per run and watched from then on; '' when it cannot be made. */
  private signalsFile(): Promise<string> {
    if (!this.signals) {
      const file = path.join(this.deps.userDataDir, 'terminal', 'signals')
      this.signals = fs
        .mkdir(path.dirname(file), { recursive: true })
        .then(() => fs.writeFile(file, '', { mode: 0o600 }))
        .then(
          () => {
            this.signalsRead = 0
            try {
              this.signalsWatch = watch(file, () => void this.readSignals(file))
              this.signalsWatch.on('error', () => undefined)
            } catch {
              this.signalsWatch = null
            }
            // File events are not to be trusted everywhere: a slow look as well.
            this.signalsPoll = setInterval(() => void this.readSignals(file), SIGNALS_POLL_MS)
            this.signalsPoll.unref?.()
            return file
          },
          () => {
            this.signals = null
            return ''
          }
        )
    }
    return this.signals
  }

  /** Read what was appended since the last look, a whole line at a time. */
  private async readSignals(file: string): Promise<void> {
    if (this.readingSignals) return
    this.readingSignals = true
    try {
      const handle = await fs.open(file, 'r')
      try {
        const { size } = await handle.stat()
        if (size < this.signalsRead) this.signalsRead = 0
        if (size === this.signalsRead) return
        const buf = Buffer.alloc(Math.min(size - this.signalsRead, 1_000_000))
        const { bytesRead } = await handle.read(buf, 0, buf.length, this.signalsRead)
        const end = buf.subarray(0, bytesRead).lastIndexOf(0x0a)
        if (end < 0) return
        this.signalsRead += end + 1
        for (const line of buf.subarray(0, end).toString('utf8').split('\n')) {
          const parsed = parseSignalLine(line)
          const s = parsed && this.sessions.get(parsed.id)
          if (!parsed || !s) continue
          // Only Claude Code's hooks write here: a shell it was typed into by hand is its terminal for now.
          if (!s.info.name && parsed.signal.kind === 'agent' && parsed.signal.what !== 'idle') s.info.name = CLAUDE_NAME
          s.hooked = true
          this.onSignal(s, parsed.signal)
        }
      } finally {
        await handle.close()
      }
      // Read to its end and grown large: start it again.
      if (this.signalsRead > SIGNALS_MAX_BYTES) {
        await fs.truncate(file, 0).catch(() => undefined)
        this.signalsRead = 0
      }
    } catch {
      /* the next change reads again */
    } finally {
      this.readingSignals = false
    }
  }

  /** Read the signals file now (tests). */
  async readSignalsNow(): Promise<void> {
    const file = await this.signalsFile()
    if (file) await this.readSignals(file)
  }

  async open(raw: unknown, beforeSpawn?:(launcher:TerminalLauncher|null)=>void): Promise<TerminalInfo> {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<TerminalOpen>
    if (typeof o.owner !== 'string' || !o.owner || o.owner.length > 4096) throw invalid('A terminal needs an owner')
    if (typeof o.cwd !== 'string' || !path.isAbsolute(o.cwd)) throw invalid('A terminal needs a folder')
    const cols = clamp(o.cols, 2, 500, 80)
    const rows = clamp(o.rows, 1, 300, 24)
    if (this.sessions.size >= MAX_TERMINALS) throw invalid(`Adar keeps at most ${MAX_TERMINALS} terminals open`)
    const stat = await fs.stat(o.cwd).catch(() => null)
    if (!stat?.isDirectory()) throw new AdarError({ message: `The folder ${o.cwd} does not exist`, code: 'NOT_FOUND' })

    const settings = await this.deps.settings()
    let launcher: TerminalLauncher | null = null
    if (o.launcher !== undefined && o.launcher !== SHELL_LAUNCHER) {
      launcher = settings.terminalLaunchers.find((l) => l.id === o.launcher) ?? null
      if (!launcher) throw invalid('Unknown launcher')
    }
    return this.start(`t${++this.seq}-${Date.now().toString(36)}`, { owner: o.owner, cwd: o.cwd, cols, rows }, launcher, settings, null, beforeSpawn)
  }

  /** Start a terminal: a shell, or one that runs `launcher`'s command first (going back to `conversation`, when it has one). */
  private async start(
    id: string,
    o: Pick<TerminalOpen, 'owner' | 'cwd' | 'cols' | 'rows'>,
    launcher: TerminalLauncher | null,
    settings: Awaited<ReturnType<TerminalDeps['settings']>>,
    conversation: Conversation | null = null,
    beforeSpawn?:(launcher:TerminalLauncher|null)=>void,
    reopened = false
  ): Promise<TerminalInfo> {
    const { cols, rows } = o
    const extra: Record<string, string> = { ADAR_TERMINAL: id }
    const posix = process.platform !== 'win32'
    // What agents need to say what they are doing: the file their hooks write to, and Claude Code's hooks.
    if (posix) {
      const [signals, hooks] = await Promise.all([this.signalsFile(), this.claudeSettings()])
      if (signals) extra.ADAR_SIGNALS = signals
      if (signals && hooks) extra.ADAR_CLAUDE_SETTINGS = hooks
    }
    const shell = process.env.SHELL || ''
    let integrated = false
    if (settings.terminalShellIntegration && integrates(shell)) {
      const env = await shellIntegration(this.deps.userDataDir, { userZdotdir: process.env.ZDOTDIR })
      if (env) {
        Object.assign(extra, env)
        integrated = true
      }
    }
    let command: string | null = null
    // With Adar's start-up files the shell itself starts the agents it knows that way, typed by hand or by a launcher.
    if (launcher) command = integrated ? launcher.command : withAgentState(launcher.command, !!extra.ADAR_CLAUDE_SETTINGS)
    const plan = spawnPlan(o.cwd, command, process.env, process.platform, integrated)
    const pty = await this.load()
    if (this.disposed) throw invalid('Adar is quitting')
    beforeSpawn?.(launcher)
    // Only the explicit Claude launcher is eligible, never a title, an OSC
    // notification or text typed at a shell prompt. Preserve custom settings.
    if (extra.ADAR_CLAUDE_SETTINGS && launcher && agentOfCommand(launcher.command)==='claude' &&
      !/(^|\s)--settings(=|\s|$)/.test(launcher.command)) {
      extra.ADAR_CLAUDE_SETTINGS=this.observer?.claudeSettings?.(id,o.owner) ?? extra.ADAR_CLAUDE_SETTINGS
    }
    // Terminals may be opened while this one loads: the limit is checked again by the time it exists.
    let proc: IPty
    try {
      proc = pty.spawn(plan.file, plan.args, {
        name: 'xterm-256color',
        cols,
        rows,
        cwd: plan.cwd,
        env: terminalEnv(process.env, extra, this.deps.appVersion, Intl.DateTimeFormat().resolvedOptions().locale)
      })
    } catch (err) {
      this.observer?.exit(id)
      throw new AdarError({ message: `Could not start ${plan.shell}: ${err instanceof Error ? err.message : String(err)}`, code: 'UNKNOWN' })
    }
    const s: Session = {
      info: {
        id,
        owner: o.owner,
        cwd: o.cwd,
        launcher: launcher?.id ?? SHELL_LAUNCHER,
        name: launcher?.name ?? '',
        process: launcher ? (agentOfCommand(launcher.command) ?? '') : plan.shell,
        title: '',
        command: '',
        busy: !!launcher,
        state: null,
        message: '',
        reminders: [],
        resumes: !!conversation,
        reopened: reopened ? (conversation ? 'resume' : 'shell') : undefined,
        startedAt: Date.now()
      },
      pty: proc,
      scan: newScan(),
      run: IDLE_RUN,
      shell: plan.shell,
      launcherName: launcher?.name ?? '',
      starting: !!launcher && process.platform !== 'win32',
      over: false,
      integrated,
      agent: launcher ? agentOfCommand(launcher.command) : null,
      atPrompt: false,
      prompted: false,
      typedAhead: false,
      running: '',
      by: launcher && launcher.id !== SHELL_LAUNCHER ? launcher.id : '',
      hooked: false,
      told: '',
      conversation,
      looking: null,
      replay: new TerminalReplay(),
      outputOffset: 0,
      pending: '',
      timer: null,
      lastInput: 0,
      attached: false,
      drawn: false,
      unacked: 0,
      paused: false,
      ended: false
    }
    if (agentIn(s.info)) s.info.agentRun = randomUUID()
    this.sessions.set(id, s)
    this.observer?.opened?.(o.owner)
    proc.onData((data) => this.onData(s, data))
    proc.onExit(({ exitCode, signal }) => this.onExit(s, exitCode, signal ?? 0))
    if (plan.type) setTimeout(() => !s.ended && proc.write(`${plan.type}\r`), 400)
    this.startPolling()
    this.keep()
    return { ...s.info }
  }

  private keptFile(): string {
    return path.join(this.deps.userDataDir, 'terminal', 'open.json')
  }

  /**
   * Once per run, before the window lists the terminals: open those there were when Adar last quit, with the ids they
   * had (the window's layout is by id) and Claude Code and Codex back in their conversations. Not on Windows, where
   * Adar does not know which conversation an agent is in.
   */
  reopen(): Promise<void> {
    return (this.reopened ??= this.openKept())
  }

  private async openKept(): Promise<void> {
    if (process.platform === 'win32') return
    try {
      const settings = await this.deps.settings()
      const raw = settings.terminalReopen ? await fs.readFile(this.keptFile(), 'utf8').catch(() => '[]') : '[]'
      const owners = new Set([...(settings.openTabs ?? []), ...(settings.tabGroups ?? []).map((g) => `group:${g.id}`)])
      for (const k of parseKept(JSON.parse(raw), MAX_TERMINALS)) {
        // Its tab was closed meanwhile, or its folder is gone.
        if (!owners.has(k.owner) || !(await fs.stat(k.cwd).catch(() => null))?.isDirectory()) continue
        const by = settings.terminalLaunchers.find((l) => l.id === k.by)
        const agent = k.conversation && {
          id: by?.id ?? SHELL_LAUNCHER,
          name: by?.name ?? AGENT_NAMES[k.conversation.agent],
          command: resumeCommand(k.conversation, by?.command)
        }
        await this.start(k.id, { owner: k.owner, cwd: k.cwd, cols: 80, rows: 24 }, agent, settings, k.conversation, undefined, true).catch(() => undefined)
      }
    } catch {
      // Not readable: they start anew.
    }
    // Quit while they were opening: what was kept stays as it was, for the next time.
    if (this.disposed) return
    this.keeping = true
    this.keep()
  }

  private kept(): KeptTerminal[] {
    return [...this.sessions.values()].map((s) => ({ id: s.info.id, owner: s.info.owner, cwd: s.info.cwd, by: s.conversation ? s.by : '', conversation: s.conversation }))
  }

  /** Write down what is open, a moment from now: an Adar that ends without quitting finds it too. */
  private keep(): void {
    if (!this.keeping || this.keepTimer) return
    this.keepTimer = setTimeout(() => {
      this.keepTimer = null
      if (this.keeping) void writeJsonAtomic(this.keptFile(), this.kept()).catch(() => undefined)
    }, KEEP_MS)
    this.keepTimer.unref?.()
  }

  /** The same now, before the terminals end with Adar. */
  private keepNow(): void {
    if (!this.keeping) return
    this.keeping = false
    if (this.keepTimer) clearTimeout(this.keepTimer)
    try {
      const file = this.keptFile()
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(`${file}.tmp`, JSON.stringify(this.kept(), null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
      renameSync(`${file}.tmp`, file)
    } catch {
      // What was written last stays.
    }
  }

  private setConversation(s: Session, conversation: Conversation | null): void {
    if (s.conversation?.id === conversation?.id) return
    const switched = !!s.conversation
    s.conversation = conversation
    this.change(s, { resumes: !!conversation }, switched)
    this.keep()
  }

  /** Codex says what it does, not in which conversation: look at the record it keeps open, a moment after it said something. */
  private lookUpCodex(s: Session): void {
    if (s.looking || process.platform === 'win32') return
    s.looking = setTimeout(() => {
      s.looking = null
      void (this.deps.codexConversation ?? codexConversation)(s.pty.pid).then(
        (id) => {
          this.readProcess(s)
          if (id && !s.ended && s.info.busy && s.agent === 'codex') this.setConversation(s, { agent: 'codex', id })
        },
        () => undefined
      )
    }, this.deps.codexLookMs ?? CODEX_LOOK_MS)
    s.looking.unref?.()
  }

  private get(id: unknown): Session {
    const s = typeof id === 'string' ? this.sessions.get(id) : undefined
    if (!s) throw new AdarError({ message: 'This terminal is no longer running', code: 'NOT_FOUND' })
    return s
  }

  /** Start drawing a terminal: its output so far, and from now on 'terminal-data' events. */
  attach(id: unknown): TerminalAttach {
    const s = this.get(id)
    this.flush(s)
    const again = s.drawn
    s.attached = s.drawn = true
    s.unacked = 0
    if (s.replay.cut) this.redraw(s.info.id)
    return { info: { ...s.info }, replay: s.replay.initial + s.replay.mouse + s.replay.text, again,
      ...(s.desktopGrid ? { mobileGrid: {cols:s.pty.cols,rows:s.redrawing?.rows ?? s.pty.rows} } : {}) }
  }

  /** The window went away or reloads: nothing draws the terminals now, so nothing may hold them back. */
  detachAll(): void {
    for (const s of this.sessions.values()) {
      s.attached = false
      s.unacked = 0
      this.resume(s)
    }
  }

  write(id: unknown, data: unknown): void {
    if (typeof id === 'string' && typeof data === 'string' && typedOf(data)) this.observer?.local(id)
    this.writeInput(id, data)
  }

  /** Called synchronously after the mobile service checks ownership and its keyboard lease. */
  writeRemote(id: string, data: string): void {
    const s = this.get(id)
    const expected = s.info.agentRun
    if (expected) {
      // The agent may have quit between the last poll and an incoming key.
      // In particular, never put the agent's pending Enter in a shell.
      this.readProcess(s)
      if (s.info.agentRun !== expected) throw invalid('Agent ended')
    }
    this.writeInput(id, data)
  }

  private writeInput(id: unknown, data: unknown): void {
    const s = this.get(id)
    if (typeof data !== 'string' || data.length > MAX_WRITE) throw invalid('Invalid input')
    if (s.ended) return
    if (typedOf(data)) this.observer?.input?.(s.info.id)
    s.pty.write(data)
    // Focus and mouse reports go to the program, but nobody typed them.
    if (!typedOf(data)) return
    s.lastInput = Date.now()
    if (typedOf(data) !== '\x0c') s.atPrompt = false
    if (!s.prompted) s.typedAhead = !/[\r\x03\x15]$/.test(typedOf(data))
    // Moving in a menu, or writing with it open, answers nothing: Claude Code says when it has its answer.
    if (s.told === 'asks' && s.run.state === 'needs-you') return
    this.setRun(s, afterInput(s.run, data))
  }

  /** On Windows the system does not say what runs in a terminal, so nothing is put there. */
  put(id: unknown, text: unknown, paste: boolean): TerminalPut {
    return this.insert(id, text, paste)
  }

  /** The mobile service has already checked the keyboard lease, session and agent grant. */
  putRemote(id: string, text: string, agentRun: string): TerminalPut {
    if (!agentRun) return 'gone'
    return this.insert(id, text, true, agentRun)
  }

  private insert(id: unknown, text: unknown, paste: boolean, remoteRun?: string): TerminalPut {
    const s = this.get(id)
    if (typeof text !== 'string' || text.length > MAX_WRITE || /\p{Cc}/u.test(text)) throw invalid('Invalid input')
    this.readProcess(s)
    if (process.platform === 'win32' || s.ended || !agentIn(s.info)) return 'gone'
    if (remoteRun && remoteRun !== s.info.agentRun) return 'gone'
    if (s.starting || s.run.state === 'working' || s.run.state === 'needs-you') return 'busy'
    if (!remoteRun) this.observer?.local(s.info.id)
    this.writeInput(id, paste ? `\x1b[200~${text}\x1b[201~` : text)
    return 'put'
  }

  /** Types nothing unless its shell said it waits for a command: only zsh does, and a shell's own `read` looks idle too. */
  async run(id: unknown, launcherId: unknown): Promise<TerminalRun> {
    const s = this.get(id)
    const typed = s.lastInput
    const launcher = (await this.deps.settings()).terminalLaunchers.find((l) => l.id === launcherId)
    if (!launcher) throw invalid('Unknown launcher')
    // Counted from its start: a start-up file that hands over to another shell never gets to a prompt of zsh's.
    const until = s.info.startedAt + (this.deps.firstPromptMs ?? FIRST_PROMPT_MS)
    if (!s.integrated) return (await this.unused(s, until)) ? 'unused' : 'taken'
    while (!s.prompted && !s.ended && s.lastInput === typed && Date.now() < until) await new Promise((done) => setTimeout(done, 50))
    this.readProcess(s)
    if (s.ended || s.starting || s.info.busy || !s.atPrompt) return 'taken'
    s.atPrompt = false
    s.running = launcher.name
    s.by = launcher.id
    s.launcherName = ''
    s.lastInput = Date.now()
    // Ctrl-U first: what was typed ahead while the last program ran would otherwise be part of the command.
    this.observer?.local(s.info.id)
    s.pty.write(`\x15${launcher.command}\r`)
    return 'runs'
  }

  /** A plain shell with nothing typed into it, once what its start-up files run is over (until `until` at most). */
  private async unused(s: Session, until: number): Promise<boolean> {
    const untouched = () => !s.ended && s.info.launcher === SHELL_LAUNCHER && !s.lastInput
    // Which program is in front is not known on Windows.
    if (process.platform === 'win32') return untouched()
    this.readProcess(s)
    while (untouched() && s.info.busy && Date.now() < until) {
      await new Promise((done) => setTimeout(done, 50))
      this.readProcess(s)
    }
    return untouched() && !s.info.busy
  }

  resize(id: unknown, cols: unknown, rows: unknown): void {
    const s = this.get(id)
    if (s.ended) return
    const grid = {cols:clamp(cols, 2, 500, 80),rows:clamp(rows, 1, 300, 24)}
    // The size it has already, said again by a window that starts drawing it.
    if (s.redrawing && !s.desktopGrid && grid.cols === s.pty.cols && grid.rows === s.redrawing.rows) return
    this.settle(s)
    if (s.desktopGrid) {
      s.desktopGrid=grid
      return
    }
    try {
      s.pty.resize(grid.cols,grid.rows)
      this.observer?.resize(s.info.id, s.pty.cols, s.pty.rows)
    } catch {
      // The process ended between the check and the call.
    }
  }

  /** Only the holder of a current keyboard lease may request this. Reads,
   * font changes and window rotation never resize a shared terminal. */
  narrowForMobile(id: string, expected: number, cols: number): void {
    const s = this.get(id)
    this.settle(s)
    if (s.ended || s.desktopGrid || !Number.isInteger(cols) || cols<20 || cols>=expected || s.pty.cols!==expected)
      throw invalid('Terminal size has changed')
    this.flush(s)
    const original = {cols:s.pty.cols,rows:s.pty.rows}
    s.pty.resize(cols,original.rows)
    s.desktopGrid=original
    this.gridChanged(s)
  }

  restoreDesktopGrid(id: string): void {
    const s = this.sessions.get(id)
    if (!s?.desktopGrid || s.ended) return
    this.settle(s)
    const {cols,rows}=s.desktopGrid
    this.flush(s)
    s.desktopGrid=undefined
    try { s.pty.resize(cols,rows) }
    catch { /* The process can exit while the phone disconnects. */ }
    this.gridChanged(s)
  }

  /** Have a program that draws the whole screen draw it all again: it does so when its size changes, and only then. */
  redraw(id: string): void {
    const s = this.sessions.get(id)
    if (!s || s.ended || s.redrawing) return
    const { cols, rows } = s.pty
    try { s.pty.resize(cols, rows > 2 ? rows - 1 : rows + 1) }
    catch { return /* It ended between the check and the call. */ }
    const timer = setTimeout(() => this.settle(s), REDRAW_MS)
    timer.unref?.()
    s.redrawing = { rows, timer }
  }

  private settle(s: Session): void {
    if (!s.redrawing) return
    const { rows, timer } = s.redrawing
    clearTimeout(timer)
    s.redrawing = undefined
    if (s.ended) return
    try { s.pty.resize(s.pty.cols, rows) }
    catch { /* It ended between the check and the call. */ }
  }

  private gridChanged(s: Session) {
    const {cols,rows}=s.pty
    const temporary=!!s.desktopGrid
    this.observer?.resize(s.info.id,cols,rows,temporary)
    this.deps.emit({type:'mobile-terminal-grid',id:s.info.id,cols,rows,temporary})
  }

  /** The UI drew this much output. */
  ack(id: unknown, chars: unknown): void {
    const s = typeof id === 'string' ? this.sessions.get(id) : undefined
    if (!s || typeof chars !== 'number' || !(chars > 0)) return
    s.unacked = Math.max(0, s.unacked - chars)
    if (s.unacked < LOW) this.resume(s)
  }

  /** The user looked at it. */
  seen(id: unknown): void {
    const s = typeof id === 'string' ? this.sessions.get(id) : undefined
    if (s) this.setRun(s, afterSeen(s.run))
  }

  close(id: unknown): void {
    const s = typeof id === 'string' ? this.sessions.get(id) : undefined
    if (!s) return
    this.kill(s)
  }

  list(): TerminalInfo[] {
    for (const s of this.sessions.values()) this.readProcess(s)
    return [...this.sessions.values()].map((s) => ({ ...s.info }))
  }

  /** Terminals with a program running (quitting asks first). */
  busyCount(): number {
    return this.list().filter((t) => t.busy).length
  }

  dispose(): Promise<void> {
    if (this.closing) return this.closing
    this.keepNow()
    this.disposed = true
    if (this.poll) clearInterval(this.poll)
    this.poll = null
    if (this.signalsPoll) clearInterval(this.signalsPoll)
    this.signalsPoll = null
    this.signalsWatch?.close()
    this.signalsWatch = null
    // Let node-pty run its native exit callbacks while Electron can still
    // service them. Killing the shells alone races teardown of the JS runtime.
    const sessions = [...this.sessions.values()].filter(s => !s.ended)
    this.closing = Promise.all(sessions.map(s => new Promise<void>(resolve => { s.stopped = resolve }))).then(() => undefined)
    for (const s of sessions) this.kill(s)
    this.sessions.clear()
    return this.closing
  }

  private kill(s: Session): void {
    if (s.ended) return
    try {
      s.pty.kill()
    } catch {
      // Already gone.
    }
  }

  private resume(s: Session): void {
    if (!s.paused || s.ended) return
    s.paused = false
    try {
      s.pty.resume()
    } catch {
      // Already gone.
    }
  }

  private onData(s: Session, data: string): void {
    for (const sig of scanOutput(s.scan, data)) this.onSignal(s, sig)
    s.replay.append(data)
    s.outputOffset += data.length
    this.observer?.data(s.info.id, s.outputOffset - data.length, data)
    if (!s.attached) return
    s.pending += data
    if (s.pending.length >= FLUSH_AT) this.flush(s)
    else if (!s.timer) s.timer = setTimeout(() => this.flush(s), this.deps.flushMs ?? FLUSH_MS)
  }

  private flush(s: Session): void {
    if (s.timer) clearTimeout(s.timer)
    s.timer = null
    if (!s.pending) return
    const data = s.pending
    s.pending = ''
    s.unacked += data.length
    this.deps.emit({ type: 'terminal-data', id: s.info.id, data })
    if (s.unacked > HIGH && !s.paused && !s.ended) {
      s.paused = true
      try {
        s.pty.pause()
      } catch {
        s.paused = false
      }
    }
  }

  private onSignal(s: Session, sig: TerminalSignal): void {
    if (sig.kind === 'title') {
      if (sig.title === s.info.title) return
      this.change(s, { title: sig.title })
      const said = titleState(s.agent, sig.title)
      if (said) this.setRun(s, afterTitle(s.run, said))
    } else if (sig.kind === 'cwd') {
      if (isThisMachine(sig.host) && path.isAbsolute(sig.cwd) && sig.cwd !== s.info.cwd) {
        this.change(s, { cwd: sig.cwd })
        this.keep()
      }
    } else if (sig.kind === 'prompt') {
      this.onPrompt(s)
    } else if (sig.kind === 'command') {
      this.onCommand(s, sig.command)
    } else if (sig.kind === 'reminders') {
      this.setReminders(s, sig.reminders)
    } else if (sig.kind === 'conversation') {
      this.setConversation(s, sig.id ? { agent: 'claude', id: sig.id } : null)
    } else if (sig.kind === 'state-query') {
      // Only Claude Code is answered: in a shell, what a file prints would type it. Not tried with Windows' console.
      if (s.agent === 'claude' && !s.ended && process.platform !== 'win32') s.pty.write(TAKES_AGENT_STATE)
    } else if (sig.kind === 'agent' && sig.app === CLAUDE_APP) {
      s.told = sig.what
      // Its hooks tell the rest, but none runs when what it asked is answered, nor when that ends the turn (a "No").
      const answered = s.run.state === 'needs-you' && (sig.what === 'working' || sig.what === 'idle')
      const stopped = s.run.state === 'working' && sig.what === 'idle'
      if (answered || stopped || !s.hooked) this.setRun(s, afterSignal(s.run, sig))
    } else {
      // The shell beeps at what was just typed (nothing to complete, the start of the line): that asks for nothing.
      if (sig.kind === 'attention' && !sig.message && Date.now() - s.lastInput < (this.deps.typingBellMs ?? TYPING_BELL_MS)) return
      if (sig.kind === 'agent') {
        // A launcher's program said its last word (Adar's own line after it): the shell is in front from now on.
        if (sig.what === 'idle') {
          s.starting = false
          s.over = true
          this.readProcess(s)
        }
        // An agent that says which it is goes by its name in a shell it was typed into.
        const agent = sig.app && sig.what !== 'idle' && !s.info.name ? agentOfCommand(sig.app) : null
        if (agent) s.info.name = AGENT_NAMES[agent]
        if (sig.app === 'codex' && sig.what !== 'idle') {
          s.agent ??= 'codex'
          this.lookUpCodex(s)
        }
      }
      this.setRun(s, afterSignal(s.run, sig))
    }
  }

  private onPrompt(s: Session): void {
    s.atPrompt = !s.typedAhead
    s.typedAhead = false
    s.prompted = true
    s.agent = null
    s.running = ''
    s.by = ''
    this.setConversation(s, null)
    // The title on the terminal was the last program's.
    if (s.info.command || s.info.title) this.change(s, { command: '', title: '' })
    this.readProcess(s)
    // A command that never came to the front (not found) leaves no name behind.
    if (!s.info.busy && s.info.name !== s.launcherName) this.change(s, { name: s.launcherName })
  }

  private onCommand(s: Session, command: string): void {
    s.atPrompt = false
    // Typed by hand: a launcher's program is over by now, and an agent goes by its own name.
    s.launcherName = ''
    s.agent = agentOfCommand(command)
    s.hooked = false
    s.told = ''
    if (!s.running) s.by = ''
    const name = s.running || (s.agent ? AGENT_NAMES[s.agent] : '')
    s.running = ''
    this.change(s, { command, title: '', name }, true)
    setTimeout(() => this.readProcess(s), COMMAND_LOOK_MS).unref?.()
  }

  /** What the agent's session has set for later, as it just said: each one keeps the moment Adar first heard of it. */
  private setReminders(s: Session, list: readonly ReminderSeen[]): void {
    const had = s.info.reminders
    const now = Date.now()
    const reminders = list.map((r) => had.find((k) => k.id === r.id && k.schedule === r.schedule && k.recurring === r.recurring) ?? { ...r, since: now })
    if (reminders.length === had.length && reminders.every((r, i) => r === had[i])) return
    this.change(s, { reminders })
  }

  private setRun(s: Session, run: RunState): void {
    if (run === s.run) return
    s.run = run
    this.change(s, { state: run.state, message: run.message })
  }

  private change(s: Session, patch: Partial<TerminalInfo>, newRun = false): void {
    if (patch.state && patch.state !== s.info.state) patch = { ...patch, since: Date.now() }
    const previous = agentIn(s.info)
    const run = s.info.agentRun
    Object.assign(s.info, patch)
    // The PTY and its startedAt survive a return to the shell. A second
    // invocation of the very same agent is a new destination for drafts.
    const agent = agentIn(s.info)
    if (!agent) delete s.info.agentRun
    else if (newRun || previous !== agent || !s.info.agentRun) s.info.agentRun = randomUUID()
    if (run && s.info.agentRun !== run) this.observer?.local(s.info.id)
    this.deps.emit({ type: 'terminal-info', info: { ...s.info } })
  }

  private onExit(s: Session, code: number, signal: number): void {
    s.ended = true
    s.stopped?.()
    this.observer?.exit(s.info.id, { startedAt: s.info.startedAt, offset: s.outputOffset, replay: s.replay.text })
    this.flush(s)
    if (s.looking) clearTimeout(s.looking)
    this.sessions.delete(s.info.id)
    this.keep()
    if (!this.disposed) this.deps.emit({ type: 'terminal-exit', id: s.info.id, code, signal })
    if (!this.sessions.size && this.poll) {
      clearInterval(this.poll)
      this.poll = null
    }
  }

  /** The program in front (the system knows; the terminal does not say). */
  private readProcess(s: Session): void {
    if (s.ended) return
    let name = ''
    try {
      name = path.basename(s.pty.process || '').replace(/^-/, '')
    } catch {
      return
    }
    if (!name) return
    // The login shell a launcher's program starts in: the tab keeps the program's name until it is there.
    // macOS /bin/sh re-execs the interpreter selected by /var/select/sh.
    // node-pty reports that interpreter's name, including after a launcher
    // returns. Treating bash here as an agent would type its draft in a shell.
    const shell = name === s.shell || (s.shell === 'sh' && ['bash','dash','zsh'].includes(name))
    const started = s.starting
    if (s.starting) {
      if (shell) return
      s.starting = false
    }
    const busy = !shell
    if (started || name !== s.info.process || busy !== s.info.busy) {
      // Back at the shell: whatever ran there said its last word, and what it had set for later went with it.
      if (!busy && s.run !== IDLE_RUN && s.run.by === 'agent') s.run = IDLE_RUN
      if (!busy) {
        s.agent = null
        s.told = ''
        s.by = ''
        this.setConversation(s, null)
      }
      // A shell that says nothing of its commands: what runs after its launcher's program is not that program.
      const other = busy && !s.info.busy && s.over && !s.integrated
      if (other) s.launcherName = ''
      const named = busy && s.running ? { name: s.running } : other ? { name: '' } : {}
      if (busy) s.running = ''
      const gone = busy ? named : { name: s.launcherName, ...(s.info.reminders.length ? { reminders: [] } : {}) }
      this.change(s, { process: name, busy, state: s.run.state, message: s.run.message, ...gone })
    }
  }

  private startPolling(): void {
    if (this.poll || process.platform === 'win32') return
    this.poll = setInterval(() => {
      for (const s of this.sessions.values()) this.readProcess(s)
    }, PROCESS_POLL_MS)
    this.poll.unref?.()
  }
}

function clamp(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : fallback
}
