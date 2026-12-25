import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { guardClose } from './closeGuard'

const settle = () => new Promise((done) => setImmediate(done))

function open(bypassed = false) {
  const asked = vi.fn(async (): Promise<unknown> => true)
  const alive = vi.fn(async (): Promise<unknown> => 1)
  const page = Object.assign(new EventEmitter(), {
    executeJavaScript: (code: string) => (code === 'ask()' ? asked() : alive()),
    isDestroyed: () => false,
    isCrashed: (): boolean => false
  })
  const closed = vi.fn()
  const win = Object.assign(new EventEmitter(), {
    webContents: page,
    isDestroyed: () => closed.mock.calls.length > 0,
    close: () => {
      let prevented = false
      win.emit('close', { preventDefault: () => (prevented = true) })
      if (!prevented) closed()
    }
  })
  const agreed = vi.fn()
  guardClose(win as never, { bypassed: () => bypassed, ask: 'ask()', agreed })
  const close = async () => {
    win.close()
    await settle()
  }
  return { page, asked, alive, closed, agreed, close }
}

afterEach(() => void vi.useRealTimers())

it('closes only when the page agrees, and asks once at a time', async () => {
  const w = open()
  let answer = (_: boolean): void => undefined
  w.asked.mockReturnValueOnce(new Promise((done) => (answer = done)))
  await w.close()
  await w.close()
  expect(w.asked).toHaveBeenCalledTimes(1)
  answer(false)
  await settle()
  expect(w.closed).not.toHaveBeenCalled()
  await w.close()
  expect(w.closed).toHaveBeenCalledTimes(1)
  expect(w.agreed).toHaveBeenCalledTimes(1)
})

it.each(['render-process-gone', 'did-navigate'])('asks again after a question its page left open (%s)', async (event) => {
  const w = open()
  let late = (_: boolean): void => undefined
  w.asked.mockReturnValueOnce(new Promise((done) => (late = done)))
  await w.close()
  w.page.emit(event)
  await settle()
  expect(w.closed).not.toHaveBeenCalled()
  late(true)
  await settle()
  expect(w.closed).not.toHaveBeenCalled()
  await w.close()
  expect(w.asked).toHaveBeenCalledTimes(2)
  expect(w.closed).toHaveBeenCalledTimes(1)
  expect(w.page.listenerCount(event)).toBe(0)
})

it('lets go of a page that cannot answer', async () => {
  const fails = open()
  fails.asked.mockRejectedValueOnce(new Error('no page'))
  await fails.close()
  expect(fails.closed).toHaveBeenCalled()
  const crashed = open()
  crashed.page.isCrashed = () => true
  await crashed.close()
  const quitting = open(true)
  await quitting.close()
  for (const w of [crashed, quitting]) {
    expect(w.closed).toHaveBeenCalled()
    expect(w.asked).not.toHaveBeenCalled()
  }
})

it('waits a few seconds for a page that hangs, and no more', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const w = open()
  w.alive.mockReturnValueOnce(new Promise(() => undefined))
  await w.close()
  expect(w.closed).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(5_000)
  await settle()
  expect(w.closed).toHaveBeenCalledTimes(1)
  expect(w.asked).not.toHaveBeenCalled()
})
