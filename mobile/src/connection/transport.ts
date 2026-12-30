import { z } from 'zod'
import {
  actRequest, checked, claim, comparisonCode, comparisonText, digest, endpoint, failure, MAX_RESPONSE, operationLookup, PIN_PREFIX,
  readRequest, responses, result, snapshot, uploadMs, VERSION, type ActRequest, type Data, type Query
} from '@adar/mobile-protocol'

export interface Identity {
  id: string
  url: string
  mac: string
  device: string
}
export interface Credential { url: string; pin: string; token: string }
export interface Channel {
  send(data: string | ArrayBuffer): void
  close(): void
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: ((event: { code: number }) => void) | null
  onerror: (() => void) | null
}
export interface Transport {
  post(url: string, pin: string, route: string, data: string, token: string | undefined, signal: AbortSignal): Promise<{ ok: boolean; status: number; text(): Promise<string> }>
  socket(credential: Credential): Channel
  random(): Promise<string>
  hash(text: string): Promise<string>
}
export class Problem extends Error {
  constructor(readonly code: string, message: string, readonly status = 0) { super(message) }
}
export const offline = () => new Problem('OFFLINE', 'No podemos contactar con tu Mac.')
export const pinMismatch = () => new Problem('PIN', 'La huella de seguridad del Mac no coincide. Comprueba los datos en Settings → Mobile antes de volver a vincularlo.')
// The fingerprint is the paired one, so it is that Mac.
export const outdated = () => new Problem('PIN', 'El certificado del Mac ha caducado. En el Mac, abre Settings → Mobile, pulsa Reset identity y vuelve a vincular este dispositivo. Si acabas de vincularlo, comprueba la fecha y la hora de los dos equipos.')
export const expired = () => new Problem('EXPIRED', 'Vuelve a generar el código en el Mac.')
export const incompatible = () => new Problem('VERSION', 'Las versiones no son compatibles. Actualiza Adar en ambos equipos.')
export const message = (e: unknown) => e instanceof Problem ? e.message : 'No se pudo completar. Vuelve a intentarlo.'

const ok = z.object({ v: z.literal(VERSION) })
const addressProblem = () => new Problem('ADDRESS', 'Usa la IP privada que muestra Adar en el Mac.')
// How long the Mac lets a body of this size take, and then the usual time for
// its answer. Neither native module limits a whole upload: Android gives 20
// seconds to each 64 KB written and iOS none, so this is the limit of both.
const uploadTime = (data: string) => uploadMs(new TextEncoder().encode(data).length) + 30_000
type Limit = number | typeof uploadTime
async function post<T>(transport: Transport, url: string, pin: string, token: string | undefined, route: string,
  body: unknown, schema: z.ZodType<T>, signal?: AbortSignal, limit: Limit = 30_000): Promise<T> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal?.aborted) throw offline()
  signal?.addEventListener('abort', abort)
  const data = JSON.stringify(body)
  const timer = setTimeout(abort, typeof limit === 'number' ? limit : limit(data))
  try {
    const response = await transport.post(url, pin, route, data, token, controller.signal)
    if (controller.signal.aborted) throw offline()
    const json = await response.text()
    if (controller.signal.aborted) throw offline()
    if (json.length > MAX_RESPONSE) throw new Problem('TOO_LARGE', 'Abre este contenido en el Mac.')
    let raw: unknown
    try { raw = JSON.parse(json) } catch { throw incompatible() }
    if (!response.ok) {
      const error = failure.safeParse(raw)
      if (!error.success) throw incompatible()
      throw new Problem(error.data.code, error.data.message, response.status)
    }
    const parsed = schema.safeParse(raw)
    if (!parsed.success) throw incompatible()
    return parsed.data
  } catch (e) {
    if (e instanceof Problem) throw e
    throw offline()
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

// The manual fingerprint is displayed by Desktop. Only an anonymous, empty
// probe may use a prefix. Both the claim and all later calls pin the full leaf.
export async function probe(transport: Transport, url: string, prefix: string, signal?: AbortSignal) {
  if (!endpoint.safeParse(url).success) throw addressProblem()
  if (prefix.length !== PIN_PREFIX || !/^[a-f0-9]+$/.test(prefix)) throw pinMismatch()
  const reply = await post(transport, url, prefix, undefined, 'ping', {}, ok.extend({ pin: digest }), signal, 8000)
  if (!reply.pin.startsWith(prefix)) throw pinMismatch()
  return reply.pin
}

export class Client {
  // Leave native connections available for the socket, snapshots and operation
  // receipts even when many project cards all request their history together.
  private active = 0
  private queue = new Set<() => void>()
  private async slot(signal?: AbortSignal) {
    if (signal?.aborted) throw offline()
    if (this.active < 8) { this.active++; return }
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        this.queue.delete(acquire)
        reject(offline())
      }
      const acquire = () => {
        this.queue.delete(acquire)
        signal?.removeEventListener('abort', abort)
        resolve()
      }
      this.queue.add(acquire)
      signal?.addEventListener('abort', abort, { once: true })
    })
  }
  constructor(private transport: Transport, readonly credential: Credential) {
    if (!endpoint.safeParse(credential.url).success) throw addressProblem()
    if (!digest.safeParse(credential.pin).success) throw pinMismatch()
    if (!digest.safeParse(credential.token).success) throw expired()
  }
  private request<T>(route: string, body: unknown, schema: z.ZodType<T>, signal?: AbortSignal, limit?: Limit) {
    const { token, url, pin } = this.credential
    return post(this.transport, url, pin, route === 'claim' ? undefined : token, route, body, schema, signal, limit)
  }
  link(signal?: AbortSignal) { return this.request('link', {}, ok, signal, 9000) }
  async withdraw() {
    try {
      // Older Macs acknowledge the request even if nothing was removed.
      const reply = await this.request('link', { withdraw: true }, ok.extend({ withdrawn: z.boolean() }), undefined, 5000)
      return reply.withdrawn
    }
    // An unreachable Mac expires a grant nobody accepted, but not an accepted one.
    catch { return false }
  }
  snapshot(signal?: AbortSignal) { return this.request('snapshot', {}, snapshot, signal) }
  socket() { return this.transport.socket(this.credential) }
  async claim(key: string, name: string, kind: 'ios' | 'android', signal?: AbortSignal) {
    const proof = await this.transport.hash(this.credential.token)
    const input = claim.safeParse({ key, name, kind, proof })
    if (!input.success) throw new Problem('INVALID', 'Revisa el código y el nombre del dispositivo.')
    const compare = comparisonCode(await this.transport.hash(comparisonText(key, this.credential.url, proof, this.credential.pin)))
    if (signal?.aborted) throw offline()
    try {
      await this.request('claim', input.data, ok, signal, 12_000)
    } catch (e) {
      if (signal?.aborted) { void this.withdraw(); throw offline() }
      if (!(e instanceof Problem) || e.code !== 'OFFLINE') throw e
      // The one-time code may have reached the Mac. Check the same proof
      // without re-sending a claim or generating another device credential.
      try { await this.link(signal) }
      catch (status) {
        if (signal?.aborted) { void this.withdraw(); throw offline() }
        if (!(status instanceof Problem) || !['PENDING','OFFLINE'].includes(status.code)) throw e
      }
    }
    return compare
  }
  async read<Q extends Query>(project: string, query: Q, signal?: AbortSignal): Promise<Data[Q['kind']]> {
    const read = readRequest.safeParse({ project, query })
    if (!read.success) throw new Problem('INVALID', 'No se admite esta ruta o referencia.')
    await this.slot(signal)
    try {
      return await this.request('read', read.data, responses[query.kind] as unknown as z.ZodType<Data[Q['kind']]>, signal, 90_000)
    } finally {
      const next = this.queue.values().next().value
      if (next) next()
      else this.active--
    }
  }
  act(request: ActRequest, signal?: AbortSignal) {
    const parsed = actRequest.safeParse(request)
    if (!parsed.success) throw new Problem('INVALID', 'Revisa la selección y los campos antes de continuar.')
    return this.request('act', parsed.data, result, signal, uploadTime)
  }
  checked(project:string,id:string,outcome:'done'|'none'|'partial'|'verifyPush',signal?:AbortSignal,lastSnapshot?:number) {
    return this.request('checked',checked.parse({project,id,outcome,lastSnapshot}),result,signal,outcome==='verifyPush'?90_000:undefined)
  }
  result(project: string, id: string, cancel = false, signal?: AbortSignal) {
    return this.request(cancel ? 'cancel' : 'result', operationLookup.parse({ project, id }), result, signal)
  }
}

export async function beginPair(transport: Transport, input: { key: string; name: string; kind: 'ios' | 'android'; url: string; pin: string }, signal?: AbortSignal) {
  const credential = { url: input.url, pin: input.pin, token: await transport.random() }
  const client = new Client(transport, credential)
  const code = await client.claim(input.key, input.name, input.kind, signal)
  return { client, code }
}
