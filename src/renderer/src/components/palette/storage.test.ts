import { afterEach, expect, it, vi } from 'vitest'
import { forgetConsole } from './storage'

afterEach(() => vi.unstubAllGlobals())

it('forgets what the Git console of earlier versions kept, and nothing else', () => {
  const data = new Map([
    ['adar.console.history', '["fetch https://me:token@host/x"]'],
    ['adar.console.height', '240'],
    ['adar.palette.recent', '["fetch"]']
  ])
  vi.stubGlobal('localStorage', { removeItem: (key: string) => data.delete(key) })
  forgetConsole()
  expect([...data.keys()]).toEqual(['adar.palette.recent'])
  vi.stubGlobal('localStorage', undefined)
  expect(forgetConsole).not.toThrow()
})
