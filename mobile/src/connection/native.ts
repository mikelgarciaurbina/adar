import { NativeModule, requireNativeModule } from 'expo'
import * as Crypto from 'expo-crypto'
import { fromByteArray, toByteArray } from 'base64-js'
import { endpoint } from '@adar/mobile-protocol'
import { incompatible, offline, outdated, pinMismatch, Problem, type Channel, type Transport } from './transport'

type SocketEvent = { id: string; code: number } | { id: string; value: string; binary?: true }
declare class PinnedTransport extends NativeModule<{ onSocket: (event: SocketEvent) => void }> {
  start(id: string, ip: string, pin: string, route: string, token: string, data: string): Promise<{ status: number; body: string }>
  cancel(id: string): Promise<void>
  send(id: string, data: string, binary: boolean): Promise<void>
}
const bridge = requireNativeModule<PinnedTransport>('AdarTransport')
const address = (url: string) => new URL(endpoint.parse(url)).hostname
const cancel = (id: string) => void bridge.cancel(id).catch(() => undefined)
// Expo can reject with a native error object from a different JS realm.
const errorCode = (error: unknown) => error && typeof error === 'object' && 'code' in error ? error.code : undefined

export const native: Transport = {
  async post(url, pin, route, data, token, signal) {
    if (signal.aborted) throw offline()
    const id = Crypto.randomUUID()
    const abort = () => cancel(id)
    signal.addEventListener('abort', abort)
    try {
      const { status, body } = await bridge.start(id, address(url), pin, route, token ?? '', data)
      return { status, ok: status >= 200 && status < 300, text: async () => body }
    } catch (e) {
      if (errorCode(e) === 'PIN') throw pinMismatch()
      if (errorCode(e) === 'CERTIFICATE') throw outdated()
      if (errorCode(e) === 'VERSION') throw incompatible()
      // Both native modules return INVALID only before creating a request.
      if (errorCode(e) === 'INVALID') throw new Problem('INVALID', 'Review the destination and the content before sending.', 400)
      if (errorCode(e) === 'TOO_LARGE') {
        throw new Problem('TOO_LARGE', 'Open this content on the Mac.')
      }
      throw offline()
    } finally { signal.removeEventListener('abort', abort) }
  },
  socket({ url, pin, token }) {
    const id = Crypto.randomUUID()
    let open = true
    const finish = (code?: number) => {
      if (!open) return
      open = false
      sub.remove()
      cancel(id)
      if (code) channel.onclose?.({ code })
    }
    const channel: Channel = {
      onmessage: null, onclose: null, onerror: null,
      send(data) {
        if (!open) throw offline()
        const text = typeof data === 'string' ? data : fromByteArray(new Uint8Array(data))
        void bridge.send(id, text, typeof data !== 'string').catch(() => finish(1006))
      },
      close: () => finish()
    }
    const sub = bridge.addListener('onSocket', event => {
      if (event.id !== id || !open) return
      if ('code' in event) return finish(event.code)
      try {
        channel.onmessage?.({ data: event.binary ? toByteArray(event.value).buffer : event.value })
      } catch { finish(1002) }
    })
    void bridge.start(id, address(url), pin, 'events', token, '')
      .catch(e => finish(errorCode(e) === 'PIN' ? 4012 : errorCode(e) === 'CERTIFICATE' ? 4013 : 1006))
    return channel
  },
  random: async () => Array.from(await Crypto.getRandomBytesAsync(32), n => n.toString(16).padStart(2, '0')).join(''),
  hash: text => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text)
}
