import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lookupArgs, missingLaunchers, readLookup } from './programs'

const launcher = (id: string, command: string) => ({ id, name: id, command })
let dir = ''
const before = { SHELL: process.env.SHELL, ZDOTDIR: process.env.ZDOTDIR, PATH: process.env.PATH }

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adar-programs-'))
})
afterEach(() => {
  for (const [k, v] of Object.entries(before)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('the programs of the launchers', () => {
  it('reads the shell’s answer among what its start-up files print', () => {
    const mark = lookupArgs('/bin/zsh', [])[3].split(/[ ;]/)[1]
    expect(readLookup(`Welcome!\n${mark}\nclaude\n`)).toBeNull()
    expect([...readLookup(`Welcome!\n${mark}\nclaude\n${mark}\nbye`)!]).toEqual(['claude'])
    expect([...readLookup(`${mark}\n${mark}\n`)!]).toEqual([])
  })

  it.skipIf(process.platform === 'win32')('takes a name as a name, never as a command', () => {
    const made = path.join(dir, 'made')
    const out = execFileSync('/bin/sh', lookupArgs('/bin/sh', ['sh', `$(touch ${made})`, `x; touch ${made}`]).slice(2), { encoding: 'utf8' })
    expect([...readLookup(out)!]).toEqual(['sh'])
    expect(fs.existsSync(made)).toBe(false)
    expect(lookupArgs('/opt/bin/fish', ['claude']).slice(-1)).toEqual(['claude'])
  })

  it.skipIf(!fs.existsSync('/bin/zsh'))('finds a function of the user’s own, and says which agents are missing', async () => {
    process.env.SHELL = '/bin/zsh'
    process.env.ZDOTDIR = dir
    process.env.PATH = '/usr/bin:/bin'
    fs.writeFileSync(path.join(dir, '.zshrc'), 'export PATH=/usr/bin:/bin\necho hello\nclaude() { :; }\n')
    expect(await missingLaunchers([launcher('claude', 'claude --resume'), launcher('codex', 'codex'), launcher('mine', 'not-there-at-all')])).toEqual(['codex'])
  })

  it.skipIf(process.platform === 'win32')('calls nothing missing when the shell does not answer', async () => {
    process.env.SHELL = path.join(dir, 'no-shell')
    expect(await missingLaunchers([launcher('codex', 'codex')])).toEqual([])
  })

  it('looks along the PATH on Windows', async () => {
    fs.writeFileSync(path.join(dir, 'claude.CMD'), '')
    expect(await missingLaunchers([launcher('claude', 'claude'), launcher('codex', 'codex')], { PATH: dir, PATHEXT: '.EXE;.CMD' }, 'win32')).toEqual(['codex'])
  })
})
