import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Tailscale } from './tailscale'

const ip = '100.70.42.1'
const status = (patch: object = {}, self: object = {}) => JSON.stringify({
  BackendState: 'Running', Self: { ID: 'mac', HostName: 'mac', TailscaleIPs: [ip], ...self }, ...patch
})
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

async function watched() {
  const ask = vi.fn(async (_: string[]) => status())
  const tunnel = vi.fn(() => true)
  const net = new Tailscale(ask, tunnel)
  const lost = vi.fn()
  const host = await net.inspect()
  net.watch(host, 43871, lost)
  return { ask, tunnel, net, lost, host }
}

it('keeps the service when the command misses an answer, and asks again soon', async () => {
  const f = await watched()
  f.ask.mockRejectedValueOnce(new Error('timed out')).mockResolvedValueOnce('not JSON')
  await vi.advanceTimersByTimeAsync(10_000)
  expect(f.ask).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(2000)
  expect(f.ask).toHaveBeenCalledTimes(4)
  expect(f.lost).not.toHaveBeenCalled()
  // Each failure counts from the last good answer.
  f.ask.mockRejectedValueOnce(new Error('timed out')).mockRejectedValueOnce(new Error('timed out')).mockRejectedValueOnce(new Error('timed out'))
  await vi.advanceTimersByTimeAsync(14_000)
  expect(f.lost).not.toHaveBeenCalled()
  f.net.stop()
})

it('gives up after a few tries, or a few seconds of them', async () => {
  const f = await watched()
  f.ask.mockRejectedValue(new Error('timed out'))
  await vi.advanceTimersByTimeAsync(12_900)
  expect(f.lost).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(200)
  expect(f.lost).toHaveBeenCalledTimes(1)
  expect(f.ask).toHaveBeenCalledTimes(5)

  const slow = await watched()
  slow.ask.mockImplementation(() => new Promise((_, no) => setTimeout(() => no(new Error('timed out')), 5000)))
  await vi.advanceTimersByTimeAsync(10_000 + 5000 + 6000 + 6000 + 100)
  expect(slow.lost).toHaveBeenCalledTimes(1)
})

it.each([
  ['another address', status({}, { TailscaleIPs: ['100.70.42.2'] })],
  ['another node', status({}, { ID: 'other' })],
  ['Tailscale stopped', status({ BackendState: 'Stopped' })],
  ['an expired key', status({}, { Expired: true })]
])('stops at once with %s', async (_, answer) => {
  const f = await watched()
  f.ask.mockResolvedValue(answer)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(f.lost).toHaveBeenCalledTimes(1)
  expect(f.ask).toHaveBeenCalledTimes(2)
})

it('stops at once without the tunnel, whether the command answers or not', async () => {
  for (const answers of [true, false]) {
    const f = await watched()
    f.tunnel.mockReturnValue(false)
    if (!answers) f.ask.mockRejectedValue(new Error('timed out'))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(f.lost).toHaveBeenCalledTimes(1)
  }
})

it('says nothing after it was stopped in the middle of a try', async () => {
  const f = await watched()
  f.ask.mockRejectedValue(new Error('timed out'))
  await vi.advanceTimersByTimeAsync(10_500)
  f.net.stop()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(f.lost).not.toHaveBeenCalled()
})
