import { expect, it, vi } from 'vitest'
import type { AdarEvent } from '@shared/types'

const listeners = vi.hoisted(() => [] as ((e: AdarEvent) => void)[])
vi.mock('@renderer/api/client', () => ({ isElectron: true, isMac: true, onAdarEvent: (fn: (e: AdarEvent) => void) => listeners.push(fn) }))

it('hears of the phones from the start and keeps the last word for a toolbar drawn later', async () => {
  const { useMobileStatus } = await import('./mobileStatus')
  expect(listeners).toHaveLength(1)
  listeners[0]({ type: 'mobile-status', online: 2, controlling: 1 })
  listeners[0]({ type: 'repo-changed', repoPath: '/repo', scopes: ['refs'] })
  expect(useMobileStatus.getState()).toEqual({ online: 2, controlling: 1 })
})
