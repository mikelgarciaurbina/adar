// Terminals, the shared rules: what is read from a terminal's output, and the state it adds up to.

import { describe, expect, it } from 'vitest'
import { IDLE_RUN, isAnswer, afterInput, afterSeen, afterSignal, afterTitle, agentOfCommand, cleanText, newScan, parseTerminalNotice, pathInWsl, sanitizeTerminalLaunchers, scanOutput, shownCommand, titleState, topState, type RunState, type TerminalSignal, typedOf, typedPaths, wslDistroOf } from './terminal'

const scan = (...chunks: string[]): TerminalSignal[] => {
  const st = newScan()
  return chunks.flatMap((c) => scanOutput(st, c))
}

describe('scanOutput', () => {
  it('hears a bell, but not the one that ends a sequence', () => {
    expect(scan('done\x07')).toEqual([{ kind: 'attention', message: '' }])
    expect(scan('\x1b]0;my title\x07')).toEqual([{ kind: 'title', title: 'my title' }])
    expect(scan('plain text, colours \x1b[32mok\x1b[0m')).toEqual([])
  })

  it('reads titles, the folder and notifications, whichever way the sequence ends', () => {
    expect(scan('\x1b]2;vim README.md\x1b\\')).toEqual([{ kind: 'title', title: 'vim README.md' }])
    expect(scan('\x1b]7;file://mac.local/Users/ana/My%20Projects/landing\x07')).toEqual([{ kind: 'cwd', cwd: '/Users/ana/My Projects/landing', host: 'mac.local' }])
    expect(scan('\x1b]7;file://localhost/srv\x07')).toEqual([{ kind: 'cwd', cwd: '/srv' }])
    expect(scan('\x1b]9;Approval requested: npm test\x07')).toEqual([{ kind: 'attention', message: 'Approval requested: npm test' }])
    expect(scan('\x1b]777;notify;Build;finished in 3 s\x07')).toEqual([{ kind: 'attention', message: 'Build: finished in 3 s' }])
    // A progress bar is not a message.
    expect(scan('\x1b]9;4;1;40\x07')).toEqual([])
  })

  it('reads an agent’s own messages, also when they arrive in pieces', () => {
    expect(scan('\x1b]7717;adar;working\x07')).toEqual([{ kind: 'agent', what: 'working', message: '' }])
    expect(scan('out\x1b]77', '17;adar;notify;Claude needs your perm', 'ission to use Bash\x07more')).toEqual([
      { kind: 'agent', what: 'notify', message: 'Claude needs your permission to use Bash' }
    ])
    expect(scan('\x1b', ']7717;adar;finished\x1b', '\\')).toEqual([{ kind: 'agent', what: 'finished', message: '' }])
    expect(scan('\x1b]7717;someone-else;working\x07', '\x1b]7717;adar;dance\x07')).toEqual([])
  })

  it('reads past long sequences and strings that are not its own without ringing', () => {
    expect(scan(`\x1b]52;c;${'A'.repeat(5000)}\x07`)).toEqual([])
    expect(scan('\x1bPq#0;2;0;0;0\x07#1~~\x1b\\', 'after\x07')).toEqual([{ kind: 'attention', message: '' }])
    expect(scan('\x1b_Gf=100;AAAA\x1b\\')).toEqual([])
  })

  it('reads what the shell says it runs, and that it is back at its prompt', () => {
    expect(scan('\x1b]7717;adar;prompt\x07', '\x1b]7717;adar;prompt;130\x07')).toEqual([{ kind: 'prompt' }, { kind: 'prompt' }])
    expect(['\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[12;4R', '\x1b[?2026;2$y', '\x1b]11;rgb:0b0b/0d0d/0c0c\x1b\\', '\x1b[A'].map(typedOf)).toEqual(['', '', '', '', '', '\x1b[A'])
    expect(scan('\x1b]7717;adar;command;npm run dev\x07')).toEqual([{ kind: 'command', command: 'npm run dev' }])
    expect(scan('\x1b]7717;adar;command;echo a; echo b\x07')).toEqual([{ kind: 'command', command: 'echo a; echo b' }])
    expect(scan('\x1b]7717;adar;command;\x07', '\x1b]7717;adar;command\x1b\\')).toEqual([
      { kind: 'command', command: '' },
      { kind: 'command', command: '' }
    ])
    expect(scan('\x1b]7717;other;command;npm run dev\x07')).toEqual([])
  })

  it('shows a command without the variables set in front of it', () => {
    expect(shownCommand('npm run dev')).toBe('npm run dev')
    expect(shownCommand('  git   log\t--oneline ')).toBe('git log --oneline')
    expect(shownCommand('TOKEN=abc123 npm test')).toBe('npm test')
    expect(shownCommand('NODE_ENV=production API_KEY="a b c" node server.js --port=3000')).toBe('node server.js --port=3000')
    expect(shownCommand("GREETING='it''s me' A=b\\ c ./run.sh x=1")).toBe('./run.sh x=1')
    // Nothing but a variable, or a quote never closed: nothing to show.
    expect(shownCommand('TOKEN=abc123')).toBe('')
    expect(shownCommand('TOKEN="abc 123 npm test')).toBe('')
    expect(shownCommand(`echo ${'x'.repeat(300)}`).length).toBe(80)
  })

  it('reads what an agent says about itself with OSC 7501, as Codex does', () => {
    expect(scan('\x1b]7501;state=working:app=codex\x07')).toEqual([{ kind: 'agent', what: 'working', message: '', app: 'codex' }])
    expect(scan('\x1b]7501;state=blocked:app=codex:kind=permission\x07')).toEqual([{ kind: 'agent', what: 'asks', message: 'Waits for your approval', app: 'codex' }])
    expect(scan('\x1b]7501;state=done:app=codex\x07', '\x1b]7501;state=idle:app=codex\x1b\\', '\x1b]7501;state=clear\x07')).toEqual([
      { kind: 'agent', what: 'finished', message: '', app: 'codex' },
      { kind: 'agent', what: 'idle', message: '', app: 'codex' },
      { kind: 'agent', what: 'idle', message: '' }
    ])
    // Claude Code first asks whether the terminal takes it.
    expect(scan('\x1b]7501;?\x07', '\x1b]7501;?\x1b\\')).toEqual([{ kind: 'state-query' }, { kind: 'state-query' }])
    // States it does not know, and odd names, say nothing more.
    expect(scan('\x1b]7501;state=constructor\x07', '\x1b]7501;state=thinking:app=codex\x07')).toEqual([])
    expect(scan('\x1b]7501;state=working:app=Some App\x07')).toEqual([{ kind: 'agent', what: 'working', message: '' }])
  })

  it('cleans what it shows', () => {
    expect(cleanText('  two\twords\x1b[31m\x00 here  ')).toBe('two words [31m here')
    expect(cleanText('x'.repeat(500)).length).toBe(200)
  })
})

describe('files dropped on a terminal', () => {
  it('types their paths as a POSIX shell reads them back whole', () => {
    const posix = { shell: 'posix' } as const
    expect(typedPaths(['/Users/ana/Desktop/shot.png'], posix)).toEqual({ text: '/Users/ana/Desktop/shot.png ', left: 0 })
    expect(typedPaths(['/Users/ana/Desktop/Screenshot 2026-11-25 at 10.12.33.png'], posix).text).toBe('/Users/ana/Desktop/Screenshot\\ 2026-11-25\\ at\\ 10.12.33.png ')
    // Letters of any alphabet stay as they are; what a shell would act on goes behind a backslash.
    expect(typedPaths(["/tmp/Captura de pantalla (1) año's $HOME & `x`!.png"], posix).text).toBe("/tmp/Captura\\ de\\ pantalla\\ \\(1\\)\\ año\\'s\\ \\$HOME\\ \\&\\ \\`x\\`\\!.png ")
    expect(typedPaths(['/tmp/a;b|c>d<e*f?g[h]{i}#j"k\\l'], posix).text).toBe('/tmp/a\\;b\\|c\\>d\\<e\\*f\\?g\\[h\\]\\{i\\}\\#j\\"k\\\\l ')
    // Several: one after another, and typing goes on after the last.
    expect(typedPaths(['/a/b.png', '/c d/e.txt'], posix)).toEqual({ text: '/a/b.png /c\\ d/e.txt ', left: 0 })
  })

  it('never types a line end: a path with control characters, or none, is left out', () => {
    const posix = { shell: 'posix' } as const
    expect(typedPaths(['', '/tmp/evil\nrm -rf x', '/tmp/esc\x1b[201~', '/tmp/c1\u009b', '/ok'], posix)).toEqual({ text: '/ok ', left: 4 })
    expect(typedPaths([''], posix)).toEqual({ text: '', left: 1 })
    expect(typedPaths([], posix)).toEqual({ text: '', left: 0 })
    for (const style of [{ shell: 'posix' }, { shell: 'powershell' }, { shell: 'wsl', distro: 'Ubuntu' }] as const) {
      expect(typedPaths(['C:\\a\r\nb', '/a\tb'], style).text).toBe('')
    }
  })

  it('quotes for PowerShell, and turns Windows paths into the ones a WSL shell reaches', () => {
    const ps = { shell: 'powershell' } as const
    expect(typedPaths(['C:\\Users\\ana\\shot.png'], ps).text).toBe('C:\\Users\\ana\\shot.png ')
    expect(typedPaths(["C:\\Users\\ana\\My Pictures\\it's.png"], ps).text).toBe("'C:\\Users\\ana\\My Pictures\\it''s.png' ")

    const wsl = { shell: 'wsl', distro: 'Ubuntu' } as const
    expect(typedPaths(['C:\\Users\\ana\\My Pictures\\shot.png', '\\\\wsl.localhost\\Ubuntu\\home\\ana\\a b.png'], wsl).text).toBe('/mnt/c/Users/ana/My\\ Pictures/shot.png /home/ana/a\\ b.png ')
    // Another distribution's files and network shares are not there.
    expect(typedPaths(['\\\\wsl.localhost\\Debian\\home\\ana\\a.png', '\\\\server\\share\\a.png', '/home/ana/a.png'], wsl)).toEqual({ text: '', left: 3 })

    expect(wslDistroOf('\\\\wsl.localhost\\Ubuntu\\home\\ana\\repo')).toBe('Ubuntu')
    expect(wslDistroOf('\\\\wsl$\\Ubuntu-22.04')).toBe('Ubuntu-22.04')
    expect(wslDistroOf('C:\\code\\repo')).toBeNull()
    expect(wslDistroOf('/home/ana/repo')).toBeNull()
    expect(pathInWsl('Ubuntu', 'D:\\')).toBe('/mnt/d')
    expect(pathInWsl('ubuntu', '//wsl.localhost/Ubuntu/home/ana')).toBe('/home/ana')
    expect(pathInWsl('Ubuntu', 'C:\\a\\..\\b')).toBeNull()
  })
})

describe('the state of a terminal', () => {
  const agent = (what: 'working' | 'asks' | 'notify' | 'finished' | 'idle', message = ''): TerminalSignal => ({ kind: 'agent', what, message })
  const bell = (message = ''): TerminalSignal => ({ kind: 'attention', message })
  const run = (...sigs: TerminalSignal[]): RunState => sigs.reduce(afterSignal, IDLE_RUN)

  it('follows an agent through a turn', () => {
    expect(run(agent('working'))).toEqual({ state: 'working', message: '', by: 'agent' })
    expect(run(agent('working'), agent('notify', 'Claude needs your permission to use Bash'))).toEqual({
      state: 'needs-you',
      message: 'Claude needs your permission to use Bash',
      by: 'agent'
    })
    expect(run(agent('working'), agent('asks'))).toMatchObject({ state: 'needs-you', by: 'agent' })
    expect(run(agent('working'), agent('finished'))).toMatchObject({ state: 'finished' })
    expect(run(agent('working'), agent('finished'), agent('idle'))).toBe(IDLE_RUN)
  })

  it('follows Codex through a turn and an approval, whatever its bell says', () => {
    const run = (...chunks: string[]) => scan(...chunks).reduce(afterSignal, IDLE_RUN)
    // It rings just before it says it is done or waits (its own notifications): what it says counts.
    expect(run('\x1b]7501;state=working:app=codex\x07', '\x07', '\x1b]7501;state=done:app=codex\x07')).toEqual({ state: 'finished', message: '', by: 'agent' })
    const waits = run('\x1b]7501;state=working:app=codex\x07', '\x07', '\x1b]7501;state=blocked:app=codex:kind=permission\x07')
    expect(waits).toEqual({ state: 'needs-you', message: 'Waits for your approval', by: 'agent' })
    // Looking at it is no answer; a key is.
    expect(afterSeen(waits)).toBe(waits)
    expect(afterInput(waits, 'y')).toEqual({ state: 'working', message: '', by: 'agent' })
    // Starting up, it works a moment and then waits for a prompt.
    expect(run('\x1b]7501;state=idle:app=codex\x07', '\x1b]7501;state=working:app=codex\x07', '\x1b]7501;state=idle:app=codex\x07')).toBe(IDLE_RUN)
  })

  it('takes no focus or mouse report for an answer', () => {
    const asks: RunState = { state: 'needs-you', message: 'Permission to use Bash', by: 'agent' }
    const done: RunState = { state: 'finished', message: '', by: 'agent' }
    const bell: RunState = { state: 'needs-you', message: '', by: 'bell' }
    // What xterm sends when the pane takes or loses the keyboard, and for the mouse, when the program asked for it.
    for (const report of ['\x1b[I', '\x1b[O', '\x1b[O\x1b[I', '\x1b[<0;12;5M', '\x1b[<64;3;9m', '\x1b[M !!']) {
      expect(afterInput(asks, report)).toBe(asks)
      expect(afterInput(done, report)).toBe(done)
      expect(afterInput(bell, report)).toBe(bell)
    }
    // What is typed along with a report still counts.
    expect(afterInput(asks, '\x1b[I1')).toEqual({ state: 'working', message: '', by: 'agent' })
    expect(afterInput(bell, '\x1b[O\r')).toBe(IDLE_RUN)
    expect(typedOf('\x1b[Ihello\x1b[O')).toBe('hello')
    expect(typedOf('\x1b[4;280;300t\x1b[?0u\x1b[12;1R')).toBe('')
    // Keys stay: an arrow, Esc, Shift-Tab.
    expect(typedOf('\x1b[A\x1b\x1b[Z')).toBe('\x1b[A\x1b\x1b[Z')
  })

  it('tells what a terminal answers by itself from what is typed', () => {
    for (const a of ['\x1b[?1;2c', '\x1b[>0;276;0c', '\x1b[2;4R', '\x1b[?2026;2$y', '\x1b[?0u', '\x1b[0n', '\x1b]11;rgb:1111/1111/1111\x1b\\', '\x1bP1$r0m\x1b\\']) expect(isAnswer(a)).toBe(true)
    for (const k of ['ls\r', '\x1b', '\x1b[A', '\x1b[1;5C', '\x1b[Z', '\x1b[3~', '\x1b[200~pasted\x1b[201~', '\x1bOP', '\x1bb']) expect(isAnswer(k)).toBe(false)
  })

  it('takes "it waits for you" only in the middle of a turn', () => {
    // After finishing, agents remind that they wait for a prompt: still finished.
    expect(run(agent('working'), agent('finished'), agent('notify', 'Claude is waiting for your input'))).toMatchObject({ state: 'finished' })
    expect(run(agent('notify'))).toBe(IDLE_RUN)
  })

  it('lets a bell ask for attention where no agent reports its state', () => {
    expect(run(bell('Build finished'))).toEqual({ state: 'needs-you', message: 'Build finished', by: 'bell' })
    // Codex's notification for the end of a turn means finished; its others ask for the user.
    expect(run(bell('Agent turn complete'))).toEqual({ state: 'finished', message: '', by: 'bell' })
    expect(run(bell('Approval requested: npm test'))).toMatchObject({ state: 'needs-you', message: 'Approval requested: npm test' })
    expect(afterSeen(run(bell('Agent turn complete')))).toBe(IDLE_RUN)
    // An agent that says what it does needs no bell to repeat it.
    const working = run(agent('working'))
    expect(afterSignal(working, bell())).toBe(working)
  })

  it('moves on when the user answers, interrupts or looks', () => {
    const asked = run(agent('working'), agent('asks'))
    // One key answers an agent's menu; a bell waits for a whole line.
    expect(afterInput(asked, '2')).toMatchObject({ state: 'working', by: 'agent' })
    expect(afterInput(asked, '\r')).toMatchObject({ state: 'working', by: 'agent' })
    expect(afterInput(run(bell()), 'l')).toMatchObject({ state: 'needs-you' })
    expect(afterInput(run(bell()), 'ls\r')).toBe(IDLE_RUN)
    expect(afterInput(run(agent('working')), '\x1b')).toBe(IDLE_RUN)
    // At a question too: nothing reports that it was refused.
    for (const key of ['\x1b', '\x03']) expect(afterInput(asked, key)).toBe(IDLE_RUN)
    // An arrow key starts with Esc and interrupts nothing.
    expect(afterInput(run(agent('working')), '\x1b[A')).toMatchObject({ state: 'working' })
    expect(afterInput(run(agent('working'), agent('finished')), 'n')).toBe(IDLE_RUN)

    expect(afterSeen(run(agent('working'), agent('finished')))).toBe(IDLE_RUN)
    expect(afterSeen(run(bell()))).toBe(IDLE_RUN)
    // What an agent asked stays until answered.
    expect(afterSeen(asked)).toBe(asked)
    expect(afterSeen(run(agent('working')))).toMatchObject({ state: 'working' })
  })

  it('shows the most urgent state of several terminals', () => {
    expect(topState(['working', null, 'finished'])).toBe('finished')
    expect(topState(['finished', 'needs-you', 'working'])).toBe('needs-you')
    expect(topState([null, undefined])).toBeNull()
  })
})

describe('launchers and notices', () => {
  it('keeps well-formed launchers only', () => {
    expect(
      sanitizeTerminalLaunchers([
        { id: 'claude', name: ' Claude Code ', command: 'claude' },
        { id: 'claude', name: 'Twice', command: 'claude' },
        { id: 'shell', name: 'Reserved', command: 'zsh' },
        { id: 'bad id', name: 'x', command: 'x' },
        { id: 'two', name: 'Two lines', command: 'a\nb' },
        { id: 'aider', name: 'Aider', command: 'aider --model sonnet' },
        'nonsense'
      ])
    ).toEqual([
      { id: 'claude', name: 'Claude Code', command: 'claude' },
      { id: 'aider', name: 'Aider', command: 'aider --model sonnet' }
    ])
    expect(sanitizeTerminalLaunchers('claude')).toBeNull()
  })

  it('knows the agent a command starts', () => {
    expect(agentOfCommand('claude --resume')).toBe('claude')
    expect(agentOfCommand('/opt/homebrew/bin/codex')).toBe('codex')
    expect(agentOfCommand('npx claude')).toBeNull()
    expect(agentOfCommand('gemini -m pro')).toBe('gemini')
    expect(agentOfCommand('grok')).toBe('grok')
    expect(agentOfCommand('toString')).toBeNull()
  })

  it('reads the state Gemini CLI and Grok put in their title', () => {
    expect(['✋  Action Required (landing)', '✦  Working… (landing)', '⏲  Working… (landing)', '◇  Ready (landing)', 'Gemini CLI (landing)'].map((t) => titleState('gemini', t))).toEqual(['asks', 'working', 'working', 'ready', null])
    expect(['⚠ Action Required - ⠙ - Waiting - grok', '⠙ - Thinking - grok', 'Fix the form - grok', 'grok'].map((t) => titleState('grok', t))).toEqual(['asks', 'working', 'ready', 'ready'])
    expect(titleState('claude', '✦ Something')).toBeNull()
    expect(titleState(null, '✋  Action Required')).toBeNull()
  })

  it('follows those titles through a turn', () => {
    const working = afterTitle(IDLE_RUN, 'working')
    expect(working.state).toBe('working')
    const asks = afterTitle(working, 'asks')
    expect(asks.state).toBe('needs-you')
    // Grok's label blinks: that is no answer.
    expect(afterTitle(asks, 'working')).toBe(asks)
    expect(afterTitle(afterInput(asks, 'y'), 'ready').state).toBe('finished')
    expect(afterTitle(IDLE_RUN, 'ready')).toBe(IDLE_RUN)
  })

  it('validates a notice from the UI', () => {
    const notice = { title: 'Claude Code needs you', subtitle: 'Basoa › landing', body: '', open: { owner: '/p/landing', id: 't1-abc' } }
    expect(parseTerminalNotice(notice)).toEqual(notice)
    expect(parseTerminalNotice({ ...notice, open: { owner: '', id: 't1' } })).toBeNull()
    expect(parseTerminalNotice({ ...notice, title: 3 })).toBeNull()
  })
})
