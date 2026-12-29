import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { Backend } from '../backend'
import type { FileContent, FileDiff } from '@shared/types'
import { hash } from './access'

export function contentId(file: FileContent) {
  // A commit and HEAD may refer to exactly the same bytes. Compare the
  // content at that path, independently of how the revision was spelled.
  return hash(JSON.stringify([file.path, file.exists, file.size, file.binary, file.base64 ?? file.text]))
}

// A binary diff contains no lines. Its JSON alone would be identical after
// another edit to an image, or after a different version was staged. Match
// both the preview and the subsequent action against the bytes we reviewed.
export async function fileReview(b: Backend, repo: string, side: string, diff: FileDiff) {
  if ((side !== 'staged' && side !== 'unstaged') ||
      !(diff.binary || diff.isImage || diff.tooLarge || diff.encodingLossy || !diff.hunks.length))
    return { ...diff, version: hash(JSON.stringify(diff)) }

  const [left, right] = await Promise.all([
    b.getFileContent(repo, diff.oldPath ?? diff.path, side === 'staged' ? 'HEAD' : 'INDEX'),
    b.getFileContent(repo, diff.path, side === 'staged' ? 'INDEX' : 'WORKTREE')
  ])
  const images = { left: contentId(left), right: contentId(right) }
  // Git omits bodies over its preview limit and replaces invalid UTF-8.
  // Include the index entries and working file identity in those cases.
  const limited = diff.encodingLossy || [left, right].some(file => file.exists && file.binary && !file.base64)
  let extra: unknown
  if (limited) {
    const stat = side === 'unstaged'
      ? await fs.lstat(join(repo, diff.path), { bigint: true }).catch(() => undefined)
      : undefined
    extra = [await b.indexVersion(repo), stat && [stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join('.')]
  }
  return { ...diff, images: diff.isImage ? images : undefined, version: hash(JSON.stringify([diff, images, extra])) }
}
