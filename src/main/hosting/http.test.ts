import { describe, expect, it, vi } from 'vitest'
import { GithubClient } from './github'
import { ApiClient, imageData } from './http'

it('stops reading an oversized avatar even without a content length', async () => {
  let cancelled = false
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(64 * 1024)) },
    cancel() { cancelled = true }
  })
  expect(await imageData(new Response(stream, { headers: { 'content-type': 'image/png' } }))).toBeNull()
  expect(cancelled).toBe(true)
})

describe('an answer that cannot be read whole', () => {
  const onUnauthorized = vi.fn()
  const call = (body: ReadableStream | string, init?: ResponseInit, method = 'GET') =>
    new ApiClient({ service: 'GitHub', base: 'https://api.github.com', auth: 'token x', userAgent: 'Adar', errorMessage: (_json, fallback) => fallback, onUnauthorized, fetch: async () => new Response(body, init) }).call(method, '/user')
  const cut = () => new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"login":')) },
    pull(controller) { controller.error(new TypeError('terminated')) }
  })

  it('is a connection that failed when it is cut half way', async () => {
    await expect(call(cut())).rejects.toMatchObject({ code: 'NETWORK', message: 'Could not reach GitHub. Check your connection and try again.' })
  })

  it('still says what the status did: a comment made is made, and a refused sign-in is refused', async () => {
    await expect(call(cut(), { status: 201 }, 'POST')).resolves.toMatchObject({ status: 201, json: null })
    await expect(call(cut(), { status: 401 })).rejects.toMatchObject({ code: 'AUTH_FAILED' })
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })

  it('keeps the HTTP status when a body exceeds the limit, declared or streamed', async () => {
    onUnauthorized.mockClear()
    const headers = { 'content-length': String(1024 ** 3) }
    const endless = new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)) } })
    await expect(call('{}', { status: 201, headers }, 'POST')).resolves.toMatchObject({ status: 201, json: null })
    await expect(call(endless, { status: 401 })).rejects.toMatchObject({ code: 'AUTH_FAILED' })
    expect(onUnauthorized).toHaveBeenCalledOnce()
  })

  it('requires an answer to a GraphQL POST, including a change with HTTP 200', async () => {
    for (const response of [
      () => new Response(cut()), () => new Response('{"data":'), () => new Response('{}'),
      () => new Response('{"data":{}}'), () => new Response('{"data":null}'), () => new Response('{}', { headers: { 'content-length': String(1024 ** 3) } })
    ]) {
      const client = new GithubClient(async () => response(), 'fixture', 'Adar')
      await expect(client.graphql('query', {})).rejects.toMatchObject({ code: 'NETWORK' })
      await expect(client.mutate('mutation', {})).rejects.toMatchObject({ code: 'NETWORK', message: expect.stringMatching(/before trying again/) })
    }
  })

  it('distinguishes an absent repository from a mutation without a result', async () => {
    const client = new GithubClient(async () => new Response('{"data":{"repository":null}}'), 'fixture', 'Adar')
    await expect(client.graphql('query', {})).resolves.toEqual({ repository: null })
    await expect(client.mutate('mutation', {})).rejects.toMatchObject({ code: 'NETWORK' })
  })

  it('says it is too much, told beforehand or not', async () => {
    const endless = new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)) } })
    await expect(call(endless)).rejects.toMatchObject({ code: 'NETWORK', message: expect.stringMatching(/^GitHub answered with more than 16 MB/) })
    await expect(call('{}', { headers: { 'content-length': String(1024 ** 3) } })).rejects.toThrow(/more than 16 MB/)
  })

  it('reads one with a byte order mark, or whose length makes no sense', async () => {
    expect((await call('\ufeff{"a":1}')).json).toEqual({ a: 1 })
    expect((await call('{"a":1}', { headers: { 'content-length': '7, 7' } })).json).toEqual({ a: 1 })
  })
})
