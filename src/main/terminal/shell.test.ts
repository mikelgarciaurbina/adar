import { execFileSync } from 'node:child_process'
import { existsSync, promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { shellIntegration } from './shell'

const zsh = ['/bin/zsh', '/usr/bin/zsh'].find((p) => existsSync(p))

describe.skipIf(!zsh)('an agent typed in a zsh of Adar’s', () => {
  let dir = ''
  let adar: Record<string, string> = {}
  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'adar-zsh-'))
    for (const sub of ['bin', 'home']) await fs.mkdir(path.join(dir, sub))
    adar = (await shellIntegration(path.join(dir, 'user data'), { userZdotdir: undefined })) ?? {}
    for (const agent of ['claude', 'codex']) await fs.writeFile(path.join(dir, 'bin', agent), `#!/bin/sh\necho "RAN ${agent} [$CLAUDE_CONFIG_DIR] $*"\n`, { mode: 0o755 })
  })
  afterAll(() => fs.rm(dir, { recursive: true, force: true }))

  const run = async (rc: string, command: string): Promise<string[]> => {
    await fs.writeFile(path.join(dir, 'home', '.zshrc'), `path=(${path.join(dir, 'bin')} $path)\n${rc}\n`)
    const env = { HOME: path.join(dir, 'home'), PATH: process.env.PATH, TERM: 'xterm', ...adar, ADAR_CLAUDE_SETTINGS: '/hooks.json' }
    const out = execFileSync(zsh!, ['-i', '-c', command], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return [...out.matchAll(/RAN .*/g)].map((m) => m[0])
  }

  it('says what it is doing', async () => {
    expect(await run('', 'claude -c; codex')).toEqual(['RAN claude [] --settings /hooks.json -c', 'RAN codex [] -c tui.notifications=true'])
    expect(await run('', 'claude --settings mine.json')).toEqual(['RAN claude [] --settings mine.json'])
  })

  it('does so from functions and aliases of the user’s own too, which do what they did', async () => {
    const rc = 'claude() { CLAUDE_CONFIG_DIR=/one command claude "$@"; }\nwork-claude() { CLAUDE_CONFIG_DIR=/two command claude --model x "$@"; }\nalias codex="codex --full"'
    expect(await run(rc, 'claude -c; work-claude "a b"; codex')).toEqual([
      'RAN claude [/one] --settings /hooks.json -c',
      'RAN claude [/two] --settings /hooks.json --model x a b',
      'RAN codex [] -c tui.notifications=true --full'
    ])
  })

  it('and leaves those functions as they were written, quotes, aliases and options included', async () => {
    const rc = `setopt ksh_arrays\na() { ls /; zsh -fc "command claude $1"; }\nclaude() { command claude; }\nalias ls="echo RAN alias"\nalias codex="command codex"`
    expect(await run(rc, 'a one; claude; codex two; whence -f a | grep -q "command claude" && echo RAN kept')).toEqual([
      'RAN claude [] --settings /hooks.json one',
      'RAN claude [] --settings /hooks.json',
      'RAN codex [] -c tui.notifications=true two',
      'RAN kept'
    ])
  })

  it('says nothing for the agents that another program runs', async () => {
    await fs.writeFile(path.join(dir, 'bin', 'codex'), '#!/bin/sh\nclaude sub\n', { mode: 0o755 })
    await fs.writeFile(path.join(dir, 'bin', 'hook'), '#!/bin/sh\nclaude -p sub\n', { mode: 0o755 })
    expect(await run('', 'codex; hook')).toEqual(['RAN claude [] sub', 'RAN claude [] -p sub'])
  })

  it('does not say an agent is there when it is not', async () => {
    await fs.rm(path.join(dir, 'bin', 'codex'))
    expect(await run(`PATH=${path.join(dir, 'bin')}:/usr/bin:/bin`, 'whence -p codex || echo RAN none')).toEqual(['RAN none'])
  })

  it('says how each command ended, past the hooks of the user’s own', async () => {
    const rc = 'mine() { true; }\nprecmd_functions=(mine)'
    await fs.writeFile(path.join(dir, 'home', '.zshrc'), rc)
    const env = { HOME: path.join(dir, 'home'), PATH: process.env.PATH, TERM: 'xterm', ...adar }
    const out = execFileSync(zsh!, ['-i'], { env, input: 'true\n(exit 7)\nfalse\nexit 0\n', encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
    expect([...out.matchAll(/7717;adar;prompt;(\d+)/g)].map((m) => Number(m[1])).slice(-3)).toEqual([0, 7, 1])
  })
})
