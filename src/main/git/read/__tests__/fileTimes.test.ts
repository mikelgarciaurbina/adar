import { utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { cleanupTmp, cloneSetup, isolateGitConfig, testContext } from '../../write/__tests__/helpers'
import { createStatusOps } from '../status'

beforeAll(() => isolateGitConfig())
afterAll(() => cleanupTmp())

it('says when files of the repository were written, and nothing of any other', async () => {
  const { repo } = cloneSetup()
  writeFileSync(join(repo, 'a.txt'), 'a')
  utimesSync(join(repo, 'a.txt'), 1000, 1000)
  writeFileSync(join(repo, '..', 'outside.txt'), 'x')
  const times = await createStatusOps(testContext()).getFileTimes(repo, ['a.txt', 'gone.txt', '../outside.txt', join(repo, 'a.txt'), 3 as unknown as string])
  expect({ ...times }).toEqual({ 'a.txt': 1_000_000 })
})
