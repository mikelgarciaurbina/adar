import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { reviveWindow } from './reviveWindow'

it('loads the window again when its process dies, never over and over', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  let time = 0
  const page = Object.assign(new EventEmitter(), { reload: vi.fn(), isDestroyed: () => false })
  reviveWindow(page as never, () => time)
  const die = async (reason: string) => {
    page.emit('render-process-gone', {}, { reason, exitCode: 5 })
    await new Promise((done) => setImmediate(done))
  }
  await die('clean-exit')
  expect(page.reload).not.toHaveBeenCalled()
  await die('crashed')
  expect(page.reload).toHaveBeenCalledTimes(1)
  time = 5_000
  await die('crashed')
  expect(page.reload).toHaveBeenCalledTimes(1)
  time = 60_000
  await die('oom')
  expect(page.reload).toHaveBeenCalledTimes(2)
})
