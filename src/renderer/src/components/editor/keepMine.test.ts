import { beforeEach, expect, it, vi } from 'vitest'
import { AdarError } from '@shared/errors'

const disk = vi.hoisted(() => ({ readTextFile: vi.fn() }))
vi.mock('@renderer/api/client', async (original) => ({
  ...(await original<typeof import('@renderer/api/client')>()),
  api: new Proxy(disk, { get: (known, prop: string) => (known as Record<string, unknown>)[prop] ?? (async () => undefined) })
}))
const { checkDisk, closeDoc, keepMine, openDoc, unsavedDocs, useEditor } = await import('./editorStore')

const KEY = '/repo/a.txt'
const file = (n: number) => ({ text: `version ${n}\n`, eol: '\n', bom: false, size: 10, version: `v${n}` })
const doc = () => useEditor.getState().docs[KEY]

beforeEach(async () => {
  closeDoc(KEY)
  disk.readTextFile.mockReset().mockResolvedValueOnce(file(1))
  await openDoc(KEY, '/repo')
  expect(doc()).toMatchObject({ phase: 'ready', dirty: false })
})

it('counts as unsaved the text kept over a file that is gone', async () => {
  disk.readTextFile.mockRejectedValueOnce(new AdarError({ code: 'NOT_FOUND', message: 'gone' }))
  await checkDisk(KEY)
  expect(doc().disk).toBe('gone')
  await keepMine(KEY)
  expect(doc()).toMatchObject({ dirty: true, disk: undefined, version: undefined })
  expect(unsavedDocs('/repo').map((d) => d.key)).toEqual([KEY])
})
