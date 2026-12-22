import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { agentOfCommand, type TerminalLauncher } from '@shared/terminal'
import { askLoginShell } from '../system/shellEnv'

const MARK = '__ADAR_FOUND_5c1e__'
const TIMEOUT_MS = 8000

/** The names are the script's arguments, never part of it. */
export function lookupArgs(shell: string, names: readonly string[]): string[] {
  if (path.basename(shell) === 'fish') {
    return ['-l', '-i', '-c', `echo ${MARK}; for p in $argv; type -q -- $p; and echo $p; end; echo ${MARK}`, ...names]
  }
  return ['-l', '-i', '-c', `echo ${MARK}; for p in "$@"; do command -v -- "$p" >/dev/null 2>&1 && printf '%s\\n' "$p"; done; echo ${MARK}`, 'adar', ...names]
}

export function readLookup(stdout: string): Set<string> | null {
  const parts = stdout.split(MARK)
  return parts.length < 3 ? null : new Set(parts[1].split(/\r?\n/).filter(Boolean))
}

async function onPath(name: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform): Promise<boolean> {
  const win = platform === 'win32'
  const ends = win ? ['', ...(env.PATHEXT || '.EXE;.CMD;.BAT').split(';'), '.PS1'] : ['']
  const dirs = /[\\/]/.test(name) ? [''] : (env.PATH ?? env.Path ?? '').split(win ? ';' : ':').filter(Boolean)
  for (const dir of dirs) {
    for (const end of ends) {
      const file = path.join(dir, name + end)
      const found = await fs.access(file, win ? fs.constants.F_OK : fs.constants.X_OK).then(() => fs.stat(file)).catch(() => null)
      if (found?.isFile()) return true
    }
  }
  return false
}

/** Asks the user's own shell, since a program may be a function of theirs; when it does not answer, none is missing. */
export async function missingLaunchers(launchers: readonly TerminalLauncher[], env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Promise<string[]> {
  const agents = launchers.filter((l) => agentOfCommand(l.command)).map((l) => ({ id: l.id, program: l.command.trim().split(/\s+/)[0].replace(/^~(?=[\\/])/, os.homedir()) }))
  if (!agents.length) return []
  const names = [...new Set(agents.map((a) => a.program))]
  let found: Set<string> | null
  if (platform === 'win32') {
    const there = await Promise.all(names.map((n) => onPath(n, env, platform)))
    found = new Set(names.filter((_, i) => there[i]))
  } else {
    found = await askLoginShell(lookupArgs(env.SHELL || '/bin/zsh', names), readLookup, TIMEOUT_MS)
  }
  return found ? agents.filter((a) => !found.has(a.program)).map((a) => a.id) : []
}
