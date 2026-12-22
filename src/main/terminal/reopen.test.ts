import { describe, expect, it } from 'vitest'
import { codexProcess, parseKept, resumeCommand, rolloutConversation } from './reopen'

const ID = '01a29d92-7b8a-7a52-987f-956c7c6dc036'
const OTHER = '01a283d0-0f10-7fa2-91c0-cbb9b47253de'

describe('going back to a conversation', () => {
  it('resumes it by its id, with the options of the launcher that started it', () => {
    expect(resumeCommand({ agent: 'claude', id: ID })).toBe(`claude --resume ${ID}`)
    expect(resumeCommand({ agent: 'codex', id: ID })).toBe(`codex resume ${ID}`)
    expect(resumeCommand({ agent: 'claude', id: ID }, 'claude --model opus --verbose')).toBe(`claude --model opus --verbose --resume ${ID}`)
    expect(resumeCommand({ agent: 'claude', id: ID }, '/opt/bin/claude')).toBe(`/opt/bin/claude --resume ${ID}`)
    expect(resumeCommand({ agent: 'codex', id: ID }, 'codex --yolo -c model=o3')).toBe(`codex --yolo -c model=o3 resume ${ID}`)
  })

  it('keeps only the program when the launcher holds more than options', () => {
    // A prompt would be sent again; another conversation would win over this one; and nothing a shell reads.
    for (const l of ['claude "fix the build"', 'claude review', 'claude --verbose --model=opus review', 'claude --continue', 'claude -r', 'claude --resume abc', 'claude --model opus; rm -rf x', 'claude --model $(id)']) {
      expect(resumeCommand({ agent: 'claude', id: ID }, l)).toBe(`claude --resume ${ID}`)
    }
    for (const l of ['codex exec hello', 'codex resume --last', 'codex "hi"']) expect(resumeCommand({ agent: 'codex', id: ID }, l)).toBe(`codex resume ${ID}`)
    // A launcher that is no longer that agent's.
    expect(resumeCommand({ agent: 'codex', id: ID }, 'npm run dev')).toBe(`codex resume ${ID}`)
  })

  it('reads what the last run kept, and nothing that is not a terminal of Adar’s', () => {
    const cwd = process.cwd()
    const good = { id: 't3-mabc12', owner: '/p/landing', cwd, by: 'claude', conversation: { agent: 'claude', id: ID } }
    expect(parseKept([good], 10)).toEqual([good])
    expect(parseKept([{ ...good, conversation: { agent: 'claude', id: `${ID}; rm -rf ~` } }], 10)).toEqual([{ ...good, conversation: null }])
    expect(parseKept([{ ...good, conversation: { agent: 'sh', id: ID } }, { ...good, by: 4 }], 10)).toEqual([{ ...good, conversation: null }])
    for (const bad of [null, 'x', { ...good, id: '../x' }, { ...good, id: 't1-a b' }, { ...good, owner: '' }, { ...good, cwd: 'relative' }]) expect(parseKept([bad], 10)).toEqual([])
    expect(parseKept({ not: 'a list' }, 10)).toEqual([])
    expect(parseKept([good, { ...good, id: 't4-mabc12' }], 1)).toHaveLength(1)
  })
})

describe('which conversation a Codex is in', () => {
  it('finds the Codex of a terminal among everything that runs', () => {
    const ps = [
      '    1     0 /sbin/launchd',
      '  100     1 -zsh',
      '  101   100 node',
      '  102   101 /opt/codex/vendor/bin/codex',
      '  103   102 /opt/other/codex',
      '  200     1 -zsh',
      '  201   200 codex',
      '  300     1 -zsh'
    ].join('\n')
    expect(codexProcess(ps, 100)).toBe(102)
    expect(codexProcess(ps, 200)).toBe(201)
    expect(codexProcess(ps, 300)).toBeNull()
  })

  it('reads the id from the record it keeps open, and leaves its subagents’ out', () => {
    const file = `/h/.codex/sessions/2026/12/22/rollout-2026-12-22T12-45-52-${ID}.jsonl`
    expect(rolloutConversation(file, `{"type":"session_meta","payload":{"session_id":"${ID}","id":"${ID}"`)).toBe(ID)
    expect(rolloutConversation(file, `{"type":"session_meta","payload":{"id":"${ID}"`)).toBe(ID)
    expect(rolloutConversation(file, `{"type":"session_meta","payload":{"session_id":"${OTHER}","id":"${ID}"`)).toBe('')
    expect(rolloutConversation('/h/.codex/history.jsonl', '')).toBe('')
  })
})
