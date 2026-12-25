import type { FilePaths, FileStatusCode } from '@shared/types'
import { unquoteGitPath } from './util'

const STATUS_BY_LETTER: Record<string, FileStatusCode> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'typechange',
  U: 'conflicted'
}

/** Reads `git log --follow --name-status --format=%x01%H`. */
export function parseFollowLog(stdout: string): FilePaths {
  const out: FilePaths = {}
  for (const record of stdout.split('\x01')) {
    const lines = record.split('\n').filter((l) => l.length)
    if (!lines.length) continue
    const sha = lines[0].trim()
    if (!/^[0-9a-f]{7,64}$/i.test(sha)) continue
    const entry = lines.slice(1).find((l) => /^[A-Z]\d*\t/.test(l))
    if (!entry) continue
    const parts = entry.split('\t').map(unquoteGitPath)
    const status = STATUS_BY_LETTER[parts[0][0]] ?? 'modified'
    if ((status === 'renamed' || status === 'copied') && parts.length >= 3) out[sha] = { status, oldPath: parts[1], path: parts[2] }
    else out[sha] = { status, path: parts[1] }
  }
  return out
}
