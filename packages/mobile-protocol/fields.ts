import { z } from 'zod'
import { mobileRemoteName } from '../core/references'
import { checkNewPath } from '../core'

export const digest = z.string().regex(/^[0-9a-f]{64}$/)
export const opaqueId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
export const sha = z.string().regex(/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/)
export const path = z.string().max(2048).refine(p => p === p.trim() && !p.endsWith('/') && !checkNewPath(p))
export const ref = z.string().max(512).regex(/^(?![-./])(?!.*\.\.)(?!.*\/\/)(?!.*@\{)(?!.*\/\.)(?!.*\.lock(?:\/|$))[^\p{Cc} :?*[\]\\~^]+(?<![./])$/u)
export const remote = z.string().refine(mobileRemoteName)
export const index = z.int().nonnegative()
export const positive = z.int().positive()
export const body = z.string().max(65_000).refine(v => !v.includes('\0'))
export const side = z.enum(['LEFT', 'RIGHT'])
export const verdict = z.enum(['approve', 'request-changes', 'comment'])
export const method = z.enum(['squash', 'merge', 'rebase', 'fast-forward'])
export const localTarget = z.enum(['staged', 'unstaged'])
export const target = z.discriminatedUnion('kind', [
  z.strictObject({ kind: localTarget, path }),
  z.strictObject({ kind: z.literal('commit'), path, sha, oldPath: path.optional() }),
  z.strictObject({ kind: z.literal('compare'), path, from: sha, to: sha, oldPath: path.optional() }),
  z.strictObject({ kind: z.literal('stash'), path, index, sha })
])
export type Target = z.infer<typeof target>
export const context = z.int().min(0).max(1000).optional()
export const reviewTarget = { number: positive, head: sha }
export const operationId = z.uuid()
export const operationLookup = z.strictObject({ project: opaqueId, id: operationId })
