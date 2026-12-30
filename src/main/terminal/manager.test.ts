// Terminals, main side: how one is started on each system, the environment it gets, the hooks an agent is given,
// and a real shell followed from start to end (output, resize, what it says about itself, closing).

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type AdarEvent } from '@shared/types'
import type { TerminalInfo } from '@shared/terminal'
import { claudeHooks, defaultLang, parseSignalLine, spawnPlan, terminalEnv, TerminalManager, withAgentState } from './manager'
import { integrates, zshFiles } from './shell'

describe('starting a terminal', () => {
  it('runs the login shell, alone or after a launcher’s program', () => {
    expect(spawnPlan('/p/landing', null, { SHELL: '/bin/zsh' }, 'darwin')).toEqual({ file: '/bin/zsh', args: ['-l', '-i'], cwd: '/p/landing', shell: 'zsh' })
    const plan = spawnPlan('/p/landing', 'claude --resume', { SHELL: '/opt/it\'s/fish' }, 'linux')
    expect(plan.args.slice(0, 3)).toEqual(['-l', '-i', '-c'])
    // The program, then word that it ended, then the shell again.
    expect(plan.args[3]).toBe(`claude --resume; printf '\\033]7717;adar;idle\\007'; exec '/opt/it'\\''s/fish' -l -i`)
    expect(spawnPlan('/p', null, {}, 'linux').file).toBe('/bin/bash')
    // With Adar's start-up files in use, the shell that takes over reads them too.
    expect(spawnPlan('/p', 'claude', { SHELL: '/bin/zsh' }, 'darwin', true).args[3]).toBe(`claude; printf '\\033]7717;adar;idle\\007'; ZDOTDIR="$ADAR_ZDOTDIR" exec '/bin/zsh' -l -i`)
  })

  it('opens PowerShell on Windows, and the distribution’s shell for a folder inside WSL', () => {
    expect(spawnPlan('C:\\code\\landing', 'claude', {}, 'win32')).toMatchObject({ file: 'powershell.exe', cwd: 'C:\\code\\landing', type: 'claude' })
    const wsl = spawnPlan('\\\\wsl.localhost\\Ubuntu\\home\\ana\\landing', null, { SystemRoot: 'C:\\Windows' }, 'win32')
    expect(wsl.args).toEqual(['-d', 'Ubuntu', '--cd', '/home/ana/landing'])
    expect(wsl.file.toLowerCase()).toContain('wsl.exe')
  })

  it('gives the shell a terminal’s environment, without Adar’s own variables', () => {
    const env = terminalEnv(
      { PATH: '/usr/bin', HOME: '/Users/ana', ELECTRON_RUN_AS_NODE: '1', ADAR_USER_DATA: '/tmp/x', npm_config_cache: '/c', NODE_ENV: 'production', MISSING: undefined },
      { ADAR_TERMINAL: 't1' },
      '0.25.0',
      'es-ES'
    )
    expect(env).toMatchObject({ PATH: '/usr/bin', HOME: '/Users/ana', TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'Adar', TERM_PROGRAM_VERSION: '0.25.0', ADAR_TERMINAL: 't1' })
    expect(Object.keys(env).filter((k) => /^(ELECTRON_|npm_|NODE_ENV|MISSING|ADAR_USER)/.test(k))).toEqual([])
    if (process.platform !== 'win32') expect(env.LANG).toBe('es_ES.UTF-8')
    expect(terminalEnv({ LANG: 'eu_ES.UTF-8' }, {}, '1', 'en-US').LANG).toBe('eu_ES.UTF-8')
    expect(defaultLang('en')).toBe('en_US.UTF-8')
  })

  it.skipIf(process.platform === 'win32')('starts the agents it knows so that they report their state', () => {
    expect(withAgentState('claude', true)).toBe('claude --settings "$ADAR_CLAUDE_SETTINGS"')
    expect(withAgentState('claude --settings mine.json', true)).toBe('claude --settings mine.json')
    expect(withAgentState('codex --full-auto', true)).toBe('codex --full-auto -c tui.notifications=true')
    expect(withAgentState('aider', true)).toBe('aider')
    expect(withAgentState('claude', false)).toBe('claude')
  })

  it('writes hooks that tell Adar through its signals file and stay silent elsewhere', () => {
    const hooks = (claudeHooks() as { hooks: Record<string, Array<{ matcher?: string; hooks: Array<{ type: string; command: string }> }>> }).hooks
    expect(Object.keys(hooks).sort()).toEqual([
      'Notification',
      'PermissionRequest',
      'PostToolUse',
      'PostToolUseFailure',
      'PreToolUse',
      'SessionEnd',
      'SessionStart',
      'Stop',
      'StopFailure',
      'UserPromptSubmit'
    ])
    // A hook has no terminal to print to: it appends a line, with the terminal it is about.
    expect(hooks.StopFailure[0].hooks[0]).toEqual({ type: 'command', command: `[ -n "$ADAR_SIGNALS" ] && printf '%s finished\\n' "$ADAR_TERMINAL" >> "$ADAR_SIGNALS"; true` })
    // The end of a turn also says what the session has set for later.
    expect(hooks.Stop[0].hooks[0].command).toContain(`printf '%s finished\\n' "$ADAR_TERMINAL" >> "$ADAR_SIGNALS"`)
    expect(hooks.Stop[0].hooks[0].command).toContain('"session_crons"')
    expect(hooks.PreToolUse[0].matcher).toBe('AskUserQuestion|ExitPlanMode')
    expect(hooks.Notification[0].matcher).toBe('permission_prompt|elicitation_dialog')
    expect(hooks.PermissionRequest[0].hooks[0].command).toContain('Permission to use ')
    for (const list of Object.values(hooks)) for (const h of list.flatMap((l) => l.hooks)) expect(h.command).toContain('"$ADAR_SIGNALS"')
  })

  it('reads a line of the signals file, and nothing that is not one', () => {
    expect(parseSignalLine('t3-abc working')).toEqual({ id: 't3-abc', signal: { kind: 'agent', what: 'working', message: '' } })
    expect(parseSignalLine('t3-abc asks Permission to use Bash')).toEqual({ id: 't3-abc', signal: { kind: 'agent', what: 'asks', message: 'Permission to use Bash' } })
    expect(parseSignalLine('t3-abc notify  two\twords\x1b[31m ')?.signal).toMatchObject({ message: 'two words [31m' })
    expect(parseSignalLine('t3-abc dance')).toBeNull()
    expect(parseSignalLine('working')).toBeNull()
    expect(parseSignalLine('')).toBeNull()
    // What the agent has set for later: a list, and no line at all when it is not one.
    expect(parseSignalLine('t3-abc reminders [{"id":"a1","schedule":"0 9 * * *","recurring":true,"prompt":""}]}')).toEqual({
      id: 't3-abc',
      signal: { kind: 'reminders', reminders: [{ id: 'a1', schedule: '0 9 * * *', recurring: true }] }
    })
    expect(parseSignalLine('t3-abc reminders []}')).toEqual({ id: 't3-abc', signal: { kind: 'reminders', reminders: [] } })
    expect(parseSignalLine('t3-abc reminders')).toBeNull()
    expect(parseSignalLine('t3-abc reminders nonsense')).toBeNull()
  })

  it.skipIf(process.platform === 'win32')('says which conversation Claude Code is in, once there is something in it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adar-hook-'))
    const id = '3f2b8c1e-6d1a-4a55-9b7e-0c1d2e3f4a5b'
    try {
      const { hooks } = claudeHooks() as { hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }
      const run = (event: string, input: unknown, spaces?: number): string => {
        const signals = path.join(dir, 'signals')
        fs.rmSync(signals, { force: true })
        fs.writeFileSync(path.join(dir, 'input.json'), JSON.stringify(input, null, spaces))
        const fd = fs.openSync(path.join(dir, 'input.json'), 'r')
        try {
          execFileSync('/bin/sh', ['-c', hooks[event][0].hooks[0].command], { stdio: [fd, 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ADAR_SIGNALS: signals, ADAR_TERMINAL: 't1-x' } })
        } finally {
          fs.closeSync(fd)
        }
        return fs.readFileSync(signals, 'utf8')
      }
      const start = (source: string) => ({ session_id: id, transcript_path: '/t.jsonl', cwd: '/p', hook_event_name: 'SessionStart', source })
      expect(run('SessionStart', start('startup'))).toBe('t1-x idle\nt1-x conversation -\n')
      expect(run('SessionStart', start('clear'))).toBe('t1-x idle\nt1-x conversation -\n')
      expect(run('SessionStart', start('resume'))).toBe(`t1-x idle\nt1-x conversation ${id}\n`)
      // Compacting happens in the middle of a turn, which goes on.
      expect(run('SessionStart', start('compact'), 2)).toBe(`t1-x conversation ${id}\n`)
      expect(run('SessionStart', start('compact'))).toBe(`t1-x conversation ${id}\n`)
      // What was asked is not passed on, nor taken for the id.
      const asked = { session_id: id, hook_event_name: 'UserPromptSubmit', prompt: 'a secret: "session_id":"00000000-0000-0000-0000-000000000000"\nñ 日本' }
      expect(run('UserPromptSubmit', asked)).toBe(`t1-x working\nt1-x conversation ${id}\n`)
      expect(run('UserPromptSubmit', { prompt: 'x' })).toBe('t1-x working\nt1-x conversation -\n')
      expect(parseSignalLine(`t1-x conversation ${id}`)).toEqual({ id: 't1-x', signal: { kind: 'conversation', id } })
      expect(parseSignalLine('t1-x conversation -')).toEqual({ id: 't1-x', signal: { kind: 'conversation', id: '' } })
      for (const bad of ['conversation', 'conversation x', `conversation ${id}; ls`]) expect(parseSignalLine(`t1-x ${bad}`)).toBeNull()
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it.skipIf(process.platform === 'win32')('says at the end of a turn what the session has set for later, and nothing of what was said', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adar-hook-'))
    try {
      const signals = path.join(dir, 'signals')
      const stop = (claudeHooks() as { hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> }).hooks.Stop[0].hooks[0].command
      /** Run the hook as Claude Code does: its input on stdin, Adar's variables in the environment. */
      const run = (input: string, env: Record<string, string> = { ADAR_SIGNALS: signals, ADAR_TERMINAL: 't1-x' }): string | null => {
        fs.rmSync(signals, { force: true })
        // From a file, not a pipe: outside Adar the hook ends without reading its input, and writing to a pipe whose
        // reader has gone fails (EPIPE) whenever the shell is quicker than the write.
        const file = path.join(dir, 'input.json')
        fs.writeFileSync(file, input)
        const fd = fs.openSync(file, 'r')
        try {
          execFileSync('/bin/sh', ['-c', stop], { stdio: [fd, 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...env } })
        } finally {
          fs.closeSync(fd)
        }
        return fs.existsSync(signals) ? fs.readFileSync(signals, 'utf8') : null
      }
      // What Claude Code hands its Stop hook: the last message first, the session's reminders last.
      const input = {
        session_id: 's1',
        transcript_path: '/t.jsonl',
        cwd: '/p/landing',
        permission_mode: 'default',
        hook_event_name: 'Stop',
        stop_hook_active: false,
        last_assistant_message: 'A secret of mine. I set "session_crons":[{"id":"fake","schedule":"1 1 1 1 *"}] with "prompt":"nothing"\nand more ]}',
        background_tasks: [],
        session_crons: [
          { id: 'a1b2c3d4', schedule: '33 18 30 11 *', recurring: false, prompt: 'Reply "PONG" \\ and [nothing] else }]\nline two — ñ 日本' },
          { id: 'e5f6a7b8', schedule: '7 9 * * *', recurring: true, prompt: 'Look at the "session_crons":[ of the build' }
        ]
      }
      const said = run(JSON.stringify(input))
      expect(said).toBe(
        't1-x reminders [{"id":"a1b2c3d4","schedule":"33 18 30 11 *","recurring":false,"prompt":""},{"id":"e5f6a7b8","schedule":"7 9 * * *","recurring":true,"prompt":""}]}\nt1-x finished\n'
      )
      const expected = [
        { id: 'a1b2c3d4', schedule: '33 18 30 11 *', recurring: false },
        { id: 'e5f6a7b8', schedule: '7 9 * * *', recurring: true }
      ]
      expect(parseSignalLine(said!.split('\n')[0])?.signal).toEqual({ kind: 'reminders', reminders: expected })
      // The same input written over several lines.
      const pretty = run(JSON.stringify(input, null, 2))!
      expect(pretty.split('\n')).toHaveLength(3)
      expect(pretty).not.toMatch(/PONG|secret|build/)
      expect(parseSignalLine(pretty.split('\n')[0])?.signal).toEqual({ kind: 'reminders', reminders: expected })
      // Nothing set: an empty list, which takes the earlier ones away.
      expect(run(JSON.stringify({ ...input, session_crons: [] }))).toBe('t1-x reminders []}\nt1-x finished\n')
      // A Claude Code that hands over no list: only the end of the turn.
      const { session_crons: _none, ...older } = input
      expect(run(JSON.stringify(older))).toBe('t1-x finished\n')
      // As many as a session holds, each with all it may ask: every one arrives.
      const many = Array.from({ length: 50 }, (_, i) => ({ id: `id${String(i).padStart(6, '0')}`, schedule: `${i} 9 * * 1-5`, recurring: true, prompt: `"${'x'.repeat(990)}"` }))
      const full = run(JSON.stringify({ ...input, session_crons: many }))!
      expect(parseSignalLine(full.split('\n')[0])?.signal).toMatchObject({ reminders: many.map(({ id, schedule }) => ({ id, schedule, recurring: true })) })
      // Outside Adar's terminals it writes nothing.
      expect(run(JSON.stringify(input), {})).toBeNull()
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps an agent session Adar was started from out of the agents run in its terminals', () => {
    const inside = { PATH: '/usr/bin', CLAUDECODE: '1', CLAUDE_CODE_SIMPLE: '1', CLAUDE_CODE_SESSION_ID: 's', ANTHROPIC_BASE_URL: 'http://127.0.0.1:1', ANTHROPIC_API_KEY: 'mine' }
    expect(Object.keys(terminalEnv(inside, {}, '1', 'en-US')).filter((k) => /CLAUDE|ANTHROPIC/.test(k))).toEqual(['ANTHROPIC_API_KEY'])
    // Variables of the user's own, with no session around them, are theirs to pass on.
    const own = terminalEnv({ PATH: '/usr/bin', CLAUDE_CODE_USE_BEDROCK: '1', ANTHROPIC_BASE_URL: 'https://proxy.example' }, {}, '1', 'en-US')
    expect(own).toMatchObject({ CLAUDE_CODE_USE_BEDROCK: '1', ANTHROPIC_BASE_URL: 'https://proxy.example' })
  })
})

describe('what Adar adds to zsh', () => {
  it('only for zsh, and not on Windows', () => {
    expect(integrates('/bin/zsh', 'darwin')).toBe(true)
    expect(integrates('/opt/homebrew/bin/zsh', 'linux')).toBe(true)
    expect(integrates('/bin/bash', 'darwin')).toBe(false)
    expect(integrates('zsh', 'win32')).toBe(false)
  })

  it('reads each of the user’s start-up files first and gives $ZDOTDIR back', () => {
    const files = zshFiles()
    expect(Object.keys(files).sort()).toEqual(['.zlogin', '.zprofile', '.zshenv', '.zshrc'])
    for (const [name, text] of Object.entries(files)) expect(text).toContain(`builtin source "\${ZDOTDIR:-$HOME}/${name}"`)
    // The history file the system put beside Adar's files goes back with the user's.
    expect(files['.zshrc']).toContain('[[ $HISTFILE == "$ADAR_ZDOTDIR/.zsh_history" ]] && HISTFILE=${ADAR_USER_ZDOTDIR:-$HOME}/.zsh_history')
    // Names of files and folders complete in any case; commands are left exact.
    expect(files['.zshrc']).toContain("zstyle ':completion:*:*:*:*:(local-|path-|)directories' matcher 'm:{a-z}={A-Z}'")
    expect(files['.zshrc'].indexOf('_adar_report_prompt')).toBeLessThan(files['.zshrc'].indexOf('compinit'))
    // .zlogin is the last one: nothing sets Adar's folder again after it.
    expect(files['.zlogin']).not.toContain('ZDOTDIR=$ADAR_ZDOTDIR')
  })
})

describe.skipIf(process.platform === 'win32')('TerminalManager', () => {
  let manager: TerminalManager | null = null
  const dirs: string[] = []
  const shellBefore = process.env.SHELL
  const zdotdirBefore = process.env.ZDOTDIR
  const homeBefore = process.env.HOME
  let exited: string[] = []
  afterEach(async () => {
    const m = manager
    manager = null
    if (m) {
      // A shell on its way out still writes its history and its completion cache: wait until each one is gone
      // before taking its folders away.
      const ids = m.list().map((t) => t.id)
      for (const id of ids) m.close(id)
      await vi.waitFor(() => expect(ids.filter((id) => !exited.includes(id))).toEqual([]), { timeout: 10000 }).catch(() => undefined)
      m.dispose()
    }
    exited = []
    process.env.SHELL = shellBefore
    process.env.HOME = homeBefore
    if (zdotdirBefore === undefined) delete process.env.ZDOTDIR
    else process.env.ZDOTDIR = zdotdirBefore
    for (const d of dirs.splice(0)) {
      try {
        fs.rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
      } catch {
        // A temporary folder left behind is not a failed test.
      }
    }
  })

  function start(launchers = DEFAULT_SETTINGS.terminalLaunchers, shell = '/bin/sh', terminalShellIntegration = true) {
    // A plain shell: the developer's own start-up files would make the output theirs.
    process.env.SHELL = shell
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adar-term-')))
    dirs.push(dir)
    const events: AdarEvent[] = []
    manager = new TerminalManager({
      emit: (e) => {
        events.push(e)
        if (e.type === 'terminal-exit') exited.push(e.id)
      },
      settings: async () => ({ terminalLaunchers: launchers, terminalShellIntegration }),
      userDataDir: dir,
      appVersion: '0.0.0-test',
      flushMs: 1,
      typingBellMs: 150,
      firstPromptMs: 3000
    })
    const output = (id: string) => events.map((e) => (e.type === 'terminal-data' && e.id === id ? e.data : '')).join('')
    const infos = (id: string) => events.flatMap((e): TerminalInfo[] => (e.type === 'terminal-info' && e.info.id === id ? [e.info] : []))
    return { manager, dir, events, output, infos }
  }

  it('runs a shell in the folder, sends its output on and follows what it says about itself', async () => {
    const { manager, dir, events, output, infos } = start()
    const info = await manager.open({ owner: dir, cwd: dir, cols: 90, rows: 30 })
    expect(info).toMatchObject({ owner: dir, cwd: dir, launcher: 'shell', name: '', state: null, busy: false })

    // Nothing is sent until a UI draws it; what was printed meanwhile comes with attach.
    manager.write(info.id, 'echo before-$((40+2))\r')
    await vi.waitFor(() => expect(manager.attach(info.id).replay).toContain('before-42'), { timeout: 8000 })
    manager.write(info.id, 'pwd; echo size-$(stty size | tr " " x)\r')
    await vi.waitFor(() => expect(output(info.id)).toContain('size-30x90'), { timeout: 8000 })
    expect(output(info.id)).toContain(dir)

    manager.resize(info.id, 120, 40)
    manager.write(info.id, 'echo now-$(stty size | tr " " x)\r')
    await vi.waitFor(() => expect(output(info.id)).toContain('now-40x120'), { timeout: 8000 })

    // The environment says it is one of Adar's terminals, and which.
    manager.write(info.id, 'echo "$TERM_PROGRAM/$ADAR_TERMINAL"\r')
    await vi.waitFor(() => expect(output(info.id)).toContain(`Adar/${info.id}`), { timeout: 8000 })

    // What an agent's hooks print: working, then a question, an answer, and the end of the turn.
    manager.write(info.id, `printf '\\033]7717;adar;working\\007'\r`)
    await vi.waitFor(() => expect(infos(info.id).at(-1)?.state).toBe('working'), { timeout: 8000 })
    manager.write(info.id, `printf '\\033]7717;adar;notify;May I run the tests?\\007'\r`)
    await vi.waitFor(() => expect(infos(info.id).at(-1)).toMatchObject({ state: 'needs-you', message: 'May I run the tests?' }), { timeout: 8000 })
    const asked = infos(info.id).at(-1)?.since
    expect(asked).toBeGreaterThanOrEqual(info.startedAt)
    expect(infos(info.id).filter((i) => i.state === 'needs-you').every((i) => i.since === asked)).toBe(true)
    // That line's own Enter came before the question; the next one answers it.
    manager.write(info.id, '\r')
    expect(infos(info.id).at(-1)?.state).toBe('working')
    manager.write(info.id, `printf '\\033]7717;adar;finished\\007'\r`)
    await vi.waitFor(() => expect(infos(info.id).at(-1)?.state).toBe('finished'), { timeout: 8000 })
    manager.seen(info.id)
    expect(infos(info.id).at(-1)?.state).toBeNull()

    expect(manager.list().map((t) => t.id)).toEqual([info.id])
    manager.close(info.id)
    await vi.waitFor(() => expect(events.some((e) => e.type === 'terminal-exit' && e.id === info.id)).toBe(true), { timeout: 8000 })
    expect(manager.list()).toEqual([])
    expect(() => manager.attach(info.id)).toThrow(/no longer running/)
  })

  it('runs a launcher’s program first and leaves the shell when it ends', async () => {
    const { manager, dir } = start([{ id: 'hello', name: 'Hello', command: 'echo launched-$((6*7))' }])
    const info = await manager.open({ owner: 'group:g1', cwd: dir, cols: 80, rows: 24, launcher: 'hello' })
    expect(info).toMatchObject({ launcher: 'hello', name: 'Hello', owner: 'group:g1' })
    await vi.waitFor(() => expect(manager.attach(info.id).replay).toContain('launched-42'), { timeout: 8000 })
    // The shell took over: it still answers.
    manager.write(info.id, 'echo still-$((1+1))\r')
    await vi.waitFor(() => expect(manager.attach(info.id).replay).toContain('still-2'), { timeout: 8000 })
  })

  it('follows what an agent’s hooks append to the signals file', async () => {
    const { manager, dir, infos } = start()
    const info = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24 })
    manager.attach(info.id)
    const said = async (state: string | null, message = '') => {
      await vi.waitFor(
        async () => {
          await manager.readSignalsNow()
          expect(infos(info.id).at(-1) ?? { state: null, message: '' }).toMatchObject({ state, message })
        },
        { timeout: 8000 }
      )
    }
    // What a hook runs: the shell's environment says where to write and which terminal it is.
    manager.write(info.id, `printf '%s working\\n' "$ADAR_TERMINAL" >> "$ADAR_SIGNALS"\r`)
    await said('working')
    // Typed by hand into a plain shell: the terminal is called after the agent while it speaks.
    expect(infos(info.id).at(-1)?.name).toBe('Claude Code')
    manager.write(info.id, `printf '%s asks Permission to use Bash\\n' "$ADAR_TERMINAL" >> "$ADAR_SIGNALS"\r`)
    await said('needs-you', 'Permission to use Bash')
    // Lines about a terminal that is not there, or that say nothing known, are passed over.
    manager.write(info.id, `printf 't-nobody finished\\nnonsense\\n%s finished\\n' "$ADAR_TERMINAL" >> "$ADAR_SIGNALS"\r`)
    await said('finished')
    expect(fs.statSync(path.join(dir, 'terminal', 'signals')).mode & 0o077).toBe(0)
  })

  it('takes a bell for a call for attention, unless it answers what was just typed', async () => {
    const { manager, dir, infos } = start()
    const info = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24 })
    manager.attach(info.id)
    // The shell beeping at a key (nothing to complete) asks for nothing.
    manager.write(info.id, `printf '\\a'; echo rang\r`)
    await vi.waitFor(() => expect(manager.attach(info.id).replay).toContain('rang'), { timeout: 8000 })
    expect(infos(info.id).some((i) => i.state === 'needs-you')).toBe(false)
    // A program that rings later on its own does.
    manager.write(info.id, `(sleep 0.5; printf '\\a') &\r`)
    await vi.waitFor(() => expect(infos(info.id).at(-1)).toMatchObject({ state: 'needs-you' }), { timeout: 8000 })
    manager.seen(info.id)
    expect(infos(info.id).at(-1)?.state).toBeNull()
  })

  it.skipIf(!fs.existsSync('/bin/zsh'))('adds to zsh without taking anything from the user’s own files', async () => {
    // The "user": start-up files of their own in a folder of their choice, as $ZDOTDIR.
    const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adar-zsh-home-')))
    dirs.push(home)
    fs.writeFileSync(path.join(home, '.zshenv'), 'export FROM_ENV=theirs\n')
    fs.writeFileSync(path.join(home, '.zshrc'), "MARK=mine\nPS1='%% '\nunsetopt beep\n")
    process.env.ZDOTDIR = home
    const { manager, dir, output, infos } = start(DEFAULT_SETTINGS.terminalLaunchers, '/bin/zsh')
    fs.mkdirSync(path.join(dir, 'Adar Web'))
    const info = await manager.open({ owner: dir, cwd: dir, cols: 100, rows: 30 })
    manager.attach(info.id)

    // Their files ran, and $ZDOTDIR and the history are theirs again once the shell is up.
    manager.write(info.id, 'echo "m=$MARK e=$FROM_ENV z=$ZDOTDIR h=${HISTFILE:-none}"\r')
    await vi.waitFor(() => expect(output(info.id)).toContain(`m=mine e=theirs z=${home} h=`), { timeout: 15000 })
    expect(output(info.id)).not.toContain(path.join(dir, 'terminal', 'zsh', '.zsh_history'))

    // Agents typed by hand are started so that they report, unless the user has a function of that name.
    manager.write(info.id, 'whence -w claude codex\r')
    await vi.waitFor(() => expect(output(info.id)).toMatch(/claude: function[\s\S]*codex: function/), { timeout: 15000 })

    // "cd adar" + Tab finds "Adar Web", and the shell says where it went.
    // (zsh rewrites only what differs on the line, so the proof is where the shell ends up.)
    manager.write(info.id, 'cd adar\t')
    await vi.waitFor(() => expect(output(info.id).split('cd adar').pop()).toContain('Web'), { timeout: 15000 })
    manager.write(info.id, '\r')
    await vi.waitFor(() => expect(infos(info.id).at(-1)?.cwd).toBe(path.join(dir, 'Adar Web')), { timeout: 15000 })
  })

  it.skipIf(!fs.existsSync('/bin/zsh'))('leaves zsh alone with its integration off, and a launcher’s agent still says what it does', async () => {
    const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adar-zsh-home-')))
    dirs.push(home)
    const bin = path.join(home, 'bin')
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho "args=$*"\n', { mode: 0o755 })
    fs.writeFileSync(path.join(home, '.zshrc'), `PS1='%% '\nunsetopt beep\npath=(${bin} $path)\n`)
    process.env.ZDOTDIR = home
    const { manager, dir, output, infos } = start(DEFAULT_SETTINGS.terminalLaunchers, '/bin/zsh', false)
    const info = await manager.open({ owner: dir, cwd: dir, cols: 200, rows: 30 })
    manager.attach(info.id)
    manager.write(info.id, 'echo "z=$ZDOTDIR a=${ADAR_ZDOTDIR:-none} p=${path[1]}"; whence -w claude; claude by hand\r')
    await vi.waitFor(() => expect(output(info.id)).toContain('args=by hand'), { timeout: 15000 })
    expect(output(info.id)).toContain(`z=${home} a=none p=${bin}`)
    expect(output(info.id)).toContain('claude: command')
    expect(fs.existsSync(path.join(dir, 'terminal', 'zsh'))).toBe(false)
    expect(infos(info.id).every((i) => i.command === '')).toBe(true)

    const launched = await manager.open({ owner: dir, cwd: dir, cols: 200, rows: 30, launcher: 'claude' })
    manager.attach(launched.id)
    await vi.waitFor(() => expect(output(launched.id)).toContain('args=--settings'), { timeout: 15000 })
  })

  it.skipIf(!fs.existsSync('/bin/zsh'))('hears from zsh what it runs, and calls an agent typed by hand by its name', async () => {
    const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adar-zsh-home-')))
    dirs.push(home)
    // A program called claude that gives its terminal a title, as the agent does, and stays a moment.
    const bin = path.join(home, 'bin')
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, 'claude'), "#!/bin/sh\nprintf '\\033]0;✳ Fix the login form\\007'\nsleep 2\n", { mode: 0o755 })
    fs.writeFileSync(path.join(home, '.zshrc'), `PS1='%% '\nunsetopt beep\npath=(${bin} $path)\n`)
    process.env.ZDOTDIR = home
    const { manager, dir, output, infos } = start([{ id: 'hello', name: 'Hello', command: 'echo launched-$((6*7))' }], '/bin/zsh')
    const info = await manager.open({ owner: dir, cwd: dir, cols: 100, rows: 30 })
    manager.attach(info.id)
    const last = () => infos(info.id).at(-1)

    // A command, without the variable set in front of it; then the prompt again.
    manager.write(info.id, 'TOKEN=secret sleep 2\r')
    await vi.waitFor(() => expect(last()).toMatchObject({ command: 'sleep 2', busy: true, process: 'sleep', name: '' }), { timeout: 15000 })
    await vi.waitFor(() => expect(last()).toMatchObject({ command: '', busy: false, process: 'zsh' }), { timeout: 15000 })
    expect(infos(info.id).some((i) => i.command.includes('secret'))).toBe(false)

    // A line that starts with a space is not told, as it is kept out of the history.
    manager.write(info.id, ' sleep 0.3; echo spaced-$((1+1))\r')
    await vi.waitFor(() => expect(output(info.id)).toContain('spaced-2'), { timeout: 15000 })
    expect(infos(info.id).some((i) => i.command.includes('spaced'))).toBe(false)

    // An agent typed by hand goes by its name, with the title it gives the terminal; both end with it.
    manager.write(info.id, 'claude\r')
    await vi.waitFor(() => expect(infos(info.id).some((i) => i.name === 'Claude Code' && i.command === 'claude' && i.title === '✳ Fix the login form' && i.busy)).toBe(true), {
      timeout: 15000
    })
    await vi.waitFor(() => expect(last()).toMatchObject({ name: '', command: '', title: '', busy: false }), { timeout: 15000 })

    // A launcher's name is its program's: what is typed into the shell that took over is called by what it is.
    const launched = await manager.open({ owner: dir, cwd: dir, cols: 100, rows: 30, launcher: 'hello' })
    manager.attach(launched.id)
    expect(launched.name).toBe('Hello')
    await vi.waitFor(() => expect(output(launched.id)).toContain('launched-42'), { timeout: 15000 })
    manager.write(launched.id, 'sleep 2\r')
    await vi.waitFor(() => expect(infos(launched.id).at(-1)).toMatchObject({ command: 'sleep 2', busy: true, name: '' }), { timeout: 15000 })
    await vi.waitFor(() => expect(infos(launched.id).at(-1)).toMatchObject({ command: '', busy: false, name: '' }), { timeout: 15000 })
  })

  it.skipIf(!fs.existsSync('/bin/zsh'))('turns an open terminal into a launcher’s, never over what runs or is typed there', async () => {
    const { manager, dir, output } = start([{ id: 'wait', name: 'Wait', command: 'cat -u' }], '/bin/zsh')
    process.env.ZDOTDIR = dir
    const info = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24 })
    manager.attach(info.id)
    await expect(manager.run(info.id, 'rm -rf')).rejects.toThrow(/Unknown launcher/)
    // Asked while the shell starts: it waits for the first prompt. The second press finds it taken.
    expect(await Promise.all([manager.run(info.id, 'wait'), manager.run(info.id, 'wait')])).toEqual(['runs', 'taken'])
    await vi.waitFor(() => expect(manager.list()[0]).toMatchObject({ busy: true, name: 'Wait', process: 'cat' }), { timeout: 8000 })
    expect(await manager.run(info.id, 'wait')).toBe('taken')
    manager.write(info.id, '\x03')
    await vi.waitFor(() => expect(manager.list()[0]).toMatchObject({ busy: false, name: '' }), { timeout: 8000 })
    manager.write(info.id, 'echo half')
    expect(await manager.run(info.id, 'wait')).toBe('taken')
    // A line kept out of the history whose builtin asks something: the shell itself is in front, not at its prompt.
    manager.write(info.id, '\x15 read "X?Name? "\r')
    await vi.waitFor(() => expect(output(info.id)).toMatch(/Name\? $/), { timeout: 8000 })
    expect(await manager.run(info.id, 'wait')).toBe('taken')
    manager.write(info.id, 'me\r')
    await vi.waitFor(async () => {
      // What the terminal answers by itself, and clearing it, is not typing.
      manager.write(info.id, '\x1b[?1;2c')
      manager.write(info.id, '\x0c')
      expect(await manager.run(info.id, 'wait')).toBe('runs')
    }, { timeout: 8000 })
  })

  it.skipIf(!fs.existsSync('/bin/zsh'))('types nothing into a start-up file that asks', async () => {
    const { manager, dir, output } = start([{ id: 'wait', name: 'Wait', command: 'cat -u' }], '/bin/zsh')
    process.env.ZDOTDIR = dir
    fs.writeFileSync(path.join(dir, '.zshrc'), 'read "X?Update? "\necho "got:$X"\n')
    const info = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24 })
    manager.attach(info.id)
    await vi.waitFor(() => expect(output(info.id)).toContain('Update? '), { timeout: 8000 })
    const asked = manager.run(info.id, 'wait')
    manager.write(info.id, 'no\r')
    expect(await asked).toBe('taken')
    await vi.waitFor(() => expect(output(info.id)).toContain('got:no'), { timeout: 8000 })
  })

  it.skipIf(!fs.existsSync('/bin/zsh'))('keeps what was typed while the shell started', async () => {
    const { manager, dir } = start([{ id: 'wait', name: 'Wait', command: 'cat -u' }], '/bin/zsh')
    process.env.ZDOTDIR = dir
    fs.writeFileSync(path.join(dir, '.zshrc'), 'sleep 0.5\n')
    const info = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24 })
    manager.write(info.id, 'echo half')
    expect(await manager.run(info.id, 'wait')).toBe('taken')
    expect(manager.list()[0].name).toBe('')
  })

  it.skipIf(!fs.existsSync('/bin/zsh') || !fs.existsSync('/bin/bash'))('waits once at most for a zsh that hands over to another shell', async () => {
    const { manager, dir } = start([{ id: 'wait', name: 'Wait', command: 'cat -u' }], '/bin/zsh')
    process.env.ZDOTDIR = dir
    fs.writeFileSync(path.join(dir, '.zshrc'), 'exec /bin/bash --norc\n')
    const info = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24 })
    expect(await manager.run(info.id, 'wait')).toBe('taken')
    const again = Date.now()
    expect(await manager.run(info.id, 'wait')).toBe('taken')
    expect(Date.now() - again).toBeLessThan(1000)
  })

  it.skipIf(!fs.existsSync('/bin/bash'))('types nothing in a shell that does not say when it is at its prompt', async () => {
    const { manager, dir, output } = start([{ id: 'wait', name: 'Wait', command: 'cat -u' }], '/bin/bash')
    process.env.HOME = dir
    const info = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24 })
    manager.attach(info.id)
    manager.write(info.id, `echo re''ady\r`)
    await vi.waitFor(() => expect(output(info.id)).toContain('ready'), { timeout: 8000 })
    expect(await manager.run(info.id, 'wait')).toBe('taken')
  })

  it.skipIf(!fs.existsSync('/bin/bash'))('says when nobody used such a shell yet, once its start-up files are over', async () => {
    const { manager, dir, output } = start([{ id: 'wait', name: 'Wait', command: 'cat -u' }], '/bin/bash')
    process.env.HOME = dir
    fs.writeFileSync(path.join(dir, '.bash_profile'), 'echo star""ting\n/bin/sleep 1\nPS1="at prompt> "\n')
    const info = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24 })
    manager.attach(info.id)
    await vi.waitFor(() => expect(output(info.id)).toContain('starting'), { timeout: 8000 })
    expect(await manager.run(info.id, 'wait')).toBe('unused')
    // It waited for them, and typed nothing.
    await vi.waitFor(() => expect(output(info.id)).toMatch(/at prompt> $/), { timeout: 8000 })
    // What a launcher runs in is never given away, even untouched.
    const launched = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24, launcher: 'wait' })
    expect(await manager.run(launched.id, 'wait')).toBe('taken')
  })

  it.skipIf(!fs.existsSync('/bin/zsh'))('waits for zsh to be back at its prompt, and leaves no name behind a program that is not there', async () => {
    const { manager, dir, output } = start([{ id: 'none', name: 'None', command: 'not-there-at-all' }], '/bin/zsh')
    process.env.ZDOTDIR = dir
    const info = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24 })
    manager.attach(info.id)
    manager.write(info.id, `echo re''ady\r`)
    await vi.waitFor(() => expect(output(info.id)).toContain('ready'), { timeout: 8000 })
    await vi.waitFor(() => expect(manager.list()[0].command).toBe(''), { timeout: 8000 })
    manager.write(info.id, 'echo "\r')
    await vi.waitFor(() => expect(output(info.id)).toContain('dquote'), { timeout: 8000 })
    expect(await manager.run(info.id, 'none')).toBe('taken')
    manager.write(info.id, '"\r')
    await vi.waitFor(async () => expect(await manager.run(info.id, 'none')).toBe('runs'), { timeout: 8000 })
    await vi.waitFor(() => expect(output(info.id)).toContain('command not found: not-there-at-all'), { timeout: 8000 })
    await vi.waitFor(() => expect(manager.list()[0]).toMatchObject({ busy: false, name: '', command: '' }), { timeout: 8000 })
  })

  it('refuses what it cannot start', async () => {
    const { manager, dir } = start()
    await expect(manager.open({ owner: dir, cwd: 'relative/path', cols: 80, rows: 24 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(manager.open({ owner: dir, cwd: path.join(dir, 'missing'), cols: 80, rows: 24 })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24, launcher: 'nope' })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    await expect(manager.open({ owner: '', cwd: dir, cols: 80, rows: 24 })).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' })
    expect(() => manager.write('t-none', 'x')).toThrow(/no longer running/)
  })
})

describe.skipIf(process.platform === 'win32')('TerminalManager, with a stand-in for the pseudo-terminal', () => {
  const shellBefore = process.env.SHELL
  let manager: TerminalManager | null = null
  let dir = ''
  afterEach(() => {
    manager?.dispose()
    manager = null
    process.env.SHELL = shellBefore
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
    dir = ''
  })

  /** A terminal whose program in front and output the test decides. */
  async function open(launcher?: string) {
    process.env.SHELL = '/bin/sh'
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adar-pty-')))
    let output: (data: string) => void = () => undefined
    const events: AdarEvent[] = []
    const written: string[] = []
    let exited = () => {}
    const proc = {
      process: 'sh',
      onData: (listener: (data: string) => void) => ((output = listener), { dispose: () => undefined }),
      onExit: (emit: (event: { exitCode: number }) => void) => {
        exited = () => emit({ exitCode: 0 })
        return { dispose: () => undefined }
      },
      write: (data: string) => void written.push(data),
      resize: () => undefined,
      kill: () => undefined,
      pause: () => undefined,
      resume: () => undefined
    }
    const m = new TerminalManager({
      emit: (e) => void events.push(e),
      settings: async () => ({
        terminalShellIntegration: true,
        terminalLaunchers: [
          { id: 'claude', name: 'Claude Code', command: 'claude' },
          { id: 'codex', name: 'Codex', command: 'codex' },
          { id: 'gemini', name: 'Gemini CLI', command: 'gemini' }
        ]
      }),
      userDataDir: dir,
      appVersion: '0.0.0-test',
      load: async () => ({ spawn: () => proc }) as unknown as typeof import('node-pty'),
      flushMs: 1,
      typingBellMs: 60_000
    })
    manager = m
    const info = await m.open({ owner: dir, cwd: dir, cols: 80, rows: 24, launcher })
    const now = () => m.list().find((t) => t.id === info.id)!
    return { m, proc, info, now, prints: (data: string) => output(data), written, events, exit: () => exited() }
  }

  it('keeps the runtime alive until the native exit callback and preserves the layout at quit', async () => {
    const { m, proc, exit, events } = await open()
    const kill = vi.spyOn(proc, 'kill')
    const stopped = m.dispose()
    const done = vi.fn()
    void stopped.then(done)
    expect(m.dispose()).toBe(stopped)
    expect(kill).toHaveBeenCalledOnce()
    await new Promise(resolve => setImmediate(resolve))
    expect(done).not.toHaveBeenCalled()
    exit()
    await stopped
    expect(done).toHaveBeenCalledOnce()
    expect(events.some(e => e.type === 'terminal-exit')).toBe(false)
  })

  it('keeps a launcher’s name while its login shell starts it, and follows what Codex says', async () => {
    const { proc, info, now, prints } = await open('codex')
    expect(info).toMatchObject({ name: 'Codex', process: 'codex', busy: true })
    // The login shell is in front before the program: the tab is still the program's.
    proc.process = 'sh'
    expect(now()).toMatchObject({ name: 'Codex', process: 'codex', busy: true })
    proc.process = 'node'
    expect(now()).toMatchObject({ name: 'Codex', process: 'node', busy: true })
    // What it says about itself counts, and its bell does not.
    prints('\x1b]7501;state=working:app=codex\x07')
    expect(now().state).toBe('working')
    prints('\x07\x1b]7501;state=done:app=codex\x07')
    expect(now().state).toBe('finished')
    // It ended (Adar's own line after it): from now on the shell in front is the shell.
    prints('\x1b]7717;adar;idle\x07')
    proc.process = 'sh'
    expect(now()).toMatchObject({ process: 'sh', busy: false, state: null })
  })

  it.skipIf(process.platform === 'win32')('answers Claude Code when it asks whether Adar takes its state', async () => {
    const { prints, written } = await open('claude')
    prints('\x1b]7501;?\x07')
    expect(written).toEqual(['\x1b]7501;?\x1b\\'])
    // It ended: the shell in front would take the answer for something typed.
    prints('\x1b]7717;adar;prompt;0\x07\x1b]7501;?\x07')
    expect(written).toHaveLength(1)
  })

  it.each(['codex', undefined])('answers nothing else that asks (%s)', async (launcher) => {
    const { prints, written } = await open(launcher)
    prints('\x1b]7501;?\x07')
    expect(written).toEqual([])
  })

  it('waits for Claude Code to say that it has its answer, and whether it goes on', async () => {
    const { m, proc, info, now, prints } = await open('claude')
    const hook = async (...lines: string[]) => {
      fs.appendFileSync(path.join(dir, 'terminal', 'signals'), lines.map((l) => `${info.id} ${l}\n`).join(''))
      await m.readSignalsNow()
    }
    const says = (state: string) => prints(`\x1b]7501;state=${state}:app=claude-code\x07`)
    proc.process = 'node'
    says('idle')
    await hook('conversation -', 'working')
    says('working')
    await hook('asks Permission to use Bash')
    says('blocked')
    // The hook's words stay.
    expect(now()).toMatchObject({ state: 'needs-you', message: 'Permission to use Bash' })
    // Moving in its menu and writing are no answer.
    m.write(info.id, '\x1b[B')
    m.write(info.id, 'why')
    expect(now()).toMatchObject({ state: 'needs-you', message: 'Permission to use Bash' })
    m.write(info.id, '\r')
    says('working')
    expect(now().state).toBe('working')
    // The next one is refused: no hook runs, and it is idle.
    says('blocked')
    await hook('asks Permission to use Bash')
    expect(now().state).toBe('needs-you')
    m.write(info.id, '4')
    says('idle')
    expect(now()).toMatchObject({ state: null, message: '', name: 'Claude Code', busy: true })
    // A turn that ends well is told by the hook, and stays told until it is seen.
    await hook('working')
    says('done')
    expect(now().state).toBe('working')
    await hook('finished')
    says('idle')
    expect(now().state).toBe('finished')
  })

  it('takes a key for the answer when Claude Code does not tell its terminal', async () => {
    const { m, proc, info, now } = await open('claude')
    proc.process = 'node'
    fs.appendFileSync(path.join(dir, 'terminal', 'signals'), `${info.id} asks Permission to use Bash\n`)
    await m.readSignalsNow()
    m.write(info.id, '1')
    expect(now().state).toBe('working')
  })

  it('follows what Claude Code tells its terminal when its hooks do not run', async () => {
    const { proc, now, prints } = await open('claude')
    proc.process = 'node'
    const states = ['idle', 'working', 'blocked:kind=permission', 'working', 'done'].map((state) => {
      prints(`\x1b]7501;state=${state}:app=claude-code\x07`)
      return now().state
    })
    expect(states).toEqual([null, 'working', 'needs-you', 'working', 'finished'])
  })

  it.each(['bash','dash','zsh'])('recognizes /bin/sh running as %s after the launcher ends',async shell=>{
    const { m, proc, info, now, prints, written } = await open('codex')
    proc.process = shell
    expect(m.putRemote(info.id,'Too early',info.agentRun!)).toBe('busy')
    proc.process = 'node'
    expect(now().agentRun).toBe(info.agentRun)
    prints('\x1b]7717;adar;idle\x07')
    proc.process = shell
    expect(m.putRemote(info.id,'Too late',info.agentRun!)).toBe('gone')
    expect(now()).toMatchObject({busy:false,state:null})
    expect(now().agentRun).toBeUndefined()
    expect(written).toHaveLength(0)
  })

  it('pins remote drafts to one invocation even when the next program is the same agent in the same PTY', async () => {
    const { m, proc, info, now, prints, written } = await open('codex')
    const run = info.agentRun!
    expect(run).toBeTruthy()
    proc.process = 'node'
    prints('\x1b]7501;state=working:app=codex\x07')
    expect(m.putRemote(info.id,'Later',run)).toBe('busy')
    prints('\x1b]7501;state=done:app=codex\x07')
    expect(now().agentRun).toBe(run)
    expect(m.putRemote(info.id,'Draft',run)).toBe('put')
    expect(written).toEqual(['\x1b[200~Draft\x1b[201~'])
    const local=vi.fn()
    m.observe({local,resize:vi.fn(),data:vi.fn(),exit:vi.fn()})
    prints('\x1b]7717;adar;idle\x07')
    proc.process = 'sh'
    expect(()=>m.writeRemote(info.id,'\r')).toThrow()
    expect(local).toHaveBeenCalledWith(info.id)
    expect(now().agentRun).toBeUndefined()
    proc.process = 'codex'
    expect(m.putRemote(info.id,'Wrong agent',run)).toBe('gone')
    const again = now()
    expect(again.startedAt).toBe(info.startedAt)
    expect(again.agentRun).toBeTruthy()
    expect(again.agentRun).not.toBe(run)
    expect(m.putRemote(info.id,'Fresh',again.agentRun!)).toBe('put')
    expect(written).toEqual(['\x1b[200~Draft\x1b[201~','\x1b[200~Fresh\x1b[201~'])
  })

  it.skipIf(process.platform === 'win32')('puts a text in the prompt of an agent only, and never sends it', async () => {
    const { m, proc, info, now, prints, written, events } = await open('codex')
    expect(m.put(info.id, 'a.ts:1 why?', false)).toBe('busy')
    events.length = 0
    proc.process = 'codex'
    now()
    expect(events.map((e) => e.type)).toEqual(['terminal-info'])
    proc.process = 'sh'
    now()
    proc.process = 'node'
    expect(now().name).toBe('Codex')
    prints('\x1b]7501;state=working:app=codex\x07')
    expect(m.put(info.id, 'a.ts:1 why?', false)).toBe('busy')
    expect(written).toEqual([])
    prints('\x1b]7501;state=done:app=codex\x07')
    expect(m.put(info.id, 'a.ts:1 why?', false)).toBe('put')
    expect(m.put(info.id, 'a.ts:1 why?', true)).toBe('put')
    expect(written.splice(0)).toEqual(['a.ts:1 why?', '\x1b[200~a.ts:1 why?\x1b[201~'])
    for (const text of ['why?\r', 'why?\n', '\x1b[201~ls']) expect(() => m.put(info.id, text, true)).toThrow()

    proc.process = 'sh'
    prints('\x1b]7717;adar;idle\x07')
    expect(m.put(info.id, 'a.ts:1 why?', false)).toBe('gone')
    proc.process = 'vim'
    expect(m.put(info.id, 'a.ts:1 why?', false)).toBe('gone')
    expect(now()).toMatchObject({ name: '', busy: true })
    proc.process = 'sh'
    now()
    proc.process = 'claude'
    expect(m.put(info.id, 'a.ts:1 why?', false)).toBe('put')
    expect(written).toEqual(['a.ts:1 why?'])
  })

  it('opens again what there was, each agent in its own conversation and nothing else run again', async () => {
    process.env.SHELL = '/bin/sh'
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adar-pty-')))
    const A = '3f2b8c1e-6d1a-4a55-9b7e-0c1d2e3f4a5b'
    const B = '7a1c9d20-1111-4222-8333-444455556666'
    const C = '01a29d92-7b8a-7a52-987f-956c7c6dc036'
    const file = path.join(dir, 'terminal', 'open.json')
    const kept = () => JSON.parse(fs.readFileSync(file, 'utf8')) as Array<{ id: string; conversation: { id: string } | null }>
    let reopen = true
    const events: string[] = []
    const make = () => {
      const procs: Array<{ process: string; pid: number; args: string[]; prints: (d: string) => void; exits: (e: { exitCode: number }) => void }> = []
      const spawn = (_file: string, args: string[]) => {
        const p = { process: 'sh', pid: 1000 + procs.length, args, prints: (_d: string) => undefined as void, exits: (_e: { exitCode: number }) => undefined as void }
        procs.push(p)
        return Object.assign(p, {
          onData: (l: (d: string) => void) => ((p.prints = l), { dispose: () => undefined }),
          onExit: (l: (e: { exitCode: number }) => void) => ((p.exits = l), { dispose: () => undefined }),
          write: () => undefined,
          resize: () => undefined,
          kill: () => p.exits({ exitCode: 0 }),
          pause: () => undefined,
          resume: () => undefined
        })
      }
      const m = new TerminalManager({
        emit: (e) => void events.push(e.type),
        settings: async () => ({
          terminalShellIntegration: true,
          terminalLaunchers: [
            { id: 'claude', name: 'Claude Code', command: 'claude --model opus' },
            { id: 'codex', name: 'Codex', command: 'codex' },
            { id: 'dev', name: 'Dev', command: 'npm run dev' }
          ],
          terminalReopen: reopen,
          openTabs: [dir],
          tabGroups: []
        }),
        userDataDir: dir,
        appVersion: '0.0.0-test',
        load: async () => ({ spawn }) as unknown as typeof import('node-pty'),
        flushMs: 1,
        codexLookMs: 1,
        codexConversation: async (pid) => (pid === 1002 ? C : '')
      })
      manager = m
      return { m, procs }
    }

    const first = make()
    await first.m.reopen()
    const open = (launcher?: string, owner = dir) => first.m.open({ owner, cwd: dir, cols: 80, rows: 24, launcher })
    const one = await open('claude')
    const two = await open('claude')
    const three = await open('codex')
    const dev = await open('dev')
    const shell = await open()
    const idle = await open('claude')
    // The tab of this one is closed by the time Adar opens again.
    await open(undefined, '/closed/tab')
    for (const p of first.procs) p.process = 'node'
    first.procs[4].process = 'sh'
    first.procs[6].process = 'sh'
    // Two conversations of the same project, each told by its own terminal.
    fs.appendFileSync(path.join(dir, 'terminal', 'signals'), `${one.id} working\n${one.id} conversation ${A}\n${two.id} conversation ${B}\n${idle.id} conversation -\n`)
    await first.m.readSignalsNow()
    first.procs[2].prints('\x1b]7501;state=working:app=codex\x07')
    await vi.waitFor(() => expect(first.m.list().map((t) => !!t.resumes)).toEqual([true, true, true, false, false, false, false]))
    expect(first.m.list().every(t=>!t.reopened)).toBe(true)
    first.m.dispose()
    // The window, still there for a moment, is not told they end: it would forget how they were laid out.
    expect(events).not.toContain('terminal-exit')
    await expect(open()).rejects.toThrow('quitting')
    expect(kept().map((k) => k.conversation?.id ?? null)).toEqual([A, B, C, null, null, null, null])
    // Neither what runs nor what it said is written down.
    expect(fs.readFileSync(file, 'utf8')).not.toContain('npm')

    const next = make()
    await Promise.all([next.m.reopen(), next.m.reopen()])
    expect(next.m.list().map((t) => t.id)).toEqual([one, two, three, dev, shell, idle].map((t) => t.id))
    const line = (i: number) => next.procs[i].args.at(-1)
    expect(line(0)).toContain(`claude --model opus --resume ${A} --settings`)
    expect(line(1)).toContain(`claude --model opus --resume ${B} --settings`)
    expect(line(2)).toContain(`codex resume ${C} -c tui.notifications=true`)
    for (const i of [3, 4, 5]) expect(next.procs[i].args).toEqual(['-l', '-i'])
    expect(next.m.list().map(t => t.reopened)).toEqual(['resume','resume','resume','shell','shell','shell'])
    expect(next.m.list()[0]).toMatchObject({ launcher: 'claude', name: 'Claude Code', busy: true, resumes: true })
    // Quitting again before anything is said keeps them; one whose agent has ended has none to go back to.
    next.procs[1].process = 'node'
    next.m.list()
    next.procs[1].process = 'sh'
    next.m.list()
    next.m.dispose()
    expect(kept().map((k) => k.conversation?.id ?? null)).toEqual([A, null, C, null, null, null])

    // Quit again while they are still opening: the next time finds them all.
    const hurried = make()
    const opening = hurried.m.reopen()
    hurried.m.dispose()
    await opening
    expect(kept()).toHaveLength(6)

    // Turned off, nothing opens and nothing is kept from before.
    reopen = false
    const off = make()
    await off.m.reopen()
    expect(off.m.list()).toEqual([])
    off.m.dispose()
    expect(kept()).toEqual([])
  })

  it('knows on Windows an unused shell by what was typed: the program in front is not known there', async () => {
    const { m, proc, info } = await open()
    proc.process = 'xterm-256color'
    const real = process.platform
    try {
      Object.defineProperty(process, 'platform', { value: 'win32' })
      expect(await m.run(info.id, 'codex')).toBe('unused')
      m.write(info.id, 'npm start')
      expect(await m.run(info.id, 'codex')).toBe('taken')
    } finally {
      Object.defineProperty(process, 'platform', { value: real })
    }
  })

  it('follows the state an agent puts in its title, and nobody else’s', async () => {
    const plain = await open()
    plain.prints('\x1b]0;✦  Working… (landing)\x07')
    expect(plain.now().state).toBeNull()
    plain.m.dispose()
    const { m, proc, info, now, prints } = await open('gemini')
    proc.process = 'node'
    expect(now()).toMatchObject({ busy: true, name: 'Gemini CLI' })
    prints('\x1b]0;✦  Working… (site)\x07')
    expect(now().state).toBe('working')
    prints('\x1b]0;✋  Action Required (site)\x07')
    expect(now().state).toBe('needs-you')
    m.write(info.id, '\r')
    prints('\x1b]0;◇  Ready (site)\x07')
    expect(now().state).toBe('finished')
    proc.process = 'sh'
    expect(now()).toMatchObject({ busy: false, state: null })
    prints('\x1b]0;✦  Working… (site)\x07')
    expect(now().state).toBeNull()
  })

  it('calls an agent typed by hand by the name it gives, and takes no focus report for an answer', async () => {
    const { m, info, now, prints, written } = await open()
    expect(info).toMatchObject({ name: '', busy: false })
    prints('\x1b]7501;state=working:app=codex\x07')
    expect(now()).toMatchObject({ name: 'Codex', state: 'working' })
    prints('\x1b]7501;state=blocked:app=codex:kind=permission\x07')
    expect(now()).toMatchObject({ state: 'needs-you', message: 'Waits for your approval' })
    // The pane loses the keyboard: the program hears it, and it still waits.
    m.write(info.id, '\x1b[O')
    expect(written.at(-1)).toBe('\x1b[O')
    expect(now().state).toBe('needs-you')
    m.write(info.id, 'y')
    expect(now().state).toBe('working')
  })

  it('keeps what an agent set for later until it says otherwise, or is gone', async () => {
    const { m, proc, info, now } = await open()
    const signals = path.join(dir, 'terminal', 'signals')
    /** The end of a turn, as Claude Code's hook writes it. */
    const turnEnds = async (list: unknown[]) => {
      fs.appendFileSync(signals, `${info.id} reminders ${JSON.stringify(list)}}\n${info.id} finished\n`)
      await m.readSignalsNow()
    }
    const once = { id: 'a1', schedule: '0 9 1 12 *', recurring: false, prompt: '' }
    const loop = { id: 'b2', schedule: '*/5 * * * *', recurring: true, prompt: '' }
    proc.process = 'claude'
    expect(now()).toMatchObject({ busy: true, reminders: [] })
    const before = Date.now()
    await turnEnds([once])
    expect(now()).toMatchObject({ name: 'Claude Code', state: 'finished', reminders: [{ id: 'a1', schedule: '0 9 1 12 *', recurring: false }] })
    const since = now().reminders[0].since
    expect(since).toBeGreaterThanOrEqual(before)
    // Every turn ends with the whole list: one already known keeps the moment Adar first heard of it.
    await new Promise((r) => setTimeout(r, 5))
    await turnEnds([once, loop])
    expect(now().reminders.map((r) => [r.id, r.since === since])).toEqual([
      ['a1', true],
      ['b2', false]
    ])
    // It ran, or the agent took it away.
    await turnEnds([loop])
    expect(now().reminders.map((r) => r.id)).toEqual(['b2'])
    // A line that is no list changes nothing.
    fs.appendFileSync(signals, `${info.id} reminders nonsense\n`)
    await m.readSignalsNow()
    expect(now().reminders.map((r) => r.id)).toEqual(['b2'])
    // The agent ended: what it had set went with it.
    proc.process = 'sh'
    expect(now()).toMatchObject({ busy: false, state: null, reminders: [] })
  })

  it('takes a bell after a focus report for one of its own, and after a key for the shell’s', async () => {
    const { m, info, now, prints } = await open()
    m.write(info.id, '\x1b[I')
    prints('\x07')
    expect(now().state).toBe('needs-you')
    m.seen(info.id)
    m.write(info.id, 'x')
    prints('\x07')
    expect(now().state).toBeNull()
  })
})

describe('what a terminal and its agent say, without a real shell', () => {
  const setup = async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'adar-fake-')))
    let say: (s: string) => void = () => {}
    let exit: (e: { exitCode: number }) => void = () => {}
    const pty = { pid: 1, process: 'claude', onData: (f: typeof say) => (say = f), onExit: (f: typeof exit) => (exit = f), write() {}, cols: 80, rows: 24, sizes: [] as string[],
      resize(cols: number, rows: number) { Object.assign(pty, { cols, rows }); pty.sizes.push(cols + 'x' + rows) },
      pause() {}, resume() {}, kill: () => exit({ exitCode: 0 }) }
    const states: Array<string | null> = []
    const manager = new TerminalManager({
      emit: (e) => void (e.type === 'terminal-info' && states.push(e.info.state)),
      settings: async () => ({ ...DEFAULT_SETTINGS }),
      userDataDir: dir,
      appVersion: '1',
      flushMs: 0,
      load: async () => ({ spawn: () => pty }) as never
    })
    const info = await manager.open({ owner: dir, cwd: dir, cols: 80, rows: 24 })
    return { dir, manager, pty, id: info.id, states, say: (s: string) => say(s), done: () => (manager.dispose(), fs.rmSync(dir, { recursive: true, force: true })) }
  }

  it('says whether it was drawn before', async () => {
    const t = await setup()
    t.say('hello')
    expect(t.manager.attach(t.id)).toMatchObject({ replay: 'hello', again: false })
    t.manager.detachAll()
    expect(t.manager.attach(t.id)).toMatchObject({ again: true })
    t.done()
  })

  it('has a program that draws the whole screen draw it again when its first drawing is gone', async () => {
    const t = await setup()
    t.say('\x1b[?1049h\x1b[?1000h\x1b[?1006h' + 'x'.repeat(300_000))
    t.manager.attach(t.id)
    expect(t.pty.sizes).toEqual([])
    t.say('y'.repeat(200_000))
    // One row less and back, which nobody is told: to them it has the size it had.
    expect(t.manager.attach(t.id).replay).toMatch(/^\x1b\[\?1049h\x1b\[\?1000h\x1b\[\?1006hx/)
    expect(t.manager.snapshot(t.id)).toMatchObject({ cols: 80, rows: 24, cut: true })
    // A window that draws it says the size it has: that is no reason to stop.
    t.manager.resize(t.id, 80, 24)
    t.manager.redraw(t.id)
    expect(t.pty.sizes).toEqual(['80x23'])
    await vi.waitFor(() => expect(t.pty.sizes).toEqual(['80x23', '80x24']))
    // Another size is: it draws itself again for that one.
    t.manager.redraw(t.id)
    t.manager.resize(t.id, 100, 40)
    await new Promise((done) => setTimeout(done, 200))
    expect(t.pty.sizes.slice(2)).toEqual(['80x23', '80x24', '100x40'])
    t.done()
  })

  it('takes no folder of another machine for its own', async () => {
    const t = await setup()
    t.say('\x1b]7;file://build-server/srv/www\x07')
    expect(t.manager.list()[0].cwd).toBe(t.dir)
    t.say(`\x1b]7;file://${os.hostname()}/tmp\x07`)
    expect(t.manager.list()[0].cwd).toBe('/tmp')
    t.say('\x1b]7;file:///usr\x07')
    expect(t.manager.list()[0].cwd).toBe('/usr')
    t.done()
  })

  it('reads each signal once, also after a character cut in half', async () => {
    const t = await setup()
    await t.manager.readSignalsNow()
    const file = path.join(t.dir, 'terminal', 'signals')
    fs.appendFileSync(file, Buffer.concat([Buffer.from(`${t.id} working\n${t.id} notify a`), Buffer.from([0xc3]), Buffer.from(`\n${t.id} finished\n`)]))
    await t.manager.readSignalsNow()
    t.manager.seen(t.id)
    t.states.length = 0
    await t.manager.readSignalsNow()
    await t.manager.readSignalsNow()
    expect(t.states).toEqual([])
    t.done()
  })
})
