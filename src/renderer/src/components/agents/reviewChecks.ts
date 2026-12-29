import { commit, headSeen } from '@renderer/actions/git'
import { api } from '@renderer/api/client'
import { confirm } from '@renderer/components/common/dialogs'
import { toast } from '@renderer/components/common/toast'
import type { FileDiff, ReviewedPath, WorkingStatus } from '@shared/types'
import type { Turn } from './turn'

const AT_ONCE = 6

const notCommitted = (turn: Turn | undefined): string[] =>
  (turn ? [{ path: turn.repo, files: turn.files }, ...(turn.away ? [turn.away] : [])] : []).flatMap((p) => p.files.filter((f) => !f.committed).map((f) => `${p.path}/${f.path}`))

/** One file in two turns may hold changes of either agent, or of both: the disk does not say who wrote it. */
export function sharedWith(id: string, turns: Readonly<Record<string, Turn>>): { files: number; by: string[] } {
  const own = new Set(notCommitted(turns[id]))
  const files = new Set<string>()
  const by: string[] = []
  for (const [other, turn] of Object.entries(turns)) {
    const both = other === id ? [] : notCommitted(turn).filter((path) => own.has(path))
    if (both.length) by.push(other)
    for (const path of both) files.add(path)
  }
  return { files: files.size, by }
}

const KEY = new RegExp(
  [
    '-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----',
    '\\b(?:gh[pousr]_|npm_)[a-zA-Z0-9]{36}',
    '\\bgithub_pat_\\w{60}',
    '\\bglpat-[\\w-]{20}',
    '\\bATATT[\\w=-]{20}',
    '\\bsk-(?:ant-[a-z]+\\d\\d|proj|svcacct)-[\\w-]{20}',
    '\\bsk-[a-zA-Z0-9]{48}',
    '\\b[rs]k_live_[a-zA-Z0-9]{20}',
    '\\bx(?:ox[abprs]|app)-[\\w-]{10}',
    '\\bAIza[\\w-]{35}',
    '\\bA[KS]IA[A-Z0-9]{16}\\b'
  ].join('|'),
  'g'
)
const PLACEHOLDER = /your|example|(.)\1{7}/i

/** Never keep, show or log the line itself. */
export const mayHoldKey = (diff: FileDiff): boolean =>
  diff.hunks.some((h) => h.lines.some((l) => l.type === 'add' && (l.content.match(KEY) ?? []).some((key) => !PLACEHOLDER.test(key))))

export async function reviewFiles(repo: string, paths: readonly string[], status: WorkingStatus | null | undefined) {
  const unstaged = new Set(status?.unstaged.map((f) => f.path))
  const staged = new Set(status?.staged.flatMap((f) => f.oldPath ? [f.path, f.oldPath] : [f.path]))
  const found: string[] = []
  const reviewed: ReviewedPath[] = []
  const left = [...paths]
  const read = async () => {
    for (let path = left.shift(); path !== undefined; path = left.shift()) {
      if (staged.has(path) && unstaged.has(path)) continue
      const diff = await api.getDiff(repo, { kind: staged.has(path) ? 'staged' : 'unstaged', path, forCommit: true }).catch(() => null)
      if (!diff?.reviewVersion) continue
      reviewed.push({ path, staged: staged.has(path), version: diff.reviewVersion })
      if (mayHoldKey(diff)) found.push(path)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, read))
  return { found: found.sort(), reviewed }
}

export const keyQuestion = (found: readonly string[]) => ({
  title: 'Commit what may be a key?',
  message: `${found.length === 1 ? `${found[0]} adds` : `${found[0]} and ${found.length - 1} more ${found.length === 2 ? 'file' : 'files'} add`} what looks like a key or a token. Once pushed, whoever can read the repository can use it.`,
  confirmLabel: 'Commit anyway',
  danger: true
})

export async function commitChecked(repo: string, message: string, paths: string[], status: WorkingStatus | null | undefined): Promise<string | null> {
  const expect = headSeen(repo)
  const { found, reviewed } = await reviewFiles(repo, paths, status)
  if (!expect || !paths.length || reviewed.length !== paths.length) {
    toast.error('Could not check every change. Review the files in Changes before committing.')
    return null
  }
  if (found.length && !(await confirm(keyQuestion(found)))) return null
  return commit(repo, message, { paths, expect, reviewed })
}
