import { expect, it } from 'vitest'
import { imageData } from './http'

it('stops reading an oversized avatar even without a content length', async () => {
  let cancelled = false
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(64 * 1024)) },
    cancel() { cancelled = true }
  })
  expect(await imageData(new Response(stream, { headers: { 'content-type': 'image/png' } }))).toBeNull()
  expect(cancelled).toBe(true)
})
